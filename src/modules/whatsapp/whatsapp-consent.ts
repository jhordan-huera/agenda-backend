import { z } from "zod";
import { agendaScope, assertClientInScope } from "../../core/agenda-scope.ts";
import { logAudit } from "../../core/audit.ts";
import { authorize, parseInput, type RequestContext } from "../../core/context.ts";
import { clientColumns } from "../../core/db/columns.ts";
import { findOwned } from "../../core/db/find-owned.ts";
import { one, transaction, type Db } from "../../core/db/pool.ts";
import { AppError } from "../../core/http/errors.ts";
import type { Business, Client } from "../../shared/types/index.ts";
import { bookingWhatsApp, isBusinessEnabled } from "./whatsapp-admin.ts";
import { whatsappPhone } from "./whatsapp-reminders.ts";

/**
 * El consentimiento de cada ficha (spec 060): lo marca el equipo desde la ficha o el paciente con la casilla de la
 * reserva online; lo quita el equipo o el paciente al responder «BAJA» (whatsapp-inbox.ts). Cada cambio guarda
 * cuándo, cómo y quién, y queda en la actividad del negocio. Lo de fábrica es «no».
 */

const CONSENT_LABEL = "Recordatorios por WhatsApp";
const yesNo = (on: boolean) => (on ? "Sí" : "No");

const consentInput = z.object({ enabled: z.boolean({ error: "Indica si el paciente acepta los recordatorios por WhatsApp" }) });

/**
 * Desde la ficha: quien puede editar pacientes. Marcarlo pide el negocio habilitado por el super admin; quitarlo se
 * puede siempre (también con el negocio ya deshabilitado).
 */
export async function setClientConsent(ctx: RequestContext, businessId: string, clientId: string, body: unknown): Promise<Client> {
  const { enabled } = parseInput(consentInput, body);
  return transaction(async (db) => {
    const actor = await authorize(db, ctx, businessId, "clients.manage", { lock: true });
    const current = await findOwned<Client>(db, "clients", clientColumns(), businessId, clientId, "Cliente no encontrado.");
    await assertClientInScope(db, await agendaScope(db, actor, businessId), clientId);
    if (enabled && !(await isBusinessEnabled(db, businessId))) {
      throw new AppError("conflict", "Los recordatorios por WhatsApp no están habilitados en este negocio.");
    }
    if (Boolean(current.whatsappReminders) === enabled) return current;
    const client = (await one<Client>(
      db,
      `update clients
          set whatsapp_reminders = $2, whatsapp_reminders_at = now(), whatsapp_reminders_source = 'team', whatsapp_reminders_by = $3
        where id = $1
        returning ${clientColumns()}`,
      [clientId, enabled, actor.userId],
    ))!;
    await logAudit(db, {
      businessId,
      actor,
      action: "client.whatsapp_reminders_changed",
      entityType: "client",
      entityId: clientId,
      summary: `${enabled ? "Marcó" : "Quitó"} los recordatorios por WhatsApp de ${client.name}`,
      changes: [{ label: CONSENT_LABEL, before: yesNo(!enabled), after: yesNo(enabled) }],
    });
    return client;
  });
}

/**
 * La casilla «Recordarme la cita por WhatsApp» de la reserva online, para la ficha de quien reserva. Sólo si el
 * negocio está habilitado, la casilla se mostró (ya se conoce el número) y el teléfono escrito es el de la ficha:
 * la reserva no cambia el teléfono de una ficha que ya existía (spec 050), y el WhatsApp iría a otro número.
 * Devuelve si la guardó. Va a la actividad como «Reserva online».
 */
export async function acceptFromBooking(
  db: Db,
  business: Pick<Business, "id" | "timezone" | "whatsappReminders">,
  client: Pick<Client, "id" | "name" | "phone" | "whatsappReminders">,
  typedPhone: string,
): Promise<boolean> {
  if (client.whatsappReminders || !(await bookingWhatsApp(db, business))) return false;
  const typed = whatsappPhone(typedPhone, business.timezone);
  if (!typed || typed !== whatsappPhone(client.phone, business.timezone)) return false;
  await db.query(
    `update clients
        set whatsapp_reminders = true, whatsapp_reminders_at = now(), whatsapp_reminders_source = 'booking', whatsapp_reminders_by = null
      where id = $1`,
    [client.id],
  );
  await logAudit(db, {
    businessId: business.id,
    actor: null,
    action: "client.whatsapp_reminders_changed",
    entityType: "client",
    entityId: client.id,
    summary: `${client.name} aceptó los recordatorios por WhatsApp al reservar`,
    changes: [{ label: CONSENT_LABEL, before: yesNo(false), after: yesNo(true) }],
  });
  return true;
}
