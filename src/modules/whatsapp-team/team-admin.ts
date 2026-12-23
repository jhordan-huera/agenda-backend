import { z } from "zod";
import { logAudit } from "../../core/audit.ts";
import { authorizeSuperAdmin, parseInput, type RequestContext } from "../../core/context.ts";
import { businessColumns } from "../../core/db/columns.ts";
import { isUuid, one, pool, transaction } from "../../core/db/pool.ts";
import { AppError } from "../../core/http/errors.ts";
import { DEFAULT_TIMEZONE } from "../../shared/lib/constants/app.ts";
import { getZonedNow } from "../../shared/lib/time.ts";
import type { Business, WhatsAppTeamState, WhatsAppTeamStatus } from "../../shared/types/index.ts";
import { TEAM_DAILY_LIMIT } from "./team-pass.ts";
import { maskPhone, normalizePhone, shownPhone } from "./team-phone.ts";
import { ensureDevice } from "./team-session.ts";

/**
 * El WhatsApp del equipo en el panel del super admin (spec 071): el estado del chip, pedir que se vincule o se
 * desvincule (lo hace la pasada del cron) y el interruptor de cada negocio. Sólo el super admin; todo a la actividad.
 */

interface DeviceStatusRow {
  status: WhatsAppTeamState;
  phone: string;
  pairingCode: string | null;
  pairingExpiresAt: string | null;
  requestedAt: string | null;
  linkedAt: string | null;
  lastPassAt: string | null;
  lastError: string | null;
}

/** «ABCD-1234», como lo muestra WhatsApp. */
const shownCode = (code: string) => (code.length === 8 ? `${code.slice(0, 4)}-${code.slice(4)}` : code);

export async function whatsappTeamStatus(ctx: RequestContext): Promise<WhatsAppTeamStatus> {
  authorizeSuperAdmin(ctx);
  const device = await one<DeviceStatusRow>(
    pool,
    `select status, phone, pairing_code as "pairingCode", pairing_expires_at as "pairingExpiresAt",
            requested_at as "requestedAt", linked_at as "linkedAt", last_pass_at as "lastPassAt", last_error as "lastError"
       from whatsapp_device where id = 1`,
  );
  const today = getZonedNow(DEFAULT_TIMEZONE).date;
  const counts = await one<{ pending: number; sentToday: number; lastSentAt: string | null; enabledBusinesses: number; optedOut: number }>(
    pool,
    `select (select count(*)::int from whatsapp_team_messages where status = 'pending') as pending,
            (select count(*)::int from whatsapp_team_messages
              where status = 'sent' and sent_at >= ($1::date::timestamp at time zone $2)) as "sentToday",
            (select max(sent_at) from whatsapp_team_messages where status = 'sent') as "lastSentAt",
            (select count(*)::int from businesses where whatsapp_team and status = 'active') as "enabledBusinesses",
            (select count(*)::int from whatsapp_team_opt_outs) as "optedOut"`,
    [today, DEFAULT_TIMEZONE],
  );
  const pairing = device?.status === "pairing" && device.pairingCode && device.pairingExpiresAt && new Date(device.pairingExpiresAt) > new Date();
  return {
    state: device?.status ?? "unlinked",
    phone: shownPhone(device?.phone ?? ""),
    pairingCode: pairing ? shownCode(device!.pairingCode!) : null,
    pairingExpiresAt: pairing ? device!.pairingExpiresAt : null,
    requestedAt: device?.requestedAt ?? null,
    linkedAt: device?.linkedAt ?? null,
    lastPassAt: device?.lastPassAt ?? null,
    lastError: device?.lastError ?? null,
    pending: counts?.pending ?? 0,
    sentToday: counts?.sentToday ?? 0,
    dailyLimit: TEAM_DAILY_LIMIT,
    lastSentAt: counts?.lastSentAt ?? null,
    enabledBusinesses: counts?.enabledBusinesses ?? 0,
    optedOut: counts?.optedOut ?? 0,
  };
}

const linkSchema = z.object({
  phone: z.string({ error: "Escribe el número del chip" }).trim().min(1, "Escribe el número del chip").max(30),
});

/** Pide vincular el chip: lo hace la pasada siguiente del cron, que deja el código para el panel. */
export async function requestWhatsAppTeamLink(ctx: RequestContext, body: unknown): Promise<WhatsAppTeamStatus> {
  const actor = authorizeSuperAdmin(ctx);
  const input = parseInput(linkSchema, body);
  const phone = normalizePhone(input.phone);
  if (!phone) throw new AppError("validation", "Ese número no parece un celular. Escríbelo con el código del país (+593…).");
  await transaction(async (db) => {
    await ensureDevice(db);
    const current = await one<{ status: WhatsAppTeamState }>(db, "select status from whatsapp_device where id = 1 for update");
    if (current?.status === "linked") throw new AppError("conflict", "El WhatsApp del equipo ya está vinculado. Desvincúlalo primero.");
    if (current?.status === "pairing" || current?.status === "unlink_requested") {
      throw new AppError("conflict", "El WhatsApp del equipo está en medio de otro cambio. Espera a que termine.");
    }
    await db.query(
      `update whatsapp_device
          set status = 'link_requested', phone = $1, session = null, pairing_code = null, pairing_expires_at = null,
              requested_by = $2, requested_at = now(), last_error = null, updated_at = now()
        where id = 1`,
      [phone, actor.userId],
    );
    await logAudit(db, {
      businessId: null,
      actor,
      action: "platform.whatsapp_team_link_requested",
      entityType: "platform",
      entityId: null,
      summary: `Pidió vincular el WhatsApp del equipo (${maskPhone(phone)})`,
    });
  });
  return whatsappTeamStatus(ctx);
}

/** Desvincular: con sesión, la cierra la pasada siguiente; sin sesión (un pedido que no terminó), al momento. */
export async function requestWhatsAppTeamUnlink(ctx: RequestContext): Promise<WhatsAppTeamStatus> {
  const actor = authorizeSuperAdmin(ctx);
  await transaction(async (db) => {
    const current = await one<{ status: WhatsAppTeamState; phone: string; hasSession: boolean }>(
      db,
      `select status, phone, session is not null as "hasSession" from whatsapp_device where id = 1 for update`,
    );
    if (!current || current.status === "unlinked" || current.status === "unlink_requested") return;
    if (current.status === "pairing") throw new AppError("conflict", "Se está vinculando ahora mismo. Espera a que termine o venza el código.");
    const next = current.hasSession ? "unlink_requested" : "unlinked";
    await db.query(
      `update whatsapp_device set status = $1, pairing_code = null, pairing_expires_at = null, last_error = null, updated_at = now()
        where id = 1`,
      [next],
    );
    await logAudit(db, {
      businessId: null,
      actor,
      action: "platform.whatsapp_team_unlinked",
      entityType: "platform",
      entityId: null,
      summary:
        current.status === "link_requested"
          ? "Canceló la vinculación del WhatsApp del equipo"
          : `Desvinculó el WhatsApp del equipo (${maskPhone(current.phone)})`,
    });
  });
  return whatsappTeamStatus(ctx);
}

/** Los avisos por WhatsApp al equipo de un negocio: sólo el super admin, y queda en la actividad del negocio. */
export async function setBusinessWhatsAppTeam(ctx: RequestContext, businessId: string, value: unknown): Promise<Business> {
  const actor = authorizeSuperAdmin(ctx);
  const enabled = parseInput(z.boolean({ error: "Indica si el negocio recibe los avisos por WhatsApp" }), value);
  return transaction(async (db) => {
    const current = isUuid(businessId)
      ? await one<Business>(db, `select ${businessColumns()} from businesses where id = $1 for no key update`, [businessId])
      : null;
    if (!current) throw new AppError("not_found", "Negocio no encontrado.");
    if (Boolean(current.whatsappTeam) === enabled) return current;
    const business = (await one<Business>(
      db,
      `update businesses set whatsapp_team = $2 where id = $1 returning ${businessColumns()}`,
      [businessId, enabled],
    ))!;
    const label = (on: boolean) => (on ? "Sí" : "No");
    await logAudit(db, {
      businessId,
      actor,
      action: "platform.whatsapp_team_changed",
      entityType: "business",
      entityId: businessId,
      summary: `${enabled ? "Activó" : "Desactivó"} los avisos por WhatsApp al equipo en ${business.name}`,
      changes: [{ label: "Avisos por WhatsApp al equipo", before: label(Boolean(current.whatsappTeam)), after: label(enabled) }],
    });
    return business;
  });
}
