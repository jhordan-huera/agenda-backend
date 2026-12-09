import { getTimezoneInfo } from "../shared/lib/constants/business.ts";
import type { Appointment } from "../shared/types/index.ts";
import { many, type Db } from "./db/pool.ts";

/**
 * Los pacientes de una cita, cómo nombrarlos y cómo comparar sus teléfonos. Lo usan la auditoría, los emails, la
 * fidelización, los pagos, la reserva online y WhatsApp: por eso está en la base común y no en un módulo (spec 059).
 */

/** Todos los pacientes de la cita: el principal primero y luego los demás, en orden (citas con varios pacientes, spec 004). */
export const appointmentClientIds = (appointment: Pick<Appointment, "clientId"> & { extraClientIds?: string[] }): string[] => [
  appointment.clientId,
  ...(appointment.extraClientIds ?? []),
];

/** Los nombres de unos pacientes en el orden pedido ("cliente" si alguno ya no existe). */
export async function clientNamesOf(db: Db, ids: string[]): Promise<string[]> {
  if (ids.length === 0) return [];
  const rows = await many<{ id: string; name: string }>(db, "select id, name from clients where id = any($1::uuid[])", [ids]);
  const byId = new Map(rows.map((row) => [row.id, row.name]));
  return ids.map((id) => byId.get(id) ?? "cliente");
}

/** "María López Vera" → "María L." (para saludar sin exponer el nombre completo). */
export function greetingName(name: string): string {
  const [first = "", second = ""] = name.trim().split(/\s+/);
  return second ? `${first} ${second[0].toUpperCase()}.` : first;
}

/**
 * Teléfono comparable: el número internacional sólo con dígitos. "+593 99 123 4567", "099 123 4567"
 * y "+593 099…" son el mismo número en un negocio de Ecuador (los que no traen prefijo toman el de su país).
 * También es el número al que va un WhatsApp (spec 060), sin el «+».
 */
export function comparablePhone(phone: string, timezone: string): string {
  const trimmed = phone.trim();
  let digits = trimmed.replace(/\D/g, "");
  const code = getTimezoneInfo(timezone).callingCode;
  if (!trimmed.startsWith("+")) {
    if (digits.startsWith("00")) digits = digits.slice(2);
    else if (!digits.startsWith(code)) digits = code + digits.replace(/^0+/, "");
  }
  // El 0 de la marcación nacional sobra después del prefijo del país.
  return digits.startsWith(code) ? code + digits.slice(code.length).replace(/^0+/, "") : digits;
}
