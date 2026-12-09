import { appointmentColumns } from "../../core/db/columns.ts";
import { one, type Db } from "../../core/db/pool.ts";
import { findOwned } from "../../core/db/find-owned.ts";
import { AppError } from "../../core/http/errors.ts";
import { offersService } from "../../shared/lib/availability.ts";
import { BLOCKING_STATUSES, cancelReasonLabel } from "../../shared/lib/constants/appointment-status.ts";
import { formatTimeRange, joinNames } from "../../shared/lib/format.ts";
import { addMinutesToTime } from "../../shared/lib/time.ts";
import { appointmentSchema, teamCancelSchema } from "../../shared/lib/validations/appointment.ts";
import type {
  Appointment,
  AppointmentCancelDetails,
  AppointmentStatus,
  Client,
  HomeVisitAddress,
  Service,
} from "../../shared/types/index.ts";
import { clientNamesOf } from "../../core/people.ts";
import type { AppointmentForAudit } from "../../core/audit-changes.ts";
import { parseInput } from "../../core/context.ts";
import { isRescheduled } from "../../services/notifications.ts";
import { assertAppointmentLimit } from "../../core/plan-limits.ts";
import { findProfessional } from "../../services/professional-service.ts";

/**
 * Cómo se arma y se guarda una cita: los datos del formulario comprobados, que no choque con otra, el cupo del plan, el
 * motivo de la cancelación y la cita con los nombres que muestra la actividad. Lo usan el servicio de citas, los cambios
 * de estado y las citas que se repiten.
 */

/**
 * Otra cita activa del mismo profesional que se solapa con esta (intervalos semiabiertos: 09:00–10:00 y
 * 10:00–11:00 no chocan). Dos profesionales sí pueden atender a la misma hora.
 */
export async function assertNoConflict(db: Db, appointment: Appointment) {
  if (!BLOCKING_STATUSES.has(appointment.status)) return;
  const conflict = await one<Pick<Appointment, "startTime" | "endTime">>(
    db,
    `select start_time as "startTime", end_time as "endTime" from appointments
      where business_id = $1 and professional_id = $6 and date = $2 and id <> $3
        and status in ('pending', 'confirmed', 'completed')
        and start_time < $5::time and $4::time < end_time
      order by start_time
      limit 1`,
    [
      appointment.businessId,
      appointment.date,
      appointment.id,
      appointment.startTime,
      appointment.endTime,
      appointment.professionalId,
    ],
  );
  if (conflict) {
    throw new AppError(
      "conflict",
      `Ya existe una cita de ${formatTimeRange(conflict.startTime, conflict.endTime)} ese día en esa agenda.`,
    );
  }
}

/** El profesional tiene que atender el servicio de la cita (como en el formulario y en la página de reservas). */
export async function assertOffersService(db: Db, businessId: string, professionalId: string, serviceId: string) {
  const professional = await findProfessional(db, businessId, professionalId);
  if (offersService(professional, serviceId)) return;
  const service = await one<{ name: string }>(db, "select name from services where id = $1", [serviceId]);
  throw new AppError("validation", `${professional.displayName} no atiende ${service?.name ?? "ese servicio"}: elige otro profesional.`);
}

/**
 * La fecha y hora de la cita se fijan de nuevo (scheduled_at, ver runReminderJob): al moverla, al
 * cambiarle algo que se le avisa al paciente o al reactivarla. Un recordatorio que estuviera en cola
 * deja de valer (era de la versión anterior) y puede salir otro.
 */
export const resetsSchedule = (before: Appointment, after: Appointment) =>
  (before.status === "cancelled" && after.status !== "cancelled") || isRescheduled(before, after);

/** Una cita pasa a ocupar cupo del plan si se reactiva o se mueve a otro mes. */
export async function assertLimitOnChange(db: Db, before: Appointment, after: Appointment) {
  if (after.status === "cancelled") return;
  if (before.status === "cancelled" || before.date.slice(0, 7) !== after.date.slice(0, 7)) {
    await assertAppointmentLimit(db, after.businessId, after.date, after.id);
  }
}

/** Los datos de una cita del formulario, con el paciente y el servicio comprobados (también los de una serie, spec 011). */
export async function buildAppointmentFields(db: Db, businessId: string, input: unknown) {
  const data = parseInput(appointmentSchema, input);
  await findOwned<Client>(db, "clients", "id", businessId, data.clientId, "El cliente seleccionado no existe.");
  await findOwned<Service>(db, "services", "id", businessId, data.serviceId, "El servicio seleccionado no existe.");
  return {
    clientId: data.clientId,
    /** undefined: el formulario no la trajo (un front anterior); ver resolveExtraClients. */
    requestedExtraClientIds: data.extraClientIds,
    serviceId: data.serviceId,
    date: data.date,
    startTime: data.startTime,
    endTime: addMinutesToTime(data.startTime, data.durationMinutes),
    status: data.status,
    notes: data.notes,
    price: data.price,
    homeVisit: data.homeVisit,
    isVirtual: data.isVirtual,
    /** Vacío: sin elegir (ver resolveAppointmentProfessional). */
    requestedProfessionalId: data.professionalId,
    /** El motivo si la cita pasa a «Cancelada» (spec 058, ver cancelDetailsFor). */
    requestedCancel: data.cancel,
  };
}

/** jsonb: el lugar de una visita a domicilio (o null si es en el local). */
export const homeVisitJson = (visit: HomeVisitAddress | null) => (visit ? JSON.stringify(visit) : null);

/**
 * Guarda los campos editables de una cita y devuelve la fila actualizada. `rescheduled`: la fecha y
 * hora se fijaron de nuevo (ver resetsSchedule).
 * Otro paciente principal (spec 010): la cita recibe un enlace nuevo (`payment_token`, el del pago y
 * el de «Tu cita») y pierde su «Confirmo que voy». Así quien deja de ser el paciente no puede ver ni
 * cancelar la cita de otro con su enlace viejo. En el `set`, `client_id` es el valor anterior. Unir a
 * la ficha (confirmClaim) no pasa por aquí: es la misma persona y conserva los dos.
 * La base borra sola la confirmación si cambian la fecha, la hora o el profesional, o si se cancela
 * (migración 037). La de las otras personas la borra un trigger `after`, que corre después del
 * `returning`: por eso la cita se vuelve a leer al final.
 * El motivo de la cancelación (spec 058) sale de `cancelDetails` (ver cancelDetailsFor) y sólo queda en una
 * cita cancelada: con otro estado se borra, y la actividad conserva el motivo. `at` vacío: ahora.
 */
export async function saveAppointment(db: Db, appointment: Appointment, rescheduled: boolean): Promise<Appointment> {
  const cancel = appointment.status === "cancelled" ? (appointment.cancelDetails ?? null) : null;
  await db.query(
    `update appointments
        set client_id = $2, service_id = $3, date = $4, start_time = $5, end_time = $6,
            status = $7, notes = $8, price = $9, home_visit = $10, professional_id = $11, is_virtual = $12,
            scheduled_at = case when $13 then now() else scheduled_at end,
            cancel_source = $14, cancel_reason = $15, cancel_note = $16, cancelled_by_name = $17,
            cancelled_at = case when $14::text is null then null else coalesce($18::timestamptz, now()) end,
            payment_token = case when client_id is distinct from $2::uuid then replace(gen_random_uuid()::text, '-', '') else payment_token end,
            client_confirmed_at = case when client_id is distinct from $2::uuid then null else client_confirmed_at end,
            updated_at = now()
      where id = $1`,
    [
      appointment.id,
      appointment.clientId,
      appointment.serviceId,
      appointment.date,
      appointment.startTime,
      appointment.endTime,
      appointment.status,
      appointment.notes,
      appointment.price,
      homeVisitJson(appointment.homeVisit),
      appointment.professionalId,
      appointment.isVirtual,
      rescheduled,
      cancel?.source ?? null,
      cancel?.reason ?? null,
      cancel?.note ?? null,
      cancel?.byName ?? null,
      cancel?.at || null,
    ],
  );
  return (await one<Appointment>(db, `select ${appointmentColumns()} from appointments where id = $1`, [appointment.id]))!;
}

/**
 * El motivo de la cancelación que queda en la cita al pasar de `before` a `nextStatus` (spec 058):
 * - con otro estado, ninguno;
 * - si ya estaba cancelada, el que tenía;
 * - si se cancela, el del equipo, obligatorio (`cancel`, ver teamCancelSchema), con quien canceló y ahora.
 * Sin motivo, la API responde que se elija (un panel abierto desde antes de la spec pide actualizar la página).
 */
export function cancelDetailsFor(
  before: Pick<Appointment, "status" | "cancelDetails"> | null,
  nextStatus: AppointmentStatus,
  cancel: unknown,
  byName: string,
): AppointmentCancelDetails | null {
  if (nextStatus !== "cancelled") return null;
  if (before?.status === "cancelled") return before.cancelDetails ?? null;
  const data = parseInput(teamCancelSchema, cancel);
  return { source: "team", reason: data.reason, note: data.note, byName, at: "" };
}

/** La cita con los nombres que muestra la auditoría. */
export async function appointmentForAudit(db: Db, appointment: Appointment): Promise<AppointmentForAudit> {
  const names = await one<{ clientName: string | null; serviceName: string | null; professionalName: string | null }>(
    db,
    `select (select name from clients where id = $1) as "clientName",
            (select name from services where id = $2) as "serviceName",
            (select display_name from professionals where id = $3) as "professionalName"`,
    [appointment.clientId, appointment.serviceId, appointment.professionalId],
  );
  const extraNames = await clientNamesOf(db, appointment.extraClientIds ?? []);
  const confirmedNames = await clientNamesOf(db, (appointment.clientConfirmations ?? []).map((confirmation) => confirmation.clientId));
  return {
    date: appointment.date,
    time: formatTimeRange(appointment.startTime, appointment.endTime),
    clientName: names?.clientName ?? "—",
    extraClients: extraNames.length > 0 ? joinNames(extraNames) : "Ninguno",
    serviceName: names?.serviceName ?? "—",
    professionalName: names?.professionalName ?? "—",
    status: appointment.status,
    price: appointment.price,
    notes: appointment.notes,
    homeAddress: appointment.homeVisit?.address ?? null,
    modality: appointment.isVirtual ? "Virtual" : appointment.homeVisit ? "A domicilio" : "En el local",
    patientConfirmed: confirmedNames.length > 0 ? joinNames(confirmedNames) : "Nadie",
    cancelReason: cancelReasonLabel(appointment.cancelDetails ?? null) ?? "—",
    cancelNote: appointment.cancelDetails?.note ?? null,
  };
}
