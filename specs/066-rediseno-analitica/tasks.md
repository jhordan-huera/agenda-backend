# Tareas: Rediseño de la analítica del super admin («Tablero compacto»)

**Spec**: [spec.md](./spec.md) · **Plan**: [plan.md](./plan.md)

Rutas: `front/` = agenda-front; `back/` = agenda-backend. Sin migración ni cambios en la API. La beta no cambia.
Las pruebas son la comprobación nueva `check:analytics-view` (la pide el plan) y el recorrido en local.

## Fase 1: La base (bloquea las historias)

- [X] T001 [P] back/.specify/memory/constitution.md y front/.specify/memory/constitution.md: versión 1.60.0 con la enmienda del principio VII para la analítica del super admin (animaciones de menos de 1 s al abrir una pestaña y el conteo de la franja, nada al filtrar u ordenar ni con «reducir movimiento»; «Ver como tabla» sólo si las cifras no se ven de otra forma en la misma pestaña), la fecha 2026-12-17 y la línea del historial. Los dos archivos quedan iguales.
- [X] T002 [P] front/src/features/admin/analytics/analytics-view.ts (nuevo, sin React): `platformKpis(snapshot)`, `compareTotals(rows, all)`, `reasonTally(businesses, 3)`, `salesLines(platform, period)` y `typeRows(snapshot)` según data-model.md. Mueve aquí `summarize` de compare-summary.tsx y las frases de `SalesLines` de usage-tab.tsx (sin las que dan 0).
- [X] T003 front/scripts/check-analytics-view.ts y `check:analytics-view` en front/package.json (después de `check:analytics-months`): las cinco funciones con una foto de prueba (citas y cambio, «nuevo», varias monedas, online, sin cerrar, salud con y sin mes, totales filtrados, motivos contados, frases sin ceros y todas en cero, tipos con y sin pocos datos) y reglas fijas (ninguna pestaña importa `ChartTable` ni `DonutChart`; las animaciones de la analítica duran menos de 1 s y tienen su bloque de «reducir movimiento»). Se escribe junto con T002 y debe fallar sin él.
- [X] T004 [P] front/src/features/admin/analytics/use-count-up.ts (nuevo): cuenta hasta el valor en 700 ms con `requestAnimationFrame` y salida suave, desde 0 la primera vez y desde el valor mostrado al cambiar; con `prefers-reduced-motion: reduce` devuelve el valor al momento; cancela el cuadro pendiente al desmontar.
- [X] T005 [P] front/src/index.css: keyframes `analytics-grow-x`, `analytics-grow-y` y `analytics-enter`; las clases `analytics-grow-x`, `analytics-grow-y` y `analytics-panel` que sólo animan dentro de `[data-entering]` (600 ms las barras, 240 ms el fundido, retraso por `--delay`); y su bloque `@media (prefers-reduced-motion: reduce)` sin animación.

## Fase 2: Historia 1, el estado de la plataforma de un vistazo (P1)

**Prueba independiente:** las 5 cifras arriba en las 5 pestañas, iguales a las de la foto.

- [X] T006 [US1] front/src/features/admin/analytics/analytics-kpis.tsx (nuevo): la franja con `platformKpis` y `useCountUp`. Una `Card` con 5 celdas (4 con un mes, sin «Salud»), `grid-cols-2` y `lg:grid-cols-5` (`lg:grid-cols-4` con un mes), líneas finas entre celdas, cifras con `tabular-nums`. «Sin cerrar» y «Salud» son botones con `aria-label` que llaman `onPick(metric, direction)`. «Varias monedas» como hoy. Su esqueleto del mismo alto.
- [X] T007 [US1] front/src/pages/admin/admin-analytics-page.tsx: el encabezado en una franja (título, `periodLabel`, distintivo «Datos de hoy, HH:MM» con `Popover` para la explicación, y a la derecha «30 días», «90 días» y el mes); la franja entre el encabezado y las pestañas; «Sin cerrar» y «Salud» pasan a «Comparar» con el orden pedido (estado `pendingSort` que lee `CompareTab`); `data-entering` en el panel que se abre durante 900 ms. Sin cambios en `?pestana=`, `?dias=`, `?mes=`.

## Fase 3: Historia 2, comparar en una sola tabla (P1)

**Prueba independiente:** los 5 negocios en una tabla con las mismas cifras que hoy; ordenar, filtrar, totales, CSV y la hoja.

- [X] T008 [US2] front/src/features/admin/analytics/compare-metrics.tsx: marca las columnas fijas (citas, ingresos estimados, reservas online, inasistencias, sin cerrar y salud, ésta sólo sin mes) y da el título corto de cada cifra para la tabla. Mismas cifras de «Ordenar por» que hoy y mismo `?cifra=`.
- [X] T009 [US2] front/src/features/admin/analytics/compare-table.tsx (nuevo): la tabla con puesto, negocio (nombre, «Pocos datos», tipo y plan), citas (barra del periodo y barra fina del anterior, cifra y cambio), las demás columnas fijas y, si la cifra elegida no es fija, su columna con barra junto al nombre. Títulos que ordenan (`aria-sort`, segundo toque invierte), título fijo al bajar, columna del negocio fija al desplazarse de lado, fila de totales (`compareTotals`) con filtros, nota de «Pocos datos» al pie, «ningún negocio coincide» con «Quitar filtros», fila que abre la hoja y devuelve el foco. Barras con `analytics-grow-x` y `--delay` por fila.
- [X] T010 [US2] front/src/features/admin/analytics/compare-tab.tsx: la barra de herramientas en una fila (buscar, tipo, plan con cifras, «Ordenar por» con el botón del sentido, «Exportar CSV»); usa `CompareTable`; recibe el orden pedido por la franja; quita `CompareSummary` y `TopBusinessesChart`. Con un mes, como hoy, sin las cifras de hoy.
- [X] T011 [US2] Borrar front/src/features/admin/analytics/compare-ranking.tsx, compare-summary.tsx y charts/top-businesses-chart.tsx, y lo que sólo ellos usaban.

## Fase 4: Historia 3, salud y ventas (P2)

**Prueba independiente:** con todos sanos, «Ninguno en riesgo» dentro; con uno en riesgo (dato simulado), «En riesgo» a lo ancho con contacto.

- [X] T012 [US3] front/src/features/admin/analytics/health-tab.tsx: rejilla `xl:grid-cols-[2fr_3fr]` con `items-stretch`: «Cómo están los negocios» (cuántos sanos de cuántos, barra partida con `HEALTH_COLORS`, una línea por grupo con sus puntos y cuántos, «Lo que más les resta» con `reasonTally`, «Ninguno en riesgo» si no hay) y «Listos para subir de plan» (plan, tipo, motivos, sugerencia `nextPlan`, citas y crecimiento, y `OwnerContact`). Debajo, «En riesgo» a lo ancho sólo si hay alguno, críticos primero, como hoy. El aviso de «con un mes» queda arriba. Sin `StatGrid` ni dona.
- [X] T013 [US3] Borrar front/src/features/admin/analytics/charts/health-groups-chart.tsx.

## Fase 5: Historia 4, cada tipo en una tabla (P2)

**Prueba independiente:** la pestaña mide la mitad o menos que hoy y cada fila abierta trae lo de su tarjeta de hoy.

- [X] T014 [P] [US4] front/src/features/admin/analytics/charts/category-share-chart.tsx: «Citas por tipo» como barras horizontales con `pieSlices` (5 y «Otros» en gris), cifra y %, total arriba, `role="img"` con su frase, sin dona ni «Ver como tabla».
- [X] T015 [P] [US4] front/src/features/admin/analytics/types-table.tsx (nuevo): con `typeRows`, una fila por tipo (citas, activos y con 10 o más, valor típico de online, inasistencias y cancelaciones o «Pocos datos», 2 días y 2 horas de más demanda) y un botón con `aria-expanded` que abre debajo los valores típicos completos (las 4 tasas, ticket promedio, citas por agenda), los 3 días y 3 horas con sus citas, y sus negocios con citas, `HealthBadge` y enlace a su ficha. Columna del tipo fija al desplazarse.
- [X] T016 [US4] front/src/features/admin/analytics/types-tab.tsx y charts/demand-chart.tsx: fila de dos con la misma altura («Citas por tipo» y «Demanda»), la explicación de «Pocos datos» una vez y `TypesTable`; la demanda sin «Ver como tabla», con la cifra sobre cada barra y la animación sólo al abrir la pestaña. Sale `CategoryCard`.

## Fase 6: Historia 5, «Mes a mes» y «Uso y valor» (P3)

**Prueba independiente:** las mismas cifras que hoy, sin huecos ni tablas cortadas.

- [X] T017 [US5] front/src/features/admin/analytics/charts/months-tab.tsx: fila de dos con la misma altura (citas e ingresos por mes), las 4 tasas en `grid-cols-2 lg:grid-cols-4` con «Sin datos» y su motivo cuando una no tiene valores, y la tabla «Mes por mes» (una fila por mes; tocarla elige el mes; el elegido resaltado; «hasta hoy» en el mes en curso). Sale la gráfica de «Negocios y pacientes» y los «Ver como tabla». Animación de la librería sólo al abrir la pestaña.
- [X] T018 [P] [US5] front/src/features/admin/analytics/charts/outcome-charts.tsx: «Las citas del periodo» con dos barras partidas (cómo terminaron y quién las agendó), leyenda con cifra y %, `role="img"` con su frase, sin dona.
- [X] T019 [US5] front/src/features/admin/analytics/usage-tab.tsx: rejilla `xl:grid-cols-[3fr_2fr]` con «Adopción de cada función» en dos columnas y «Las citas del periodo»; «Para ventas» en dos columnas con `salesLines` (y su aviso si no queda ninguna); las tablas de funciones y valor con la columna del negocio fija y sin cortarse.
- [X] T020 [US5] Borrar front/src/features/admin/analytics/charts/donut-chart.tsx.

## Fase 7: Historia 6, movimiento que ayuda a leer (P3)

**Prueba independiente:** con «reducir movimiento», `document.getAnimations()` vacío; sin él, nada dura más de 1 s.

- [X] T021 [US6] front/src/features/admin/analytics (las pestañas y gráficas tocadas): las barras simples usan `analytics-grow-x` o `analytics-grow-y` con `--delay` de 40 ms por elemento (tope 400 ms); las gráficas de la librería pasan `isAnimationActive` sólo mientras su panel tiene `data-entering` y no hay «reducir movimiento», con `animationDuration` 500; nada se anima al filtrar, buscar u ordenar.

## Fase 8: Pulido y comprobación

- [X] T022 Textos: cada tarjeta con título y una línea; las explicaciones largas en una ayuda o al pie (research §9). Revisar a 390 px los textos de una línea con Geist Mono.
- [X] T023 front: `npx tsc -p tsconfig.app.json --noEmit`, `npm run lint`, `npm run build`, `npm audit` y los 21 `check:*`.
- [X] T024 Recorrido en local según quickstart.md (Chromium 1440 claro y WebKit 390 oscuro, y el build de antes con la misma base): CE-001 a CE-009, el teclado y la consola sin errores. Capturas sólo en el scratchpad.
- [X] T025 back/specs/066-rediseno-analitica/reporte.md con `/speckit-reporte` y el estado de la spec.

## Dependencias

- La fase 1 va antes que todo. T003 se escribe con T002.
- Historia 1 (fase 2) antes que la historia 2: la franja reemplaza el resumen de «Comparar» y le pasa el orden.
- Las historias 3, 4 y 5 son independientes entre sí y de la 2 (archivos distintos).
- La historia 6 (T021) toca las piezas de las historias 2 a 5: va después de ellas.
- El pulido al final.

## En paralelo

- Fase 1: T001, T002 (con T003), T004 y T005.
- Historia 4: T014 y T015.
- Historia 5: T018 mientras se hace T017.

## Estrategia

1. Fase 1 y la historia 1: la franja y el encabezado ya se ven en todas las pestañas (primera entrega posible).
2. Historia 2: «Comparar» en una tabla.
3. Historias 3, 4 y 5: cada pestaña sin huecos.
4. Historia 6 y el pulido: el movimiento y las medidas.
