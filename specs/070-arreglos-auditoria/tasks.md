# Tareas: arreglos rápidos de la auditoría técnica

**Spec**: [spec.md](./spec.md) · **Plan**: [plan.md](./plan.md) · **Rama**: `dev` (solo agenda-backend)

## Fase 1: Preparación

- [X] T001 Crear specs/070-arreglos-auditoria (spec, plan, tareas, lista de comprobación) y apuntar
  .specify/feature.json a esta carpeta; marcar la 069 como publicada.

## Fase 2: Historia 1 - El cron no se corta por una limpieza (P1)

- [X] T002 [US1] Ayudante `cleanup(name, run, fallback)` y `cleanupFailures` en src/jobs/scheduled-tasks.ts; las 11
  limpiezas pasan por él; `ScheduledTasksReport.cleanupFailures?`.
- [X] T003 [US1] «limpiezas que fallaron» en la línea de resumen de scripts/cron.ts.
- [X] T004 [US1] Prueba en tests/cron.test.mjs: un comprobante de hace 4 meses cuyo archivo no se puede borrar (es una
  carpeta) → la pasada termina, guarda `cleanupFailures` y el comprobante sigue; sin la falla, la siguiente lo borra.

## Fase 3: Historia 2 - Errores que no tumban la API (P2)

- [X] T005 [P] [US2] src/core/process-guards.ts con `catchUnhandledRejections(report)`.
- [X] T006 [US2] `send()` común y `reportUnhandledRejection` en src/core/error-reports.ts; llamada en src/app.ts.
- [X] T007 [US2] `res.headersSent` → `next(error)` en `errorHandler` (src/core/http/errors.ts).
- [X] T008 [US2] Prueba en tests/error-reports.test.ts: un proceso aparte sobrevive a un rechazo y avisa.

## Fase 4: Historia 3 - Topes de la API que no se saltan (P2)

- [X] T009 [US3] src/app.ts: las rutas del equipo con cookie leen el cuerpo después de `loadSession` (2 MB con sesión,
  100 kB sin ella).
- [X] T010 [US3] Prueba en tests/security.test.ts: cookie inventada con 200 kB → «demasiado grandes»; sesión real → no.
- [X] T011 [P] [US3] src/modules/telegram/routes.ts: comparación por SHA-256 y tope de 20 fallos por IP en 15 min;
  aviso de clave corta en src/core/config.ts.
- [X] T012 [US3] Prueba en tests/telegram.test.ts: 20 → 401, la 21 → 429, la clave buena entra.
- [X] T013 [P] [US3] `/api/health` con la comprobación compartida y 5 s de caché del resultado correcto (src/app.ts).
- [X] T014 [US3] Prueba de la caché en tests/hardening.test.ts con `sharedHealthCheck` (src/core/http/health-check.ts)
  y un reloj falso.

## Fase 5: Historia 4 - Orden y pruebas fiables (P3)

- [X] T015 [P] [US4] `DATABASE_POOL_MAX` por defecto 2 en Lambda (src/core/config.ts) y README.
- [X] T016 [P] [US4] src/core/login-alerts.ts con `LOGIN_ALERT_ATTEMPTS`; usarlo en src/services/admin-service.ts y
  src/jobs/scheduled-tasks.ts.
- [X] T017 [P] [US4] Reescribir tests/concurrency.test.ts con IPs por el proxy firmado: un 200, el resto 409, sin
  solapes.

## Fase 6: Cierre

- [X] T018 `npm run typecheck`, `npm run check:modules` (informe igual que antes) y `npm test` entero.
- [X] T019 Segunda pasada de los cinco agentes de la auditoría (solo lectura, en worktrees) sobre `dev` con los
  arreglos; anotar lo nuevo.
- [X] T020 reporte.md y commit en `dev` (sin push).

## Dependencias

- T002 → T003 → T004. T005 → T006 → T008. T009 → T010. T011 → T012. T013 → T014.
- Las historias son independientes entre sí. T016 toca scheduled-tasks.ts igual que T002: hacerlas en orden.
- T018 → T019 → T020.
