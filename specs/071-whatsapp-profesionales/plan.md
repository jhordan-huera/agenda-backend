# Plan: avisos por WhatsApp a los profesionales (sin Meta y sin servidor)

**Spec**: [spec.md](./spec.md) · **Rama**: `dev` · **Fecha**: 2026-12-22

## Resumen

Un módulo nuevo, `src/modules/whatsapp-team`, manda por WhatsApp a los profesionales los mismos avisos que ya salen
por Telegram, más un recordatorio 1 hora antes de cada cita. El envío usa Baileys «a ratos», como en el prototipo:
cada pasada del cron de GitHub Actions carga la sesión cifrada desde la base, se conecta, lee lo recibido, envía y se
desconecta.

La vinculación también la hace el cron. El panel solo la pide y muestra el código, porque así no hace falta un token
nuevo ni que Lambda sostenga una petición larga. La API de Lambda nunca carga Baileys.

**Pasos del dueño:**
- la migración 068;
- el secreto `WHATSAPP_SESSION_KEY` en GitHub. Si `gh secret set` funciona, lo pongo yo.

## Contexto técnico

- **Baileys 7.2.3, fijado**, igual que en el prototipo, con `ignore-scripts`. Se importa con `await import("baileys")`
  solo dentro de la pasada, así la Lambda no lo carga al arrancar. Suma unos 3 MB al zip de Lambda, que pasa de unos
  9 a unos 12 MB, lejos del tope de 50 MB.
- **Pooler en modo transacción:** nada de `pg_advisory_lock` ni de SET de sesión. El cerrojo es una fila,
  `whatsapp_device.lease_until`.
- **Pruebas:** el transporte se puede cambiar (`WHATSAPP_TEAM_FAKE_DIR`). En las pruebas, uno falso escribe lo
  enviado y lee lo recibido en archivos JSON; la ruta real se prueba a mano con la sesión del prototipo.

## Constitución

- **I (SDD):** spec y plan; el dueño delegó la aprobación: «dejo todo el control… puedes agregar» (2026-12-22). ✓
- **II (privacidad):**
  - el paciente va a medias, como en Telegram;
  - los números se enmascaran en los registros;
  - la sesión va cifrada y el código de vinculación solo se ve en el panel del super admin. ✓
- **III:** la decisión nueva, WhatsApp para el equipo con el chip aparte, va en la constitución 1.64.0 de los dos
  repos. ✓
- **Auditoría:** vincular, desvincular, el interruptor y BAJA/ALTA. ✓
- **Migración antes del push**, y la aplica el dueño. ✓

## Datos (migración `068_whatsapp_equipo.sql`)

- **`whatsapp_device`**, una sola fila (`id = 1`):
  - `status`: `unlinked`, `link_requested`, `pairing`, `linked`, `unlink_requested` o `logged_out`;
  - `phone`, el número del chip;
  - `session`, cifrada en `v1.`;
  - `pairing_code` y `pairing_expires_at`;
  - `requested_by` y `requested_at`;
  - `linked_at`, `last_pass_at` y `last_error`;
  - `lease_until`, el cerrojo;
  - `updated_at`.
- **`businesses.whatsapp_team`**: booleano, `false` por defecto.
- **`whatsapp_team_opt_outs (phone pk, created_at)`**.
- **`whatsapp_team_messages`**:
  - `id`, `business_id`, `professional_id`, `appointment_id`;
  - `kind`: `notice`, `agenda`, `reminder` o `reply`;
  - `notice`, el tipo de aviso de Telegram;
  - `data` (jsonb) y `phone`, este solo en `reply`;
  - `dedupe_key` única;
  - `status`: `pending`, `sent`, `failed` o `skipped`;
  - `reason`, `attempts`, `created_at` y `sent_at`;
  - índice de pendientes.
  - El texto se arma al enviar, con la cita como esté en ese momento, igual que en Telegram. A los 30 días se borra.

## Diseño

1. **Poner en cola** (`team-queue.ts`):
   - `queueTeamNotice(db, input)` reemplaza a `queueTelegramNotice` en los 6 puntos de guardado. Llama a la de
     Telegram y luego inserta en `whatsapp_team_messages` si el negocio tiene `whatsapp_team`. Usa las mismas
     condiciones que Telegram (cita futura y nunca a quien hizo el cambio) y un savepoint propio.
   - `queueTeamAgendas(at)` y `queueTeamReminders(at)` corren en la pasada.
2. **El destino**: el celular del usuario de la agenda o, si falta, el teléfono del negocio. Se normaliza a dígitos
   internacionales: `09…` pasa a `5939…`, con el prefijo del país del negocio (Ecuador por defecto).
3. **Los textos** (`team-text.ts`):
   - los avisos salen de `noticeText` de Telegram, pasado de HTML a WhatsApp (`<b>` → `*`, sin `<code>` y
     desescapado), sin la línea de «confirmar aquí», más «⏳ *Por confirmar*: confírmala en el panel» y el enlace;
   - la agenda sale de `agendaMessage`, con el mismo paso a WhatsApp;
   - el recordatorio es propio: «⏰ *En 1 hora* · Negocio\nAna P. · Consulta\nHoy, 15:00 a 15:30\n<enlace>».
4. **La pasada** (`team-pass.ts`, `runWhatsAppTeamPass({ deadline })`), solo con `WHATSAPP_SESSION_KEY`:
   - Toma el cerrojo.
   - Si hay una vinculación pedida, vincula (ver 5). Si hay una baja pedida, cierra la sesión.
   - Si está vinculado y hay pendientes, o pasaron 30 minutos desde la última conexión:
     - se conecta;
     - lee lo recibido (BAJA, ALTA y lo demás);
     - envía con un tope de 200 por pasada y 1.000 al día, con 2 a 4 s entre mensajes;
     - comprueba el número con `onWhatsApp`;
     - descarta lo vencido;
     - guarda la sesión y se desconecta.
   - Con `loggedOut`, pasa a `logged_out`, borra la sesión y envía un aviso por ntfy.
5. **La vinculación** (`team-link.ts`):
   - empieza con credenciales nuevas;
   - al pedir el QR, llama a `requestPairingCode(phone)` y guarda el código, que vence en 3 minutos;
   - espera `open`, reconectando con 515;
   - se queda 25 s para la sincronización inicial;
   - guarda cifrado y pasa a `linked`, con la actividad.
   - Si el código vence, vuelve a `unlinked` con `last_error = 'codigo_vencido'`.
6. **El transporte** (`team-transport.ts`): la interfaz `connect → { send, received, close, logout }`. Hay una versión
   real con Baileys y otra falsa para las pruebas.
7. **El cron**: `runScheduledTasks` llama a la pasada después de Telegram, con su presupuesto y `.catch`. Cuando hay
   una vinculación pedida, va primero, para que el código aparezca enseguida. En el informe va el campo
   `whatsappTeam`. `cron.yml` pasa `WHATSAPP_SESSION_KEY`.
8. **La API del super admin**:
   - `GET /admin/whatsapp-team`: estado, número enmascarado, código si está emparejando, vencimiento, última pasada,
     pendientes, enviados hoy y negocios habilitados;
   - `POST /admin/whatsapp-team/link {phone}`;
   - `POST /admin/whatsapp-team/unlink`;
   - `PUT /admin/businesses/:id/whatsapp-team {enabled}`.
9. **El front**:
   - la tarjeta «WhatsApp del equipo» en /admin → Configuración: vincular, código, estado y desvincular;
   - mientras se espera el código o el emparejamiento, la tarjeta consulta cada 5 s;
   - la tarjeta «Avisos por WhatsApp al equipo» en la ficha del negocio;
   - los tipos compartidos.

## Pruebas

`tests/whatsapp-team.test.ts`, con el transporte falso y el cron de verdad:
- vincular: código, emparejamiento y vencido;
- la reserva nueva llega al número de la agenda, o al del negocio si falta;
- la agenda del día una sola vez, y el recordatorio de 1 hora una sola vez y no si la cita se creó con menos margen;
- un aviso vencido no sale;
- BAJA y ALTA;
- negocio no habilitado;
- `loggedOut`;
- los permisos: 403 a quien no es super admin;
- la actividad.

En el front, `check:*` y build. En local, una pasada real con la sesión del prototipo, enviando un mensaje de prueba
al celular del dueño.

## Riesgos

- **El bloqueo del chip:** lo aceptó el dueño.
- **La sesión desde las IP de GitHub:** se verá en producción con su negocio.
- **Que una vinculación deje esperando al cron unos 4 minutos:** pasa una sola vez y los emails salen antes.
