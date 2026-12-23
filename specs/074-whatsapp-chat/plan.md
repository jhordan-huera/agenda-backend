# Plan: los mensajes del WhatsApp del equipo, como un chat

**Spec**: [spec.md](./spec.md) · **Rama**: `dev` · **Fecha**: 2026-12-23

## Resumen

`whatsapp_team_messages` ya tiene una fila por mensaje. Se le suma el texto (`body`) al enviar y las filas de lo recibido.
Dos rutas de lectura las devuelven por agenda, y una página nueva las muestra como un chat.

## Constitución

- **I (SDD):** spec, plan y tareas antes del código; reporte al final. ✓
- **II (privacidad):** sólo el super admin; número tapado, pacientes a medias, 30 días, nada en el registro del cron. ✓
- **III (UI):** regla nueva (la página «WhatsApp» como chat, con los colores del panel). Versión 1.67.0 en los dos repos. ✓
- **Auditoría:** sólo lectura; no va a la actividad. ✓

## Diseño

### Backend

1. **Migración 069:** `body text`; `received` en los `check` de `kind` y `status`; índice por agenda y fecha.
2. **`team-transport.ts`:** `IncomingMessage` suma `id` y `at` (la hora en que se escribió).
3. **`team-pass.ts`:**
   - `finish` guarda el texto (también el de uno que falló);
   - `handleReceived` busca la agenda del número (`agendaOfPhone`), guarda el mensaje y ata la respuesta automática a ese
     chat.
4. **`team-chats.ts` (nuevo):** `teamChats` (las agendas con su último mensaje) y `teamConversation` (hasta 300 mensajes; de
   los que están en cola, el texto que saldría ahora).
5. **Rutas:** `GET /admin/whatsapp-team/chats` y `GET /admin/whatsapp-team/chats/:professionalId`.

### Front

1. Tipos, llamadas, claves y hooks; se recargan solos cada 2 minutos (el chip pasa cada 10).
2. `src/features/admin/whatsapp-chat/`: `chat-text.ts` (negritas, etiquetas, motivos y días; sin React), la lista y la
   conversación.
3. `src/pages/admin/admin-whatsapp-page.tsx` en `/admin/whatsapp`; `?chat=<agenda>` abre uno. Menú «WhatsApp» en Sistema y
   un enlace desde la tarjeta de Configuración.
4. `scripts/check-whatsapp-chat.ts`.

## Pruebas

- `tests/whatsapp-team.test.ts`: permisos; el texto guardado es el enviado; en cola con su texto; el que falló, con su
  motivo; la respuesta de un profesional guardada una vez, con su hora; la de un desconocido, no; una foto; BAJA.
- `api-routes`, `database-stats`, `typecheck`, `check:modules` y `npm test`.
- Front: `tsc -b`, `check:*`, oxlint, build y recorrido en computador y celular.

## Publicación

Migración 069 antes de fusionar. Después el backend y el front.
