# Arquitectura del backend

El backend está repartido por áreas del negocio (spec 059). Cada área es un **módulo** con una sola puerta de
entrada; lo que no es de ningún área está en la **base común**. Así, un cambio en un área no rompe las demás sin que
se note: `npm run check:modules` revisa los límites en cada PR.

La reorganización va por fases. La fase 1 hizo la base común y los módulos de pacientes, servicios, horarios y citas.
Lo que sigue en `src/services` y `src/routes` pasa a su módulo en la fase 2 (ver la tabla).

## Las capas

| Carpeta | Qué tiene | Puede usar |
|---|---|---|
| `src/core` | La base común: configuración, base de datos (`db/`), HTTP (`http/`: errores, sesión, límites), contexto y permisos, auditoría, alcance de la agenda, topes del plan, la sesión, cifrado, archivos y avisos al dueño. | Sólo `src/core` y `src/shared`. |
| `src/modules/<módulo>` | Un área del negocio: su servicio, sus rutas (`routes.ts`) y su puerta pública (`index.ts`). | Lo suyo, `src/core`, `src/shared` y el `index.ts` de otros módulos. |
| `src/shared` | Lo que se copia del front con `npm run sync:shared` (tipos, validaciones, constantes). No se edita aquí. | Lo usa todo el mundo. |
| Puntos de entrada | `src/app.ts` (Vercel), `src/server.ts` (Lambda y `dev:local`), `src/routes.ts` (los routers), `src/jobs` (el cron), `src/db/*.ts` (`npm run db:*`) y `scripts/`. | Cualquier módulo, siempre por su `index.ts`. |
| `tests/` | Las pruebas. | Cualquier archivo, también lo interno de un módulo. |

Las migraciones siguen en `db/migrations`, fuera de `src`: no son código de un módulo.

## Los módulos

### Hechos (fase 1)

| Módulo | Área | Ofrece (`index.ts`) | Depende de |
|---|---|---|---|
| `clients` | Pacientes: la ficha, «Es el mismo paciente» e importar desde Excel o CSV (spec 012). | `clientRoutes`, `insertClient` | La base; sin módulo todavía: pagos pendientes, comprobantes, fidelización e invitaciones de calendario. |
| `services` | El catálogo de servicios. | `serviceRoutes`, `peopleFor` | La base. |
| `schedules` | El horario semanal de cada agenda y los bloqueos. | `scheduleRoutes`, `listSchedules` | La base; sin módulo todavía: las agendas (`professional-service`). |
| `appointments` | Las citas del panel, sus estados, «Por cerrar» (spec 018), varios pacientes (spec 004) y las que se repiten (spec 011). | `appointmentRoutes`, `changeAppointmentStatus`, `cancelFromPatientLink`, `PATIENT_LINK_ACTOR`, `saveExtraClients`, `WITHOUT_NOTICE` | La base y `schedules`; sin módulo todavía: agendas, emails, fidelización, avisos en el celular e invitaciones de calendario. |

Dentro de `appointments`, el servicio está repartido por tema: `appointment-service.ts` (lo que llaman las rutas),
`appointment-fields.ts` (cómo se arma y se guarda una cita), `appointment-status.ts` (los cambios de estado) y
`completion-payment.ts` (completar una cita la deja pagada, spec 065).

### Nuevos

| Módulo | Área | Ofrece (`index.ts`) | Depende de |
|---|---|---|---|
| `whatsapp` | Recordatorios por WhatsApp con Evolution API (spec 060): la cola, el envío espaciado, el consentimiento, la baja y la respuesta automática por el webhook, el interruptor del super admin y la lista de mensajes del negocio. | `whatsappRoutes`, `whatsappAdminRoutes`, `whatsappWebhookRoutes`, `queueWhatsAppReminders`, `runWhatsAppPass`, `purgeOldMessages`, `bookingWhatsApp`, `acceptFromBooking` | La base; sin módulo todavía: las reglas de los recordatorios (`reminder-rules`) y el enlace a «Tu cita» (`notifications`). |
| `whatsapp-team` | Avisos por WhatsApp al equipo con Baileys (specs 071, 074 y 077): la vinculación del chip, la cola, la pasada del cron, el cierre del día con botones y el chat del super admin. `changeAppointmentStatus` le llega como parámetro. | `whatsappTeamAdminRoutes`, `queueTeamNotice`, `runWhatsAppTeamPass`, `listenTeamClosings` | La base y `telegram` (los mismos avisos: su texto, la cita como está y la agenda del día). |
| `first-steps` | «Primeros pasos» de un negocio nuevo y el aviso al super admin de los que siguen sin citas (spec 082). | `firstStepsRoutes`, `firstStepsAdminRoutes`, `firstStepsOf`, `runStalledNotices` | La base. |
| `prospects` | Los negocios a quienes se ofrece Agenda360: su Excel, que se guarda sin leerlo (spec 075), o la hoja de Google del dueño (spec 076). Sin tablas de contactos. | `prospectsAdminRoutes` | La base. |
| `telegram` | Avisos al profesional por Telegram y su agenda en el calendario del celular (spec 062), y el soporte de Agenda360 por el mismo bot (spec 063): el vínculo con el código de un solo uso, la cola de avisos, «✅ Confirmar», los comandos, la agenda de la mañana, el `.ics` de la suscripción y el grupo de soporte. | `telegramRoutes`, `telegramWebhookRoutes`, `calendarFeedRoutes`, `publicCalendarRoutes`, `queueTelegramNotice`, `flushTelegramDelivery`, `disableImmediateTelegramDelivery`, `runTelegramJobs`, `handleTelegramUpdate`, `callTelegram` | La base; sin módulo todavía: la ventana de la agenda del día (`notifications`) y el `.ics` (`calendar-invites`). |

`whatsapp` está repartido por tema: `evolution-client.ts` (las llamadas a Evolution), `message-text.ts` (los textos),
`whatsapp-reminders.ts` (la cola), `whatsapp-sender.ts` (la pasada del cron), `whatsapp-consent.ts` (la marca de la
ficha y la casilla de la reserva), `whatsapp-inbox.ts` (lo que llega al número), `whatsapp-admin.ts` y
`whatsapp-messages.ts`. El webhook (`/api/whatsapp/webhook`) se monta en `src/app.ts` antes de la cabecera anti-CSRF y
de la sesión: Evolution no las manda, y entra sólo con la cabecera `x-webhook-secret`.

`telegram` está repartido por tema: `telegram-client.ts` (las llamadas a la Bot API), `telegram-text.ts` (los textos),
`telegram-links.ts` (el vínculo y el panel), `telegram-outbox.ts` (la cola y el envío), `telegram-inbox.ts` (lo que
llega al bot), `telegram-support.ts` (el soporte), `telegram-agenda.ts` (la agenda de un día), `telegram-setup.ts` (el
bot y la pasada del cron) y `calendar-feed.ts` (el `.ics`). Las citas avisan por Telegram (`queueTelegramNotice`) y
Telegram confirma citas: para que los dos módulos no se necesiten entre sí (regla 4), «✅ Confirmar» no importa el
módulo de citas, sino que recibe `changeAppointmentStatus` como parámetro (`TelegramInboxDeps`); lo pasan
`src/routes.ts` (al montar el webhook) y `scripts/telegram-poll.ts`. El webhook (`/api/telegram/webhook`) y el `.ics`
(`/api/calendar/<enlace>.ics`) se montan en `src/app.ts` antes de la cabecera anti-CSRF y de la sesión: Telegram y
los calendarios no las mandan. El webhook entra sólo con la cabecera `X-Telegram-Bot-Api-Secret-Token`.

### Pendientes (fase 2)

| Módulo | Área | Archivos de hoy |
|---|---|---|
| `auth` | Inicio de sesión, dos pasos, contraseña olvidada, dispositivo de confianza | `auth-service`, `two-factor`, `totp`, `trusted-device`, `session-security`, `password-recovery`, `accounts`, `account-alerts`, `routes/auth-routes` |
| `accounts` | Perfil, equipo, el negocio y sus categorías | `account-service`, `business-factory`, `category-service` |
| `files` | Archivos e imágenes | `routes/file-routes`, `image-service` |
| `professionals` | Agendas y sus cuentas bancarias | `professional-service`, `bank-accounts` |
| `booking` | Reserva online | `public-booking-service` |
| `appointment-page` | «Tu cita» | `appointment-page-service` |
| `payments` | Pagos de las citas | `payment-service`, `pending-payments`, `payment-reminder-rules` |
| `notifications` | Emails e invitaciones de calendario | `notifications`, `mailer`, `gmail-transport`, `email-limits`, `calendar-invites`, `calendar-invite-reset`, `reminder-rules` |
| `notices` | La campana del panel | `panel-notices` |
| `push` | Avisos en el celular | `push-notices`, `push-delivery`, `push-device-service`, `routes/push-routes` |
| `owner-alerts` | Avisos por ntfy al dueño | `booking-alerts` |
| `loyalty` | Tarjeta de fidelización | `loyalty` |
| `scan` | «Escanear» | `loyalty-scan` |
| `patient-accounts` | Cuenta del paciente | `patient-accounts`, `routes/patient-routes` |
| `clinical` | Historia clínica | `clinical-service`, `clinical-template-service`, `clinical-attachment-service` |
| `control-reminders` | Recordatorio de control | `control-reminders` |
| `surveys` | Encuesta | `surveys` |
| `waitlist` | Lista de espera | `waitlist-service`, `waitlist-offers` |
| `data-export` | Descarga de datos | `data-export-service` |
| `activity` | Actividad del negocio | `activity-service` |
| `billing` | Mensualidades y referidos | `billing-service`, `subscriptions`, `referral-service` |
| `analytics` | Analítica e informe mensual | `analytics-service`, `monthly-report` |
| `admin` | Panel del super admin | `admin-service`, `admin-calendar-service`, `database-stats-service` |

Las rutas de estas áreas siguen en `src/routes/business-routes.ts` y `src/routes/platform-routes.ts`;
`src/routes.ts` las junta con las de los módulos.

## Las reglas

`npm run check:modules` (`scripts/check-modules.ts`) lee los imports de `src` y `scripts` y señala:

1. **interno**: un archivo de fuera de un módulo usa un archivo interno del módulo. Se usa su `index.ts`.
2. **base**: la base común usa algo que no es de la base. Lo que necesite pasa a `src/core` o lo recibe como
   parámetro.
3. **entrada**: un módulo usa un punto de entrada (`src/app.ts`, `src/routes.ts`, `src/jobs`, `scripts`…).
4. **ciclo**: dos o más módulos se necesitan entre sí. Se corta moviendo la pieza que causa el ciclo al módulo que la
   usa, a uno de más abajo o a la base. Por ejemplo, `resolveAppointmentProfessional` (qué agenda toma una cita o un
   horario creado desde el panel) está con las agendas y no en citas: si no, horarios y citas se necesitarían entre
   sí.
5. **puerta**: un módulo sin `index.ts`, sin su comentario de cabecera (qué hace, qué ofrece y de qué depende) o con
   `export *`. Se exporta con nombre, para que se vea qué es público.
6. **tamaño**: un archivo de `src` de más de 800 líneas. Se parte por tema.
7. **pendiente**: código que todavía no está en la base ni en un módulo (mientras dura la reorganización).

Las pruebas no cuentan: pueden usar lo interno de cualquier módulo.

## Cómo correr la comprobación

```
npm run check:modules
```

Muestra la lista agrupada por regla y una línea final con el número de cada una. Mientras dura la reorganización está
en **modo informe** (`MODE = "informe"` en el script): muestra la lista y termina bien. Al terminar la fase 2 pasa a
**modo obligatorio**: falla si encuentra algo. Corre en el paso «Límites entre módulos» del trabajo «Comprobar» de
GitHub Actions (`.github/workflows/pruebas.yml`), que `main` exige.

El script se prueba a sí mismo al empezar con un caso en memoria: si no encuentra los límites rotos que tiene ese
caso, se detiene.

## Cómo agregar un módulo

1. Crea `src/modules/<módulo>/` con un nombre en inglés, como las demás carpetas.
2. Pon su lógica en uno o más archivos con nombre de lo que hacen (`<área>-service.ts` y, si crece, uno por tema).
3. Si tiene rutas, `routes.ts` con un router y sus caminos completos (`/:businessId/<área>…`). Súmalo en
   `src/routes.ts`.
4. Escribe `index.ts`: un comentario `/** … */` con qué hace, qué ofrece y de qué módulos depende, y después
   `export { … } from "./…"` sólo con lo que usan los demás.
5. Para usar otro módulo, impórtalo de su `index.ts` (`../<otro>/index.ts`). Si no ofrece lo que necesitas, agrégalo
   a su `index.ts`.
6. Corre `npm run typecheck`, `npm run check:modules` y `npm test`. Si agregaste rutas, rehaz la foto de la lista de
   rutas a propósito con `UPDATE_ROUTES=1 npm test -- api-routes` y revisa la diferencia antes del commit.

## La lista de rutas

`tests/api-routes.test.ts` carga la app y compara cada ruta (método y camino completo) con la foto
`tests/fixtures/api-routes.txt`. Falla si falta o sobra una ruta, o si un camino con `:parámetro` tapa a uno fijo
registrado después. Así, mover rutas entre módulos no puede cambiar la API sin que se note.

## Excepciones

- **Tamaño:** `src/db/seed-data.ts` (los datos de prueba de `npm run db:seed`: datos, no lógica).
- **Ciclos justificados:** ninguno.
- Mientras dura la fase 2, siete archivos de `src/services` pasan de 800 líneas (`admin-service`,
  `analytics-service`, `billing-service`, `notifications`, `booking-alerts`, `push-notices` y `loyalty`). Se parten al
  pasar a su módulo.
