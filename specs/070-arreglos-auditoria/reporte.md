# Reporte: arreglos rápidos de la auditoría técnica

**Spec**: [spec.md](./spec.md) · **Plan**: [plan.md](./plan.md) · **Tareas**: [tasks.md](./tasks.md)

**Estado**: Publicada (2026-12-22, PR backend #109) · **Fecha**: 2026-12-22

## Resumen

Son los ocho arreglos del punto 1 del plan de la auditoría técnica del 2026-12-22. Todo está en el backend, sin
migración y sin cambios en el front. Una segunda pasada de los cinco agentes revisó el resultado y encontró cuatro
detalles en estos arreglos, que se corrigieron en el segundo commit.

## Qué se entrega

| Hallazgo | Arreglo | Archivos |
|---|---|---|
| ARQ-1 | Si falla una limpieza, el cron sigue. El informe, el aviso de ntfy y «Salud» la nombran | `src/jobs/scheduled-tasks.ts`, `scripts/cron.ts`, `src/services/admin-service.ts` |
| ARQ-7 | Un rechazo sin manejar se registra y se avisa sin tumbar la API. Con la respuesta ya enviada, se registra y Express cierra la conexión | `src/core/process-guards.ts`, `src/core/error-reports.ts`, `src/core/http/errors.ts`, `src/app.ts` |
| SEG-3 | Hasta 2 MB solo con una sesión válida; una cookie inventada se queda en 100 kB | `src/app.ts` |
| SEG-5 | Telegram: la clave se compara con `sameSecret`, hay un tope de 20 claves equivocadas por IP en 15 minutos y un aviso si la clave es corta | `src/modules/telegram/routes.ts`, `src/core/config.ts` |
| SEG-6 | `/api/health` comparte la consulta y guarda 5 s un resultado correcto | `src/core/http/health-check.ts`, `src/app.ts` |
| ARQ-10 | `DATABASE_POOL_MAX` vale 2 por defecto en Lambda | `src/core/config.ts`, `README.md` |
| CAL-3 | Un único `LOGIN_ALERT_ATTEMPTS` | `src/core/login-alerts.ts` |
| TEST-9 | `concurrency.test.ts` prueba la carrera de verdad | `tests/concurrency.test.ts` |

## Comprobación

| Requisito | Cómo se comprobó |
|---|---|
| RF-001, RF-002, CE-001 | `cron.test.mjs` usa un comprobante de hace 4 meses cuyo archivo no se puede borrar. La pasada termina y guarda su registro, con `cleanupFailures: ["comprobantes viejos"]`. La analítica y la foto de la base no fallan, y llega el aviso por ntfy. El comprobante sigue en la base, y la pasada siguiente lo borra cuando ya no hay falla. |
| RF-003 | `error-reports.test.ts` lanza un proceso aparte. Tras el rechazo sigue vivo, lo registra y Sentry recibe «sin petición». |
| RF-004 | `error-reports.test.ts` con una respuesta ya enviada: no escribe otra y pasa el error. |
| RF-005, CE-002 | `security.test.ts`: con una cookie inventada y 200 kB responde «demasiado grandes»; con una sesión real, la ruta valida el contenido. La importación de 3 MB sigue en `client-import`. |
| RF-006, CE-003 | `telegram.test.ts`: 20 claves equivocadas reciben 401 y la 21 recibe 429. La clave buena sigue entrando y otra IP no queda frenada. |
| RF-007 | `hardening.test.ts`: una clave corta avisa sin mostrarla y el bot sigue; con 32 caracteres o más, no avisa. |
| RF-008, CE-004 | `hardening.test.ts`: `sharedHealthCheck` con reloj falso. 20 llamadas hacen una consulta, el resultado dura 5 s y un fallo no se guarda. |
| RF-009 | `hardening.test.ts`: en Lambda vale 2, con la variable puesta manda la variable, y en local vale 10. |
| RF-010 | Chequeo de tipos y `admin-overview`. |
| RF-011 | `concurrency.test.ts`: un 200, siete 409, sin solapes y exactamente una cita. |
| CE-005 | Primer commit: la suite completa dio 89 de 90. `push-notices` falló en «Confirmo que voy», que es su inestabilidad conocida (TEST-4), y pasó al repetirla sola. Segundo commit: las 9 suites afectadas pasaron (525 comprobaciones). `typecheck` OK. `check:modules` dio lo mismo que antes («tamaño 7 · pendiente 2»). |
| CE-006 | Segunda pasada de los cinco agentes: confirmaron todos los arreglos y no hallaron nada crítico. Los nuevos, más abajo. |

## Cambios respecto al plan

- **La prueba del cron** no usa un Supabase falso. El archivo del comprobante es una carpeta, así que `rm` falla igual que fallaría el almacenamiento caído, y la prueba es más simple.
- **La caché de `/api/health`** vive en `src/core/http/health-check.ts` para poder probarla con reloj falso.
- **Tras la segunda pasada de los agentes** se corrigió lo siguiente:
  - Las limpiezas que fallan se avisan por ntfy y suman en los fallos del cron de «Salud». Sin esto, un fallo que se repitiera pasaba inadvertido; antes el cron fallaba y avisaba.
  - Si falla la purga de comprobantes, el informe dice 0 y no `null`, porque `null` quiere decir «sin almacenamiento».
  - Telegram usa `sameSecret` (`src/core/http/secrets.ts`) en lugar de una copia.
  - Con la respuesta ya enviada, el error se registra y se avisa.
  - Las pruebas se reforzaron, y se agregaron las de pool, clave corta y respuesta enviada.

## Hallazgos nuevos de la segunda pasada (no se corrigen aquí)

| Id | Criticidad | Qué es |
|---|---|---|
| BD2-1 | Alta | La API no tiene tiempo máximo hacia la base: sin `connectionTimeoutMillis` en el pool ni `statement_timeout` en el rol. Con 2 conexiones en Lambda, una consulta lenta deja la petición colgada hasta que Lambda la corta, en vez de dar un 503. |
| BD2-2 | Alta | `completeUpload` (comprobante de pago, ruta pública con token) consulta el almacenamiento (hasta 2×15 s) dentro de la transacción, con la cita bloqueada. |
| ARQ2-2 | Media | Algunas consultas globales previas al envío siguen cortando la pasada si fallan: los `delete` de la lista de espera y la selección de negocios de los cobros. |
| BD2-3 | Media | `transaction()` devuelve al pool una conexión aunque haya fallado el `rollback`. |
| BD2-4 | Media | Crear un beneficio de fidelización desbloquea paciente por paciente, sin tope, dentro de una sola transacción. |
| BD2-5 | Media | `lower(email)` impide usar el índice de pacientes en el cron y en la reserva pública. |
| BD2-7 | Media | `alertOnce` usa una segunda conexión dentro de la transacción de la reserva cuando se llega al tope de emails. |
| CAL2-1 a CAL2-3 | Media | La forma `(error as { code })?.code` está copiada unas 15 veces. `runScheduledTasks` tiene 188 líneas. El SQL de intentos fallidos está repetido. |
| TEST2-3 | Media | Un comprobante imposible de borrar frena el lote de 500 (en el almacenamiento local). |
| SEG2-3, SEG2-4, SEG2-6 | Baja | Cambiar el email no avisa al anterior. Activar la 2FA no pide la contraseña. La lista de espera pública manda emails a cualquiera. |
| SEG2-1, SEG2-2 | Baja | WhatsApp: su webhook no tiene el arreglo de Telegram, y las respuestas a «BAJA» no tienen tope. Solo se informa, porque WhatsApp no se toca. |
| BD2-6, BD2-8, ARQ2-4 a ARQ2-7, CAL2-4 a CAL2-6, TEST2-4, TEST2-5 | Baja | Orden y detalles menores. |

## Pendientes y riesgos

- **`TRUST_PROXY` en Lambda:** confirmar que vale `1`, como pide el README. El tope de Telegram cuenta por IP, y con otro valor todos los anónimos compartirían una sola IP. La clave buena nunca cuenta, así que Telegram no se frena.
- **`TELEGRAM_WEBHOOK_SECRET`:** si en los registros de Lambda aparece el aviso de clave corta, cambiarla por una de 32 caracteres o más.

## Commits

- `e71ad44` Spec 070: arreglos rápidos de la auditoría técnica.
- El segundo commit, con los ajustes de la segunda pasada y este reporte.

## Cómo publicarlo

Solo el backend, sin migración: PR de `dev` → `main`. El despliegue a Lambda comprueba `/api/health`.

## Texto para el PR

Spec 070: arreglos rápidos de la auditoría técnica (solo backend, sin migración). El cron sigue aunque falle una
limpieza, y la avisa. Las promesas rechazadas sin manejar ya no tumban la API. Hasta 2 MB solo con una sesión válida.
Se agrega un tope de claves equivocadas en la entrada de Telegram, y `/api/health` sin una consulta por llamada. El
pool es de 2 conexiones en Lambda, hay un único umbral de alertas de acceso y la prueba de reservas simultáneas
prueba la carrera de verdad. Reporte: `specs/070-arreglos-auditoria/reporte.md`.
