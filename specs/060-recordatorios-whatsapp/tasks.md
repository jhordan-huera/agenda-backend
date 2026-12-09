# Tareas: Recordatorios de cita por WhatsApp

**Spec**: [spec.md](./spec.md) · **Plan**: [plan.md](./plan.md) · **Investigación**: [research.md](./research.md)

Rutas: `front/` = agenda-front; `back/` = agenda-backend. Con migración 064. La beta no cambia.

## Fase 1: La base

- [X] T001 back/db/migrations/064_recordatorios_whatsapp.sql, con comentarios en español como las demás:
  - `businesses.whatsapp_reminders boolean not null default false`;
  - en `clients`:
    - `whatsapp_reminders boolean not null default false`;
    - `whatsapp_reminders_at timestamptz`;
    - `whatsapp_reminders_source text`, con un check `in ('booking','team','reply')`;
    - `whatsapp_reminders_by uuid references users(id) on delete set null`;
    - un índice parcial `(business_id) where whatsapp_reminders`;
  - la tabla `whatsapp_messages`, con RLS activada:
    - `id`, y `business_id`, `appointment_id` y `client_id` nulos y con `on delete cascade`;
    - `kind`, con un check `in ('reminder','opt_out','auto_reply')`;
    - `phone text not null` y `dedupe_key text not null unique`;
    - `status`, con un check `in ('pending','sent','failed','skipped')`;
    - `reason`, con un check `in ('no_whatsapp','expired','cancelled','consent_removed','disabled')`;
    - `attempts`, `created_at` y `sent_at`;
    - los índices `(business_id, created_at desc)`, `(phone, created_at desc)` y uno parcial para las `pending`;
  - en `platform_settings`:
    - `whatsapp_state`, `not null default 'unconfigured'`, con un check `in ('unconfigured','connected','disconnected')`;
    - `whatsapp_number text not null default ''`;
    - `whatsapp_checked_at timestamptz`;
    - `whatsapp_limit_alerted_on date`.
- [X] T002 front/src/types/index.ts:
  - `Business.whatsappReminders: boolean`, que se quita de `PublicBusiness`;
  - en `Client`: `whatsappReminders`, `whatsappRemindersAt: string | null` y
    `whatsappRemindersSource: "booking" | "team" | "reply" | null`;
  - `PublicBusinessProfile.whatsapp: { from: string } | null`;
  - `WhatsAppState`, `WhatsAppStatus` (`state`, `number`, `checkedAt`, `lastSentAt`, `sentToday`, `dailyLimit`,
    `enabledBusinesses`), `WhatsAppSummary` (`enabled`, `state`, `consenting`) y `WhatsAppMessage` (`id`,
    `createdAt`, `sentAt`, `clientName`, `kind`, `status`, `reason`);
  - en `DataExportClient`, `whatsappReminders`.
- [X] T003 front/src/lib/validations/booking.ts: `whatsappReminders: z.boolean().default(false)` en la reserva.
  Después, `npm run sync:shared` en back copia T002 y T003.
- [X] T004 back/src/core/config.ts: `EVOLUTION_API_URL`, `EVOLUTION_API_KEY`, `EVOLUTION_INSTANCE`,
  `WHATSAPP_WEBHOOK_SECRET`, `WHATSAPP_PER_RUN` (vacía, 12) y `WHATSAPP_DAILY_LIMIT` (vacía, 150).
  `config.whatsapp` es `null` si falta una de las tres primeras; `config.whatsappWebhookSecret` va aparte.
- [X] T005 back/src/core/db/columns.ts: `whatsappReminders` en las columnas del negocio y, en `clientColumns`,
  `whatsappReminders`, `whatsappRemindersAt` (en ISO) y `whatsappRemindersSource`. Revisar quién arma a mano un
  `Business` o un `Client` (la semilla, las pruebas y `account-service`).

## Fase 2: El módulo y las reglas comunes

- [X] T006 back/src/services/reminder-rules.ts y notifications.ts: `reminderIsDue({ minutesUntil, minutesSinceScheduled,
  windowMinutes, confirmations })`. `runReminderJob` la usa y hace lo mismo que antes.
- [X] T007 [P] back/src/modules/whatsapp/evolution-client.ts:
  - las funciones `connectionState()`, `connectedNumber()` y `sendText(phone, text)`;
  - `fetch` con la cabecera `apikey` y 15 s de tope;
  - los errores con tipo `no_whatsapp` (un 400 con `exists: false`), `unauthorized` y `unreachable`;
  - nunca escribe el teléfono ni el texto en el registro.
- [X] T008 [P] back/src/modules/whatsapp/message-text.ts:
  - `reminderText`, con el saludo con los nombres, el negocio, «hoy», «mañana» o la fecha, la hora, el
    profesional, «Es virtual…» o «Es a domicilio», el enlace y la baja; sin el servicio, el precio ni las notas;
  - `optOutText`;
  - `autoReplyText(business | null)`, con el teléfono o el WhatsApp del negocio.
- [X] T009 back/src/modules/whatsapp/index.ts, con la cabecera (qué hace, qué ofrece y de qué depende) y los exports
  con nombre. Crece en cada fase.

## Fase 3: Historia 1, el paciente recibe el recordatorio por WhatsApp (P1)

- [X] T010 [US1] back/src/modules/whatsapp/whatsapp-reminders.ts: `queueWhatsAppReminders(db, businessId, at)`.
  - Toma las citas `pending` y `confirmed` de la ventana, con `reminderIsDue` y fuera de las horas de silencio.
  - Junta a los pacientes de la cita (el principal y los de `appointment_clients`) con su teléfono, su
    consentimiento y su enlace.
  - Pone una fila `pending` por teléfono (`comparablePhone`), con la clave `<reminderKey>:wa:<teléfono>` y
    `on conflict do nothing`.
- [X] T011 [US1] back/src/modules/whatsapp/whatsapp-sender.ts: `runWhatsAppPass({ at, deadline, sleep, random })`.
  - Guarda el estado y el número en `platform_settings` y devuelve `changedTo` si el estado cambió.
  - Si está conectado, envía las `pending` más próximas. Antes de cada una vuelve a comprobar:
    - la cita activa y su versión;
    - que no empezó;
    - el consentimiento;
    - el negocio habilitado, con los recordatorios encendidos;
    - que no sean horas de silencio.
  - Si algo ya no vale, la pasa a `skipped` con su motivo.
  - Arma el texto al enviar.
  - Espera de 15 a 25 s entre uno y otro, con 12 por pasada, el tope diario y `deadline`.
  - Si el número no tiene WhatsApp, queda `failed (no_whatsapp)`; si el servidor no responde, `pending` con un
    intento más.
  - Devuelve las cifras y `limitReached`, con `whatsapp_limit_alerted_on` para avisar una vez al día.
- [X] T012 [US1] back/src/jobs/scheduled-tasks.ts:
  - con `config.whatsapp`, pone en cola los negocios activos con `whatsapp_reminders` y los recordatorios
    encendidos (`forEachBusiness`);
  - después de `processEmailQueue`, llama a `runWhatsAppPass` con `deadline` en el minuto 8 de la pasada;
  - suma `whatsapp` al informe, sólo con cifras;
  - purga los mensajes de más de 180 días.
- [X] T013 [US1] back/scripts/cron.ts y back/src/jobs (los tipos del informe): los avisos por ntfy, sin teléfonos ni
  nombres:
  - «WhatsApp desconectado»;
  - «WhatsApp conectado otra vez»;
  - «Se llegó al tope diario de WhatsApp».
- [X] T014 [US1] back/.github/workflows/cron.yml: los secretos `EVOLUTION_API_URL`, `EVOLUTION_API_KEY` y
  `EVOLUTION_INSTANCE`, y las variables `WHATSAPP_PER_RUN` y `WHATSAPP_DAILY_LIMIT`.
- [X] T015 [US1] back/tests/whatsapp-reminders.test.ts, con un Evolution falso (`node:http`, en un puerto al azar):
  - las cuatro condiciones y cada caso en que no sale;
  - las horas de silencio y las confirmaciones;
  - que no se repite, y uno nuevo al mover la cita;
  - cancelada → `cancelled`; empezada → `expired`;
  - varios pacientes con el mismo teléfono y con teléfonos distintos;
  - el texto;
  - «sin WhatsApp» y el servidor caído, con el cambio de estado una vez y la vuelta;
  - los topes y las esperas de al menos 15 s;
  - el informe sin teléfonos.

## Fase 4: Historia 2, sólo a quien aceptó, y con baja fácil (P1)

- [X] T016 [US2] back/src/modules/whatsapp/whatsapp-consent.ts:
  - `setClientConsent(ctx, businessId, clientId, body)`:
    - permiso `clients.manage`;
    - 409 `whatsapp_not_enabled` si el negocio no está habilitado y se quiere marcar;
    - guarda la fecha, el origen `team` y quién lo hizo;
    - su entrada en la actividad con «Recordatorios por WhatsApp: No → Sí».
  - `acceptFromBooking(db, business, client, typedPhone)`:
    - sólo si el negocio está habilitado y se conoce el número;
    - la ficha es nueva o tiene el mismo teléfono;
    - origen `booking`, a la actividad como «Reserva online».
- [X] T017 [US2] back/src/services/public-booking-service.ts:
  - lee `whatsappReminders` de la reserva y, con la ficha de quien reserva, llama a `acceptFromBooking`;
  - el perfil público suma `whatsapp` con `bookingWhatsApp`.
- [X] T018 [US2] back/src/modules/whatsapp/whatsapp-inbox.ts: `handleIncoming(body)`.
  - Lee `{ event, data }` (o `data` suelto) e ignora:
    - `fromMe`;
    - los grupos y `status@broadcast`;
    - los mensajes sin texto;
    - el propio número.
  - **La baja:** si el texto normalizado es `baja`, `stop`, `salir` o `no`, quita el consentimiento de todas las
    fichas con ese teléfono, en cualquier negocio, con su entrada en la actividad de cada uno («Paciente (por
    WhatsApp)», origen `reply`). Envía la confirmación y deja la fila `opt_out`.
  - **Cualquier otra cosa:** la respuesta automática, 1 por teléfono y día y 50 al día, con el contacto del negocio
    de su último recordatorio.
- [X] T019 [US2] back/src/modules/whatsapp/routes.ts, src/routes.ts y src/app.ts:
  - `PUT /:businessId/clients/:clientId/whatsapp-reminders`;
  - `POST /api/whatsapp/webhook`, montado antes de `requireAjaxHeader`, con la cabecera `x-webhook-secret`
    comparada con `timingSafeEqual` (401 si falta o no coincide, y 200 aunque se ignore el mensaje).
- [X] T020 [P] [US2] front/src/features/booking/details-step.tsx (y donde se arma el envío de la reserva):
  - la casilla «Recordarme la cita por WhatsApp», sin marcar, con «Te escribiremos al {teléfono} desde el {número}.
    Para dejar de recibirlos, responde BAJA.»;
  - sólo con `profile.whatsapp` y para quien reserva;
  - con su alto reservado desde el inicio.
- [X] T021 [P] [US2] front: la ficha del paciente:
  - la fila «Recordatorios por WhatsApp», con el interruptor si el negocio está habilitado;
  - debajo, desde cuándo y cómo;
  - sin permiso para editar, sólo se ve;
  - con el repositorio y el hook de la llamada nueva.
- [X] T022 [P] [US2] front/src/pages/privacy-page.tsx: el párrafo de los recordatorios por WhatsApp y la baja.
- [X] T023 [US2] back/tests/whatsapp-inbox.test.ts:
  - el 401 sin la cabecera o con otra;
  - lo que se ignora;
  - las bajas en dos negocios, con la confirmación y la actividad;
  - la respuesta automática una vez al día, con el contacto;
  - la casilla de la reserva (ficha nueva, mismo teléfono y otro teléfono);
  - la marca del equipo, con la actividad, el 403 y el 409.

## Fase 5: Historia 3, el super admin conecta el número y habilita los negocios (P1)

- [X] T024 [US3] back/src/modules/whatsapp/whatsapp-admin.ts y whatsapp-messages.ts:
  - `setBusinessWhatsApp`: sólo el super admin, con `platform.whatsapp_reminders_changed` en la actividad;
  - `whatsappStatus`;
  - `bookingWhatsApp`;
  - `consentSummary`;
  - `listBusinessMessages` (últimos 100, con `business.manage`);
  - `purgeOldMessages`.
- [X] T025 [US3] back/src/modules/whatsapp/routes.ts y src/routes.ts:
  - `GET /:businessId/whatsapp`;
  - `GET /:businessId/whatsapp/messages`;
  - `GET /api/admin/whatsapp`;
  - `PUT /api/admin/businesses/:businessId/whatsapp-reminders`.
- [X] T026 [P] [US3] front/src/features/admin/whatsapp-reminders-card.tsx, en admin-business-detail-page.tsx, como
  multi-client-appointments-card.tsx.
- [X] T027 [P] [US3] front/src/pages/admin/admin-settings-page.tsx: la tarjeta «WhatsApp» con:
  - el estado, con icono y texto;
  - el número;
  - la última comprobación y el último envío;
  - «Enviados hoy: N de 150»;
  - los negocios habilitados;
  - sin configurar, la referencia a la guía.
- [X] T028 [P] [US3] front/src/features/settings/notification-settings-form.tsx: la nota con la cifra de pacientes
  que aceptaron, o la de «sin conexión».
- [X] T029 [P] [US3] front/src/features/settings/email-outbox.tsx: la lista «WhatsApp», con el tipo, el estado y el
  motivo en palabras.
- [X] T030 [US3] back/tests (en las dos suites de WhatsApp):
  - el interruptor, con la actividad y el 403;
  - el estado;
  - `whatsapp.from` en la página de reservas sólo si el negocio está habilitado y se conoce el número;
  - la cifra del propietario;
  - la lista de mensajes.

## Fase 6: Historia 4, el servidor de WhatsApp (P2)

- [X] T031 [P] [US4] back/infra/whatsapp/:
  - `docker-compose.yml`: Evolution fijado en la 2.3.8 (confirmar la etiqueta en Docker Hub), `postgres:15`,
    `redis:7` y `caddy:2`, con `restart: unless-stopped` y sólo Caddy con puertos;
  - `.env.example`: sin historial (RF-017);
  - `Caddyfile`.
- [X] T032 [US4] back/infra/whatsapp/GUIA.md: la guía en español del plan (pasos 1 a 10), con los comandos sin
  comentarios y la prueba del final.
- [X] T033 [P] [US4] back/README.md: la sección «Recordatorios por WhatsApp», con las variables de GitHub y de Lambda
  y el enlace a la guía.

## Fase 7: Comprobación y documentos

- [X] T034 back/src/services/data-export-service.ts y front/src/features/data-export (las hojas y el
  readme): la columna «Acepta WhatsApp».
- [X] T035 back: rehacer a propósito la foto de las rutas y revisar la diferencia (sólo las 6 rutas nuevas):

  ```
  UPDATE_ROUTES=1 npm test -- api-routes
  ```

- [X] T036 back/docs/arquitectura.md: el módulo `whatsapp` en «Hechos».
- [X] T037 La constitución 1.58.0, igual en los dos repos:
  - en el III, la decisión de los recordatorios por WhatsApp, que reemplaza «WhatsApp por API descartado» sólo
    para ellos;
  - en el VI, Oracle y Evolution como servicios aprobados.
- [X] T038 back: `npm run typecheck`, `npm run check:modules` (sin avisos nuevos del módulo) y `npm test`.
- [X] T039 front: `npm run build`, `npm run lint` y los `check`.
- [X] T040 El recorrido con Playwright en `dev:local`, en claro y oscuro, a 390 y 1280 px (capturas en el
  scratchpad):
  - la casilla de la reserva y la reserva con y sin ella;
  - la marca en la ficha;
  - el interruptor y la tarjeta del super admin;
  - la nota de los avisos;
  - la lista de WhatsApp.
- [X] T041 specs/060-recordatorios-whatsapp/reporte.md, con `/speckit-reporte`.

## Dependencias

- La fase 1 va antes que todo.
- La fase 2 va antes que las historias.
- **Historia 1:** T010 → T011 → T012 → T013. T014 y T015 al final.
- **Historia 2:** T016 → T017 y T018 → T019 → T023. El front (T020 a T022) puede ir en paralelo con el backend,
  porque sólo necesita los tipos de T002.
- **Historia 3:** T024 → T025 → T030. El front (T026 a T029) en paralelo.
- La historia 4 no depende del código.
- La fase 7 va al final.

## Estrategia

- **MVP:** las historias 1 y 2, que son el envío y el consentimiento. Sin la 3, el negocio se habilitaría a mano en
  la base, así que se entregan las tres juntas en un solo PR por repo.
- **Orden de trabajo:**
  1. el backend completo, con sus pruebas;
  2. el front;
  3. la guía;
  4. la comprobación.
