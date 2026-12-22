# Plan: arreglos rápidos de la auditoría técnica

**Spec**: [spec.md](./spec.md) · **Rama**: `dev` · **Fecha**: 2026-12-22

## Resumen

Ocho arreglos pequeños del backend que salieron de la auditoría del 2026-12-22. No hay migración, ni cambios en el
front, ni en la forma de las respuestas.

| Hallazgo | Arreglo |
|---|---|
| ARQ-1 | Las limpiezas del cron se capturan una a una, y el informe dice cuáles fallaron |
| ARQ-7 | Se capturan los rechazos sin manejar; el manejador de errores no responde dos veces |
| SEG-3 | El cuerpo de 2 MB se lee solo después de comprobar la sesión |
| SEG-5 | Telegram: tope de 20 intentos fallidos por IP, comparación de la clave sin revelar su longitud y aviso de clave corta |
| SEG-6 | `/api/health` comparte y guarda 5 s la comprobación correcta de la base |
| ARQ-10 | `DATABASE_POOL_MAX` vale 2 por defecto en Lambda |
| CAL-3 | Un único `LOGIN_ALERT_ATTEMPTS` |
| TEST-9 | `concurrency.test.ts` reescrita |

## Contexto técnico

- Express 5 y Node 24, que ejecuta TypeScript sin compilar. PostgreSQL por el pooler en modo transacción: **nada de SET
  de sesión**.
- Pruebas de integración con `node scripts/test.ts [filtros]`, contra un PostgreSQL temporal y la API en un puerto al
  azar.

## Constitución

- **I (SDD):** spec, plan y tareas antes del código; reporte al final. ✓
- **II (privacidad):** los registros nuevos usan `errorForLog` o solo el código del error; ningún dato de pacientes. ✓
- **III (decisiones del dueño):** se respetan:
  - el `VACUUM FULL` de los emails (2026-11-10);
  - los campos de `/api/health` (specs 009 y 013);
  - no tocar WhatsApp (2026-12-17).
  - Sin cambios en la constitución. ✓
- **Pruebas en local:** puertos 4100 y 54390; los del dueño no se tocan. ✓
- **Migraciones:** ninguna. ✓

## Diseño

### 1. Las limpiezas del cron (ARQ-1) — `src/jobs/scheduled-tasks.ts`, `scripts/cron.ts`

- **Ayudante en `runScheduledTasks`:**
  - Se crea `cleanup(name, run, fallback)` y una lista `cleanupFailures: string[]`.
  - Si `run` lanza un error, `cleanup` registra `[cron] Falló «name»; el cron sigue (código)`, añade el nombre a la
    lista y devuelve `fallback`.
- **Pasos que pasan por `cleanup`:**
  - `deleteExpiredSessions`, `deleteExpiredPatientSessions`, `deleteStalePendingAttachments`,
    `deleteStalePendingReceipts` y `deleteStalePendingBillingReceipts`;
  - `purge_audit_logs()`, `purgeOldEmailContent`, `purgeOldReceipts` y `purgeOldBillingReceipts`;
  - `deleteUnusedImageUploads` y `deleteExpiredRateLimits`.
- **Valores de reserva:**
  - `0` en las que cuentan;
  - `null` en los comprobantes, que hoy ya admiten `null`;
  - `0` en `deleteUnusedImageUploads`, porque `null` quiere decir «sin almacenamiento».
- **Informe:**
  - `ScheduledTasksReport.cleanupFailures?: string[]`, que solo aparece si hubo algún fallo.
  - `scripts/cron.ts` añade «limpiezas que fallaron: …» a su línea de resumen.
- **Sin cambios:** los pasos esenciales (recordatorios, encolados y cola de emails) y las consultas de totales.

### 2. Rechazos sin manejar y respuestas ya enviadas (ARQ-7)

- **`src/core/process-guards.ts` (nuevo):** `catchUnhandledRejections(report)` registra un único
  `process.on("unhandledRejection")`. Ese manejador escribe `errorForLog(reason)` y llama a `report(reason)`.
- **`src/core/error-reports.ts`:**
  - La construcción del aviso se separa en `send(error, route, tags)`.
  - `reportError` la usa con las mismas etiquetas de hoy.
  - `reportUnhandledRejection(error)` es nueva y la usa con la ruta «sin petición».
- **`src/app.ts`:** llama a `catchUnhandledRejections(reportUnhandledRejection)`. Así cubre Lambda y Vercel, que cargan
  `app.ts`.
- **`errorHandler`:** si `res.headersSent`, hace `next(error)`.

### 3. El cuerpo según la sesión (SEG-3) — `src/app.ts`

- **Antes de la sesión:**
  - Hoy, con la cookie presente, se leen 2 MB. Ahora, las rutas del equipo con cookie (`/api/users`, `/api/images`,
    `/api/businesses` y `/api/admin`) **no** se leen en el middleware global.
  - Las demás rutas siguen igual: 100 kB, salvo la importación de pacientes, que lee su propio cuerpo.
- **Después de `loadSession`:** `api.use(...)` lee el cuerpo con 2 MB si `req.ctx.user` existe y con 100 kB si no. El
  analizador no hace nada si el cuerpo ya se leyó. La importación de pacientes se salta igual que hoy.

### 4. La entrada de Telegram (SEG-5) — `src/modules/telegram/routes.ts`, `src/core/config.ts`

- **`hasWebhookSecret`:** compara los SHA-256 de las dos claves con `timingSafeEqual`, así la longitud no influye.
- **`requireWebhookSecret`:** con la clave mal, pasa por `limitRequests({ name: "telegram-webhook", windowMinutes: 15,
  max: 20 })`. Si quedan intentos, responde 401 como hoy; al pasar el tope, 429. Con la clave bien, no cuenta.
- **`config.ts`:** si la clave tiene menos de 32 caracteres, `console.warn`. El bot sigue funcionando.

### 5. La ruta de salud (SEG-6) — `src/app.ts`

- `sharedHealthCheck(check, 5_000)` (nuevo, `src/core/http/health-check.ts`) guarda la promesa en curso, así las
  llamadas simultáneas comparten una sola consulta.
- Un resultado correcto se guarda 5 s. Un fallo no se guarda.
- La respuesta tiene los mismos campos.

### 6. Pool en Lambda (ARQ-10) — `src/core/config.ts`, `README.md`

- `default(process.env.AWS_LAMBDA_FUNCTION_NAME ? 2 : process.env.VERCEL ? 3 : 10)`.
- En el README, la línea de conexiones.

### 7. Umbral único (CAL-3) — `src/core/login-alerts.ts` (nuevo)

- `export const LOGIN_ALERT_ATTEMPTS = 10`.
- Lo importan `admin-service.ts` y `scheduled-tasks.ts`.

### 8. Prueba de reservas simultáneas (TEST-9) — `tests/concurrency.test.ts`

- 8 reservas a la misma hora, cada una con `viaProxy` y una IP distinta.
- Exige:
  - un 200;
  - 7 respuestas 409;
  - ninguna cita solapada en la base.

## Pruebas

| Arreglo | Prueba |
|---|---|
| ARQ-1 | `tests/cron.test.mjs`: un comprobante de hace 4 meses cuyo archivo no se puede borrar (en su lugar hay una carpeta, y `rm` falla como fallaría el almacenamiento caído). La pasada termina con código 0, guarda `cron_runs` con `cleanupFailures` y el comprobante sigue en la base. Sin la falla, la pasada siguiente lo borra. |
| ARQ-7 | `tests/error-reports.test.ts`: un proceso aparte con `catchUnhandledRejections` sigue vivo tras un rechazo y llama al aviso. |
| SEG-3 | `tests/security.test.ts`: la cookie inventada con 200 kB da «demasiado grandes»; la sesión real, no. |
| SEG-5 | `tests/telegram.test.ts`: 20 claves malas dan 401, la 21 da 429 y la buena sigue entrando. |
| SEG-6 | `tests/hardening.test.ts`: la lógica vive en `src/core/http/health-check.ts` (`sharedHealthCheck`) y se prueba con una consulta y un reloj falsos. 20 llamadas a la vez hacen una consulta; dentro de 5 s se reutiliza; pasados 5 s, o tras un fallo, se vuelve a comprobar. |
| CAL-3, ARQ-10 | Chequeo de tipos y las pruebas de salud actuales (`admin`, `cron`). |
| TEST-9 | La propia `concurrency.test.ts`. |

Al final:
- Suite completa (`npm test`, 90 suites), `npm run typecheck` y `npm run check:modules`.
- Segunda pasada de los cinco agentes de la auditoría.

## Riesgos

- **SEG-3:** una ruta del equipo que necesite más de 100 kB sin sesión. No hay ninguna: todas exigen
  `requireSignedIn`.
- **SEG-6:** durante 5 s, `/api/health` puede decir «ok» aunque la base acabe de caer. Es aceptable para una
  comprobación tras publicar.
- **ARQ-7:** mantener vivo el proceso tras un rechazo es lo que hacía Node antes de la versión 15. Los errores
  síncronos sin capturar siguen terminándolo.
