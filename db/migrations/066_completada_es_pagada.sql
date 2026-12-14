-- Completada es pagada (spec 065, pedido del dueño el 2026-12-14): completar una cita la deja pagada, en todos los
-- negocios y sin interruptor. Quien no cobró lo indica con «Quitar el pago», como antes.
--
-- De dónde vino el pago: vacío es «a mano» (todos los pagos de antes de esta migración), 'completion' es «al
-- completarla» y 'backfill' son las completadas de antes, que esta migración marca. Sólo cuenta si paid_at tiene
-- fecha: no hay restricción entre las dos columnas para que el «Quitar el pago» del código anterior no falle en los
-- minutos entre esta migración y el código nuevo.
--
-- Para el negocio, las tres son «pagada». Para el paciente, sólo la puesta a mano es «Pago confirmado»: con las otras
-- sigue viendo las cuentas y puede subir el comprobante (opción A del dueño). Al salir de Completada («Corregir
-- estado»), se quita el pago con origen; el puesto a mano se conserva.
--
-- Se puede repetir sin efecto: sólo toca completadas sin pagar.
alter table appointments
  add column if not exists paid_origin text check (paid_origin in ('completion', 'backfill'));

-- Las completadas de antes, sin pagar, de todos los negocios: pagadas con la hora en que terminó la cita (en la zona
-- del negocio; 24:00 es la medianoche siguiente), sin tocar updated_at, porque para el paciente y el calendario la
-- cita no cambió.
with marked as (
  update appointments a
     set paid_at = (a.date + a.end_time) at time zone b.timezone,
         paid_origin = 'backfill'
    from businesses b
   where b.id = a.business_id
     and a.status = 'completed'
     and a.paid_at is null
  returning a.business_id, a.date
),
-- Una entrada por negocio en la actividad, del sistema y sólo con la cifra. La lista para deshacerlo está en
-- paid_origin = 'backfill', no en la actividad (que se limpia a los 5 meses). PostgreSQL ejecuta cada sentencia que
-- cambia datos dentro del WITH aunque nadie lea lo que devuelve.
logged as (
  insert into audit_logs (business_id, actor_id, actor_name, action, entity_type, entity_id, summary)
  select business_id, null, 'Agenda360', 'appointment.paid_backfill', 'business', business_id,
         case when count(*) = 1
              then 'Marcó como pagada 1 cita completada de antes: desde ahora, completar una cita la deja pagada.'
              else format('Marcó como pagadas %s citas completadas de antes: desde ahora, completar una cita la deja pagada.', count(*))
         end
    from marked
   group by business_id
)
-- Los meses ya guardados de la analítica del super admin (spec 057) contaban esas citas como no cobradas: se borran y
-- el cron los vuelve a preparar en su primera pasada después de las 06:00.
delete from analytics_month_snapshots
 where month in (select distinct date_trunc('month', date)::date from marked);
