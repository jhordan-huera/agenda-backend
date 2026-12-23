import { appointmentColumns } from "../../core/db/columns.ts";
import { one, type Db } from "../../core/db/pool.ts";
import { describeAppointment, logAudit } from "../../core/audit.ts";
import type { Actor } from "../../core/context.ts";
import type { Appointment } from "../../shared/types/index.ts";

/**
 * Completada es pagada (spec 065, pedido del dueño del producto el 2026-12-14): en todos los negocios y sin
 * interruptor, una cita que entra en Completada queda pagada, con el origen «al completarla» (`paid_origin =
 * 'completion'`). Si después sale de Completada («Corregir estado»), se le quita el pago que no puso nadie a mano
 * (`completion` o `backfill`, el de las completadas de antes de la migración 066); el puesto a mano se conserva.
 *
 * Sólo cuenta el paso de un estado a otro: guardar una cita que ya estaba Completada no vuelve a poner un pago que
 * alguien quitó con «Quitar el pago». La llaman, después de su entrada en la actividad, los tres caminos que cambian
 * el estado: saveStatusChange (la ficha, «Por cerrar», «Corregir estado», «Escanear» y Telegram), la creación y la
 * edición. Devuelve la cita al día. `actorName`: el autor sin usuario (Telegram), como en saveStatusChange. `unpaid`:
 * «Asistió, no pagó» del cierre del día por WhatsApp (spec 077): queda completada y por cobrar.
 */
export async function syncCompletionPayment(
  db: Db,
  actor: Actor | null,
  before: Appointment | null,
  appointment: Appointment,
  actorName?: string,
  unpaid = false,
): Promise<Appointment> {
  const entered = appointment.status === "completed" && before?.status !== "completed";
  const left = before?.status === "completed" && appointment.status !== "completed";

  if (entered && appointment.paidAt === null && !unpaid) {
    const paid = await updatePayment(db, appointment.id, "paid_at = now(), paid_origin = 'completion'");
    await logAudit(db, {
      businessId: appointment.businessId,
      actor,
      actorName,
      action: "appointment.paid",
      entityType: "appointment",
      entityId: appointment.id,
      summary: `Marcó como pagada la cita de ${await describeAppointment(db, paid)} al completarla`,
    });
    return paid;
  }

  if (left && appointment.paidAt !== null && appointment.paidOrigin) {
    const cleared = await updatePayment(db, appointment.id, "paid_at = null, paid_origin = null");
    await logAudit(db, {
      businessId: appointment.businessId,
      actor,
      actorName,
      action: "appointment.payment_cleared",
      entityType: "appointment",
      entityId: appointment.id,
      summary: `Quitó el pago de la cita de ${await describeAppointment(db, cleared)} al cambiar su estado`,
    });
    return cleared;
  }

  return appointment;
}

const updatePayment = async (db: Db, appointmentId: string, set: string): Promise<Appointment> =>
  (await one<Appointment>(db, `update appointments set ${set}, updated_at = now() where id = $1 returning ${appointmentColumns()}`, [
    appointmentId,
  ]))!;
