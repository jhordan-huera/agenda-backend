-- Los mensajes del WhatsApp del equipo como un chat (spec 074): el texto que se envió y lo que responden los
-- profesionales de los negocios habilitados. Sólo lo ve el super admin y se borra a los 30 días, como la cola.
alter table whatsapp_team_messages add column body text;      -- el texto tal como salió o llegó; null en los de antes

alter table whatsapp_team_messages
  drop constraint whatsapp_team_messages_kind_check,
  add constraint whatsapp_team_messages_kind_check check (kind in ('notice','agenda','reminder','reply','received')),
  drop constraint whatsapp_team_messages_status_check,
  add constraint whatsapp_team_messages_status_check check (status in ('pending','sent','failed','skipped','received'));

create index whatsapp_team_messages_chat_idx on whatsapp_team_messages (professional_id, created_at desc)
  where professional_id is not null;
