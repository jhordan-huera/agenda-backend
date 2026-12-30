-- Primeros pasos de un negocio nuevo y «Pagaré en la consulta» (spec 082).

-- 1. «Primeros pasos» en Inicio. Tres de los cuatro se saben por los datos (el logo, un servicio con precio y una cita); compartir el enlace,
-- no: se anota la primera vez. first_steps_closed_at: ocultaron la lista. Los negocios que ya tienen citas no la ven.
alter table businesses add column first_steps_link_at timestamptz;
alter table businesses add column first_steps_closed_at timestamptz;
update businesses b set first_steps_closed_at = now() where exists (select 1 from appointments a where a.business_id = b.id);

-- 2. A los cuántos días sin ninguna cita se avisa al super admin de un negocio nuevo (0: no se avisa), y cuándo se le avisó: una sola vez.
alter table businesses add column stalled_notified_at timestamptz;
alter table platform_settings add column stalled_business_days smallint not null default 3 check (stalled_business_days between 0 and 30);

-- 3. «Pagaré en la consulta»: el paciente lo elige en su enlace de pago y deja de recibir los recordatorios de esa cita. El super admin lo
-- apaga en los negocios que exigen el pago antes. Sólo cuenta con «Pedir el comprobante de pago» encendido.
alter table businesses add column payment_at_visit boolean not null default true;
alter table appointments add column pay_at_visit_at timestamptz;

-- 4. La campana del super admin acepta business_stalled: el nombre del negocio y los días. Los dos check se quitan y se vuelven a crear.
alter table panel_notices
  drop constraint panel_notices_kind_check,
  drop constraint panel_notices_scope_check;

alter table panel_notices
  add constraint panel_notices_kind_check check (kind in (
    'booking', 'receipt', 'patient_confirm', 'patient_cancel', 'new_appointment', 'unclosed', 'evening_summary', 'morning_summary',
    'waitlist_joined', 'waitlist_slot', 'survey_low',
    'new_business', 'plan_request', 'account_security', 'login_attack', 'reminders_sent', 'billing_receipt', 'prospects_today',
    'business_stalled'));

-- Los once del negocio con negocio, los ocho de la plataforma sin él (y con su texto).
alter table panel_notices
  add constraint panel_notices_scope_check check (
    (kind in ('booking', 'receipt', 'patient_confirm', 'patient_cancel', 'new_appointment', 'unclosed', 'evening_summary', 'morning_summary',
              'waitlist_joined', 'waitlist_slot', 'survey_low')
      and business_id is not null and title is null and body is null and url is null)
    or (kind in ('new_business', 'plan_request', 'account_security', 'login_attack', 'reminders_sent', 'billing_receipt', 'prospects_today',
                 'business_stalled')
      and business_id is null and title is not null and body is not null and url is not null)
  );
