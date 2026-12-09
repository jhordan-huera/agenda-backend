import { logAudit } from "../../core/audit.ts";
import { config, type WhatsAppTarget } from "../../core/config.ts";
import { many, one, pool, transaction } from "../../core/db/pool.ts";
import { DEFAULT_TIMEZONE } from "../../shared/lib/constants/app.ts";
import { getZonedNow } from "../../shared/lib/time.ts";
import { sendText } from "./evolution-client.ts";
import { autoReplyText, optOutText, type ReplyContact } from "./message-text.ts";
import { whatsappPhone } from "./whatsapp-reminders.ts";

/**
 * Los mensajes que llegan al número de Agenda360 (spec 060), desde el webhook de Evolution:
 * - «BAJA» (o «baja», «stop», «salir», «no», el mensaje entero): quita el consentimiento de todas las fichas con ese
 *   teléfono, en cualquier negocio (el paciente le habla a un solo número), y responde la confirmación;
 * - cualquier otro: una respuesta automática al día por teléfono (y 50 al día en total), con el contacto del negocio
 *   de su último recordatorio. El número no lee los mensajes.
 * Se ignoran los propios, los de grupos, los estados, los que no traen texto y los que no traen el número.
 * Nunca escribe en el registro el teléfono ni el texto.
 */

const OPT_OUT_WORDS = new Set(["baja", "stop", "salir", "no"]);
const AUTO_REPLIES_PER_DAY = 50;
/** En la actividad del negocio, la baja la hizo el paciente. */
export const WHATSAPP_PATIENT_ACTOR = "Paciente (por WhatsApp)";

export type IncomingOutcome = "ignored" | "opt_out" | "auto_reply" | "limited";

interface IncomingMessage {
  id: string | null;
  phone: string;
  text: string;
}

/** «Baja.», « BAJA », «Stop!» → la palabra sola, sin tildes, mayúsculas ni signos. */
export function isOptOut(text: string): boolean {
  const word = text
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .toLowerCase()
    .replace(/[^a-z\s]/g, " ")
    .trim()
    .replace(/\s+/g, " ");
  return OPT_OUT_WORDS.has(word);
}

/**
 * El mensaje del evento `messages.upsert` (Evolution 2.x): `{ event, instance, data: { key, message, … } }`. Acepta
 * también `data` suelto. null si no es un texto de una persona.
 */
export function readIncoming(body: unknown): IncomingMessage | null {
  if (!body || typeof body !== "object") return null;
  const payload = body as { event?: unknown; data?: unknown };
  if (payload.event !== undefined) {
    const event = String(payload.event).toLowerCase().replace(/_/g, ".");
    if (event !== "messages.upsert") return null;
  }
  const data = (payload.data ?? body) as {
    key?: { remoteJid?: unknown; fromMe?: unknown; id?: unknown };
    message?: { conversation?: unknown; extendedTextMessage?: { text?: unknown } } | null;
  };
  const key = data?.key;
  if (!key || key.fromMe === true || typeof key.remoteJid !== "string") return null;
  // Sólo personas: nada de grupos (@g.us), estados (status@broadcast), canales ni JID @lid sin número.
  const match = /^(\d{8,15})@s\.whatsapp\.net$/.exec(key.remoteJid);
  if (!match) return null;
  const raw = data.message?.conversation ?? data.message?.extendedTextMessage?.text;
  const text = typeof raw === "string" ? raw.trim() : "";
  if (!text) return null;
  return { id: typeof key.id === "string" && key.id ? key.id.slice(0, 120) : null, phone: match[1], text };
}

const today = (at: Date) => getZonedNow(DEFAULT_TIMEZONE, at).date;

async function markSent(id: string, ok: boolean, at: Date): Promise<void> {
  await pool.query(
    ok
      ? "update whatsapp_messages set status = 'sent', sent_at = $2, attempts = attempts + 1 where id = $1"
      : "update whatsapp_messages set status = 'failed', attempts = attempts + 1 where id = $1",
    ok ? [id, at.toISOString()] : [id],
  );
}

/** Quita el consentimiento de todas las fichas con ese teléfono y responde. */
async function optOut(message: IncomingMessage, at: Date, target: WhatsAppTarget | null): Promise<IncomingOutcome> {
  const logged = await transaction(async (db) => {
    // Primero por los últimos 7 dígitos y después, con la zona de cada negocio, el número completo.
    const candidates = await many<{ id: string; name: string; phone: string; businessId: string; timezone: string }>(
      db,
      `select c.id, c.name, c.phone, c.business_id as "businessId", b.timezone
         from clients c join businesses b on b.id = c.business_id
        where c.whatsapp_reminders and right(regexp_replace(c.phone, '\\D', '', 'g'), 7) = right($1, 7)
        for update of c`,
      [message.phone],
    );
    const clients = candidates.filter((client) => whatsappPhone(client.phone, client.timezone) === message.phone);
    for (const client of clients) {
      await db.query(
        `update clients
            set whatsapp_reminders = false, whatsapp_reminders_at = $2, whatsapp_reminders_source = 'reply', whatsapp_reminders_by = null
          where id = $1`,
        [client.id, at.toISOString()],
      );
      await logAudit(db, {
        businessId: client.businessId,
        actor: null,
        actorName: WHATSAPP_PATIENT_ACTOR,
        action: "client.whatsapp_reminders_changed",
        entityType: "client",
        entityId: client.id,
        summary: `${client.name} se dio de baja de los recordatorios por WhatsApp`,
        changes: [{ label: "Recordatorios por WhatsApp", before: "Sí", after: "No" }],
      });
    }
    await db.query(
      "update whatsapp_messages set status = 'skipped', reason = 'consent_removed' where phone = $1 and kind = 'reminder' and status = 'pending'",
      [message.phone],
    );
    // Una confirmación por mensaje recibido: si Evolution lo entrega dos veces, la segunda no responde.
    return one<{ id: string }>(
      db,
      `insert into whatsapp_messages (business_id, client_id, kind, phone, dedupe_key)
       values ($1, $2, 'opt_out', $3, $4)
       on conflict (dedupe_key) do nothing
       returning id`,
      [clients[0]?.businessId ?? null, clients[0]?.id ?? null, message.phone, `opt_out:${message.id ?? `${message.phone}:${at.toISOString()}`}`],
    );
  });
  if (!logged) return "ignored";
  const result = await sendText(message.phone, optOutText(), target);
  await markSent(logged.id, result.ok, at);
  return "opt_out";
}

/** Una respuesta al día por teléfono y 50 al día en total, con el contacto del negocio de su último recordatorio. */
async function autoReply(message: IncomingMessage, at: Date, target: WhatsAppTarget | null): Promise<IncomingOutcome> {
  const day = today(at);
  const repliedToday = await one<{ count: number }>(
    pool,
    `select count(*)::int as count from whatsapp_messages
      where kind = 'auto_reply' and created_at >= ($1::date::timestamp at time zone $2)`,
    [day, DEFAULT_TIMEZONE],
  );
  if ((repliedToday?.count ?? 0) >= AUTO_REPLIES_PER_DAY) return "limited";
  const last = await one<ReplyContact & { businessId: string; clientId: string | null }>(
    pool,
    `select b.name, b.phone, b.email, m.business_id as "businessId", m.client_id as "clientId"
       from whatsapp_messages m join businesses b on b.id = m.business_id
      where m.phone = $1 and m.kind = 'reminder' and m.status = 'sent'
      order by m.sent_at desc
      limit 1`,
    [message.phone],
  );
  const logged = await one<{ id: string }>(
    pool,
    `insert into whatsapp_messages (business_id, client_id, kind, phone, dedupe_key)
     values ($1, $2, 'auto_reply', $3, $4)
     on conflict (dedupe_key) do nothing
     returning id`,
    [last?.businessId ?? null, last?.clientId ?? null, message.phone, `auto_reply:${message.phone}:${day}`],
  );
  if (!logged) return "limited";
  const result = await sendText(message.phone, autoReplyText(last), target);
  await markSent(logged.id, result.ok, at);
  return "auto_reply";
}

export async function handleIncoming(
  body: unknown,
  options: { at?: Date; target?: WhatsAppTarget | null } = {},
): Promise<IncomingOutcome> {
  const at = options.at ?? new Date();
  const target = options.target === undefined ? config.whatsapp : options.target;
  const message = readIncoming(body);
  if (!message) return "ignored";
  // Lo que el propio número se escribe (otro aparato con la misma cuenta) no se contesta.
  const own = await one<{ number: string }>(pool, "select whatsapp_number as number from platform_settings");
  if (own?.number && own.number === message.phone) return "ignored";
  return isOptOut(message.text) ? optOut(message, at, target) : autoReply(message, at, target);
}
