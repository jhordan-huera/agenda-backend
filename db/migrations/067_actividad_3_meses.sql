-- La actividad se guarda 3 meses (antes, 5; pedido del dueño el 2026-12-17). Los inicios y cierres de sesión siguen
-- 90 días y los accesos y cambios en la historia clínica, 5 años (quién vio o modificó datos de salud). La limpieza la
-- ejecuta el cron; las citas, los pacientes y los pagos no se tocan. La primera limpieza después de aplicar esta
-- migración borra las acciones de entre 3 y 5 meses.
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
                              end;
  get diagnostics deleted = row_count;
  perform set_config('agenda.audit_cleanup', 'off', true);
  return deleted;
end;
$$;
