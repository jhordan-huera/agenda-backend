-- Lo de /admin → Prospectos ya no se anota en la actividad (pedido del dueño el 2026-12-23). La limpieza que ejecuta el cron
-- borra lo que se había anotado; en lo demás sigue igual que en la migración 067: 3 meses, las sesiones 90 días y la historia
-- clínica 5 años. Los prospectos no se tocan: están en su Excel o en la hoja de Google.
create or replace function purge_audit_logs() returns integer
language plpgsql as $$
declare
  deleted integer;
begin
  perform set_config('agenda.audit_cleanup', 'on', true);
  delete from audit_logs
   where created_at < now() - case entity_type
                                when 'session' then interval '90 days'
                                when 'clinical_record' then interval '5 years'
                                else interval '3 months'
                              end
      or starts_with(action, 'platform.prospects_');
  get diagnostics deleted = row_count;
  perform set_config('agenda.audit_cleanup', 'off', true);
  return deleted;
end;
$$;
