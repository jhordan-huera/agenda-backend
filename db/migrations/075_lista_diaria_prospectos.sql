-- La lista del día de los prospectos y su aviso de la mañana (spec 079).

-- 1. Lo que se configura: hasta 10 al día y 5 nuevos, con aviso a las 9:00 de lunes a sábado (0 es domingo). `notified_on`: el
-- último día que se avisó, para que salga una sola vez. Los contactos siguen en su Excel o en la hoja de Google.
alter table prospects_options add column notified_on date;
update prospects_options
   set options = options || '{"daily": {"limit": 10, "maxNew": 5, "notify": true, "time": "09:00", "days": [1, 2, 3, 4, 5, 6]}}'::jsonb
 where not options ? 'daily';

-- 2. La campana del super admin acepta prospects_today: sólo cuántos, sin nombres. Los dos check se quitan y se vuelven a crear.
alter table panel_notices
  drop constraint panel_notices_kind_check,
  drop constraint panel_notices_scope_check;

alter table panel_notices
  add constraint panel_notices_kind_check check (kind in (
    'booking', 'receipt', 'patient_confirm', 'patient_cancel', 'new_appointment', 'unclosed', 'evening_summary', 'morning_summary',
    'waitlist_joined', 'waitlist_slot', 'survey_low',
    'new_business', 'plan_request', 'account_security', 'login_attack', 'reminders_sent', 'billing_receipt', 'prospects_today'));

-- Los once del negocio con negocio, los siete de la plataforma sin él (y con su texto).
alter table panel_notices
  add constraint panel_notices_scope_check check (
    (kind in ('booking', 'receipt', 'patient_confirm', 'patient_cancel', 'new_appointment', 'unclosed', 'evening_summary', 'morning_summary',
              'waitlist_joined', 'waitlist_slot', 'survey_low')
      and business_id is not null and title is null and body is null and url is null)
    or (kind in ('new_business', 'plan_request', 'account_security', 'login_attack', 'reminders_sent', 'billing_receipt', 'prospects_today')
      and business_id is null and title is not null and body is not null and url is not null)
  );
