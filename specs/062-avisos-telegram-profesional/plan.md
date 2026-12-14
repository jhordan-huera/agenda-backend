# Plan de implementación: Avisos al profesional por Telegram, y su agenda en el calendario del celular

**Rama**: `dev` · **Fecha**: 2026-12-09 · **Spec**: [spec.md](./spec.md) · **Investigación**: [research.md](./research.md)

**Con migración 065**: tres tablas nuevas (`telegram_links`, `telegram_link_codes`, `telegram_messages`) y dos columnas
en `professionals`.

- **agenda-backend:**
  - el módulo nuevo `src/modules/telegram`:
    - el cliente de la Bot API;
    - los textos;
    - la cola de avisos;
    - el vínculo con el código;
    - la entrada del webhook: comandos, «✅ Confirmar» y bloqueo;
    - la agenda del día;
    - la suscripción al calendario;
  - los enganches en las acciones de las citas;
  - el cron;
  - las pruebas.
- **agenda-front:**
  - la tarjeta «Avisos por Telegram» con el QR y la de «Tu agenda en el calendario», en «Tu agenda» y en la ficha del
    profesional;
  - la página pública `/calendario/:token`;
  - la página de privacidad.
- **Al publicar:**
  1. el dueño cambia el token del bot con `/revoke`;
  2. la migración 065, como paso aparte;
  3. las claves en la Lambda y en GitHub;
  4. el backend;
  5. el front;
  6. detener el bot de prueba.

  Sin las claves, la función queda apagada sola:
  - el panel dice «Avisos por Telegram: sin configurar»;
  - no se pone nada en cola;
  - el webhook responde 404.

La prueba que validó el dueño (`telegram-prueba/bot.mjs`, fuera del repo) es la referencia de los textos y del
comportamiento. El código de producción no copia su forma: la prueba leía la actividad cada 5 s. Producción encola en la
misma transacción de cada acción y Telegram llama a la API.

## Decisiones que salen del código

- **Ni un despachador nuevo ni la actividad como fuente.** Las acciones de las citas ya llaman a la campana y al push
  (`src/services/push-notices.ts`), cada una desde su sitio. Telegram se engancha al lado de cada una con
  `queueTelegramNotice(db, aviso)`, que el módulo exporta por su `index.ts` (research §2):
  - inserta en `telegram_messages` dentro de la transacción, en un savepoint, para que un fallo no tumbe la acción;
  - sólo si el profesional de la cita tiene vínculo;
  - si se deshace la transacción, el aviso tampoco existe.
- **El envío, al momento y con red de seguridad** (research §3):
  - **Lambda:** `flushTelegramDelivery()` se suma al `Promise.all` de `src/app.ts:96-105`, con un presupuesto de
    4 s;
  - **Vercel:** `waitUntil`, como el push;
  - **local:** sale enseguida;
  - **el cron:** `runTelegramPass` reintenta lo que quedó (con `next_attempt_at` y `retry_after` del 429), descarta
    lo que ya no sirve y purga a los 30 días.
- **El texto se arma al enviar**, con el estado de la cita en ese momento. La fila guarda el tipo y datos sin nombres:
  la fecha y la hora de antes, el nombre de quien hizo el cambio (miembro del equipo, no paciente) y el id del
  profesional anterior.
- **Webhook como el de WhatsApp** (`src/modules/whatsapp/routes.ts`):
  - `POST /api/telegram/webhook`, montado antes de `requireAjaxHeader`;
  - la cabecera `X-Telegram-Bot-Api-Secret-Token` se compara con `timingSafeEqual`; si falta o no coincide, 401;
  - una excepción más en la guardia del proxy de la Lambda (`src/app.ts:50-66`, junto a `WHATSAPP_WEBHOOK_PATH`);
  - siempre responde 200 rápido, también ante comandos desconocidos, para que Telegram no reintente.
- **«✅ Confirmar» usa la misma función que el panel:** `changeAppointmentStatus`
  (`src/modules/appointments/appointment-status.ts:105`), con `notifyPatient = true`. Así salen el email «Tu cita ha
  sido confirmada», la copia al profesional, la campana y la actividad, sin repetir reglas.
  - El autor es el usuario del profesional (`professionals.user_id`), y el resumen dice «(por Telegram)».
  - Si la ficha no tiene usuario, el autor queda nulo con `actorName` «<nombre> (por Telegram)», como «Paciente (por
    WhatsApp)».
  - Antes se comprueba que:
    - el chat tiene vínculo con la ficha de esa cita;
    - la cita está `pending`;
    - no empezó.

    Si algo no se cumple, el mensaje lo dice y no cambia nada (RF-022).
  - Al llegar el comprobante, se edita el aviso de la reserva (`editMessageText`, con el `telegram_message_id`
    guardado): pierde su «Confirmar» y remite al aviso del comprobante, que lleva la foto y su propio «Confirmar».
  - **Telegram no cambia cómo funciona el sistema** (pedido del dueño): confirmar ahí es lo mismo que en el panel con
    «Avisar al paciente» (el valor por defecto), y el comprobante sigue sin confirmar la cita.
- **El calendario por la dirección de la app** (`config.appUrl` + `/api/calendar/<token>.ics`, research §5):
  - responde a `GET` y a `HEAD`;
  - va antes de `requireAjaxHeader`, porque los calendarios no mandan la cabecera, y fuera de `/api/public`, para no
    pasar por su caché. La respuesta lleva `Cache-Control` corto (5 minutos como mucho);
  - el token es al azar, de 32 bytes en base64url, y se guarda en la ficha;
  - «Cambiar el enlace» pone otro;
  - la lectura se anota como mucho una vez por hora;
  - lleva límite de peticiones por IP (`limitRequests`).
- **El bot se configura solo desde el cron** (research §7):
  - compara `getWebhookInfo` con la URL y los `allowed_updates` esperados (`message`, `callback_query`,
    `my_chat_member`);
  - si no coinciden, llama a `setWebhook` (con la clave y `drop_pending_updates: false`), `setMyCommands`,
    `setMyDescription` y `setMyShortDescription`.
- **La agenda de la mañana va en la misma pasada que el email** (`runDailyAgendaJob`, `src/services/notifications.ts:868`,
  de 6:00 a 11:00):
  - una por profesional y día, con `dedupe_key = agenda:<profesional>:<fecha>`;
  - para quien tenga `daily_agenda` y vínculo, aunque no tenga email (RF-012);
  - con «⏳ Por confirmar» en las pendientes y «✅ Confirmar en el panel» si hay alguna.
- **En local no hay webhook** (Telegram no llega a la Mac). `npm run telegram:poll`:
  - lee con `getUpdates` y pasa cada mensaje por el mismo manejador;
  - se niega a correr en producción y si el bot tiene un webhook puesto, porque Telegram no permite las dos cosas
    y borrarlo apagaría producción. Para probar en local hay que usar un bot aparte de desarrollo.
- **Sin dependencias nuevas** (research §8):
  - `fetch` para la Bot API;
  - el `.ics` con `escapeIcsText` y `foldIcsLine` de `src/services/calendar-invites.ts`;
  - `node:crypto`;
  - en el front, `uqr` para el QR.

## Diseño

### Base de datos: `db/migrations/065_avisos_telegram.sql`

```sql
create table telegram_links (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references businesses(id) on delete cascade,
  professional_id uuid not null unique references professionals(id) on delete cascade,
  chat_id bigint not null,
  telegram_name text not null default '',          -- el nombre que muestra Telegram, para «Conectado como …»
  linked_by uuid references users(id) on delete set null,
  linked_at timestamptz not null default now()
);
create index telegram_links_chat_idx on telegram_links (chat_id);

create table telegram_link_codes (
  code_hash text primary key,                      -- sha256 del código; el código no se guarda
  business_id uuid not null references businesses(id) on delete cascade,
  professional_id uuid not null references professionals(id) on delete cascade,
  created_by uuid references users(id) on delete set null,
  expires_at timestamptz not null,                 -- 15 minutos
  created_at timestamptz not null default now()
);

create table telegram_messages (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references businesses(id) on delete cascade,
  professional_id uuid not null references professionals(id) on delete cascade,
  appointment_id uuid references appointments(id) on delete cascade,
  kind text not null check (kind in ('new_booking','new_appointment','new_series','rescheduled','moved_away',
    'cancelled','series_cancelled','patient_confirmed','receipt','daily_agenda')),
  data jsonb not null default '{}',                -- sin nombres de pacientes
  dedupe_key text unique,
  status text not null default 'pending' check (status in ('pending','sent','failed','skipped')),
  reason text,
  attempts integer not null default 0,
  next_attempt_at timestamptz not null default now(),
  telegram_chat_id bigint,
  telegram_message_id bigint,                      -- para quitar «Confirmar» después
  created_at timestamptz not null default now(),
  sent_at timestamptz
);
create index telegram_messages_pending_idx on telegram_messages (next_attempt_at) where status = 'pending';

alter table professionals
  add column calendar_feed_token text unique,
  add column calendar_feed_read_at timestamptz;
```

La migración sólo agrega: no cambia datos ni otras tablas.

### Backend

**Configuración** (`src/config.ts`, zod `envSchema`): `TELEGRAM_BOT_TOKEN`, `TELEGRAM_BOT_USERNAME` y
`TELEGRAM_WEBHOOK_SECRET` (1-256 caracteres, `A-Z a-z 0-9 _ -`). `config.telegram` es `null` si falta alguna.
Van documentadas en el README, junto a las de WhatsApp, y en `.github/workflows/cron.yml`.

**Módulo `src/modules/telegram/`**:

| Archivo | Qué hace |
|---|---|
| `index.ts` | Comentario del módulo y lo público: `queueTelegramNotice`, `flushTelegramDelivery`, `runTelegramPass`, `queueTelegramAgendas`, las rutas y `calendarFeedRoutes` |
| `telegram-client.ts` | `callTelegram(method, params)` con `fetch`, timeout y los errores clasificados (429 con `retry_after`; 403 «blocked» o «deactivated» y 400 «chat not found» → vínculo roto; lo demás, reintento) |
| `telegram-text.ts` | Los textos en HTML (escapado), iguales a la prueba: el negocio, el paciente con `shortName`, el servicio, cuándo, quién, «⏳ Por confirmar» y los botones según RF-008 y RF-022 |
| `telegram-outbox.ts` | `queueTelegramNotice` (savepoint), `flushTelegramDelivery`, `runTelegramPass` (reintentos y purga) |
| `telegram-links.ts` | Crear el código, vincular con `/start`, desconectar, el estado para el panel; todo a la actividad |
| `telegram-inbox.ts` | Lo que llega por el webhook: `/start <código>`, `/hoy`, `/manana`, `/calendario`, `/stop`, otro texto, `callback_query` (Confirmar) y `my_chat_member` «kicked» |
| `telegram-agenda.ts` | La lista del día (para la mañana y para los comandos), con «⏳ Por confirmar» |
| `calendar-feed.ts` | El `.ics` de la suscripción, el token, cambiarlo y la última lectura |
| `telegram-setup.ts` | Que el webhook, los comandos y la descripción estén bien (desde el cron) |
| `routes.ts` | Las rutas de abajo |

**Enganches** (cada uno al lado del aviso que ya existe, research §2):

| Suceso | Dónde | Tipo |
|---|---|---|
| Reserva online | `public-booking-service.ts`, junto a `notifyOnlineBooking` | `new_booking` |
| Cita del panel | `appointment-service.ts` `create`, junto a `notifyNewAppointment` | `new_appointment` (no si la crea el mismo profesional) |
| Serie | `appointment-series-service.ts`, junto a `notifyNewSeries` | `new_series` (uno solo) |
| Movida | `appointment-service.ts` `update`, donde calcula `rescheduled` | `rescheduled` |
| Otra agenda | `appointment-service.ts` `update`, si cambia `professionalId` | `new_appointment` al nuevo y `moved_away` al anterior |
| Cancelada por el equipo | `appointment-status.ts` `saveStatusChange`, a `cancelled` | `cancelled` |
| Serie cancelada | `appointment-series-service.ts` `cancelFollowing` | `series_cancelled` (uno solo) |
| Cancelada por el paciente | `appointment-status.ts`, junto a `notifyPatientCancel` | `cancelled` |
| El paciente confirmó | `appointment-page-service.ts`, junto a `notifyPatientConfirmed` | `patient_confirmed` |
| Comprobante | `payment-service.ts`, junto a `notifyReceipt` | `receipt`, con las reglas del email (RF-007) y quitar «Confirmar» del aviso de la reserva |

En todos: nada si el autor es el mismo profesional, ni si la cita ya empezó.

**Rutas** (sesión y permiso: el propio profesional, o `professionals.manage`):

```
GET  /api/businesses/:businessId/professionals/:professionalId/telegram
     → { configured, botUsername, link: { telegramName, linkedAt } | null,
         calendar: { pageUrl, webcalUrl, readAt } }
POST /api/businesses/:businessId/professionals/:professionalId/telegram/code
     → { deepLink: "https://t.me/<bot>?start=<código>", expiresAt }
POST /api/businesses/:businessId/professionals/:professionalId/telegram/disconnect   → 204
POST /api/businesses/:businessId/professionals/:professionalId/calendar-feed/reset   → { pageUrl, webcalUrl }
```

Públicas:

```
POST      /api/telegram/webhook                 (antes de requireAjaxHeader; clave en la cabecera)
GET|HEAD  /api/calendar/:token.ics              (antes de requireAjaxHeader; text/calendar; 404 si el token no existe)
GET       /api/public/calendar/:token           → { calendarName, webcalUrl, googleUrl }  (para la página)
```

`pageUrl` es `${appUrl}/calendario/<token>`.
`googleUrl` es `https://calendar.google.com/calendar/r?cid=<webcalUrl codificada>`. `webcalUrl` apunta a
`webcal://<host de appUrl>/api/calendar/<token>.ics`. El token se crea la primera vez que se pide el estado: el
calendario funciona aunque Telegram no esté configurado.

**Cron** (`src/jobs/scheduled-tasks.ts`, en `runScheduledTasks`, después de los emails):
1. `ensureTelegramSetup`;
2. `queueTelegramAgendas`, en la ventana de la agenda de la mañana;
3. `runTelegramPass`;
4. la purga de códigos vencidos y de mensajes de más de 30 días.

**Actividad** (RF-005; las acciones nuevas que cambian datos, con su prueba):

| Acción | Cuándo |
|---|---|
| `telegram.linked` | Al vincular |
| `telegram.unlinked` | Desde el panel, con `/stop`, por bloqueo o por error 403/400; el resumen dice por qué |
| `calendar_feed.reset` | Al cambiar el enlace del calendario |
| `appointment.confirmed` | Con «Confirmar» en Telegram (la de siempre, con «(por Telegram)» en el resumen) |

**Registros:** sólo el tipo y los ids. Nunca el `chat_id` junto a un nombre, ni el texto.

### Front (`agenda-front`, rama `dev`)

- `src/features/telegram/` con su `index.ts`:
  - **`telegram-card.tsx`:**
    - sin vínculo: «Activar avisos por Telegram» pide el código y muestra el QR (`uqr`, como
      `src/features/settings/two-factor-settings.tsx`), el botón «Abrir Telegram» y el vencimiento;
    - mientras el código está vigente, consulta el estado cada 3 s, hasta 15 minutos;
    - con vínculo: «Conectado como <nombre de Telegram>» y «Desconectar» (con `ConfirmDialog`);
    - sin claves: «Sin configurar» (sólo para el propietario).
  - **`calendar-feed-card.tsx`:**
    - «Agregar mi agenda al calendario», que abre `pageUrl`;
    - la última lectura («Tu calendario la leyó hace 10 minutos»);
    - «Cambiar el enlace», con `ConfirmDialog` que explica que el enlace anterior deja de funcionar.
  - **`calendar-subscribe-page.tsx`:** la página pública `/calendario/:token`:
    - **iPhone o iPad:** va directo a `webcalUrl`, con un botón por si el navegador lo frena;
    - **Android:** el botón «Agregar a Google Calendar» (`googleUrl`) y la nota de que Google actualiza cada
      algunas horas;
    - **computadora:** el QR de la página para abrirla con el celular.
- **Dónde va:** las dos tarjetas en `src/features/settings/own-agenda-card.tsx` («Tu agenda», para el profesional que
  entra) y en `src/features/professionals/professional-form-dialog.tsx` (el propietario o quien tenga
  `professionals.manage`, para cada ficha).
- **Datos:**
  - `repository.ts`, `api-repository.ts`, `query-keys.ts` y `hooks/queries/use-telegram.ts`;
  - los tipos en `src/types/index.ts` (o en el backend `src/shared/types` y `npm run sync:shared`, según lo que se
    use hoy).
- **La ruta pública** en `src/app/router.tsx`.
- **Privacidad** (`src/pages/privacy-page.tsx`, sección 8): Telegram como encargado de los avisos al profesional.
  - Qué datos van: el paciente a medias, el servicio y el horario.
  - Que es opcional y cómo se desconecta.

## Comprobación contra la constitución

| Regla | Cómo se cumple |
|---|---|
| Lo que sale del panel va con el paciente a medias y sin nada clínico | `shortName` en avisos, agenda, comandos y calendario. Sin contacto, notas, precio, motivo ni nota de cancelación (spec 058). **Excepción decidida por el dueño:** el archivo del comprobante va en su aviso, y la página de privacidad lo dice |
| Los avisos al celular eran sólo para el propietario (ntfy) | **Cambio de decisión** pedido por el dueño: el profesional los recibe por Telegram. ntfy no cambia |
| La suscripción para iPhone estaba parada (spec 027) | **Cambio de decisión**: el dueño la eligió el 2026-12-09 («la opción que me diste me gusta») |
| Confirmar es decisión del negocio; el comprobante sólo marca «Confirmó que va» | Se mantiene. «Confirmar» lo toca el profesional, nunca es automático. Con comprobante, el profesional confirma después de mirar la foto en Telegram. Confirmar por Telegram es lo mismo que en el panel |
| Auditar cada acción nueva que cambia datos | La tabla de actividad de arriba, con pruebas |
| Sin nombres en los registros; sin secretos en git | Sólo tipos e ids. Token y clave como secretos de la Lambda y de GitHub |
| Los emails no cambian | Telegram es un canal más (RF-009) |
| Módulos con `index.ts` y `check:modules` | `src/modules/telegram` y `src/features/telegram`, usados sólo por su `index.ts` |

## Pruebas

- **`tests/telegram.test.ts`**, con Telegram falso (`fetch` simulado) y la base de pruebas:
  - **Vínculo:**
    - código de un solo uso, que vence;
    - `/start` con código bueno, vencido o ajeno;
    - volver a vincular reemplaza;
    - `/stop`, «kicked» y 403 desvinculan y quedan en la actividad.
  - **Webhook:** 401 sin la clave o con otra; 404 sin configuración; 200 ante texto desconocido.
  - **Avisos:**
    - uno por cada enganche de la tabla, con `shortName`, sin el motivo y sin aviso a quien hizo la acción;
    - cambio de agenda: dos avisos;
    - series: uno solo.
  - **Botones:**
    - reserva pendiente sin comprobante: «Confirmar» + panel;
    - aviso del comprobante con la foto: «Confirmar» + «Ver el comprobante»;
    - al llegar el comprobante, el aviso de la reserva pierde su «Confirmar» (se edita el texto).
  - **Confirmar:**
    - pasa a confirmada, encola el email al paciente y la copia, y deja la actividad «(por Telegram)»;
    - rechaza si ya no está pendiente, si empezó o si la cita es de otra ficha;
    - desde un mensaje con foto se edita el texto de la foto (`editMessageCaption`);
    - con ficha sin usuario, el autor es «<nombre> (por Telegram)».
  - **Envío:** sin vínculo no encola; 429 respeta `retry_after`; reintentos del cron; descarta si la cita empezó;
    purga a los 30 días; el flush de la Lambda espera el envío.
  - **Agenda:**
    - la de la mañana una vez por día, con «⏳ Por confirmar» y su botón;
    - sale aunque la ficha no tenga email;
    - `/hoy` y `/manana`.
  - **Calendario:**
    - sin canceladas;
    - «(Por confirmar)», «✓» y «(No asistió)»;
    - `HEAD`;
    - el token cambiado da 404;
    - la lectura, como mucho una vez por hora;
    - la ventana de -30 a +90 días.
  - **Configuración:** sin claves, todo apagado; `ensureTelegramSetup` sólo llama a `setWebhook` si algo no
    coincide.
- **La foto de las rutas:** `UPDATE_ROUTES=1 npm test -- api-routes`.
- **Comprobación:** `npm run typecheck`, `npm test` (todas las suites), `npm run check:modules`; en el front,
  `npm run build` y `npm run lint`.
- **Recorrido en local** con un bot de desarrollo y `npm run telegram:poll`, con pacientes inventados
  (`@agenda360.invalid`, cédula `PRUEBA…`).

## Al publicar

1. **El dueño**, en BotFather: `/revoke` del token de @agenda360bot, que quedó escrito en el chat, y guarda el nuevo.
2. **Migración 065** (`npm run db:migrate`), como paso aparte, antes del código.
3. **Claves:**
   - en la Lambda: `TELEGRAM_BOT_TOKEN`, `TELEGRAM_BOT_USERNAME=agenda360bot` y `TELEGRAM_WEBHOOK_SECRET` (al azar);
   - en los secretos de GitHub (`cron.yml`): las mismas.
4. **PR del backend** `dev` → `main`, y después **el del front**.
5. **Detener el bot de prueba** de la Mac, antes de la primera pasada del cron, que pone el webhook.
6. **Después:**
   - vincular la ficha del dueño desde el panel;
   - hacer una reserva de prueba con un paciente inventado y mirar el aviso, el botón y el calendario;
   - en `getWebhookInfo`, `last_error_message` vacío.

## Riesgos

- **El iPhone decide cuándo actualiza la suscripción.** Puede tardar de 15 minutos a horas: el aviso de Telegram es
  el que llega al momento.
- **Google tarda horas** en leer una suscripción en Android. Está avisado en la página.
- **Telegram no cifra de punta a punta los chats con bots.** Por eso el paciente va a medias.
- **Si Telegram tarda**, la acción espera como mucho 4 s en la Lambda. Lo que no salga lo envía el cron.
- **La prueba local y producción no pueden usar el mismo bot a la vez** (webhook o `getUpdates`). Para desarrollo,
  un bot aparte.
- **Fase 2, ya pedida por el dueño:** el chat con soporte por el bot. Este diseño la deja lista: el vínculo dice
  quién escribe y de qué negocio, y la entrada del webhook ya separa comandos de texto libre.
