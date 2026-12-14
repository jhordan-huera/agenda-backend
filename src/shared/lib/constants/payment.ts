// Copia de agenda-front/src/lib/constants/payment.ts: mantener ambos archivos iguales (sólo cambian las rutas de import).
import type { Appointment, PaidOrigin } from "../../types/index.ts";

/*
 * Completada es pagada (spec 065): completar una cita la deja pagada. Para el negocio, toda cita con `paidAt` está
 * pagada (las listas, el tablero, «Por cobrar», Reportes y la analítica). Para el paciente, sólo el pago que alguien
 * del equipo puso a mano está confirmado: con un pago puesto al completar, sigue viendo las cuentas y puede subir el
 * comprobante (opción A del dueño del producto, 2026-12-14). Lo comparten el panel y la API.
 */

/** La línea bajo «Pagada» en la ficha de la cita: de dónde vino el pago. */
export const PAID_ORIGIN_LABELS: Record<PaidOrigin, string> = {
  completion: "Se marcó al completarla",
  backfill: "Se marcó con las completadas de antes",
};

/**
 * Si el pago de la cita está confirmado: pagada y a mano. Lo usan lo que ve el paciente (la página de pago, «Tu
 * cita», los datos de pago de los correos y el enlace del WhatsApp), la marca «Comprobante recibido» y el canje de
 * premios, que sólo deja fijo el precio de una cita con el pago confirmado.
 */
export function isPaymentConfirmed(appointment: Pick<Appointment, "paidAt" | "paidOrigin">): boolean {
  return appointment.paidAt !== null && !appointment.paidOrigin;
}
