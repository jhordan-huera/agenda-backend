# Reporte final: Rediseño de la analítica del super admin («Tablero compacto»)

**Spec**: [spec.md](./spec.md) · **Plan**: [plan.md](./plan.md) · **Tareas**: [tasks.md](./tasks.md)

**Estado**: Publicada (2026-12-17, PR front #95 y back #100) · **Fecha**: 2026-12-17

**Repos**: los dos (el código, sólo agenda-front; en agenda-backend, la spec y la constitución) · **Migración**: No

## Resumen

**Sin huecos.** /admin → «Analítica» ahora es un tablero compacto: cada fila de tarjetas tiene la misma altura y nada
se corta por el borde. «Por tipo de negocio» pasa de unos 2.025 px a 984 px de alto con los mismos datos.

**Las cifras clave, siempre arriba.** Una franja con las citas, los ingresos, las reservas online, las citas sin
cerrar y la salud se ve en las cinco pestañas. Tocar «Sin cerrar» o «Salud» lleva a «Comparar» ordenada por esa
cifra.

**Más fácil de leer.**
- «Comparar» es una sola tabla que se ordena tocando los títulos.
- Los tipos de negocio van en una tabla de filas que se abren.
- Las donas pasan a barras.
- «Salud y ventas» deja a cada negocio con los botones para llamar, escribir por WhatsApp o enviar un email a su
  propietario.

**Con movimiento suave.** Las cifras de la franja cuentan hasta su valor y las barras crecen al abrir cada pestaña, en
menos de un segundo. Nada se mueve si el aparato pide «reducir movimiento».

## Qué se entrega

| Historia | Prioridad | Estado | Notas |
|---|---|---|---|
| H1 – El estado de la plataforma de un vistazo | P1 | Hecha | Encabezado con el distintivo junto al título |
| H2 – Comparar los negocios en una sola tabla | P1 | Hecha | |
| H3 – Salud y ventas sin huecos y con a quién llamar | P2 | Hecha | Distribución cambiada al implementar (abajo) |
| H4 – Cada tipo de negocio en una tabla | P2 | Hecha | |
| H5 – «Mes a mes» y «Uso y valor» ordenados | P3 | Hecha | |
| H6 – Movimiento que ayuda a leer | P3 | Hecha | |

## Comprobación

**Cómo se recorrió.** Todo en local:
- la base de prueba con `scripts/analytics-refresh.ts` corrido sin el `.env`;
- la API local;
- el build de antes y el de ahora, servidos con la API 600 ms más lenta.

El recorrido con Playwright pasó en Chromium a 1440 px en claro y en WebKit a 390 px en oscuro: 39 de 39. Después se
probaron aparte la ayuda del distintivo, el tabulador, el atajo «Salud» y el CSV. Las capturas quedaron en el
scratchpad, fuera del repo.

| Requisito o criterio | Resultado | Cómo se comprobó |
|---|---|---|
| RF-001 – Encabezado en una franja y la explicación en una ayuda | Cumple | Capturas; la ayuda se abre al tocar el distintivo, se cierra con Escape y el foco vuelve a él |
| RF-002 – Franja de cifras en las 5 pestañas | Cumple | En cada pestaña, la franja con 254 citas, $7,561, 26 % (65 de 254), 8 sin cerrar y 5 de 5 sanos |
| RF-003 – «Sin cerrar» y «Salud» llevan a «Comparar» ordenada | Cumple | «Sin cerrar»: `?cifra=sin-cerrar`, de mayor a menor; «Salud»: `?cifra=salud`, de menor a mayor |
| RF-004 – Con un mes, sin «Salud» en la franja | Cumple | Tocar «Noviembre 2026» en «Mes por mes»: la franja muestra 4 cifras |
| RF-005 – La dirección sigue igual | Cumple | `?pestana=`, `?mes=` y `?cifra=` en las pruebas; `check:analytics-months` pasa |
| RF-006 – Una sola tabla en «Comparar», sin la gráfica repetida | Cumple | Captura; las cifras de los 5 negocios están en la tabla |
| RF-007 – Una cifra que no es columna sale como columna | Cumple | «Ticket promedio» en «Ordenar por» suma su columna y `?cifra=ticket` |
| RF-008 – Los títulos ordenan y el segundo toque invierte | Cumple | «Sin cerrar» pasa de descending a ascending; «Ingresos est.» pone primero a la clínica de $3,570 |
| RF-009 – Fila de totales con filtros | Cumple | Buscar «clin»: «Total de 1 negocio», 91 citas |
| RF-010 – Buscar, filtrar, CSV y la hoja como antes | Cumple | Sin resultados: «Quitar filtros»; el CSV baja con todas las columnas; la hoja se abre y el foco vuelve a la fila |
| RF-011 – «Cómo están los negocios» junta salud y motivos | Cumple | Captura: 5 de 5, la barra, tres grupos y «Lo que más les resta» con 2 motivos |
| RF-012 – «Ninguno en riesgo» dentro; «En riesgo» a lo ancho si hay | Cumple | Datos reales: «Ninguno en riesgo»; con un negocio en riesgo simulado en el navegador, sale la tarjeta con sus motivos |
| RF-013 – Salud a lo ancho y la lista en dos columnas, con contacto | Cumple | Captura a 1440 px sin huecos; botones Llamar, WhatsApp y Email en cada negocio |
| RF-014 – «Citas por tipo» en barras | Cumple | Captura: 96 (38 %), 91 (36 %), 32 (13 %), 29 (11 %) y 6 (2 %) |
| RF-015 – «Citas por tipo» y «Demanda» con la misma altura | Cumple | CE-001: diferencia 0 px |
| RF-016 – Tipos en tabla de filas que se abren; «Pocos datos» una vez | Cumple | Abrir «Odontología» muestra su valor típico, su demanda (miércoles, 25) y su negocio |
| RF-017 – «Mes a mes» ordenado y «Mes por mes» | Cumple | Captura; tocar una fila elige el mes (`?mes=2026-11`) |
| RF-018 – Una tasa sin datos lo dice | Cumple | «Confirmadas por el paciente»: «Sin datos: nadie usa todavía…» |
| RF-019 – Adopción junto a «Las citas del periodo», sin donas | Cumple | Captura; las dos con la misma altura (CE-001) |
| RF-020 – «Para ventas» sin frases en 0 | Cumple | No sale «0 recordatorios»; `check:analytics-view` también cubre «todas en 0» |
| RF-021 – Ninguna tabla cortada | Cumple | CE-003 en las 5 pestañas, a 1440 px y a 390 px |
| RF-022 – Misma altura en cada fila | Cumple | CE-001 |
| RF-023 – Un título y una línea por tarjeta | Cumple | Capturas; las explicaciones largas en la ayuda o al pie |
| RF-024 – Cifras a la vista y sin «Ver como tabla» en la analítica | Cumple | `check:analytics-view` (ninguna pestaña la importa); cada gráfica tiene su frase para el lector de pantalla |
| RF-025 – Animaciones cortas, no al filtrar, ninguna con «reducir movimiento» | Cumple | CE-007; las barras sólo animan con `data-entering` (900 ms al abrir una pestaña) |
| RF-026 – Colores del tema, claro y oscuro | Cumple | Capturas en claro y oscuro; `check:contrast` pasa; los colores salen de `useAnalyticsChartColors` y del tema |
| RF-027 – Geist Mono e íconos de la app | Cumple | `check:icons` pasa; capturas |
| RF-028 – Las mismas cifras de hoy | Cumple | CE-006 |
| RF-029 – Sin datos de pacientes | Cumple | Sólo cifras por negocio y el contacto del propietario, como antes; no cambió la API |
| CE-001 – Tarjetas de una fila con el mismo alto (±24 px) | Cumple (medido: 0 px) | Medida en el DOM de las 5 pestañas |
| CE-002 – «Por tipo» mide la mitad o menos | Cumple (medido: 984 px frente a 2.025) | Alto de la página a 1440 px, antes y ahora |
| CE-003 – Nada se corta a 1440 y 390 px | Cumple (medido: 0 px de más) | Ancho de la página en las 5 pestañas, Chromium y WebKit |
| CE-004 – La franja se ve sin bajar a 1440 × 900 | Cumple (medido: termina a 246 px) | En las 5 pestañas |
| CE-005 – Ninguna cifra se pierde | Cumple | Lista de cifras de la foto de prueba buscada en cada pestaña: todas están |
| CE-006 – Las mismas cifras | Cumple | Las mismas cifras de la foto, en el build de antes y en el de ahora |
| CE-007 – Nada con «reducir movimiento»; menos de 1 s sin él | Cumple (medido: 0 animaciones; la más larga, 840 ms) | `document.getAnimations()` al abrir cada pestaña |
| CE-008 – Contraste AA en claro y oscuro | Cumple | `check:contrast`; colores del tema y del panel; captura en oscuro |
| CE-009 – No más lenta | Cumple (medido: 1.322 ms antes y ahora, mediana de 4) | Hasta ver la pestaña con la API 600 ms más lenta; ninguna dependencia nueva |

**Pruebas automáticas**:
- **agenda-front:** `tsc`, `npm run lint` y `npm run build` sin errores; los 21 `check:*` pasan, entre ellos el nuevo
  `check:analytics-view`; `npm audit` sin vulnerabilidades.
- **agenda-backend:** `npm run typecheck` sin errores; `npm test` 88 de 88 suites.

## Cambios respecto al plan

- **«Salud y ventas»: la salud a lo ancho y la lista debajo, en dos columnas.** El plan las ponía lado a lado. Así, la
  lista de 4 negocios con sus contactos medía unos 630 px y la tarjeta de la salud quedaba con un hueco de 200 px. Se
  cambió el RF-013 y el punto 15 del plan. Los botones de contacto se ponen al lado o debajo según el ancho de su
  lugar.
- **El encabezado no usa `PageHeader`.** El distintivo «Datos de hoy» va junto al título, para que el periodo quepa en
  una línea y «30 días», «90 días» y el mes no se partan en dos filas.
- **`analytics-motion.ts` (nuevo).** Tiene las medidas del movimiento, el aviso de «reducir movimiento» y el contexto
  de la pestaña que se abre. `check:analytics-view` compara esas medidas con las del CSS, que quedó en `src/index.css`.
- **Las cajas de las tablas llevan `relative`.** En el celular, los textos para el lector de pantalla de los títulos
  que ordenan quedaban fuera de la caja que se desplaza y ensanchaban la página a 1.006 px.
- **«Demanda»:** las barras que no son la de más demanda llevan el color del panel más suave. Con un tono de la gama,
  en el modo oscuro la barra principal se veía más apagada que las demás.
- **El cambio de las citas** (en la franja y en «Comparar») va en el color del panel si sube y en el del texto si baja,
  con su flecha o su signo. Antes iba en verde o en rojo, colores que esta página deja para la salud.
- **«Por tipo» más compacta** que en el lienzo (filas más bajas y textos de una línea) para llegar a la mitad de alto
  del CE-002.
- **`PeriodSnapshot` se exporta** desde `analytics-period.ts`, para las frases para ventas de `analytics-view.ts`.
- **La hoja del negocio no cambia**, como decía el plan: conserva «Ver como tabla» y `check:analytics-view` la deja
  fuera de su regla.

## Pendientes y riesgos

- **Datos de prueba pequeños.** La base local tiene 5 negocios, 5 tipos y 2 meses. El caso con 50 negocios y uno en
  riesgo se simuló en el navegador, sin tocar la base: la tabla baja dentro de su caja con los títulos fijos y «En
  riesgo» sale a lo ancho.
- **Producción tiene 3 meses.** «Mes a mes» con 12 meses se ve en la tabla «Mes por mes», que crece una fila por mes.
- **La constitución 1.60.0** cambia una regla de las gráficas sólo para esta página; las demás siguen sin animación y
  con «Ver como tabla».

## Commits

| Repo | Commit | Mensaje |
|---|---|---|
| agenda-front | cca43c0 | Spec 066: la analítica del super admin como «Tablero compacto». (fusión 505ceca, PR #95) |
| agenda-backend | 9488cd0 | Spec 066: rediseño de la analítica del super admin («Tablero compacto») y constitución 1.60.0. (fusión 0e2a52f, PR #100) |

## Cómo publicarlo

1. **Sin migración ni cambios en la API:** no hay pasos previos del dueño del producto.
2. PR `dev` → `main` en agenda-front (el código) y en agenda-backend (sólo documentos). Da igual el orden.
3. Después de publicar, sólo mirando: que el despliegue de Vercel diga «Ready» y que /admin/analytics abra con la franja
   arriba. Si el navegador muestra la versión anterior, recargar o cerrar y abrir la pestaña.

## Texto para el PR

Spec 066: la analítica del super admin como «Tablero compacto». Hay una franja de cifras clave en las cinco pestañas,
«Comparar» es una sola tabla que se ordena por columna y los tipos de negocio van en una tabla de filas que se abren.
«Salud y ventas» y «Uso y valor» quedan sin huecos y sin donas, con animaciones cortas que se apagan con «reducir
movimiento». Sin migración ni cambios en la API. Reporte:
https://github.com/jhordan-huera/agenda-backend/blob/main/specs/066-rediseno-analitica/reporte.md
