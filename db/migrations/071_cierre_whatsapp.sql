-- El cierre del día por WhatsApp (spec 077, pedido del dueño el 2026-12-23): al terminar la jornada, el profesional recibe
-- sus citas sin marcar con los botones «Asistió», «Asistió, no pagó» y «No asistió». Sólo agrega un tipo de mensaje.
alter table whatsapp_team_messages
  drop constraint whatsapp_team_messages_kind_check,
  add constraint whatsapp_team_messages_kind_check
    check (kind in ('notice','agenda','reminder','reply','received','closing'));
