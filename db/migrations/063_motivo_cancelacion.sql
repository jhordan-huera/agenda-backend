-- El motivo de la cancelación de una cita (spec 058, pedido del dueño el 2026-12-08): por qué se canceló, una nota
-- opcional, quién la canceló y cuándo.
--
-- El equipo elige el motivo de una lista fija al cancelar desde la ficha, al cancelar «ésta y las siguientes» y al
-- corregir a «Cancelada»; el paciente puede elegir uno de la suya en «Tu cita», sin obligación. Es interno: no va en
-- los emails, las copias, los avisos ni las invitaciones.
--
-- Sólo una cita cancelada tiene estos datos. Si deja de estar cancelada se quitan (la actividad conserva el motivo).
-- Las citas canceladas antes de esta migración quedan sin ellos: no se rellena nada.
alter table appointments
  -- Quién canceló: 'team' (el panel) o 'patient' (desde «Tu cita»).
  add column cancel_source text check (cancel_source in ('team', 'patient')),
  -- El código del motivo (src/shared/lib/constants/appointment-status.ts); el paciente puede no elegir ninguno.
  add column cancel_reason text,
  -- La nota opcional, de hasta 300 caracteres. No se copia a la actividad: la puede escribir el paciente.
  add column cancel_note text check (char_length(cancel_note) <= 300),
  -- El nombre de quien canceló, como en la actividad, porque el miembro puede dejar el equipo.
  add column cancelled_by_name text,
  add column cancelled_at timestamptz,
  -- Sin «Cancelada», nada de esto.
  add constraint appointments_cancel_only_cancelled check (
    status = 'cancelled' or (
      cancel_source is null and cancel_reason is null and cancel_note is null
      and cancelled_by_name is null and cancelled_at is null
    )
  ),
  -- Con quién canceló, siempre su nombre y la hora; sin él, nada más.
  add constraint appointments_cancel_complete check (
    case
      when cancel_source is null then
        cancel_reason is null and cancel_note is null and cancelled_by_name is null and cancelled_at is null
      else cancelled_by_name is not null and cancelled_at is not null
    end
  ),
  -- El equipo, siempre con un motivo de su lista; el paciente, con uno de la suya o sin motivo.
  add constraint appointments_cancel_reason_valid check (
    cancel_source is null
    or (cancel_source = 'team'
        and cancel_reason in ('patient_notified', 'professional_unavailable', 'rescheduled', 'other'))
    or (cancel_source = 'patient'
        and (cancel_reason is null
             or cancel_reason in ('cannot_attend', 'prefers_other_date', 'not_needed', 'other')))
  );
