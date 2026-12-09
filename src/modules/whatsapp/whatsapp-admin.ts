import { z } from "zod";
import { logAudit } from "../../core/audit.ts";
import { config } from "../../core/config.ts";
import { authorize, authorizeSuperAdmin, parseInput, type RequestContext } from "../../core/context.ts";
import { businessColumns } from "../../core/db/columns.ts";
import { isUuid, one, pool, transaction, type Db } from "../../core/db/pool.ts";
import { AppError } from "../../core/http/errors.ts";
import { DEFAULT_TIMEZONE } from "../../shared/lib/constants/app.ts";
import { getZonedNow } from "../../shared/lib/time.ts";
import type { Business, WhatsAppState, WhatsAppStatus, WhatsAppSummary } from "../../shared/types/index.ts";

/**
 * El número de Agenda360 y la habilitación de cada negocio (spec 060): el interruptor del super admin, el estado
 * del número para su panel, la cifra de pacientes que aceptaron para el propietario y el número que muestra la
 * casilla de la reserva online. El estado lo guarda el cron (whatsapp-sender.ts): aquí sólo se lee.
 */

interface PlatformNumber {
  state: WhatsAppState;
  /** Sólo dígitos; "" si aún no se conoce. */
  number: string;
  checkedAt: string | null;
}

async function platformNumber(db: Db): Promise<PlatformNumber> {
  return (
    (await one<PlatformNumber>(
      db,
      `select whatsapp_state as state, whatsapp_number as number, whatsapp_checked_at as "checkedAt" from platform_settings`,
    )) ?? { state: "unconfigured", number: "", checkedAt: null }
  );
}

/** «+593 99 000 0000» (un celular de Ecuador, como se escribe allá); los de otro país, «+» y los dígitos. */
const shownNumber = (digits: string) => {
  const ecuador = /^593(9\d)(\d{3})(\d{4})$/.exec(digits);
  if (ecuador) return `+593 ${ecuador[1]} ${ecuador[2]} ${ecuador[3]}`;
  return digits ? `+${digits}` : "";
};

/**
 * El número para la casilla de la reserva online: sólo si el super admin habilitó el negocio y ya se conoce el
 * número (aunque esté desconectado un rato: el consentimiento vale para cuando vuelva). null: sin casilla.
 */
export async function bookingWhatsApp(db: Db, business: Pick<Business, "whatsappReminders">): Promise<{ from: string } | null> {
  if (!business.whatsappReminders) return null;
  const platform = await platformNumber(db);
  if (platform.state === "unconfigured" || !platform.number) return null;
  return { from: shownNumber(platform.number) };
}

/** ¿Puede este negocio recibir consentimientos nuevos? (habilitado por el super admin). */
export async function isBusinessEnabled(db: Db, businessId: string): Promise<boolean> {
  return Boolean((await one<{ enabled: boolean }>(db, "select whatsapp_reminders as enabled from businesses where id = $1", [businessId]))?.enabled);
}

/** Los recordatorios por WhatsApp de un negocio: sólo el super admin, y queda en la actividad del negocio. */
export async function setBusinessWhatsApp(ctx: RequestContext, businessId: string, value: unknown): Promise<Business> {
  const actor = authorizeSuperAdmin(ctx);
  const enabled = parseInput(z.boolean({ error: "Indica si el negocio envía recordatorios por WhatsApp" }), value);
  return transaction(async (db) => {
    const current = isUuid(businessId)
      ? await one<Business>(db, `select ${businessColumns()} from businesses where id = $1 for no key update`, [businessId])
      : null;
    if (!current) throw new AppError("not_found", "Negocio no encontrado.");
    if (Boolean(current.whatsappReminders) === enabled) return current;
    const business = (await one<Business>(
      db,
      `update businesses set whatsapp_reminders = $2 where id = $1 returning ${businessColumns()}`,
      [businessId, enabled],
    ))!;
    const label = (on: boolean) => (on ? "Sí" : "No");
    await logAudit(db, {
      businessId,
      actor,
      action: "platform.whatsapp_reminders_changed",
      entityType: "business",
      entityId: businessId,
      summary: `${enabled ? "Activó" : "Desactivó"} los recordatorios por WhatsApp en ${business.name}`,
      changes: [{ label: "Recordatorios por WhatsApp", before: label(Boolean(current.whatsappReminders)), after: label(enabled) }],
    });
    return business;
  });
}

/** El estado del número para el panel del super admin. */
export async function whatsappStatus(ctx: RequestContext): Promise<WhatsAppStatus> {
  authorizeSuperAdmin(ctx);
  const platform = await platformNumber(pool);
  const today = getZonedNow(DEFAULT_TIMEZONE).date;
  const counts = await one<{ lastSentAt: string | null; sentToday: number; enabledBusinesses: number }>(
    pool,
    `select (select max(sent_at) from whatsapp_messages where kind = 'reminder' and status = 'sent') as "lastSentAt",
            (select count(*)::int from whatsapp_messages
              where kind = 'reminder' and status = 'sent' and sent_at >= ($1::date::timestamp at time zone $2)) as "sentToday",
            (select count(*)::int from businesses where whatsapp_reminders and status = 'active') as "enabledBusinesses"`,
    [today, DEFAULT_TIMEZONE],
  );
  return {
    state: platform.state,
    number: shownNumber(platform.number),
    checkedAt: platform.checkedAt,
    lastSentAt: counts?.lastSentAt ?? null,
    sentToday: counts?.sentToday ?? 0,
    dailyLimit: config.whatsappDailyLimit,
    enabledBusinesses: counts?.enabledBusinesses ?? 0,
  };
}

/** Lo que ve el propietario en sus ajustes de avisos: si está habilitado, el estado y cuántos aceptaron. */
export async function consentSummary(ctx: RequestContext, businessId: string): Promise<WhatsAppSummary> {
  await authorize(pool, ctx, businessId, "business.manage");
  const row = await one<{ enabled: boolean; consenting: number }>(
    pool,
    `select b.whatsapp_reminders as enabled,
            (select count(*)::int from clients c where c.business_id = b.id and c.whatsapp_reminders and c.is_active) as consenting
       from businesses b where b.id = $1`,
    [businessId],
  );
  const platform = await platformNumber(pool);
  return { enabled: Boolean(row?.enabled), state: platform.state, consenting: row?.consenting ?? 0 };
}
