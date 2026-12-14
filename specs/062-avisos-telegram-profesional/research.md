# Investigación: Avisos al profesional por Telegram

**Spec**: [spec.md](./spec.md) · **Fecha**: 2026-12-09

Se partió de dos fuentes:
- La prueba que el dueño validó el 2026-12-09, con el bot @agenda360bot, la base local y su iPhone. Fue un programa
  fuera del repo.
- La revisión del código de los dos repos.

## 1. Cómo llegan los mensajes del bot: webhook a la Lambda

- **Decisión:** Telegram llama a `POST /api/telegram/webhook` de la Lambda, con la cabecera
  `X-Telegram-Bot-Api-Secret-Token`. No se usa la espera larga (`getUpdates`).
- **Por qué:**
  - la Lambda no puede tener un proceso esperando;
  - el webhook no cuesta nada mientras nadie escribe;
  - la Function URL ya tiene https válido.

  En la prueba, la espera larga frenaba los envíos: tardaban de 11 a 56 s. Con una conexión aparte bajó a 0,7 s. En
  producción ese problema no existe.
- **Cómo se protege:** como la entrada de WhatsApp (`src/modules/whatsapp/routes.ts`):
  - comparación con `timingSafeEqual`;
  - 401 si falta o no coincide;
  - va antes de `requireAjaxHeader`;
  - en la Lambda, una excepción más en la guardia del proxy (`src/app.ts`), junto a `/api/whatsapp/webhook`.
- **Lo que pide Telegram** (documentación de la Bot API):
  - https en el puerto 443, como la Function URL;
  - la clave, de 1 a 256 caracteres, sólo con `A-Z a-z 0-9 _ -`;
  - responder 2XX enseguida, porque si no, Telegram reintenta. Guarda los mensajes un máximo de 24 horas.
  - `getWebhookInfo` muestra el último error y cuántos mensajes esperan.
- **Descartado:**
  - la espera larga desde el cron, que avisa con 10 minutos de retraso;
  - un servidor aparte, que tiene costo y que el dueño no quiere.

## 2. Dónde se engancha cada aviso

En el backend no hay un despachador central. La campana y el push se llaman desde cada acción (`src/services/push-notices.ts`).
Telegram se engancha en los mismos sitios, y en dos más que hoy no avisan a nadie.

| Suceso | Dónde |
|---|---|
| Reserva online | `public-booking-service.ts`, junto a `notifyOnlineBooking` (:670) |
| Cita del panel | `appointment-service.ts` `create`, junto a `notifyNewAppointment` (:222) |
| Serie nueva | `appointment-series-service.ts`, junto a `notifyNewSeries` (:284). Un solo aviso |
| Cita movida | `appointment-service.ts` `update`, donde calcula `rescheduled` (:286). Hoy no avisa |
| Pasa a otra agenda | `appointment-service.ts` `update`, cuando cambia `professionalId` |
| Cancelada por el equipo | `appointment-status.ts` `saveStatusChange`, con `cancelled`. Hoy no avisa |
| Serie cancelada | `appointment-series-service.ts` `cancelFollowing` (:310). Un solo aviso |
| Cancelada por el paciente | `appointment-status.ts`, junto a `notifyPatientCancel` (:162) |
| El paciente confirmó | `appointment-page-service.ts`, junto a `notifyPatientConfirmed` (:214) |
| Comprobante | `payment-service.ts`, junto a `notifyReceipt` (:266) |

- **Decisión:** una sola función, `queueTelegramNotice(db, aviso)`, que el módulo `telegram` exporta por su
  `index.ts`. Guarda una fila en la cola dentro de la transacción, en un savepoint como `aviso_panel`: si falla,
  la acción sigue.
- **Por qué:** es el mismo patrón que la campana y el push. Si la transacción se deshace, el aviso tampoco sale.
- **Descartado:** leer `audit_logs` desde el cron, como en la prueba. Avisa hasta 10 minutos tarde y ata el aviso
  al texto de la actividad.

## 3. Cuándo sale el mensaje: antes de responder, y el cron reintenta

- **Cómo se envía en cada entorno.** La Lambda congela la ejecución al responder (`src/app.ts:96-105`). Por eso:
  - **en la Lambda**, `flushTelegramDelivery()` se suma al `Promise.all` que espera los emails, ntfy y el push antes
    de que salga la respuesta, con un presupuesto de 4 s;
  - **en Vercel**, va con `waitUntil`;
  - **en local**, sale enseguida, como el push.
- **Qué hace el cron:** envía lo que quedó en la cola (`runTelegramPass`), para los fallos o los envíos que no
  alcanzaron. Lo que ya no tiene sentido se descarta: la cita empezó o el vínculo ya no existe.
- **Por qué:** el aviso llega en un segundo, como pidió el dueño, y nunca se pierde por un corte de Telegram. Si
  Telegram tarda, la acción en el panel espera como mucho 4 s.
- **Errores de Telegram:**

  | Error | Qué se hace |
  |---|---|
  | 429 | Se respeta `retry_after`. El límite es 1 mensaje por segundo por chat y unos 30 por segundo en total |
  | 403 «bot was blocked by the user» o «user is deactivated» | Se borra el vínculo y queda en la actividad |
  | 400 «chat not found» | Se borra el vínculo y queda en la actividad |
  | Cualquier otro | Se reintenta |

  Se compara también el texto, porque Telegram avisa que el número de error puede cambiar.

## 4. El enlace con un código de un solo uso

- **Decisión:**
  - el panel pide un código (`POST`), que se guarda **cifrado con SHA-256**;
  - vence en 15 minutos;
  - el enlace es `https://t.me/<bot>?start=<código>`;
  - el código tiene 32 caracteres en base64url. El `/start` de Telegram admite hasta 64, sólo con
    `A-Z a-z 0-9 _ -`.

  Al usarse, se borra y el chat queda unido a esa ficha.
- **Por qué:** igual que la contraseña temporal de la spec 054, la base nunca guarda algo que sirva para unirse.
- **Una ficha, un chat:** volver a vincular reemplaza al anterior. Un chat sí puede estar en varias fichas, una por
  negocio.

## 5. La suscripción al calendario

- **Lo que se aprendió en la prueba:**
  - en el iPhone, un enlace a un `.ics` de una cita se **descarga**, tanto desde el navegador de Telegram como desde
    Safari, y el dueño no lo quiere;
  - `webcal://` abre el Calendario con «Suscribirse», sin archivos. El dueño lo eligió.
- **Decisión:** `GET /api/calendar/:token.ics` (fuera de `/api/public`, ver el plan), con un evento por cita, sin `METHOD:REQUEST` ni asistentes.
  - Se reutilizan `escapeIcsText` y `foldIcsLine` de `src/services/calendar-invites.ts`.
  - El nombre va con `shortName` y `joinNames`.
  - El calendario se llama `X-WR-CALNAME: Agenda360 · <negocio>`.
  - Lleva `REFRESH-INTERVAL` y `X-PUBLISHED-TTL` de 15 minutos. Es sólo una sugerencia: Apple no documenta que
    iOS los respete (los reportes dicen que no), y quien manda es el ajuste «Obtener datos» del iPhone.
  - Las canceladas **se quitan** del archivo, en vez de marcarlas `STATUS:CANCELLED`. Ni Apple ni Google
    documentan cómo muestran ese estado en un calendario suscrito, y en la prueba quitarlas funcionó.
  - Lleva la alarma de 1 hora antes que tenía la prueba (`VALARM`), pero no se cuenta con ella: iOS y macOS pueden
    quitar las alarmas de los calendarios suscritos. El aviso que importa es el de Telegram.
  - Responde a `GET` y a `HEAD`, porque el iPhone puede verificar el enlace con `HEAD` antes de suscribirse.
  - El enlace lleva un token y no depende de la IP ni de cookies, porque puede leerlo iCloud y no el teléfono.
- **La dirección es la de la app** (`config.appUrl`, por el proxy de la web), no la Function URL:
  - la Lambda sólo responde al proxy;
  - el dominio de la app no cambia si se cambia la Lambda.

  Telegram no acepta `webcal://` en los botones: sólo `http(s)` y `tg://`, según el código de TDLib. Por eso el
  botón de `/calendario` lleva a una página de la web (`/calendario/:token`), y esa página decide según el aparato:
  - **iPhone:** pasa a `webcal://…` (en la prueba, el Calendario se abrió directo);
  - **Android:** abre Google Calendar con la suscripción
    (`https://calendar.google.com/calendar/r?cid=<enlace webcal>`) y avisa que Google la actualiza cada algunas
    horas. Hay que probarlo en un Android de verdad;
  - **computadora:** muestra el QR para abrirlo con el celular.
- **Los avisos de cita no traen botón de calendario** (decisión del dueño, 2026-12-09: «ya se conecta solo con el
  calendario cuando ya se aprueba»). El botón queda en el menú del bot y en el panel.
- **«Conectado»:** el token se guarda en la ficha (`professionals.calendar_feed_token`). La última lectura se
  guarda en `calendar_feed_read_at`, como mucho una vez por hora, y el panel la muestra («Tu calendario la leyó hace
  10 minutos»).
- **Descartados:**
  - el botón de calendario en cada aviso (de Google en Android, o el `.ics`): el dueño lo quitó;
  - el `.ics` por cita, que se descarga;
  - el evento de WhatsApp, que necesita el servidor pausado;
  - la conexión directa con Google, parada.

## 6. Privacidad

- El paciente va a medias, con `shortName`, en los avisos, la agenda, los comandos y el calendario. Lo pide la
  constitución para las invitaciones de calendario y los avisos al celular.
- No se muestran el motivo ni la nota de la cancelación (spec 058), ni el contacto, las notas, el precio ni nada
  clínico.
- La cola (`telegram_messages`) guarda el tipo, el estado y datos sin nombres (la fecha y la hora de antes, y quién
  lo hizo). El texto se arma al enviar, con el estado de ese momento.
- En los registros sólo van el tipo y los identificadores. Nunca el `chat_id` junto a un nombre.

## 7. El bot se configura solo

- **Decisión:** en cada pasada, el cron compara `getWebhookInfo` con lo esperado. Si no coincide, llama a
  `setWebhook` (con la clave y `allowed_updates: ["message","my_chat_member"]`), `setMyCommands` y
  `setMyDescription`. Una vez que quedó bien, no vuelve a llamar.
- **Por qué:** el dueño sólo pone las claves; no tiene que correr ningún comando.
- **Detalle:** al poner el webhook, la prueba local deja de recibir mensajes, porque Telegram no permite las dos
  cosas a la vez. Hay que detenerla antes de publicar.

## 8. Sin dependencias nuevas

- **Backend:** `fetch` para la Bot API, el `.ics` propio y `node:crypto`.
- **Front:** el QR con `uqr`, que ya está (spec 052 y la verificación en dos pasos). Los enlaces a `t.me` y a
  `webcal://` no los frena la CSP: no hay directiva de navegación, y el precedente son los enlaces a `wa.me`.
