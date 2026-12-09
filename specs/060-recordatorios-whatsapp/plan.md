# Plan de implementación: Recordatorios de cita por WhatsApp

**Rama**: `dev` · **Fecha**: 2026-12-09 · **Spec**: [spec.md](./spec.md) · **Investigación**: [research.md](./research.md)

**Con migración 064**: una tabla nueva (`whatsapp_messages`) y columnas en `businesses`, `clients` y
`platform_settings`.

- **agenda-backend:**
  - el módulo nuevo `src/modules/whatsapp`: el cliente de Evolution, los recordatorios, el envío espaciado, la
    entrada de mensajes, el consentimiento y el estado;
  - la casilla en la reserva;
  - el interruptor del super admin;
  - la guía y los archivos del servidor en `infra/whatsapp/`;
  - las pruebas.
- **agenda-front:**
  - la casilla en la reserva y la marca en la ficha;
  - el interruptor y el estado en el panel del super admin;
  - la nota en los ajustes de avisos y la lista de WhatsApp enviados;
  - la página de privacidad.
- **Al publicar:**
  1. la migración 064, como paso aparte;
  2. el backend;
  3. el front;
  4. el servidor y las claves, con la guía.

  Sin las claves, la función queda apagada sola: el estado dice «Sin configurar», el cron no pone nada en cola y la
  reserva no muestra la casilla.

## Decisiones que salen del código

- **Los recordatorios por email no se tocan** (RF-004, CE-005). `runReminderJob` sólo mira la tabla
  `notifications`. Los WhatsApp van en su propia tabla y en su propio trabajo. Las reglas de tiempo se reutilizan de
  `src/services/reminder-rules.ts`:
  - `isQuietTime`, para las horas de silencio;
  - `minutesUntilStart`;
  - `reminderKeySql`, la versión de la cita.

  Se extrae de `runReminderJob` una función `reminderIsDue(...)` con la ventana y la regla de las confirmaciones.
  La usan los dos trabajos, y las pruebas del email siguen sin cambios.
- **Una tabla aparte, no `notifications`.** `notifications` es la cola de Gmail: la reintenta, la cuenta para el
  cupo diario, la purga y la lista de emails la muestra. Un teléfono ahí haría que el reintento de correos
  intentara enviarle un email.
- **El envío lo hace el cron de GitHub, después de los emails**, en `runScheduledTasks`. El cron tarda hoy unos
  26 s, y el WhatsApp recibe hasta 8 minutos desde el inicio de la pasada (research §3 y §7).
- **La entrada de mensajes va antes de `requireAjaxHeader`** (`src/app.ts`), como `/files`, porque Evolution no
  manda la cabecera del navegador (research §4). Queda en `/api/whatsapp/webhook`, fuera de `/api/public`: así no
  pasa por la caché ni por el contexto público.
- **Hoy la reserva no cambia el teléfono de una ficha que ya existe** (spec 050). Por eso la casilla de la reserva
  sólo se guarda si el teléfono escrito es el de la ficha, o si la ficha es nueva (research §8).
- **El módulo usa lo de otras áreas sin crear ciclos:**
  - de `src/services` (todavía sin módulo): las reglas de los recordatorios, `appointmentPageUrl` y
    `comparablePhone`;
  - de `src/core`: la base, la auditoría, los avisos y el enmascarado.

  Ningún módulo de la fase 1 necesita a `whatsapp`. Lo usan `public-booking-service.ts` (la casilla y el número
  para la página) y `src/jobs/scheduled-tasks.ts`, siempre por su `index.ts`.

## Diseño

### Base de datos: `db/migrations/064_recordatorios_whatsapp.sql`

- **`businesses.whatsapp_reminders`** `boolean not null default false`: el interruptor del super admin (RF-012).
- **`clients`**: el consentimiento (RF-008 a RF-011).
  - `whatsapp_reminders boolean not null default false`;
  - `whatsapp_reminders_at timestamptz`;
  - `whatsapp_reminders_source text`, con un check `in ('booking', 'team', 'reply')`;
  - `whatsapp_reminders_by uuid references users(id) on delete set null`.
  - Índice parcial `(business_id) where whatsapp_reminders`, para la cifra del propietario.
- **`whatsapp_messages`** (RF-006), con RLS activada como las demás tablas.
  - `id uuid primary key default gen_random_uuid()`.
  - `business_id`, `appointment_id` y `client_id`, todos con `on delete cascade`. Los tres nulos en una respuesta
    a un número desconocido.
  - `kind text`, con un check `in ('reminder', 'opt_out', 'auto_reply')`.
  - `phone text not null`: sólo los dígitos internacionales.
  - `dedupe_key text not null unique`. Toma una de estas formas:
    - `<clave del recordatorio>:wa:<teléfono>`;
    - `opt_out:<id del mensaje de WhatsApp>`;
    - `auto_reply:<teléfono>:<fecha>`.
  - `status text`, con un check `in ('pending', 'sent', 'failed', 'skipped')`.
  - `reason text`, con un check:
    - `no_whatsapp`: el número no tiene WhatsApp;
    - `expired`: la cita empezó;
    - `cancelled`: la cita ya no está activa;
    - `consent_removed`: el paciente se dio de baja;
    - `disabled`: el negocio dejó de estar habilitado o apagó los recordatorios;
    - `quiet`: no se usa; se espera a la mañana.
  - `attempts int not null default 0`, `created_at` y `sent_at`.
  - Índices: `(business_id, created_at desc)` para la lista, `(status) where status = 'pending'` y
    `(phone, created_at desc)` para el último recordatorio de un teléfono.
- **`platform_settings`**: el número (RF-013 y RF-014).
  - `whatsapp_state text not null default 'unconfigured'`, con un check
    `in ('unconfigured', 'connected', 'disconnected')`;
  - `whatsapp_number text not null default ''`;
  - `whatsapp_checked_at timestamptz`;
  - `whatsapp_limit_alerted_on date`: el aviso del tope diario, una vez al día.
- Ninguna ficha de hoy queda con el consentimiento: todo empieza en `false` (no se escribe a los pacientes de hoy).

### Backend

**Configuración** (`src/core/config.ts`):

| Variable | Qué es |
|---|---|
| `EVOLUTION_API_URL` | La dirección del servidor de WhatsApp |
| `EVOLUTION_API_KEY` | El token de la instancia |
| `EVOLUTION_INSTANCE` | El nombre de la instancia |
| `WHATSAPP_WEBHOOK_SECRET` | La clave de la entrada de mensajes |
| `WHATSAPP_PER_RUN` (opcional) | El tope por pasada; vacía, 12 |
| `WHATSAPP_DAILY_LIMIT` (opcional) | El tope diario; vacía, 150 |

`config.whatsapp` es `null` si falta alguna de las tres primeras.

**Módulo `src/modules/whatsapp/`**, cada archivo de menos de 400 líneas:

| Archivo | Qué hace |
|---|---|
| `evolution-client.ts` | Las tres llamadas a Evolution con `fetch`, cabecera `apikey` y 15 s de tope: `connectionState`, `connectedNumber` (de `fetchInstances`, `ownerJid` → dígitos) y `sendText`. Devuelve `{ ok: true }` o un error con tipo: `no_whatsapp`, `unauthorized` o `unreachable`. Nunca escribe el teléfono ni el texto en el registro |
| `message-text.ts` | Los tres textos (el recordatorio, la confirmación de la baja y la respuesta automática), con las fechas de `src/shared/lib/format.ts` (research §9) |
| `whatsapp-reminders.ts` | `queueWhatsAppReminders(db, businessId, at)`: las citas activas de la ventana con `reminderIsDue`. Por cada teléfono de los pacientes que aceptaron, una fila `pending` (una por teléfono: dos pacientes con el mismo número van en un solo mensaje). Fuera de las horas de silencio, como el email |
| `whatsapp-sender.ts` | `runWhatsAppPass({ deadline, sleep, random, at })`: 1) consulta el estado y lo guarda en `platform_settings` (también el número); 2) si cambió, lo devuelve para el aviso; 3) si está conectado, envía las `pending` más próximas. Antes de cada envío lo comprueba otra vez: la cita activa, su versión, que no empezó, el consentimiento, el negocio habilitado con los recordatorios y que no sean horas de silencio. Si algo ya no vale, la pasa a `skipped` con su motivo. Espera de 15 a 25 s entre uno y otro y se detiene por los topes o al llegar a `deadline`. Si el servidor no responde, la deja `pending` con un intento más |
| `whatsapp-inbox.ts` | `handleIncoming(payload)`: ignora `fromMe`, los grupos, `status@broadcast`, los mensajes sin texto y el propio número. Si el mensaje es una baja, quita el consentimiento de todas las fichas con ese teléfono (en cualquier negocio, con `comparablePhone` y la zona de cada negocio), deja una entrada en la actividad de cada negocio («Paciente (por WhatsApp)») y responde la confirmación. Si es otra cosa, envía la respuesta automática (1 por teléfono y día, 50 al día en total) con el teléfono o el WhatsApp del negocio de su último recordatorio |
| `whatsapp-consent.ts` | `setClientConsent(ctx, businessId, clientId, body)`: marca o desmarca desde el panel, con `clients.manage`, su entrada en la actividad y 409 si el negocio no está habilitado (desmarcar se puede siempre). `acceptFromBooking(db, business, client, phone)`: la casilla de la reserva. `consentSummary(ctx, businessId)`: el estado y la cifra para el propietario |
| `whatsapp-admin.ts` | `setBusinessWhatsApp(ctx, businessId, body)`: sólo el super admin, a su actividad (`platform.whatsapp_reminders_changed`, como las citas con varios pacientes). `whatsappStatus(ctx)`: el estado, el número, la hora de la última comprobación, el último envío, los enviados hoy, el tope y los negocios habilitados. `bookingWhatsApp(db, business)`: `{ from }` para la página de reservas, o `null` |
| `whatsapp-messages.ts` | `listBusinessMessages(ctx, businessId)`: los últimos 100 del negocio, con el nombre del paciente, el tipo, el estado y el motivo (con `business.manage`, como los emails). `purgeOldMessages()`: borra los de más de 180 días |
| `routes.ts` | Tres routers: `whatsappRoutes` (negocio), `whatsappAdminRoutes` y `whatsappWebhookRoutes` |
| `index.ts` | La cabecera (qué hace, qué ofrece y de qué depende) y los exports con nombre |

**Rutas** (la foto de `tests/fixtures/api-routes.txt` se rehace a propósito):

| Ruta | Cuerpo | Respuesta |
|---|---|---|
| `PUT /api/businesses/:businessId/clients/:clientId/whatsapp-reminders` | `{ enabled: boolean }` | La ficha |
| `GET /api/businesses/:businessId/whatsapp` | — | `{ enabled, state, consenting }` |
| `GET /api/businesses/:businessId/whatsapp/messages` | — | `WhatsAppMessage[]` |
| `GET /api/admin/whatsapp` | — | `WhatsAppStatus` |
| `PUT /api/admin/businesses/:businessId/whatsapp-reminders` | `{ enabled: boolean }` | El negocio |
| `POST /api/whatsapp/webhook` | El evento de Evolution | `{ ok: true }`. 401 sin la cabecera `x-webhook-secret` correcta; 200 aunque se ignore |

`src/routes.ts` suma `whatsappRoutes` a `businessRoutes` y `whatsappAdminRoutes` a los de `/api/admin`, y
reexporta `whatsappWebhookRoutes`. `src/app.ts` monta la entrada antes de `requireAjaxHeader`.

**Cambios fuera del módulo:**
- `src/core/db/columns.ts`:
  - las columnas del consentimiento en `clientColumns` (`whatsappReminders`, `whatsappRemindersAt`,
    `whatsappRemindersSource`);
  - `whatsappReminders` en las del negocio.
- `src/services/notifications.ts`: `reminderIsDue` pasa a `reminder-rules.ts` y `runReminderJob` la usa, sin
  cambiar lo que hace.
- `src/services/public-booking-service.ts`:
  - acepta `whatsappReminders` en la reserva y llama a `acceptFromBooking` con la ficha de quien reserva;
  - el perfil público suma `whatsapp: { from } | null`.
- `src/jobs/scheduled-tasks.ts`:
  - pone en cola los negocios habilitados (sólo con `config.whatsapp`), junto a los recordatorios;
  - llama a `runWhatsAppPass` después de `processEmailQueue`, con `deadline` en el minuto 8;
  - suma al informe `whatsapp: { state, changedTo, queued, sent, failed, skipped, pending, sentToday, limitReached }`,
    sólo con cifras (RF-021);
  - purga los mensajes viejos.
- `scripts/cron.ts`: los avisos por ntfy.
  - «WhatsApp desconectado» y «WhatsApp conectado otra vez», una vez por cambio (RF-014);
  - «Se llegó al tope diario de WhatsApp», una vez al día.
- `.github/workflows/cron.yml`: los secretos `EVOLUTION_API_URL`, `EVOLUTION_API_KEY` y `EVOLUTION_INSTANCE`, y
  las variables opcionales de los topes.
- `src/services/data-export-service.ts`: la columna «Acepta WhatsApp» en la descarga de pacientes.
- `docs/arquitectura.md`: el módulo `whatsapp` en «Hechos».
- `README.md`: la sección «Recordatorios por WhatsApp», con las variables y un enlace a la guía.

**Código compartido** (se edita en el front y se copia con `sync:shared`):
- `Business.whatsappReminders`, que se quita de `PublicBusiness`;
- en `Client`: `whatsappReminders`, `whatsappRemindersAt` y `whatsappRemindersSource`;
- `PublicBusinessProfile.whatsapp`;
- los tipos `WhatsAppStatus`, `WhatsAppSummary` y `WhatsAppMessage`;
- en la reserva, `whatsappReminders: z.boolean().default(false)`.

### Front

| Dónde | Qué cambia |
|---|---|
| `features/booking/details-step.tsx` | Bajo «Teléfono», la casilla sin marcar «Recordarme la cita por WhatsApp», con la línea «Te escribiremos al {teléfono} desde el {número de Agenda360}. Para dejar de recibirlos, responde BAJA». Sólo con `profile.whatsapp` y para quien reserva. Tiene su alto reservado desde el inicio, para que nada salte (CLS) |
| La ficha del paciente (`client-detail-page.tsx` y su tarjeta de datos) | La fila «Recordatorios por WhatsApp» con un interruptor, si el negocio está habilitado. Debajo, «Desde el 9 dic. 2026 · Reserva online / El equipo / Se dio de baja por WhatsApp». Sin permiso para editar, sólo se ve |
| `features/admin/whatsapp-reminders-card.tsx` (nueva) en `admin-business-detail-page.tsx` | El interruptor «Recordatorios por WhatsApp», como `multi-client-appointments-card.tsx` |
| `admin-settings-page.tsx` | La tarjeta «WhatsApp»: el estado (Conectado, Desconectado o Sin configurar, con icono y texto, no sólo color), el número, la última comprobación, el último envío, «Enviados hoy: N de 150» y cuántos negocios están habilitados. Si está sin configurar, enlaza a la guía |
| `features/settings/notification-settings-form.tsx` | En «Recordatorios», si el negocio está habilitado: «También salen por WhatsApp a quienes aceptaron: N pacientes». Si el número está desconectado: «WhatsApp sin conexión por ahora: los recordatorios salen sólo por email» |
| `features/settings/email-outbox.tsx` | Una segunda lista, «WhatsApp», con la fecha, el paciente, el tipo (recordatorio, baja o respuesta), el estado y el motivo, en palabras |
| `pages/privacy-page.tsx` | Un párrafo: si el paciente lo acepta, sus recordatorios también salen por WhatsApp desde el número de Agenda360; el mensaje no lleva el servicio ni datos clínicos; para darse de baja, responde BAJA o se lo pide al consultorio |
| Repositorio y hooks | `lib/data/repository.ts`, `api-repository.ts` y `hooks/queries`: las seis llamadas nuevas |

Geist Mono, una sola gama (la marca y los grises), claro y oscuro, filas de 44 px y 390 px de ancho sin
desplazamiento hacia los lados.

### El servidor: `infra/whatsapp/`

| Archivo | Qué tiene |
|---|---|
| `docker-compose.yml` | Cuatro servicios con `restart: unless-stopped`: `evolution` (la imagen fijada en la 2.3.8), `postgres:15`, `redis:7` y `caddy:2`. Sólo Caddy publica puertos (80 y 443). Volúmenes para la sesión, la base y los certificados |
| `.env.example` | Las variables sin valores: `SERVER_URL`, `AUTHENTICATION_API_KEY`, `DATABASE_*` y `CACHE_REDIS_*`. No se guarda nada que no haga falta para la sesión (RF-017): `DATABASE_SAVE_DATA_INSTANCE=true` y en `false` `DATABASE_SAVE_DATA_NEW_MESSAGE`, `…_MESSAGE_UPDATE`, `…_CONTACTS`, `…_CHATS`, `…_HISTORIC` y `…_LABELS`. Además `DEL_INSTANCE=false` y el webhook global apagado |
| `Caddyfile` | El dominio y `reverse_proxy evolution:8080` |
| `GUIA.md` | La guía en español, paso a paso (ver abajo) |

**La guía**, con los comandos sin comentarios para copiar y pegar:
1. La cuenta de Oracle Cloud y la región de origen.
2. La máquina: Ampere A1 con 1 OCPU y 3 GB, Ubuntu 24.04 y la llave SSH. Abrir los puertos 80 y 443 en la VCN y
   en `iptables`.
3. Docker.
4. Copiar `infra/whatsapp` y llenar `.env`. Las claves se crean con `openssl rand -hex 32`.
5. El DNS o sslip.io. `docker compose up -d`.
6. Crear la instancia con `curl`, usando la clave global:
   - el webhook a `<API>/api/whatsapp/webhook`, con la cabecera `x-webhook-secret` y sólo `MESSAGES_UPSERT`;
   - los ajustes `groupsIgnore`, `rejectCall` con `msgCall`, `readMessages: false`, `alwaysOnline: false` y
     `syncFullHistory: false`.
7. Escanear el QR en `/manager` con el celular del número aparte (WhatsApp Business).
8. Las claves:
   - en GitHub (Settings → Secrets): `EVOLUTION_API_URL`, `EVOLUTION_API_KEY` (el `hash` de la instancia) y
     `EVOLUTION_INSTANCE`;
   - en Lambda, las mismas y `WHATSAPP_WEBHOOK_SECRET`.
9. La prueba:
   - «Run workflow» del cron y el panel dice «Conectado»;
   - escribir «hola» al número y llega la respuesta automática;
   - escribir «BAJA» y llega la confirmación.
10. Qué hacer si Oracle recupera la máquina, si WhatsApp bloquea el número o para cambiar de número. Las
    actualizaciones: cambiar la etiqueta de la imagen, a mano.

## Comprobación contra la constitución

| Principio | ¿Cumple? | Cómo |
|---|---|---|
| I. Todo en español | Sí | Textos, mensajes, guía, código y pruebas |
| II. Privacidad | Sí | El mensaje no lleva el servicio, las notas, el precio ni nada clínico. El informe del cron sólo lleva cifras, y ntfy no lleva teléfonos ni nombres. Evolution no guarda historial. Los mensajes se borran a los 180 días. Se escribe sólo a quien aceptó, con la baja a mano |
| III. Decisiones de producto | Cambia una, con aprobación | El dueño eligió esto el 2026-12-09. Reemplaza «WhatsApp por API descartado» (2026-10-14) sólo para los recordatorios. Los demás avisos siguen con el mensaje ya escrito. Se anota en la constitución **1.58.0** (los dos repos) |
| IV. Se comprueba en local | Sí | Pruebas con un Evolution falso (`node:http`) y el recorrido del front con `dev:local`. El número real sólo en la prueba de la guía, con pacientes de prueba |
| V. Código compartido | Sí | Tipos y validación en el front, copiados con `sync:shared` |
| VI. Sencillo y barato | Sí | Sin librerías nuevas (`fetch` de Node). El envío va en el cron de GitHub. Lambda sólo recibe los pocos mensajes que llegan. Oracle es gratis. Los servicios externos (Oracle y Evolution) los aprobó el dueño. Sin cambios en la CSP: el front no habla con Evolution |
| VII. Diseño | Sí | Geist Mono, una gama, el estado con icono y texto, 44 px, claro y oscuro, 390 px y sin saltos |
| VIII. Módulos con límites | Sí | `src/modules/whatsapp` con su `index.ts`. Sin ciclos y `check:modules` sin avisos nuevos del módulo |
| Auditar todo | Sí | Quedan en la actividad, cada uno con su prueba: la marca del equipo, la casilla de la reserva, la baja por WhatsApp (en cada negocio) y el interruptor del super admin. Los envíos van a su lista, no a la actividad (son automáticos) |

## Pruebas

**Backend:** `tests/whatsapp-reminders.test.ts` y `tests/whatsapp-inbox.test.ts`, con un Evolution falso en un
puerto al azar que guarda cada petición. La espera entre mensajes se inyecta: las pruebas no esperan 15 s, pero
comprueban que se pidió.

- **Envío** (RF-001, RF-002, RF-005 y CE-001):
  - Sale sólo con las cuatro condiciones a la vez. No sale con:
    - un paciente que no aceptó;
    - un negocio no habilitado;
    - los recordatorios apagados;
    - el número desconectado;
    - el teléfono vacío.
  - Se respetan las horas de silencio y se salta si las confirmaciones están encendidas y la cita se agendó dentro
    de la ventana.
  - No se repite. Al mover la cita sale uno nuevo; al cancelarla antes de enviar, queda `skipped (cancelled)`; si ya
    empezó, `expired`.
- **Varios pacientes:** con el mismo teléfono sale un solo mensaje con los dos nombres; con teléfonos distintos,
  uno cada uno.
- **El texto** (RF-003): lleva el negocio, el día, la hora, el profesional, el enlace y la baja. No lleva el
  servicio, el precio ni las notas.
- **Errores:**
  - «Sin WhatsApp» queda `failed (no_whatsapp)` y no se reintenta.
  - Con el servidor caído, queda `pending`, el estado pasa a `disconnected` y el cambio sale una sola vez en el
    informe. Al volver, sale el cambio a `connected`.
- **Topes:** 12 por pasada, el diario y el aviso del tope una vez al día. Entre dos envíos, al menos 15 s.
- **Los emails** (RF-004 y CE-005): las pruebas de recordatorios por email pasan sin cambiar lo que comprueban.
- **Entrada de mensajes** (RF-010, RF-019 y CE-003):
  - responde 401 sin la cabecera o con otra;
  - ignora `fromMe`, los grupos y los estados;
  - «BAJA», «Stop.» y «no» quitan el consentimiento de las fichas con ese teléfono en dos negocios, con la
    confirmación y la actividad en cada uno;
  - «No puedo ir» recibe la respuesta automática con el contacto del negocio, y una sola vez al día.
- **Consentimiento** (RF-007 a RF-009 y RF-011):
  - la reserva con la casilla lo guarda en una ficha nueva o con el mismo teléfono, y no si el teléfono es otro;
  - sin la casilla, la ficha no cambia;
  - el equipo marca y desmarca, con la actividad; sin `clients.manage` recibe 403, y si el negocio no está
    habilitado, 409.
- **Super admin** (RF-012 y RF-013): el interruptor con su actividad y 403 para los demás; el estado.
- **Página de reservas:** `whatsapp.from` sólo si el negocio está habilitado y el número se conoce.
- **El resto:** la foto de rutas rehecha y revisada; `npm run typecheck`, `npm run check:modules` y `npm test`
  (las 84 suites más las nuevas).

**Front:**
- `npm run build`, `npm run lint` y los `check` de siempre.
- Un recorrido con Playwright en `dev:local` (capturas en el scratchpad), en claro y oscuro, a 390 y 1280 px:
  - la casilla en la reserva;
  - la marca en la ficha;
  - el interruptor y la tarjeta del super admin, con el estado simulado en la base local;
  - la nota en los avisos;
  - la lista de WhatsApp.

**Con el número real**, después de publicar y siguiendo la guía (CE-002, CE-003, CE-004 y CE-008): un negocio de
prueba y un paciente de prueba con el celular del dueño. Se comprueba:
- que llegan el email y el WhatsApp en la misma pasada;
- la baja;
- el aviso al apagar el servidor.

## Al publicar

1. **La migración 064**, como paso aparte (la aplica el dueño):

   ```
   npm run db:migrate
   ```

2. **El PR del backend** (`dev` → `main`). Sin las claves, nada cambia para nadie.
3. **El PR del front.**
4. **El servidor**, con `infra/whatsapp/GUIA.md`, y las claves en GitHub y en Lambda.
5. **La prueba con el número real** y el negocio de prueba.
6. **El super admin habilita los negocios**, uno por uno.

## Riesgos

- **WhatsApp puede bloquear el número** (riesgo aceptado por el dueño). Lo bajan los topes, el consentimiento y la
  baja. Si pasa: el panel dice «Desconectado», llega el aviso por ntfy y los emails siguen.
- **Oracle puede recuperar la máquina o no dar capacidad A1.** Con 3 GB la memoria no baja del 20 %. Si pasa:
  llega el aviso por ntfy y la guía dice cómo rehacerla. La alternativa es un VPS de USD 4–6 al mes, sólo si el
  dueño lo aprueba.
- **Lo no confirmado de Evolution** (research §1): el envoltorio del evento y las cabeceras del webhook. El cliente
  lee los dos formatos posibles, y la guía tiene un paso de prueba y el plan B del secreto en el camino.
- **Los JID `@lid` sin número:** Evolution 2.3.8 los cambia por el número si lo conoce. Si no, el mensaje se ignora
  y se cuenta en el registro (sin el JID). Esa persona tendría que pedir la baja al consultorio.
- **Si el equipo cambia el teléfono de la ficha, el consentimiento se queda.** El equipo sabe a qué número escribe.
  Se anota en la ayuda del interruptor.
- **El cron puede tardar más:** hasta unos 5 minutos en una pasada con 12 WhatsApp, siempre dentro de su tope de
  10. Las pasadas no se cancelan entre sí (`cancel-in-progress: false`): si una se alarga, la siguiente espera.
