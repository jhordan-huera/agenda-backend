# Reporte final: La analítica del super admin por mes, con gráficas

**Spec**: [spec.md](./spec.md) · **Plan**: [plan.md](./plan.md) · **Tareas**: [tasks.md](./tasks.md)

**Estado**: Publicada (2026-12-07, PR back #90 y front #75) · **Fecha**: 2026-12-07

**Repos**: los dos · **Migración**: Sí: `062_analitica_por_mes.sql`

## Resumen

**Un mes, además de 30 y 90 días.** En /admin → «Analítica», el selector «Mes» lista los meses desde el primero con
citas. Al elegir uno, las pestañas muestran ese mes frente al anterior. El mes en curso dice «hasta hoy» y se compara
con los mismos días del mes anterior.

**«Mes a mes».** Una pestaña nueva con los últimos 12 meses de la plataforma:
- las citas;
- las tasas;
- los ingresos;
- los negocios y los pacientes nuevos.

Tocar un mes lo abre en las demás pestañas.

**Gráficas en todas las pestañas.** Las pestañas de hoy suman sus gráficas, y la hoja de cada negocio muestra sus
citas de los últimos 12 meses. Todas usan el color del panel y grises, y cada una tiene «Ver como tabla».

## Qué se entrega

| Historia | Prioridad | Estado | Notas |
|---|---|---|---|
| H1 – Ver un mes y compararlo con el anterior | P1 | Hecha | |
| H2 – La pestaña «Mes a mes» | P1 | Hecha | |
| H3 – Gráficas en las pestañas de hoy | P2 | Hecha | |

## Comprobación

**Cómo se recorrió.** Todo se comprobó en local:
- la API con `dev:local` y la base de demo;
- las fotos con `analytics:refresh`;
- el build del front con `vite preview`.

El recorrido usa Chromium a 1440 px en claro y WebKit a 390 px en oscuro. La demo tiene 4 meses con citas, así que
los 12 meses se simularon en el navegador para ver la pestaña llena.

| Requisito o criterio | Resultado | Cómo se comprobó |
|---|---|---|
| RF-001 – el selector «Mes» | Cumple | Recorrido: lista los meses preparados, con «Diciembre 2026, hasta hoy» primero |
| RF-002 – un mes cerrado | Cumple | `analytics-months.test.ts`: noviembre frente a octubre completo, con los bordes del 31 de octubre y del 1 de diciembre, y otra zona horaria (Auckland) |
| RF-003 – el mes en curso | Cumple | La prueba compara diciembre con los mismos días de noviembre. El recorrido muestra «Del 1 al 6 de diciembre, frente al 1 al 6 de noviembre» |
| RF-004 – las mismas reglas que 30 y 90 días | Cumple | Las cinco consultas son las mismas, con el periodo como parámetro. `analytics.test.ts` (30 días sigue igual) y las cifras contadas a mano en `analytics-months.test.ts` |
| RF-005 – lo que cambia con un mes | Cumple | Recorrido: 30 y 90 días quedan sin marcar. El resumen no trae la tarjeta de la salud, el ranking no trae las cifras de hoy y el CSV se llama `analitica-2026-11.csv` |
| RF-006 – el periodo y la pestaña en la dirección | Cumple | Recorrido: `?mes=` sin `?dias=`; al recargar se mantiene; un `?mes=` que no existe vuelve a 30 días |
| RF-007 – el periodo y cuándo se prepararon | Cumple | Recorrido: «Noviembre 2026, frente a octubre» y «Datos de hoy a las …» |
| RF-008 – las cifras incompletas | Cumple | La prueba marca como incompletos la campana y las cancelaciones con tiempo. «Uso y valor» dice «(incompleta)» con su nota |
| RF-009 – se preparan fuera de la página, el mes en curso y el anterior cada mañana | Cumple | Pruebas del cron: una vez por día, nada el día 1. Al volver a preparar un mes, lo que se borra con el tiempo no baja |
| RF-010 – las fotos de los meses no se borran | Cumple | Revisión del código: la única purga borra de `analytics_snapshots` (30 y 90 días). Nada borra de `analytics_month_snapshots` |
| RF-011 – los meses pasados se preparan solos | Cumple | Prueba del cron: relleno desde el primer mes con citas, 24 por pasada y sin duplicar |
| RF-012 – los suspendidos se quitan al leer | Cumple | Prueba «Los suspendidos»: fuera de la lista y de los totales |
| RF-013 – «Mes a mes» con 12 meses | Cumple | Recorrido: las cuatro gráficas, con 4 meses reales y con 12 simulados, sin desplazar de lado |
| RF-014 – las tasas con todas las citas juntas | Cumple | Prueba «Mes a mes» con las tasas contadas a mano |
| RF-015 – «hasta hoy» y «sin preparar» | Cumple («hasta hoy»); «sin preparar» sin recorrido propio | Recorrido y capturas: el mes en curso va más claro, punteado en las tasas y con «hasta hoy» bajo su nombre. «Sin preparar» lo dicen la ayuda y «Ver como tabla», y está en el código. En la demo no había ningún mes sin preparar, así que el recorrido no lo comprobó |
| RF-016 – tocar un mes lo elige | Cumple | Recorrido: tocar la columna o el nombre del mes, también con el dedo en WebKit. El mes queda en negrita y con su franja |
| RF-017 – los 10 con más citas | Cumple | Recorrido: la gráfica sale y tocar una barra abre la hoja |
| RF-018 – por tipo y la demanda | Cumple | Recorrido: la dona y la demanda, también la de un solo tipo |
| RF-019 – la dona de la salud | Cumple | Recorrido; con un mes, el aviso de que la salud es de 30 días |
| RF-020 – «Uso y valor» | Cumple | Recorrido: las dos donas y las barras de adopción, que ya existían |
| RF-021 – la línea de cada negocio | Cumple | Capturas de la hoja |
| RF-022 – una sola gama | Cumple | `check:contrast`: los tonos de las donas son distintos y tienen 2:1 o más, y los de la salud 3:1, en todas las paletas y en los dos modos. Además se revisaron las capturas |
| RF-023 – versión en texto | Cumple | Cada gráfica tiene `role="img"` con su descripción y «Ver como tabla» |
| RF-024 – claro, oscuro, Geist Mono, AA, teclado | Cumple | Capturas en los dos modos. El selector se recorrió con el teclado |
| RF-025 – nada empuja lo de abajo | Cumple | Medición: CLS 0,001 al entrar y como mucho 0,016 tras un clic (véase CE-005) |
| RF-026 – sin datos de pacientes | Cumple | Prueba «Privacidad»: ninguna foto de mes contiene el nombre, el email, el teléfono ni el documento de un paciente |
| RF-027 – constitución | Cumple | 1.55.0 en los dos repos, igual en ambos |
| CE-001 – pruebas del backend | Cumple | `analytics-months.test.ts` (fechas de cada periodo, meses, cron, rutas y privacidad) y `analytics.test.ts` |
| CE-002 – las mismas cifras en «Mes a mes» y en las pestañas | Cumple | Recorrido: noviembre da 6 citas en la tabla de «Mes a mes», en /months, en la foto y en la tarjeta de «Comparar» |
| CE-003 – menos de 2 s al cambiar de periodo | Cumple (medido) | Con la API 300 ms más lenta: 355 ms al entrar, 389 ms con 90 días, 481 ms con un mes y 53 ms al volver a 30 días |
| CE-004 – recorrido con capturas | Cumple | 73 de 73 comprobaciones, en Chromium y en WebKit, sin errores en la consola |
| CE-005 – saltos de pantalla | Cumple (medido) | CLS 0,001 o menos al entrar y en cada pestaña; tras un clic, 0,016 como mucho (el límite es 0,1) |
| CE-006 – todas las comprobaciones | Cumple | Véanse las pruebas automáticas, abajo |
| CE-007 – el dueño aprueba | Cumple | Pidió publicarla el 2026-12-07 («publica ya lo de la analitica del mes»). Las capturas quedaron fuera del repo |

**Pruebas automáticas**:
- **Back:** `npm run typecheck` sin errores; `npm test`, 82 de 82 suites.
- **Front:**
  - `npm run build` y `npm run lint` sin errores;
  - los 16 `check:*` pasan, entre ellos `check:analytics-months` (nuevo) y `check:contrast` (con los tonos de las
    gráficas).

## Cambios respecto al plan

- **No se creó `adoption-chart.tsx`.** Las barras de adopción que ya tenía «Uso y valor» cumplen el RF-020.
- **Los tonos.** Los tonos de las donas y de las barras de dos series salen de `lightnessSteps`: el color del panel
  en pasos de claridad. El plan usaba la serie y su versión suave, pero en las capturas los dos tonos se parecían.
- **Tocar un mes o una barra.** El plan no tenía dos archivos que se crearon: `chart-pick.tsx` y `use-chart-pick.ts`.
  El clic de recharts elige el dato sobre el que pasó el ratón, y en el celular un toque no pasa por encima antes. Por
  eso la gráfica convierte el punto tocado en su mes o en su negocio.
- **Arreglos que salieron en los recorridos:**
  - en el celular, el eje salta meses si no caben, y siempre deja el primero y el mes en curso;
  - los montos del eje («$4,5 mil») ya no se parten en dos líneas;
  - las frases para ventas dicen «1 paciente nuevo» y «1 cita», en singular.

## Pendientes y riesgos

- **El día de publicar, los meses pasados tardan una pasada.** El cron los prepara después de las 06:00 de Ecuador,
  24 por pasada. Hasta entonces, el selector «Mes» solo lista los meses ya preparados. Para no esperar: GitHub →
  Actions → «Run workflow».
- **La foto de hoy de antes de publicar** no trae `counts` ni `demand`. Esas gráficas dicen «Estas cifras son de
  antes de las gráficas: salen en las de mañana» hasta que se rehace, a los 10 minutos de publicar.

## Commits

| Repo | Commit | Mensaje |
|---|---|---|
| agenda-backend | 44ef02f | Spec 057: migración 062, las fotos de cada mes, el cron, las rutas, las pruebas, la spec y la constitución 1.55.0 |
| agenda-front | 642c537 | Spec 057: el selector «Mes», la pestaña «Mes a mes», las gráficas de las pestañas y de la hoja, y la constitución 1.55.0 |

## Cómo publicarlo

1. **La migración, primero, en un paso aparte.** El dueño del producto la aplica con `npm run db:migrate` en
   agenda-backend.
2. **PR `dev` → `main` del backend.** Después, el del front. Sin el backend, el front nuevo no encuentra los meses:
   oculta el selector y «Mes a mes» y sigue con 30 y 90 días.
3. **Después de publicar**, abrir /admin → «Analítica»:
   - a los 10 minutos salen las gráficas de hoy;
   - después de la pasada de la mañana (o de «Run workflow»), el selector «Mes» lista los meses.

## Texto para el PR

**Spec 057 · La analítica del super admin por mes, con gráficas.** Trae dos cosas:
- el selector «Mes» al lado de 30 y 90 días;
- la pestaña «Mes a mes», con los últimos 12 meses.

Además suma gráficas en todas las pestañas y en la hoja de cada negocio. **Con migración (062), que va antes.**
Primero el backend. Reporte: specs/057-analitica-por-mes/reporte.md.
