# Plan de implementación: La analítica del super admin por mes, con gráficas

**Rama**: `dev` · **Fecha**: 2026-12-07 · **Spec**: [spec.md](./spec.md)

**Con migración 062** (una tabla nueva, sin tocar las que existen).
- **agenda-backend:**
  - la foto de un mes con las mismas consultas de hoy;
  - el cron que prepara los meses, la ruta y las pruebas.
- **agenda-front:**
  - el selector «Mes» y la pestaña «Mes a mes»;
  - las gráficas de las pestañas y de la hoja de cada negocio.
- **Al publicar:**
  1. la migración 062, como paso aparte;
  2. el backend;
  3. el front.

  Sin el backend, el front nuevo no encuentra los meses: oculta el selector y «Mes a mes» y sigue con 30 y 90 días.

## Decisiones que salen del código

- **Los meses pasados los prepara el cron solo, no un comando** (la spec decía un comando; se cambió el RF-011):
  - el cron corre en GitHub Actions (`scripts/cron.ts`, cada 10 minutos);
  - desde este equipo la base de producción sólo se lee (`analytics:refresh` se niega con ella);
  - así, la primera pasada después de las 06:00 prepara los que falten, y no queda un paso más al publicar.
- **Un mes se cuenta con las mismas consultas de hoy.** Las cinco consultas de `analytics-service.ts` miden el
  periodo con `WINDOWS`. Hoy, el periodo va de `today − N` a `today` y el anterior termina donde empieza el actual.
  `WINDOWS` pasa a recibir el periodo (N días o un mes) y da, por negocio y en su zona, `cur_from`, `cur_to`,
  `prev_from` y `prev_to`:
  - **N días:** como hoy. `cur_to = today` y `prev_to = cur_from`.
  - **Un mes cerrado:**
    - `cur_from` es el día 1 del mes y `cur_to` el día 1 del siguiente;
    - el anterior es el mes anterior completo.
  - **El mes en curso:**
    - `cur_to = today`, porque hoy no cuenta;
    - el anterior va del día 1 del mes anterior a `least(día 1 del mes, prev_from + (today − cur_from))`, o sea, los
      mismos días o el mes completo si es más corto (RF-003).

  Las consultas cambian `w.today` por `w.cur_to` donde es el fin del periodo, y `< w.cur_from` por `< w.prev_to`
  donde es el fin del anterior. Siguen con `today`:
  - el antes y el después de los recordatorios, que mira «hasta hoy»;
  - el uso del plan (el mes en curso);
  - el último acceso.

  Así las cifras de un mes salen contadas exactamente igual que las de 30 y 90 días (RF-004).
- **«Nuevo» se mide desde el inicio del periodo:** el negocio se creó después de `cur_from` (en su zona), o no tuvo
  citas en el periodo anterior. Hoy se mide como «hace menos de N días», que es lo mismo para 30 y 90 días con
  unas horas de diferencia. En un mes pasado, «hace N días» no sirve. **Un negocio creado después del mes** no sale
  en la foto de ese mes: todavía no existía.
- **La foto de un mes es una `AnalyticsSnapshot` como las de hoy,** con un campo más: `month`, con el mes, si estaba
  en curso, el periodo con que se compara y lo que salió incompleto. Las pestañas la leen con el mismo código.
  - La salud, las ventas, el último acceso y el uso del plan se siguen calculando.
  - Con un mes, el front no los muestra (RF-005).
- **Para sumar la plataforma hacen falta las cuentas de cada negocio,** no sólo sus tasas. Hoy la foto guarda
  `noShowRate`, pero no cuántas atendidas y cuántas no asistió. Cada negocio suma `counts` (las cifras que ya
  cuentan las consultas), y `buildPlatform` suma con ellas:
  - las tasas de la plataforma, con todas las citas juntas (RF-014);
  - cómo terminaron las citas;
  - los ingresos en dólares;
  - los negocios con citas y los nuevos.

  Así, al quitar un negocio suspendido al leer la foto, todo se vuelve a sumar bien (RF-012).
- **La demanda de cada tipo se guarda entera.** La consulta ya la cuenta por día y por hora; hoy la foto sólo guarda
  los 3 primeros (`topDays`, `topHours`, que se quedan). `demand` suma las listas completas para las barras.
- **«Mes a mes» no trae las fotos enteras.** Una consulta saca de las fotos de los últimos 12 meses sólo lo que usan
  las gráficas, con Postgres (`jsonb_array_elements`):
  - las cuentas y los ingresos de cada negocio activo;
  - sus citas, para la línea de su hoja.

  El servidor suma la plataforma de cada mes. Los suspendidos quedan fuera en la misma consulta (`join businesses …
  status = 'active'`).
- **«No bajar» al volver a preparar un mes (RF-009)** se resuelve al guardar la foto. Si ya había una de ese mes, se
  quedan las cifras más altas de lo que se borra con el tiempo:
  - la campana (`features.bell`);
  - la importación (`features.clientImport`);
  - las cancelaciones con tiempo (`value.timelyCancellations`).

  La adopción de la plataforma se vuelve a sumar. Las marcas de «incompleto» quedan en `false` si alguna preparación
  las tuvo completas.
- **Qué sale incompleto (RF-008)** se decide al preparar el mes:
  - **la campana** si el mes empezó hace más de 30 días (`NOTICE_DAYS`);
  - **las cancelaciones con tiempo y la importación** si empezó hace más de 5 meses (`purge_audit_logs`, migración
    026).

  Los meses que el cron va preparando mientras están en curso quedan completos; sólo los que se rellenan hacia atrás
  pueden salir incompletos.
- **Las fotos de hoy se rehacen solas al publicar.** Las fotos de 30 y 90 días llevan `version: 2`. Si la de hoy es
  de antes (sin `counts` ni `demand`), la próxima pasada del cron la vuelve a preparar, y las gráficas de las pestañas
  salen a los 10 minutos de publicar, no al día siguiente.
- **Sin librerías nuevas.** Las gráficas usan Recharts, que ya usan el Inicio, Reportes y la historia clínica, y sus
  piezas: `ChartLegend`, `ChartTable` («Ver como tabla») y `TooltipBox`. Los colores salen de `useAdminChartColors`
  (los del panel, más el gris del periodo anterior).

## Diseño

### Backend

1. **La migración `db/migrations/062_analitica_por_mes.sql`:**

   ```sql
   create table analytics_month_snapshots (
     month       date primary key check (month = date_trunc('month', month)::date),
     computed_at timestamptz not null default now(),
     data        jsonb not null   -- AnalyticsSnapshot con `month`
   );
   alter table analytics_month_snapshots enable row level security;
   ```

   Una fila por mes, que se reemplaza al volver a preparar el mes y no se borra nunca (RF-010). La tabla de 30 y 90
   días no cambia.

2. **Los tipos** (en `agenda-front/src/types/index.ts`, copiados con `npm run sync:shared`):
   - **`AnalyticsMonth`:** «AAAA-MM».
   - **`AnalyticsPeriod`:** `{ days: AnalyticsPeriodDays } | { month: AnalyticsMonth }`.
   - **`AnalyticsSnapshot`:**
     - `periodDays` pasa a `number` (los días del periodo; en un mes, sus días);
     - suma `version?: number`;
     - suma `month?: { month; partial; previousFrom; previousTo; incomplete: { bell; activity } }`.
   - **`BusinessAnalytics`** suma `counts?: { completed; noShow; cancelled; total; online; reached;
     confirmedReached; createdInPeriod }`.
   - **`CategoryAnalytics`** suma `demand?: { days: …[]; hours: …[] }`.
   - **`PlatformTotals`** suma:
     - `booked`, las citas sin canceladas;
     - `outcomes`, con `completed`, `noShow`, `cancelled` y `unclosed`;
     - `rates`;
     - `revenue`, con `estimated`, `collected` y `otherCurrency` (los negocios que no son en dólares);
     - `businessesWithAppointments` y `newBusinesses`.

     Todos son opcionales: las fotos de antes no los tienen.
   - **`AnalyticsMonths`** (la respuesta de los meses):
     - `available`, los meses preparados, del más reciente al más viejo;
     - `series`, hasta 12 `AnalyticsMonthPoint`, del más viejo al más reciente.

     Cada punto lleva el mes, `status` (`"ready"` o `"pending"`), `partial`, `computedAt`, los totales del mes y
     las citas de cada negocio.

3. **`src/services/analytics-service.ts`:**
   - **`WINDOWS(period)`:** los parámetros pasan a `[now, days | null, month | null]`; los extras de dos consultas
     (los tipos de email y los 60 días del antes y el después) pasan a `$4`. Las reglas de las fechas están en
     «Decisiones».
   - **`baseRows`:**
     - suma `createdInPeriod`;
     - con un mes, deja fuera los negocios creados después de `cur_to`.
   - **`buildSnapshot(period, now)`:**
     - llena `counts` con lo que ya cuenta `appointmentRows`;
     - llena `demand` con las filas de `demandRows`;
     - llena `month` en un mes;
     - pone `version: 2`.
   - **`buildPlatform`** suma los campos nuevos con `counts`. Sin `counts` (una foto vieja), no los pone.
   - **`saveMonthSnapshot(snapshot)`:** inserta o reemplaza la fila del mes. Si ya había una, primero la mezcla con
     `keepPurged(old, next)`, la regla de «no bajar».
   - **`monthSnapshot(month)`:** la foto de un mes, con los suspendidos quitados. Es la misma función que hoy usa
     `getSnapshot` (`activeOnly`), que ahora vuelve a sumar también los campos nuevos.
   - **`monthsSeries(now)`:** `available` (una consulta a la tabla) y la serie de los últimos 12 meses, en la hora de
     Ecuador.
     - **Empieza en el más viejo de los meses preparados,** si es más reciente que 12 meses atrás.
     - **Un mes sin foto en medio** sale `"pending"` (RF-015).
     - **El día 1,** el mes nuevo sale en cero, con `partial`, como pide la spec.
   - **`refreshAnalytics({ now, force })`:** después de las 06:00, además de las fotos de 30 y 90 días, llama a
     `refreshMonths`:
     - **cada mañana,** el mes en curso (desde el día 2) y el anterior, si su foto no es de hoy;
     - **los meses sin foto,** desde el primero con citas de un negocio activo hasta hace dos meses, del más viejo al
       más reciente, hasta 24 por pasada;
     - **`force`** (`npm run analytics:refresh`, sólo en local) los prepara todos.

     Lo que hizo va en `AnalyticsRefresh.months` (preparados y pendientes), para el registro del cron (sólo cifras).
     Si falla, el cron sigue, como hoy.
   - **`getSnapshot(ctx, query)`:**
     - acepta `?days=30|90` o `?month=AAAA-MM` (zod: uno de los dos; el mes con formato válido y no futuro);
     - con un mes sin preparar, responde `{ snapshot: null }`.
   - **`getMonths(ctx)`:** `authorizeSuperAdmin` y `monthsSeries`.

4. **`src/routes/platform-routes.ts`:** `GET /api/admin/analytics/months`, al lado de `/analytics`. Sólo el super
   admin, como hoy.

5. **Los scripts:**
   - **`scripts/cron.ts`:** la línea de la analítica en el registro suma «meses: N preparados» y, si quedan,
     «N pendientes».
   - **`scripts/analytics-refresh.ts`:** prepara también los meses. Sigue negándose con la base de producción.

6. **Las pruebas:**
   - **`tests/analytics-months.test.ts`** (suite nueva), con negocios y citas contados a mano y un `NOW` fijo:
     - **un mes cerrado:**
       - las cifras de noviembre, con citas el 31 de octubre y el 1 de diciembre que no cuentan;
       - la comparación con octubre completo;
       - «nuevo» para un negocio creado en noviembre;
       - fuera de la foto, uno creado en diciembre;
     - **el mes en curso:** el 7 de diciembre se compara con el 1 al 6 de noviembre. El 31 de diciembre, con
       noviembre completo, y marzo con febrero;
     - **otra zona horaria:** un negocio en otra zona cuenta su mes en su hora;
     - **un suspendido** no sale en la foto del mes, en `available` ni en la serie, y la plataforma se suma sin él;
     - **el cron:**
       - prepara el mes en curso y el anterior una vez por día, y nada el día 1 para el mes nuevo;
       - rellena los meses sin foto desde el primero con citas;
       - otra pasada no duplica nada;
     - **«No bajar»:** se borran las lecturas de la campana, se vuelve a preparar el mes y la cifra se queda;
     - **las marcas de «incompleto»** en un mes de hace más de 5 meses;
     - **la ruta:**
       - `?month=` y `/months` sólo para el super admin (403 para los demás);
       - un mes mal escrito, 400;
       - **la privacidad:** la respuesta entera no tiene datos de pacientes, como la prueba de la 016.
   - **`tests/analytics.test.ts`:** 30 y 90 días siguen igual. Suma `counts`, `demand`, los totales nuevos de la
     plataforma (tasas, cómo terminaron, ingresos) y `version: 2`, con las cifras ya contadas a mano en la suite.

### Front

7. **Los datos:**
   - **`repository.ts` y `api-repository.ts`:**
     - `getAnalytics(period)` hace `?days=` o `?month=`;
     - `getAnalyticsMonths()` es nuevo.
   - **`query-keys.ts`:** `analytics(period)` y `analyticsMonths()`.
   - **`use-admin.ts`:**
     - `useAdminAnalytics(period, options)`;
     - `useAdminAnalyticsMonths()`, con el mismo `staleTime` de 10 minutos y sin volver a pedir al volver a la
       pestaña.

8. **`src/features/admin/analytics/analytics-period.ts`** (nuevo, sin React; lo comprueba el `check:` nuevo):
   - `periodFromParams` y `periodParams` (`?dias=` o `?mes=`; una dirección con las dos se queda con el mes);
   - `monthLabel` («Noviembre 2026») y `shortMonth` («nov»);
   - `periodLabel(snapshot)`:
     - «Noviembre 2026, frente a octubre»;
     - «Del 1 al 6 de diciembre, frente al 1 al 6 de noviembre»;
     - en días, el texto de hoy;
   - `salesPeriod` («en noviembre de 2026», «en los últimos 30 días»);
   - `pieSlices(items, 5)`: los 5 mayores y «Otros»;
   - `demandOf(categories, id | null)`: la demanda de un tipo o de todos.

9. **La página** (`admin-analytics-page.tsx`):
   - **El periodo:** `AnalyticsPeriod`, en la dirección: `?dias=30|90` o `?mes=AAAA-MM`. Al cambiar, se borra el
     otro parámetro. Sin nada, 30 días (RF-006).
   - **Arriba:**
     - las pestañas «30 días» y «90 días», como hoy, y al lado un `Select` «Mes» con `available`;
     - con un mes elegido, ninguna de las dos pestañas queda marcada;
     - en el celular, el selector baja a su propia línea.
   - **Un `?mes=` que no está en `available`** (todavía sin preparar, o mal escrito) vuelve a 30 días sin llenar el
     historial.
   - **La descripción:** `periodLabel` y cuándo se prepararon las cifras (RF-007).
   - **Las pestañas:** se suma **«Mes a mes»** («Meses» en el celular), segunda, después de «Comparar». Al entrar
     sigue abriéndose «Comparar».
   - **Con un mes,** la página pide también la foto de 30 días para «Salud y ventas» (RF-005), sólo con un mes
     elegido.
   - **Si falla `/months`** (por ejemplo, con el backend de antes), no hay selector ni «Mes a mes»; lo demás sigue.

10. **Las gráficas** (nuevas, en `src/features/admin/analytics/charts/`). Antes de escribirlas se lee la skill
    `dataviz`. Reglas comunes:
    - **Altura fija y su esqueleto del mismo alto,** para que nada salte (RF-025);
    - **sin animación,** como las del Inicio (`isAnimationActive={false}`): con «menos movimiento» tampoco se mueve
      nada;
    - **`role="img"`** con una frase que resume la gráfica, `TooltipBox` con las cifras exactas y «Ver como tabla»
      (RF-023);
    - **números con `tabular-nums`,** fechas y montos con los formatos del panel.
    - **`analytics-chart-colors.ts`:**
      - `steps(n)`, n tonos entre `series` y `soft` del panel (una sola gama);
      - «Otros» y el periodo anterior en el gris `previous`;
      - los tres de la salud (sano, en riesgo, crítico), fijos en claro y en oscuro, con contraste de 3:1 o más sobre
        la tarjeta. Los comprueba `check:contrast`.
    - **`donut-chart.tsx`:** el pastel común.
      - Es una dona con el total en el centro.
      - Al lado, en el computador, y debajo, en el celular, la leyenda con cada parte, su cifra y su %.
      - Entre las partes, una línea del color de la tarjeta.
      - Sin datos, «Sin citas en este periodo».
    - **`months-tab.tsx`** («Mes a mes», RF-013 a RF-016), en cuatro tarjetas:
      1. **Citas por mes:** barras apiladas, las reservas online en el color del panel y las del panel en su tono
         claro.
      2. **Las tasas:** cuatro gráficas pequeñas de una línea cada una (inasistencias, cancelaciones,
         confirmaciones, reservas online), con la cifra del último mes y el cambio. Cuatro líneas en una sola gama
         no se distinguen; cuatro pequeñas sí.
      3. **Ingresos:** barras de los estimados y de lo cobrado. Si algún negocio no es en dólares, «N negocios en
         otra moneda no se suman».
      4. **Negocios y pacientes:** barras de los negocios con citas y los nuevos, y aparte las de los pacientes
         nuevos, porque van en otra escala.

      En las cuatro tarjetas:
      - **el mes en curso** va más claro, con «hasta hoy» en el eje;
      - **un mes `"pending"`** no tiene barra y su ayuda dice «Sin preparar»;
      - **el mes elegido** va marcado con una franja (`ReferenceArea`) y el nombre en negrita;
      - **tocar un mes listo** lo elige en el selector y en la dirección; la pestaña no cambia.
    - **`top-businesses-chart.tsx`** («Comparar», RF-017):
      - barras horizontales de los 10 con más citas de las filas filtradas, el periodo anterior en gris al lado;
      - el nombre se corta con «…» y la ayuda lo dice entero;
      - tocar una barra abre la hoja.
    - **`category-share-chart.tsx`** y **`demand-chart.tsx`** («Por tipo», RF-018):
      - la dona de las citas por tipo;
      - las barras por día (de lunes a domingo) y por hora, con un `Select` «Todos los tipos» o uno.
    - **`health-groups-chart.tsx`** («Salud y ventas», RF-019): la dona de sanos, en riesgo y críticos, con sus
      colores.
    - **`adoption-chart.tsx`** y dos donas («Uso y valor», RF-020):
      - las barras horizontales del % de negocios que usa cada función, de la más usada a la menos;
      - cómo terminaron las citas;
      - online frente al panel.
    - **`business-months-chart.tsx`** (la hoja, RF-021): la línea de sus citas de `useAdminAnalyticsMonths`, con el
      mes en curso marcado «hasta hoy». Está en 30 días, en 90 días y en un mes.

11. **Las pestañas con un mes:**
    - **`compare-metrics.tsx`:** las cinco cifras de hoy llevan `nowOnly`: último acceso, uso del plan, agendas,
      equipo y salud.
    - **`compare-tab.tsx`:**
      - con `snapshot.month`, las quita de la tabla y del CSV;
      - si la tabla estaba ordenada por una de ellas, pasa a «Citas»;
      - el CSV se llama `analitica-2026-11.csv`.
    - **`compare-summary.tsx`:** sin la tarjeta de la salud.
    - **`business-analytics-sheet.tsx`:** el periodo en el subtítulo («Noviembre 2026»), sin la salud ni las cifras
      de hoy, y con la línea de sus meses.
    - **`usage-tab.tsx`:**
      - las frases con `salesPeriod`;
      - con `month.incomplete`, la nota «Incompleta: se guarda 30 días» o «Incompleta: se guarda 5 meses» al lado de
        la campana, la importación y las cancelaciones con tiempo (RF-008).
    - **`health-tab.tsx`:** con un mes, recibe la foto de 30 días y arriba avisa: «La salud y las oportunidades de
      venta son de hoy, no de un mes: se muestran las de los últimos 30 días».
    - **`types-tab.tsx`:** sólo suma sus gráficas. Sus textos ya dicen «en el periodo».

12. **`scripts/check-analytics-months.ts`** (`npm run check:analytics-months`) comprueba las funciones de
    `analytics-period.ts`:
    - la dirección con días, con un mes, con los dos y mal escrita;
    - los nombres y las comparaciones: mes cerrado, en curso, el día 31 y febrero;
    - «Otros» con 3, 5 y 8 tipos;
    - la demanda de todos y de uno.

### Para las dos partes

13. **La constitución 1.55.0, en los dos repos.** A la regla de la analítica se suma:
    - el mes como periodo, frente al anterior o a sus mismos días;
    - las fotos de los meses, que no se borran y que el cron prepara cada mañana (el mes en curso y el anterior, y
      los que falten);
    - los suspendidos fuera también de los meses pasados;
    - las gráficas en una sola gama, con su versión en tabla.

**No se hace:**
- elegir fechas sueltas, semanas o años;
- descargar en Excel o PDF;
- la analítica por mes para los negocios;
- cambiar el Inicio o «Frente a su tipo»;
- la beta.

## Comprobación contra la constitución

| Principio | ¿Cumple? | Cómo |
|---|---|---|
| I. Todo en español | Sí | Textos, `aria-label`, la tabla de cada gráfica, código, pruebas y spec en español |
| II. Privacidad | Sí | Sólo cifras por negocio, por tipo y de la plataforma; ninguna consulta lee nombres ni contactos de pacientes; la prueba de privacidad cubre la foto de un mes y «Mes a mes»; el registro del cron sólo lleva cifras |
| III. Decisiones de producto | Sí | Sólo el super admin; sólo negocios activos, también en los meses (regla del 2026-11-10); 30 días al entrar; la salud sigue siendo de hoy |
| IV. Se comprueba en local | Sí | `dev:local` con la demo y `analytics:refresh` en local; nada en Vercel ni contra producción |
| V. Código compartido | Sí | Los tipos se cambian en el front y se copian con `sync:shared` |
| VI. Sencillo y barato | Sí | Una tabla nueva y sin librerías; las cifras se preparan una vez al día en el cron de GitHub; la página lee una fila o lo justo de 12; las fotos de los meses son una por mes |
| VII. Diseño | Sí | Geist Mono; los colores del panel y grises; los de la salud porque ya significan algo; claro y oscuro; 390 px sin desplazamiento de lado; foco visible |
| Velocidad (2026-11-15) | Sí | Gráficas de altura fija con su esqueleto; al cambiar de periodo se ve el anterior mientras llega (`keepPreviousData`), como hoy |

## Pruebas

- **Backend:**
  - el typecheck y todas las suites (`npm test`), con la suite nueva `analytics-months` y `analytics` ampliada;
  - la migración 062 con `npm run db:migrate` contra la base de `dev:local`.
- **Front:**
  - build, lint y todos los `check:*`;
  - el nuevo `check:analytics-months`;
  - `check:contrast`, con los colores fijos de las gráficas.
- **Recorrido en el navegador** (Playwright con `dev:local`; antes, `analytics:refresh` en local para preparar las
  fotos y los meses de la demo). Chromium a 1440 px en claro y WebKit a 390 px en oscuro (CE-004):
  - 30 días, un mes cerrado y el mes en curso, con las cinco pestañas y sus gráficas;
  - tocar un mes en «Mes a mes» y ver que el selector y las demás pestañas lo siguen;
  - la hoja de un negocio con su línea;
  - recargar con `?mes=` en la dirección, y un `?mes=` que no existe;
  - «Ver como tabla» y el recorrido con el teclado;
  - nada se sale, sin desplazamiento de lado ni errores en la consola.

  **Si la demo local no tiene 12 meses de citas,** el recorrido de «Mes a mes» además simula en el navegador una
  respuesta de `/months` con 12 meses, sin tocar la base, para ver la gráfica llena.
- **CE-002:** el recorrido compara las cifras de un mes en «Mes a mes» con las de «Comparar» con ese mes elegido.
- **CE-003 y CE-005:** con el build (`vite preview`) y la API 300 ms más lenta, como en la 056:
  - el tiempo hasta ver las cifras al cambiar de periodo;
  - los saltos de pantalla al entrar y al cambiar de periodo y de pestaña.
- **Las capturas** quedan en el scratchpad y no se suben al repo.

## Riesgos

- **El día de publicar, la primera pasada de la mañana prepara todos los meses pasados.** Tarda más que una pasada
  normal: cada mes es como una foto de 30 días, y la pasada tiene 10 minutos. Por eso son 24 meses por pasada como
  mucho; si hubiera más, siguen al día siguiente. Si se publica después de las 06:00, la próxima pasada lo hace igual
  porque ve que faltan los meses.
- **Suspender un negocio baja las cifras de los meses pasados.** Es la regla de los suspendidos que ya está en la
  spec; se verá en «Mes a mes».
- **Cinco pestañas en el celular:** con los nombres cortos («Comparar», «Meses», «Por tipo», «Salud», «Uso») caben a
  390 px. Si no, la fila ya se desplaza de lado dentro de su caja, como hoy. Va en las capturas.
- **Una foto de hoy de antes de publicar** no tiene `counts` ni `demand`. Las gráficas que los usan dicen «Salen con
  la próxima foto» durante los 10 minutos que tarda la próxima pasada en rehacerla.
- **Las cifras que se borran con el tiempo:** la regla de «no bajar» cubre la campana, la importación y las
  cancelaciones con tiempo. Los avisos en el celular son de hoy en cualquier periodo, como ya pasa en 30 y 90 días.
