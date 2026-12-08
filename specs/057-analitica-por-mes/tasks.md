# Tareas: La analítica del super admin por mes, con gráficas

**Spec**: [spec.md](./spec.md) · **Plan**: [plan.md](./plan.md)

Rutas: `front/` = agenda-front; `back/` = agenda-backend. Con migración 062. La beta no cambia.

## Fase 1: La base en el backend

- [X] T001 back/db/migrations/062_analitica_por_mes.sql: la tabla `analytics_month_snapshots` (`month date primary key check (month = date_trunc('month', month)::date)`, `computed_at`, `data jsonb`), con RLS y sus comentarios en español; sin borrado
- [X] T002 front/src/types/index.ts:
  - `AnalyticsMonth`, `AnalyticsPeriod`, `AnalyticsMonths` y `AnalyticsMonthPoint`;
  - en `AnalyticsSnapshot`: `periodDays: number`, `version?` y `month?`;
  - en `BusinessAnalytics`: `counts?`;
  - en `CategoryAnalytics`: `demand?`;
  - en `PlatformTotals`: los opcionales nuevos.

  Se copian con `npm run sync:shared` en back/ (back/src/shared/types/index.ts no se edita a mano).
- [X] T003 back/src/services/analytics-service.ts: `WINDOWS` recibe el periodo (`[now, days | null, month | null]`) y da `cur_from`, `cur_to`, `prev_from` y `prev_to` por negocio, con las reglas del plan (mes cerrado, mes en curso, N días). Las cinco consultas usan `cur_to` y `prev_to`, y los parámetros extra pasan a `$4`. Siguen con `today` el antes y el después, el uso del plan y el último acceso.
- [X] T004 back/src/services/analytics-service.ts:
  - `baseRows` con `createdInPeriod` y, en un mes, sin los negocios creados después de `cur_to`;
  - `buildSnapshot(period, now)` con `counts`, `demand`, `month` (las marcas de «incompleto» por `NOTICE_DAYS` y los 5 meses de la auditoría) y `version: 2`;
  - «nuevo» desde el inicio del periodo;
  - `buildPlatform` con `booked`, `outcomes`, `rates`, `revenue` (en dólares, con `otherCurrency`), `businessesWithAppointments` y `newBusinesses`.
- [X] T005 back/src/services/analytics-service.ts:
  - `activeOnly` (lo que hoy hace `getSnapshot` con los suspendidos), que también usa la foto de un mes;
  - `saveMonthSnapshot`, con `keepPurged` (la campana, la importación y las cancelaciones con tiempo no bajan; «incompleto» queda en false si alguna vez estuvo completo);
  - `monthSnapshot(month)`;
  - `monthsSeries(now)`, con `available` y los 12 meses: lo justo de cada foto con `jsonb_array_elements`, sólo los negocios activos, `"pending"` y el día 1.
- [X] T006 back/src/services/analytics-service.ts:
  - `refreshAnalytics` vuelve a preparar las fotos de hoy de `version` menor que 2;
  - suma `refreshMonths`: el mes en curso (desde el día 2) y el anterior una vez por día; los que falten desde el primer mes con citas de un negocio activo, del más viejo al más reciente, 24 por pasada; con `force`, todos;
  - `AnalyticsRefresh.months` (preparados y pendientes).
- [X] T007 back/src/services/analytics-service.ts y back/src/routes/platform-routes.ts:
  - `getSnapshot` acepta `?days=30|90` o `?month=AAAA-MM` (zod, no futuro), y un mes sin preparar da `{ snapshot: null }`;
  - `getMonths` y `GET /api/admin/analytics/months`, sólo para el super admin.
- [X] T008 [P] back/scripts/cron.ts y back/scripts/analytics-refresh.ts: el registro suma los meses (sólo cifras) y el script local también prepara los meses.
- [X] T009 back/tests/analytics-months.test.ts (suite nueva), con citas contadas a mano y un `NOW` fijo:
  - el mes cerrado frente al anterior completo, con los bordes del 31 de octubre y del 1 de diciembre, «nuevo» y un negocio creado después;
  - el mes en curso frente a los mismos días; el día 31; marzo frente a febrero;
  - otra zona horaria;
  - los suspendidos;
  - el cron: una vez por día, nada el día 1, el relleno y otra pasada sin duplicar;
  - «no bajar» y las marcas de «incompleto»;
  - la ruta: 403, 400 y la privacidad.
- [X] T010 back/tests/analytics.test.ts: 30 y 90 días siguen igual. Suma `counts`, `demand`, `version` y los totales nuevos de la plataforma, con las cifras de la suite.

## Fase 2: La base en el front

- [X] T011 front/src/lib/data/repository.ts, api-repository.ts, src/hooks/queries/query-keys.ts y use-admin.ts: `getAnalytics(period)`, `getAnalyticsMonths()`, sus claves, `useAdminAnalytics(period, options)` y `useAdminAnalyticsMonths()`.
- [X] T012 [P] front/src/features/admin/analytics/analytics-period.ts (nuevo, sin React): `periodFromParams`, `periodParams`, `monthLabel`, `shortMonth`, `periodLabel`, `salesPeriod`, `pieSlices` y `demandOf`. Con front/scripts/check-analytics-months.ts y `check:analytics-months` en package.json.
- [X] T013 [P] front/src/features/admin/analytics/charts/analytics-chart-colors.ts y donut-chart.tsx:
  - los tonos de una sola gama, «Otros» en gris y los colores fijos de la salud en claro y en oscuro;
  - la dona común: total al centro, leyenda con cifra y %, «Sin citas en este periodo», sin animación, `role="img"`, `TooltipBox` y «Ver como tabla».

  Antes se lee la skill `dataviz`.

## Fase 3: Historia 1, ver un mes y compararlo (P1)

- [X] T014 [US1] front/src/pages/admin/admin-analytics-page.tsx:
  - el periodo en la dirección (`?dias=` o `?mes=`);
  - el `Select` «Mes» con `available`, al lado de 30 y 90 días;
  - un `?mes=` que no existe vuelve a 30 días;
  - la descripción con `periodLabel` y la hora de la foto;
  - con un mes, la foto de 30 días para «Salud y ventas»;
  - si falla `/months`, sin selector.
- [X] T015 [US1] front/src/features/admin/analytics/compare-metrics.tsx, compare-tab.tsx y compare-summary.tsx:
  - `nowOnly` en el último acceso, el uso del plan, las agendas, el equipo y la salud;
  - con un mes, fuera de la tabla, del CSV y del resumen;
  - si la tabla estaba ordenada por una de ellas, pasa a «Citas»;
  - el CSV `analitica-AAAA-MM.csv`.
- [X] T016 [US1] front/src/features/admin/analytics/business-analytics-sheet.tsx: el periodo en el subtítulo y, con un mes, sin la salud ni las cifras de hoy.
- [X] T017 [US1] front/src/features/admin/analytics/usage-tab.tsx y health-tab.tsx:
  - las frases con `salesPeriod`;
  - las notas de «incompleto» al lado de la campana, la importación y las cancelaciones con tiempo;
  - con un mes, el aviso de «Salud y ventas».

## Fase 4: Historia 2, la pestaña «Mes a mes» (P1)

- [X] T018 [US2] front/src/features/admin/analytics/charts/months-tab.tsx (nuevo), con cuatro tarjetas:
  - las citas apiladas (online y del panel);
  - las cuatro tasas en gráficas pequeñas;
  - los ingresos, con la nota de otra moneda;
  - los negocios y los pacientes.

  En todas:
  - el mes en curso más claro y con «hasta hoy»;
  - «Sin preparar»;
  - el mes elegido con su franja;
  - tocar un mes listo lo elige.
- [X] T019 [US2] front/src/pages/admin/admin-analytics-page.tsx: la pestaña «Mes a mes» («Meses» en el celular), segunda, con su esqueleto del mismo alto.

## Fase 5: Historia 3, gráficas en las pestañas de hoy (P2)

- [X] T020 [P] [US3] front/src/features/admin/analytics/charts/top-businesses-chart.tsx y compare-tab.tsx: los 10 con más citas de las filas filtradas, el anterior en gris, el nombre cortado con «…» y tocar abre la hoja.
- [X] T021 [P] [US3] front/src/features/admin/analytics/charts/category-share-chart.tsx, demand-chart.tsx y types-tab.tsx: la dona por tipo y las barras por día y por hora, con «Todos los tipos» o uno.
- [X] T022 [P] [US3] front/src/features/admin/analytics/charts/health-groups-chart.tsx y health-tab.tsx: la dona de sanos, en riesgo y críticos.
- [X] T023 [P] [US3] front/src/features/admin/analytics/charts/adoption-chart.tsx y usage-tab.tsx: las barras de adopción, la dona de cómo terminaron las citas y la de online frente al panel.
- [X] T024 [US3] front/src/features/admin/analytics/charts/business-months-chart.tsx y business-analytics-sheet.tsx: la línea de sus citas de los 12 meses, con «hasta hoy».

## Fase 6: Comprobación

- [X] T025 La constitución 1.55.0 en los dos repos (.specify/memory/constitution.md):
  - la analítica por mes, con sus fotos que no se borran y el cron que las prepara;
  - los suspendidos fuera también de los meses pasados;
  - las gráficas en una sola gama, con su tabla.
- [X] T026 Back: la migración 062 en la base de `dev:local`, el typecheck y todas las suites (`npm test`).
- [X] T027 Front: build, lint y todos los `check:*` (con `check:analytics-months` y `check:contrast`).
- [X] T028 Recorrido en Chromium a 1440 px en claro y en WebKit a 390 px en oscuro, con `dev:local` y `analytics:refresh` en local. Cubre 30 días, un mes cerrado, el mes en curso, las cinco pestañas, tocar un mes, la hoja, recargar con `?mes=`, un `?mes=` que no existe, «Ver como tabla» y el teclado. Además, que las cifras de un mes son iguales en «Mes a mes» y en «Comparar». Las capturas van en el scratchpad, no en el repo.
- [X] T029 Con el build (`vite preview`) y la API 300 ms más lenta: el tiempo hasta las cifras al cambiar de periodo y los saltos de pantalla al entrar y al cambiar de periodo y de pestaña.

## Dependencias

- T001 y T002 van primero. T003 a T007 van en orden, sobre el mismo archivo. T008 depende de T006. T009 y T010 dependen de T007.
- T011 depende de T002. T012 y T013 son independientes.
- La fase 3 depende de T007, T011 y T012. La fase 4 depende de T013 y T014. La fase 5 depende de T013; T024 depende de T018 (usa los meses).
- La fase 6 va al final.

## Estrategia

Lo mínimo que ya se puede mostrar es la historia 1: elegir noviembre y ver las cuatro pestañas con sus cifras. La 2
suma «Mes a mes», y la 3, las gráficas de las pestañas. Las capturas van al dueño antes del PR.
