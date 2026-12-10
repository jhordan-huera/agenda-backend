# Plan de implementación: Soporte de Agenda360 por Telegram

**Rama**: `dev` · **Fecha**: 2026-12-09 · **Spec**: [spec.md](./spec.md) · **Depende de**: [spec 062](../062-avisos-telegram-profesional/plan.md)

**Sin migración propia.** La tabla nueva va en la misma `db/migrations/065_avisos_telegram.sql` de la 062: las dos
se publican juntas y así el dueño aplica una sola migración.

- **agenda-backend:**
  - `src/modules/telegram/telegram-support.ts`, nuevo;
  - el texto libre de `telegram-inbox.ts` va al soporte;
  - los mensajes del grupo de soporte;
  - `/soporte` en los comandos;
  - la variable `TELEGRAM_SUPPORT_CHAT_ID`;
  - las pruebas.
- **agenda-front:**
  - una línea en la tarjeta «Avisos por Telegram»: «¿Dudas? Escríbenos con /soporte en el mismo chat»;
  - la página de privacidad.
- **Al publicar:** junto con la 062. Sin `TELEGRAM_SUPPORT_CHAT_ID`, el bot responde que el soporte por Telegram no
  está disponible y lo demás funciona igual.

La referencia de los textos y del comportamiento es la prueba que aprobó el dueño: las funciones
`forwardToSupport` y `handleSupportGroup` de `telegram-prueba/bot.mjs`.

## Decisiones

- **El grupo se configura con una variable de entorno**, no con `/soporteaqui`. En la prueba, `/soporteaqui` elegía
  el grupo. En producción sólo responde con el identificador del grupo, y el dueño lo pone en
  `TELEGRAM_SUPPORT_CHAT_ID` (RF-011, RF-012). Así nadie puede convertir su propio grupo en el de soporte, aunque
  tenga su Telegram conectado.
- **El contenido no pasa por la base.** El bot usa `copyMessage` de Telegram: copia el mensaje del chat del
  profesional al grupo y la respuesta del grupo al chat, sin descargar el texto ni los archivos (RF-014). Sólo se
  guarda la relación entre el mensaje del grupo y el chat del profesional.
- **El webhook ya recibe `message`.** En los grupos, con el modo de privacidad del bot (el de siempre), Telegram sólo
  le manda los comandos y las respuestas a sus propios mensajes, que es justo lo que hace falta.
- **El texto libre deja de responder con la lista de comandos.** Ahora va al soporte. Un comando desconocido sigue
  recibiendo la lista, que ahora incluye `/soporte`.
- **Sin actividad.** No cambia datos del negocio (la regla «Auditar todo» es para acciones que cambian datos). Los
  registros llevan sólo el tipo y los ids.

## Diseño

### Base de datos (en la 065)

```sql
create table telegram_support_messages (
  support_message_id bigint not null,        -- el mensaje en el grupo de soporte (la línea y la copia)
  support_chat_id bigint not null,
  chat_id bigint not null,                   -- el chat del profesional
  professional_id uuid references professionals(id) on delete set null,
  business_id uuid references businesses(id) on delete set null,
  created_at timestamptz not null default now(),
  primary key (support_chat_id, support_message_id)
);
create index telegram_support_messages_chat_idx on telegram_support_messages (chat_id, created_at);
```

El conteo para el límite de 30 por hora sale de esta tabla, con `chat_id` y `created_at`. La confirmación «📨» se
manda si el chat no tiene filas en los últimos 10 minutos. Las dos cosas se cuentan sobre la línea con el nombre: una
fila por mensaje.

### Backend

- **`telegram-support.ts`:**
  - `forwardToSupport(chat, mensaje)`, para el profesional conectado:
    - envía la línea «💬 <nombre> · <negocio(s)>» al grupo y hace `copyMessage` del mensaje;
    - guarda las dos filas;
    - manda la confirmación como mucho una vez cada 10 minutos;
    - frena a partir de 30 por hora;
    - sin grupo configurado, avisa que no está disponible.
  - `handleSupportGroupMessage(mensaje)`:
    - en el grupo configurado, una respuesta a un mensaje guardado se le envía al profesional como «💬 Soporte de
      Agenda360»: el texto, o la línea más `copyMessage` si es foto o archivo;
    - después pone 👍 (`setMessageReaction`) o, si no se pudo, avisa en el grupo por qué (bloqueado, desconectado,
      mensaje viejo);
    - en cualquier grupo, `/soporteaqui` responde con el id del grupo y cómo usarlo;
    - todo lo demás se ignora.
- **`telegram-inbox.ts`:**
  - los mensajes de grupo van a `handleSupportGroupMessage`;
  - en el chat privado, `/soporte` da la explicación y el texto libre o los archivos de un chat conectado van a
    `forwardToSupport`;
  - los comandos de la 062 no cambian.
- **`telegram-setup.ts`:** suma `/soporte` («Escribir al soporte de Agenda360») a `setMyCommands`. El cron ya
  vuelve a poner los comandos si cambian.
- **La purga:** en la del cron, se borran las filas de más de 30 días.
- **`src/config.ts`:**
  - `TELEGRAM_SUPPORT_CHAT_ID`, opcional, un número entero negativo de grupo;
  - en `config.telegram.supportChatId`;
  - documentado en el README y en `cron.yml`.

### Front

- En `src/features/telegram/telegram-card.tsx`, con vínculo: «¿Dudas con Agenda360? Escríbenos con /soporte en el
  mismo chat».
- En `src/pages/privacy-page.tsx`, sección 8:
  - el soporte por Telegram pasa por sus servidores;
  - Agenda360 no guarda los mensajes;
  - no se deben enviar datos clínicos.

## Comprobación contra la constitución

| Regla | Cómo se cumple |
|---|---|
| Sin datos de pacientes fuera del panel | El bot pide no enviar datos clínicos. Agenda360 no guarda los mensajes, y la privacidad lo dice |
| Auditar cada acción nueva que cambia datos | No cambia datos del negocio: no lleva actividad |
| Sin nombres en los registros | Sólo tipos e ids |
| El sistema no cambia | Los avisos, los comandos y «Confirmar» siguen iguales. Sólo cambia la respuesta al texto libre |

## Pruebas (en `tests/telegram.test.ts`, con Telegram falso)

- **Del profesional al grupo:**
  - el texto libre de un conectado va al grupo, con la línea y la copia;
  - se guardan las dos filas;
  - la confirmación sale una sola vez en 10 minutos;
  - el mensaje 31 de la hora se frena;
  - un chat sin conexión no llega al grupo;
  - sin `TELEGRAM_SUPPORT_CHAT_ID`, sale el aviso de no disponible.
- **Del grupo al profesional:**
  - una respuesta en el grupo llega al chat correcto, con texto y con foto (por `copyMessage`), y lleva 👍;
  - responder a la línea con el nombre también llega;
  - si el profesional bloqueó el bot (403), se avisa en el grupo;
  - un mensaje de más de 30 días: se avisa en el grupo;
  - un mensaje que no responde a nadie: no hace nada.
- **Los grupos:**
  - otro grupo: no se lee;
  - `/soporteaqui` responde con el id y no cambia la configuración.
- **Lo demás:**
  - `/soporte` da la explicación;
  - un comando desconocido da la lista con `/soporte`;
  - la purga a los 30 días;
  - las pruebas de la 062 siguen igual.

## Al publicar (con la 062)

1. El dueño crea el grupo de soporte en Telegram, agrega a @agenda360bot y escribe `/soporteaqui`.
2. Pone ese id en `TELEGRAM_SUPPORT_CHAT_ID`, en la Lambda y en los secretos de GitHub.
3. Desde un profesional conectado, escribe al bot y responde desde el grupo.
