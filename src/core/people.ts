import type { Appointment } from "../shared/types/index.ts";
import { many, type Db } from "./db/pool.ts";

/**
 * Los pacientes de una cita y cómo nombrarlos. Lo usan la auditoría, los emails, la fidelización, los pagos y la
 * reserva online: por eso está en la base común y no en el módulo de citas (spec 059).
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
