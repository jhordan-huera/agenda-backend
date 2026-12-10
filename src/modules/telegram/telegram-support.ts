import { config } from "../../core/config.ts";
import { one, pool } from "../../core/db/pool.ts";
import { callTelegram, isGoneChat, sendText, TelegramError, type TelegramMessage } from "./telegram-client.ts";
import { replyInChat, unlinkChat, type ChatLink } from "./telegram-links.ts";
import {
  esc,
  SUPPORT_BLOCKED_TEXT,
  SUPPORT_FAILED_TEXT,
  SUPPORT_GONE_TEXT,
  SUPPORT_LIMIT_TEXT,
  SUPPORT_NOT_DELIVERED_TEXT,
  SUPPORT_RECEIVED_TEXT,
  SUPPORT_REPLY_TITLE,
  SUPPORT_TOO_OLD_TEXT,
  SUPPORT_UNAVAILABLE_TEXT,
  SUPPORT_UNLINKED_TEXT,
  supportHeaderText,
  supportHereText,
} from "./telegram-text.ts";

/**
 * El soporte de Agenda360 por el mismo bot (spec 063). Lo que un profesional conectado le escribe al bot llega al grupo
 * de soporte del equipo (`TELEGRAM_SUPPORT_CHAT_ID`): una línea con su nombre y su negocio, y debajo el mensaje copiado
 * por Telegram (`copyMessage`). Quien responde en el grupo a cualquiera de los dos le contesta por el bot. Agenda360 no
 * guarda el contenido, sólo qué mensaje del grupo es de qué chat (30 días); en el registro, sólo qué pasó.
 */

/** «📨 Le llegó…» como mucho una vez en este tiempo. */
const ACK_MINUTES = 10;
/** Mensajes de un chat por hora que llegan al grupo. */
const HOURLY_LIMIT = 30;
/** Días que se puede responder a un mensaje (luego se borra de qué chat era). */
export const SUPPORT_MESSAGE_DAYS = 30;
const DAY_MS = 24 * 60 * 60 * 1000;

const supportChat = () => config.telegram?.supportChatId ?? null;

async function remember(supportChatId: number, supportMessageId: number, chatId: number, link: ChatLink): Promise<void> {
  await pool.query(
    `insert into telegram_support_messages (support_message_id, support_chat_id, chat_id, professional_id, business_id)
     values ($1, $2, $3, $4, $5) on conflict do nothing`,
    [supportMessageId, supportChatId, chatId, link.professionalId, link.businessId],
  );
}

/**
 * Un mensaje (texto, foto o archivo) de un chat conectado a una o más fichas: al grupo de soporte, con la línea de quién
 * es (RF-003). Más de 30 en una hora se frenan (RF-005); la confirmación, una vez cada 10 minutos (RF-004).
 */
export async function forwardToSupport(message: TelegramMessage, links: ChatLink[]): Promise<string> {
  const chatId = message.chat.id;
  const supportChatId = supportChat();
  if (supportChatId === null) {
    await replyInChat(chatId, SUPPORT_UNAVAILABLE_TEXT);
    return "soporte_no_disponible";
  }
  // Dos filas por mensaje: la línea con el nombre y la copia.
  const recent = (await one<{ lastHour: number; acked: boolean }>(
    pool,
    `select count(*)::int as "lastHour", coalesce(bool_or(created_at > now() - make_interval(mins => $2)), false) as acked
       from telegram_support_messages where chat_id = $1 and created_at > now() - interval '1 hour'`,
    [chatId, ACK_MINUTES],
  ))!;
  if (recent.lastHour >= HOURLY_LIMIT * 2) {
    await replyInChat(chatId, SUPPORT_LIMIT_TEXT);
    return "soporte_frenado";
  }
  const [main] = links;
  try {
    const line = await sendText(supportChatId, supportHeaderText(main!.displayName, [...new Set(links.map((link) => link.businessName))]));
    await remember(supportChatId, line.message_id, chatId, main!);
    const copy = await callTelegram<{ message_id: number }>("copyMessage", {
      chat_id: supportChatId,
      from_chat_id: chatId,
      message_id: message.message_id,
    });
    await remember(supportChatId, copy.message_id, chatId, main!);
  } catch (error) {
    console.error(`[telegram] No se pudo pasar un mensaje al soporte (${error instanceof TelegramError ? error.kind : "error"}).`);
    await replyInChat(chatId, SUPPORT_FAILED_TEXT);
    return "soporte_fallo";
  }
  if (!recent.acked) await replyInChat(chatId, SUPPORT_RECEIVED_TEXT);
  return "soporte";
}

/** Un aviso al equipo en el grupo, como respuesta a su mensaje. */
function tellGroup(message: TelegramMessage, text: string): Promise<unknown> {
  return callTelegram("sendMessage", {
    chat_id: message.chat.id,
    text,
    parse_mode: "HTML",
    reply_parameters: { message_id: message.message_id, allow_sending_without_reply: true },
  }).catch((error: unknown) => {
    console.error(`[telegram] No se pudo avisar en el grupo de soporte (${error instanceof TelegramError ? error.kind : "error"}).`);
  });
}

/** Un mensaje del bot de hace más de 30 días: ya no se sabe de qué chat era. */
function tooOld(replied: NonNullable<TelegramMessage["reply_to_message"]>): boolean {
  const username = config.telegram?.username.toLowerCase();
  return Boolean(
    replied.from?.is_bot && replied.from.username?.toLowerCase() === username && replied.date && replied.date * 1000 < Date.now() - SUPPORT_MESSAGE_DAYS * DAY_MS,
  );
}

/**
 * Un mensaje de un grupo. `/soporteaqui` responde en cualquiera con su identificador (RF-012); en el de soporte, una
 * respuesta a un mensaje de un profesional le llega por el bot, firmada «💬 Soporte de Agenda360» (RF-007, RF-008), y
 * el bot le pone 👍 o avisa por qué no salió (RF-009). Lo demás se ignora (RF-010, RF-013).
 */
export async function handleSupportGroupMessage(message: TelegramMessage): Promise<string> {
  const groupId = message.chat.id;
  const supportChatId = supportChat();
  if (/^\/soporteaqui(@\w+)?$/i.test((message.text ?? "").trim())) {
    await sendText(groupId, supportHereText(groupId, groupId === supportChatId));
    return "soporte_aqui";
  }
  const replied = message.reply_to_message;
  if (supportChatId === null || groupId !== supportChatId || !replied) return "ignorado";
  const target = await one<{ chatId: string }>(
    pool,
    `select chat_id as "chatId" from telegram_support_messages
      where support_chat_id = $1 and support_message_id = $2 and created_at > now() - make_interval(days => $3)`,
    [groupId, replied.message_id, SUPPORT_MESSAGE_DAYS],
  );
  if (!target) {
    if (!tooOld(replied)) return "ignorado";
    await tellGroup(message, SUPPORT_TOO_OLD_TEXT);
    return "soporte_respuesta_vieja";
  }
  if (!(await one(pool, "select 1 from telegram_links where chat_id = $1 limit 1", [target.chatId]))) {
    await tellGroup(message, SUPPORT_UNLINKED_TEXT);
    return "soporte_sin_vinculo";
  }
  try {
    if (message.text) {
      await sendText(target.chatId, `${SUPPORT_REPLY_TITLE}\n${esc(message.text)}`);
    } else {
      await sendText(target.chatId, SUPPORT_REPLY_TITLE);
      await callTelegram("copyMessage", { chat_id: target.chatId, from_chat_id: groupId, message_id: message.message_id });
    }
  } catch (error) {
    const kind = error instanceof TelegramError ? error.kind : "error";
    console.error(`[telegram] No se pudo entregar una respuesta del soporte (${kind}).`);
    if (isGoneChat(error)) {
      await unlinkChat(target.chatId, kind === "blocked" ? "blocked" : "unreachable");
      await tellGroup(message, kind === "blocked" ? SUPPORT_BLOCKED_TEXT : SUPPORT_GONE_TEXT);
    } else {
      await tellGroup(message, SUPPORT_NOT_DELIVERED_TEXT);
    }
    return "soporte_respuesta_fallo";
  }
  await callTelegram("setMessageReaction", {
    chat_id: groupId,
    message_id: message.message_id,
    reaction: [{ type: "emoji", emoji: "👍" }],
  }).catch(() => undefined);
  return "soporte_respuesta";
}

/** Limpieza del cron: de qué chat era cada mensaje, a los 30 días. */
export async function purgeOldSupportMessages(): Promise<number> {
  const result = await pool.query("delete from telegram_support_messages where created_at < now() - make_interval(days => $1)", [
    SUPPORT_MESSAGE_DAYS,
  ]);
  return result.rowCount ?? 0;
}
