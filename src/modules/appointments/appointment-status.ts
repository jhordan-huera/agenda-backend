import { appointmentColumns } from "../../core/db/columns.ts";
import { one, transaction, type Db } from "../../core/db/pool.ts";
import { findOwned } from "../../core/db/find-owned.ts";
import { AppError } from "../../core/http/errors.ts";
import {
  LOCKED_STATUS,
  LOCKED_STATUS_MESSAGE,
  statusChangeError,
} from "../../shared/lib/constants/appointment-status.ts";
import type { PatientCancelInput } from "../../shared/lib/validations/appointment.ts";
import { z } from "zod";
import type { Appointment, AppointmentCancelDetails, AppointmentStatus } from "../../shared/types/index.ts";
import { describeAppointment, logAudit } from "../../core/audit.ts";
import { APPOINTMENT_FIELDS, diffChanges } from "../../core/audit-changes.ts";
import { agendaScope, assertAppointmentInScope, releaseClientAccess } from "../../core/agenda-scope.ts";
import { syncCalendarInvites } from "../../services/calendar-invites.ts";
import { authorize, parseInput, type Actor, type RequestContext } from "../../core/context.ts";
import { onAppointmentStatus } from "../../services/loyalty.ts";
import { notifyAppointmentChange, notifyLoyaltyRewards } from "../../services/notifications.ts";
import { notifyPatientCancel } from "../../services/push-notices.ts";
import { queueTeamNotice } from "../whatsapp-team/index.ts";
import {
  appointmentForAudit,
  assertLimitOnChange,
  assertNoConflict,
  cancelDetailsFor,
  resetsSchedule,
  saveAppointment,
} from "./appointment-fields.ts";
import { syncCompletionPayment } from "./completion-payment.ts";

/**
 * Los cambios de estado de una cita: desde el panel (la ficha, «Por cerrar» y la corrección del propietario), la
 * cancelación del paciente desde «Tu cita» y la llegada a la sala de espera.
 */

/** Al final del resumen de un cambio de estado hecho sin avisar al paciente (spec 008): lo escribe el servicio de citas y lo lee el aviso de ntfy. */
export const WITHOUT_NOTICE = " (sin avisar al paciente)";

const STATUS_VERBS: Record<AppointmentStatus, string> = {
  pending: "Marcó como pendiente",
  confirmed: "Confirmó",
  completed: "Marcó como completada",
  cancelled: "Canceló",
  no_show: "Marcó como “No asistió”",
};

/**
 * Un cambio de estado que no se puede hacer responde `conflict` (spec 020, ver canChangeStatus): una cita
 * completada queda fija y ninguna vuelve a Pendiente. Lo comprueban la ficha, «Por cerrar» y «Editar».
 */
export function assertStatusChange(from: AppointmentStatus, to: AppointmentStatus): void {
  const error = statusChangeError(from, to);
  if (error) throw new AppError("conflict", error);
}

/**
 * Guarda un cambio de estado ya comprobado: que no choque con otra cita ni pase del plan, el acceso del
 * profesional al paciente, el aviso al paciente si `notifyPatient` (spec 008: sus emails entran en el cupo de
 * Gmail al enviarse, spec 015) y la entrada en la actividad que da `entry`, con «Estado» en los cambios (lo
 * que leen ntfy y la actividad). Lo usan el cambio de estado del panel y la corrección del propietario.
 * `cancel`: el motivo si la cita se cancela (spec 058, ver cancelDetailsFor). `actor` null: la ficha sin usuario que
 * confirma desde Telegram (spec 062), con su nombre en `origin.actorName`.
 */
export async function saveStatusChange(
  db: Db,
  actor: Actor | null,
  before: Appointment,
  nextStatus: AppointmentStatus,
  notifyPatient: boolean,
  entry: (appointment: Appointment) => Promise<{ action: string; summary: string }>,
  cancel?: unknown,
  origin?: StatusChangeOrigin,
): Promise<Appointment> {
  const updated: Appointment = {
    ...before,
    status: nextStatus,
    cancelDetails: cancelDetailsFor(before, nextStatus, cancel, actor?.name ?? origin?.actorName ?? ""),
  };
  await assertNoConflict(db, updated);
  await assertLimitOnChange(db, before, updated);
  const appointment = await saveAppointment(db, updated, resetsSchedule(before, updated));
  // Confirmada (o atendida) por recepción, un administrador o el propietario: el paciente pasa a ser del profesional.
  if (actor) await releaseClientAccess(db, actor, appointment.id);
  // Tarjeta de fidelización (spec 052): el sello (o su anulación) antes del email, que dice cuántos lleva.
  const unlocked = await onAppointmentStatus(db, before, appointment, actor);
  if (notifyPatient) await notifyAppointmentChange(db, before, appointment, "dashboard", actor?.userId ?? null);
  await notifyLoyaltyRewards(db, appointment, unlocked);
  // El calendario del profesional se pone al día también sin avisar al paciente (spec 027).
  await syncCalendarInvites(db, [appointment.id]);
  // Aviso por Telegram al profesional (spec 062), salvo si la canceló él.
  if (nextStatus === "cancelled" && before.status !== "cancelled") {
    await queueTeamNotice(db, { kind: "cancelled", appointmentId: appointment.id, actorUserId: actor?.userId ?? null, data: { actorName: actor?.name } });
  }
  await logAudit(db, {
    businessId: before.businessId,
    actor,
    actorName: origin?.actorName,
    ...(await entry(appointment)),
    entityType: "appointment",
    entityId: appointment.id,
    changes: diffChanges(await appointmentForAudit(db, before), await appointmentForAudit(db, appointment), APPOINTMENT_FIELDS),
  });
  // Completada es pagada (spec 065): el pago se pone o se quita después de la entrada del cambio de estado.
  return syncCompletionPayment(db, actor, before, appointment, origin?.actorName, origin?.unpaid);
}

/**
 * El cambio de estado de una cita del panel, ya autorizado y dentro del alcance de quien lo hace (con la
 * fila del negocio bloqueada): la ficha y la lista «Por cerrar» (una por una y «Marcar todas», spec 018)
 * pasan por aquí. Antes, la regla de la spec 020 (assertStatusChange). Guarda la cita, libera el acceso del
 * profesional al paciente si toca, avisa al paciente si `notifyPatient` y deja su entrada en la actividad,
 * con «Estado» en los cambios (ver saveStatusChange). Para cancelar, `cancel` es el motivo (spec 058).
 * `origin`: un cambio que llega desde fuera del panel («✅ Confirmar» en Telegram, spec 062), con su nota en el resumen.
 */
export async function changeAppointmentStatus(
  db: Db,
  actor: Actor | null,
  before: Appointment,
  nextStatus: AppointmentStatus,
  notifyPatient: boolean,
  cancel?: unknown,
  origin?: StatusChangeOrigin,
): Promise<Appointment> {
  assertStatusChange(before.status, nextStatus);
  return saveStatusChange(
    db,
    actor,
    before,
    nextStatus,
    notifyPatient,
    async (appointment) => ({
      action: `appointment.${nextStatus}`,
      summary:
        `${STATUS_VERBS[nextStatus]} la cita de ${await describeAppointment(db, appointment)}` +
        `${origin ? ` ${origin.summaryNote}` : ""}${notifyPatient ? "" : WITHOUT_NOTICE}`,
    }),
    cancel,
    origin,
  );
}

/**
 * Un cambio de estado que llega desde fuera del panel: «(por Telegram)» o «(por WhatsApp)» en el resumen y el autor sin
 * usuario. `unpaid`: el paciente asistió pero no pagó (spec 077), así que completarla no la deja pagada.
 */
export interface StatusChangeOrigin {
  summaryNote: string;
  actorName?: string;
  unpaid?: boolean;
}

/** Autor de lo que hace el paciente desde «Tu cita», el enlace de sus emails (spec 010). */
export const PATIENT_LINK_ACTOR = "Paciente (desde su email)";

/**
 * El paciente principal cancela su cita desde «Tu cita» (spec 010). La regla (el negocio lo permite y
 * aún está en plazo) la comprueba appointment-page-service.ts con la cita bloqueada. Es el mismo
 * camino que un cambio de estado del panel (spec 008): el email de cancelación a cada persona con la
 * copia al profesional, el aviso al negocio y la actividad con «Estado», que es lo que lee el aviso
 * de ntfy. La hora queda libre. El acceso del rol Profesional a la ficha no se libera: eso lo decide
 * el negocio, nunca el paciente.
 * `cancel`: el motivo y la nota que eligió el paciente, los dos opcionales (spec 058); quedan como suyos.
 */
export async function cancelFromPatientLink(db: Db, before: Appointment, cancel: PatientCancelInput): Promise<Appointment> {
  const cancelDetails: AppointmentCancelDetails = {
    source: "patient",
    reason: cancel.reason,
    note: cancel.note,
    byName: PATIENT_LINK_ACTOR,
    at: "",
  };
  const appointment = await saveAppointment(db, { ...before, status: "cancelled", cancelDetails }, false);
  await notifyAppointmentChange(db, before, appointment, "patient_link", null);
  await syncCalendarInvites(db, [appointment.id]);
  await logAudit(db, {
    businessId: before.businessId,
    actor: null,
    actorName: PATIENT_LINK_ACTOR,
    action: "appointment.client_cancelled",
    entityType: "appointment",
    entityId: appointment.id,
    summary: `Cancelada por el paciente desde su email: ${await describeAppointment(db, appointment)}`,
    changes: diffChanges(await appointmentForAudit(db, before), await appointmentForAudit(db, appointment), APPOINTMENT_FIELDS),
  });
  // Aviso en el celular del propietario (spec 013).
  await notifyPatientCancel(db, appointment);
  // Y por Telegram al profesional (spec 062).
  await queueTeamNotice(db, { kind: "cancelled", appointmentId: appointment.id, actorUserId: null, data: { byPatient: true } });
  return appointment;
}

/**
 * Llegada del paciente (control de asistencia): recepción la marca al verlo en la sala de espera y
 * puede quitarla si se equivocó. Sólo se marca en citas pendientes o confirmadas, y en una completada
 * tampoco se quita: queda fija (spec 020).
 */
export async function setAppointmentArrival(
  ctx: RequestContext,
  businessId: string,
  appointmentId: string,
  arrived: unknown,
): Promise<Appointment> {
  const value = parseInput(z.boolean({ error: "Indica si el paciente llegó" }), arrived);
  return transaction(async (db) => {
    const actor = await authorize(db, ctx, businessId, "appointments.manage", { lock: true });
    const before = await findOwned<Appointment>(db, "appointments", appointmentColumns(), businessId, appointmentId, "Cita no encontrada.");
    assertAppointmentInScope(await agendaScope(db, actor, businessId), before);
    if (value && !["pending", "confirmed"].includes(before.status)) {
      throw new AppError("conflict", "Sólo se marca la llegada en citas pendientes o confirmadas.");
    }
    if (before.status === LOCKED_STATUS) throw new AppError("conflict", LOCKED_STATUS_MESSAGE);
    const appointment = (await one<Appointment>(
      db,
      `update appointments set arrived_at = ${value ? "now()" : "null"}, updated_at = now()
        where id = $1 returning ${appointmentColumns()}`,
      [appointmentId],
    ))!;
    await releaseClientAccess(db, actor, appointmentId);
    await logAudit(db, {
      businessId,
      actor,
      action: value ? "appointment.arrived" : "appointment.arrival_cleared",
      entityType: "appointment",
      entityId: appointmentId,
      summary: `${value ? "Marcó la llegada de" : "Quitó la llegada de"} ${await describeAppointment(db, appointment)}`,
    });
    return appointment;
  });
}
