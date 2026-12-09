import { authorize, type RequestContext } from "../../core/context.ts";
import { many, pool } from "../../core/db/pool.ts";
import type { WhatsAppMessage } from "../../shared/types/index.ts";

/**
 * Los WhatsApp de un negocio (spec 060): la lista que se ve junto a los emails enviados y su limpieza. Sin el texto
 * (no se guarda) ni el teléfono: el nombre del paciente basta, y el negocio ya ve su ficha.
 */

/** Días que se guarda cada WhatsApp: sólo sirven para no repetir y para la lista. */
export const WHATSAPP_KEEP_DAYS = 180;

/** Los últimos 100 del negocio, los más nuevos primero. Como los emails: con «business.manage». */
export async function listBusinessMessages(ctx: RequestContext, businessId: string): Promise<WhatsAppMessage[]> {
  await authorize(pool, ctx, businessId, "business.manage");
  return many<WhatsAppMessage>(
    pool,
    `select m.id, m.created_at as "createdAt", m.sent_at as "sentAt", c.name as "clientName", m.kind, m.status, m.reason
       from whatsapp_messages m
       left join clients c on c.id = m.client_id
      where m.business_id = $1
      order by m.created_at desc
      limit 100`,
    [businessId],
  );
}

/** Borra los de más de 180 días que ya no están en cola. Devuelve cuántos. */
export async function purgeOldMessages(now: Date = new Date()): Promise<number> {
  const result = await pool.query(
    `delete from whatsapp_messages
      where status <> 'pending' and created_at < $1::timestamptz - make_interval(days => $2)`,
    [now.toISOString(), WHATSAPP_KEEP_DAYS],
  );
  return result.rowCount ?? 0;
}
