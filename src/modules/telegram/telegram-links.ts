import { createHash, randomBytes } from "node:crypto";
import { logAudit } from "../../core/audit.ts";
import { config } from "../../core/config.ts";
import { authorize, type Actor, type RequestContext } from "../../core/context.ts";
import { isUuid, many, one, pool, transaction, type Db } from "../../core/db/pool.ts";
import { AppError } from "../../core/http/errors.ts";
import { getFullName } from "../../shared/lib/format.ts";
import { hasPermission } from "../../shared/lib/permissions.ts";
import type { BusinessRole } from "../../shared/types/index.ts";
import { ensureFeedToken, feedUrls, resetFeedToken } from "./calendar-feed.ts";
import { isGoneChat, sendText, TelegramError, type InlineButton } from "./telegram-client.ts";

/**
 * El vínculo entre un chat de Telegram y la ficha de un profesional (spec 062, RF-001 a RF-005): el código de un solo
 * uso del panel (15 minutos, sólo su huella en la base), `/start <código>`, desconectar (desde el panel, con `/stop` o
 * bloqueando el bot) y el estado que muestra el panel. Un chat queda unido a una ficha por negocio. Todo queda en la
 * actividad del negocio; lo que llega desde Telegram, como hecho por el profesional.
 */

const CODE_MINUTES = 15;
const hashCode = (code: string) => createHash("sha256").update(code).digest("hex");

/** El profesional de una ficha como autor de lo que hace por Telegram. */
export interface TelegramAuthor {
  businessId: string;
  businessName: string;
  businessActive: boolean;
  professionalId: string;
  displayName: string;
  /** Para el saludo del bot: el nombre de su usuario o el de la ficha sin «Dr.» ni «Dra.». */
  firstName: string;
  isActive: boolean;
  /** Su usuario con su rol en el negocio; null: la ficha no tiene usuario (o ya no es del equipo). */
  actor: Actor | null;
  hasUser: boolean;
  /** Para la actividad cuando no hay usuario: «Dr. Andrés Vega (por Telegram)». */
  actorName: string;
}

export async function telegramAuthor(db: Db, professionalId: string): Promise<TelegramAuthor | null> {
  const row = await one<{
    businessId: string;
    businessName: string;
    businessActive: boolean;
    displayName: string;
    isActive: boolean;
    userId: string | null;
    role: BusinessRole | null;
    firstName: string | null;
    lastName: string | null;
    userActive: boolean | null;
  }>(
    db,
    `select p.business_id as "businessId", b.name as "businessName", b.status = 'active' as "businessActive",
            p.display_name as "displayName", p.is_active as "isActive", p.user_id as "userId", bu.role,
            u.first_name as "firstName", u.last_name as "lastName", u.is_active as "userActive"
       from professionals p
       join businesses b on b.id = p.business_id
       left join users u on u.id = p.user_id
       left join business_users bu on bu.business_id = p.business_id and bu.user_id = p.user_id
      where p.id = $1`,
    [professionalId],
  );
  if (!row) return null;
  const actor =
    row.userId && row.role && row.userActive
      ? { userId: row.userId, name: getFullName({ firstName: row.firstName ?? "", lastName: row.lastName ?? "" }), role: row.role }
      : null;
  return {
    businessId: row.businessId,
    businessName: row.businessName,
    businessActive: row.businessActive,
    professionalId,
    displayName: row.displayName,
    firstName: row.firstName || (row.displayName.split(/\s+/).find((word) => !word.endsWith(".")) ?? row.displayName),
    isActive: row.isActive,
    actor,
    hasUser: row.userId !== null,
    actorName: `${row.displayName} (por Telegram)`,
  };
}

/** La entrada en la actividad de lo que hace el profesional desde Telegram. */
async function auditFromTelegram(db: Db, author: TelegramAuthor, action: string, summary: string): Promise<void> {
  await logAudit(db, {
    businessId: author.businessId,
    actor: author.actor,
    actorName: author.actorName,
    action,
    entityType: "professional",
    entityId: author.professionalId,
    summary,
  });
}

/* ---------------------------------------------------------- El panel -- */

/** El propio profesional (su ficha tiene su usuario) o quien puede gestionar las agendas. */
async function authorizeAgenda(
  db: Db,
  ctx: RequestContext,
  businessId: string,
  professionalId: string,
  options: { lock?: boolean } = {},
): Promise<{ actor: Actor; displayName: string }> {
  const actor = await authorize(db, ctx, businessId, undefined, options);
  const professional = isUuid(professionalId)
    ? await one<{ userId: string | null; displayName: string }>(
        db,
        `select user_id as "userId", display_name as "displayName" from professionals where id = $1 and business_id = $2`,
        [professionalId, businessId],
      )
    : null;
  if (!professional) throw new AppError("not_found", "Agenda no encontrada.");
  const own = !actor.support && professional.userId === actor.userId;
  if (!own && !hasPermission(actor.role, "professionals.manage")) {
    throw new AppError("forbidden", "Sólo el profesional de esta agenda o quien gestiona las agendas puede hacerlo.");
  }
  return { actor, displayName: professional.displayName };
}

export interface TelegramPanelStatus {
  configured: boolean;
  botUsername: string | null;
  link: { telegramName: string; linkedAt: string } | null;
  calendar: { pageUrl: string; webcalUrl: string; readAt: string | null };
}

/** Lo que muestra el panel: si hay bot, el vínculo y la suscripción del calendario (que se crea la primera vez). */
export async function telegramStatus(ctx: RequestContext, businessId: string, professionalId: string): Promise<TelegramPanelStatus> {
  return transaction(async (db) => {
    await authorizeAgenda(db, ctx, businessId, professionalId);
    const link = await one<{ telegramName: string; linkedAt: string }>(
      db,
      `select telegram_name as "telegramName", linked_at as "linkedAt" from telegram_links where professional_id = $1`,
      [professionalId],
    );
    const feed = await ensureFeedToken(db, professionalId);
    const { pageUrl, webcalUrl } = feedUrls(feed.token);
    return {
      configured: config.telegram !== null,
      botUsername: config.telegram?.username ?? null,
      link,
      calendar: { pageUrl, webcalUrl, readAt: feed.readAt },
    };
  });
}

/** El enlace del QR: un código nuevo reemplaza al anterior de la ficha. */
export async function createLinkCode(
  ctx: RequestContext,
  businessId: string,
  professionalId: string,
): Promise<{ deepLink: string; expiresAt: string }> {
  const bot = config.telegram;
  if (!bot) throw new AppError("conflict", "Los avisos por Telegram todavía no están configurados en Agenda360.");
  return transaction(async (db) => {
    const { actor } = await authorizeAgenda(db, ctx, businessId, professionalId);
    const active = await one(db, "select 1 from professionals where id = $1 and is_active", [professionalId]);
    if (!active) throw new AppError("conflict", "Esta agenda está desactivada: actívala para recibir sus avisos.");
    const code = randomBytes(24).toString("base64url");
    await db.query("delete from telegram_link_codes where professional_id = $1 or expires_at < now()", [professionalId]);
    const row = (await one<{ expiresAt: string }>(
      db,
      `insert into telegram_link_codes (code_hash, business_id, professional_id, created_by, expires_at)
       values ($1, $2, $3, $4, now() + make_interval(mins => $5))
       returning expires_at as "expiresAt"`,
      [hashCode(code), businessId, professionalId, actor.support ? null : actor.userId, CODE_MINUTES],
    ))!;
    return { deepLink: `https://t.me/${bot.username}?start=${code}`, expiresAt: new Date(row.expiresAt).toISOString() };
  });
}

/** «Desconectar» en el panel: sólo de ese negocio. */
export async function disconnectFromPanel(ctx: RequestContext, businessId: string, professionalId: string): Promise<void> {
  await transaction(async (db) => {
    const { actor, displayName } = await authorizeAgenda(db, ctx, businessId, professionalId, { lock: true });
    const removed = await one(db, "delete from telegram_links where professional_id = $1 returning id", [professionalId]);
    if (!removed) return;
    await logAudit(db, {
      businessId,
      actor,
      action: "telegram.unlinked",
      entityType: "professional",
      entityId: professionalId,
      summary: `Desconectó los avisos por Telegram de la agenda de ${displayName}, desde el panel`,
    });
  });
}

/** «Cambiar el enlace del calendario». */
export async function resetCalendarFeed(
  ctx: RequestContext,
  businessId: string,
  professionalId: string,
): Promise<{ pageUrl: string; webcalUrl: string; readAt: null }> {
  return transaction(async (db) => {
    const { actor, displayName } = await authorizeAgenda(db, ctx, businessId, professionalId, { lock: true });
    const token = await resetFeedToken(db, professionalId);
    await logAudit(db, {
      businessId,
      actor,
      action: "calendar_feed.reset",
      entityType: "professional",
      entityId: professionalId,
      summary: `Cambió el enlace del calendario de la agenda de ${displayName}: el anterior dejó de funcionar`,
    });
    const { pageUrl, webcalUrl } = feedUrls(token);
    return { pageUrl, webcalUrl, readAt: null };
  });
}

/* ------------------------------------------------------- Desde Telegram -- */

export type LinkOutcome =
  | { status: "linked"; firstName: string; businessName: string }
  | { status: "invalid" };

/**
 * `/start <código>`: une el chat a la ficha del código (RF-002). El código se usa una sola vez; volver a vincular la
 * ficha reemplaza el chat anterior, y si el chat ya tenía otra ficha de ese negocio, la deja (una por negocio: en otro
 * negocio sí puede tener la suya).
 */
export async function linkWithCode(chatId: number, code: string, telegramName: string): Promise<LinkOutcome> {
  if (!/^[\w-]{16,64}$/.test(code)) return { status: "invalid" };
  return transaction(async (db) => {
    const pending = await one<{ professionalId: string; createdBy: string | null; expired: boolean }>(
      db,
      `delete from telegram_link_codes where code_hash = $1
       returning professional_id as "professionalId", created_by as "createdBy", expires_at < now() as expired`,
      [hashCode(code)],
    );
    if (!pending || pending.expired) return { status: "invalid" } as const;
    const author = await telegramAuthor(db, pending.professionalId);
    if (!author || !author.isActive || !author.businessActive) return { status: "invalid" } as const;
    const previous = await one<{ chatId: string }>(db, `select chat_id as "chatId" from telegram_links where professional_id = $1`, [
      pending.professionalId,
    ]);
    await db.query(
      `insert into telegram_links (business_id, professional_id, chat_id, telegram_name, linked_by)
       values ($1, $2, $3, $4, $5)
       on conflict (professional_id) do update
         set chat_id = excluded.chat_id, telegram_name = excluded.telegram_name, linked_by = excluded.linked_by, linked_at = now()`,
      [author.businessId, pending.professionalId, chatId, telegramName.slice(0, 120), pending.createdBy],
    );
    const replaced = previous && Number(previous.chatId) !== chatId ? " (reemplaza al chat anterior)" : "";
    await auditFromTelegram(db, author, "telegram.linked", `Conectó los avisos por Telegram de la agenda de ${author.displayName}${replaced}`);
    const others = await many<{ professionalId: string; displayName: string }>(
      db,
      `delete from telegram_links l using professionals p
        where l.chat_id = $1 and l.business_id = $2 and l.professional_id <> $3 and p.id = l.professional_id
        returning l.professional_id as "professionalId", p.display_name as "displayName"`,
      [chatId, author.businessId, pending.professionalId],
    );
    for (const other of others) {
      await logAudit(db, {
        businessId: author.businessId,
        actor: author.actor,
        actorName: author.actorName,
        action: "telegram.unlinked",
        entityType: "professional",
        entityId: other.professionalId,
        summary: `Se desconectaron los avisos por Telegram de la agenda de ${other.displayName}: ese chat se conectó a la agenda de ${author.displayName}`,
      });
    }
    return { status: "linked", firstName: author.firstName, businessName: author.businessName } as const;
  });
}

export type UnlinkReason = "stop" | "blocked" | "unreachable";

const UNLINK_SUMMARY: Record<UnlinkReason, string> = {
  stop: "con /stop en Telegram",
  blocked: "bloqueó el bot en Telegram",
  unreachable: "Telegram ya no deja escribirle a ese chat",
};

/**
 * Desvincula todas las fichas de un chat (RF-004: `/stop` y el bloqueo son de todos sus negocios; un 403 o un «chat not
 * found» al enviar, también). Cada una queda en la actividad de su negocio, con el motivo. Devuelve cuántas.
 */
export async function unlinkChat(chatId: number | string, reason: UnlinkReason): Promise<number> {
  return transaction(async (db) => {
    const removed = await many<{ professionalId: string }>(
      db,
      `delete from telegram_links where chat_id = $1 returning professional_id as "professionalId"`,
      [chatId],
    );
    for (const { professionalId } of removed) {
      const author = await telegramAuthor(db, professionalId);
      if (author) {
        await auditFromTelegram(
          db,
          author,
          "telegram.unlinked",
          `Se desconectaron los avisos por Telegram de la agenda de ${author.displayName}: ${UNLINK_SUMMARY[reason]}`,
        );
      }
    }
    return removed.length;
  });
}

/** Una ficha unida a un chat. */
export interface ChatLink {
  professionalId: string;
  businessId: string;
  businessName: string;
  displayName: string;
}

/** Las fichas unidas a un chat (activas, de negocios activos), para los comandos y el soporte. */
export function linksOfChat(chatId: number | string): Promise<ChatLink[]> {
  return many(
    pool,
    `select l.professional_id as "professionalId", l.business_id as "businessId", b.name as "businessName",
            p.display_name as "displayName"
       from telegram_links l
       join professionals p on p.id = l.professional_id and p.is_active
       join businesses b on b.id = l.business_id and b.status = 'active'
      where l.chat_id = $1
      order by l.linked_at`,
    [chatId],
  );
}

/** Un mensaje al chat de un profesional. Si Telegram ya no deja escribirle, se desvincula (como al enviar un aviso). */
export async function replyInChat(chatId: number | string, text: string, buttons: InlineButton[] = []): Promise<void> {
  try {
    await sendText(chatId, text, buttons);
  } catch (error) {
    if (!isGoneChat(error)) throw error;
    await unlinkChat(chatId, (error as TelegramError).kind === "blocked" ? "blocked" : "unreachable");
  }
}

/** Los códigos vencidos (del cron). */
export async function purgeExpiredCodes(): Promise<number> {
  const result = await pool.query("delete from telegram_link_codes where expires_at < now()");
  return result.rowCount ?? 0;
}
