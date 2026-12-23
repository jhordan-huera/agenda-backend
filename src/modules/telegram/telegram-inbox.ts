import { agendaScope, assertAppointmentInScope } from "../../core/agenda-scope.ts";
import { lockBusiness, type Actor } from "../../core/context.ts";
import { appointmentColumns } from "../../core/db/columns.ts";
import { findOwned } from "../../core/db/find-owned.ts";
import { isUuid, one, pool, transaction, type Db } from "../../core/db/pool.ts";
import { AppError } from "../../core/http/errors.ts";
import { hasPermission } from "../../shared/lib/permissions.ts";
import type { Appointment, AppointmentStatus, ISODate } from "../../shared/types/index.ts";
import { ensureFeedToken, feedUrls } from "./calendar-feed.ts";
import { agendaMessage } from "./telegram-agenda.ts";
import { config } from "../../core/config.ts";
import {
  callTelegram,
  isNotModified,
  keyboard,
  TelegramError,
  type TelegramChat,
  type TelegramMessage,
  type TelegramUser,
} from "./telegram-client.ts";
import { linksOfChat, linkWithCode, replyInChat as reply, telegramAuthor, unlinkChat } from "./telegram-links.ts";
import { noticeStateFor } from "./telegram-outbox.ts";
import { forwardToSupport, handleSupportGroupMessage } from "./telegram-support.ts";
import {
  agendaUrl,
  ALREADY_LINKED_TEXT,
  CALENDAR_BUTTON,
  calendarText,
  CONFIRM_PREFIX,
  confirmedLine,
  EXPIRED_CODE_TEXT,
  HELP_TEXT,
  linkedText,
  noticeButtons,
  noticeText,
  NOT_LINKED_TEXT,
  STOPPED_TEXT,
  SUPPORT_HELP_TEXT,
  SUPPORT_UNAVAILABLE_TEXT,
  type NoticeData,
  type NoticeKind,
} from "./telegram-text.ts";

/**
 * Lo que llega al bot por el webhook (spec 062): `/start <código>`, `/hoy`, `/manana`, `/calendario`, `/stop`, un
 * comando desconocido (la lista de comandos), «✅ Confirmar» (`callback_query`) y el bloqueo (`my_chat_member`
 * «kicked»). Desde la spec 063, `/soporte`, el texto libre o los archivos de un chat conectado (al soporte) y los
 * mensajes de los grupos (telegram-support.ts). Nunca falla hacia Telegram (responde 200 siempre, para que no
 * reintente). En el registro, sólo qué pasó.
 */

/** Lo que dice el resumen de la actividad cuando un cambio llega desde fuera del panel. */
export interface StatusChangeOrigin {
  /** Va al final del resumen («(por Telegram)»). */
  summaryNote: string;
  /** El autor cuando no hay usuario. */
  actorName?: string;
  /** Asistió, pero no pagó (spec 077): completarla no la deja pagada. */
  unpaid?: boolean;
}

/**
 * El cambio de estado del panel (`changeAppointmentStatus` de citas). Se recibe como parámetro: citas avisa por Telegram
 * y Telegram confirma citas, así los dos módulos no se necesitan entre sí (docs/arquitectura.md).
 */
export type ChangeAppointmentStatus = (
  db: Db,
  actor: Actor | null,
  before: Appointment,
  nextStatus: AppointmentStatus,
  notifyPatient: boolean,
  cancel?: unknown,
  origin?: StatusChangeOrigin,
) => Promise<Appointment>;

export interface TelegramInboxDeps {
  changeAppointmentStatus: ChangeAppointmentStatus;
}

interface CallbackQuery {
  id: string;
  from: TelegramUser;
  data?: string;
  message?: TelegramMessage;
}

export interface TelegramUpdate {
  update_id?: number;
  message?: TelegramMessage;
  callback_query?: CallbackQuery;
  my_chat_member?: { chat: TelegramChat; new_chat_member?: { status?: string } };
}

/** «/hoy@agenda360bot mañana» → «/hoy». */
const commandOf = (text: string) => text.split(/\s+/)[0]!.replace(/@\w+$/, "").toLowerCase();

const telegramNameOf = (user: TelegramUser | undefined) =>
  [user?.first_name, user?.last_name].filter(Boolean).join(" ") || (user?.username ? `@${user.username}` : "");

async function sendAgendas(chatId: number, plusDays: 0 | 1): Promise<string> {
  const links = await linksOfChat(chatId);
  if (links.length === 0) {
    await reply(chatId, NOT_LINKED_TEXT);
    return "sin_vinculo";
  }
  for (const link of links) {
    const agenda = await agendaMessage(link.professionalId, plusDays);
    if (agenda) await reply(chatId, agenda.text, agenda.buttons);
  }
  return plusDays === 0 ? "hoy" : "manana";
}

async function sendCalendars(chatId: number): Promise<string> {
  const links = await linksOfChat(chatId);
  if (links.length === 0) {
    await reply(chatId, NOT_LINKED_TEXT);
    return "sin_vinculo";
  }
  for (const link of links) {
    const { token } = await ensureFeedToken(pool, link.professionalId);
    await reply(chatId, calendarText(link.businessName), [{ text: CALENDAR_BUTTON, url: feedUrls(token).pageUrl }]);
  }
  return "calendario";
}

/** Un mensaje del chat privado: los comandos y, de un chat conectado, lo demás va al soporte (spec 063). */
async function handleMessage(message: TelegramMessage): Promise<string> {
  const chatId = message.chat.id;
  const text = (message.text ?? "").trim();
  const command = text.startsWith("/") ? commandOf(text) : null;
  if (command === "/start") {
    const code = text.split(/\s+/)[1];
    if (!code) {
      await reply(chatId, (await linksOfChat(chatId)).length ? ALREADY_LINKED_TEXT : NOT_LINKED_TEXT);
      return "inicio_sin_codigo";
    }
    const outcome = await linkWithCode(chatId, code, telegramNameOf(message.from));
    await reply(chatId, outcome.status === "linked" ? linkedText(outcome.firstName, outcome.businessName) : EXPIRED_CODE_TEXT);
    return outcome.status === "linked" ? "vinculado" : "codigo_invalido";
  }
  if (command === "/hoy") return sendAgendas(chatId, 0);
  if (command === "/manana" || command === "/mañana") return sendAgendas(chatId, 1);
  if (command === "/calendario") return sendCalendars(chatId);
  if (command === "/stop") {
    const removed = await unlinkChat(chatId, "stop");
    await reply(chatId, removed ? STOPPED_TEXT : NOT_LINKED_TEXT);
    return removed ? "desvinculado" : "sin_vinculo";
  }
  const links = await linksOfChat(chatId);
  if (links.length === 0) {
    await reply(chatId, NOT_LINKED_TEXT);
    return "sin_vinculo";
  }
  if (command === "/soporte") {
    await reply(chatId, config.telegram?.supportChatId ? SUPPORT_HELP_TEXT : SUPPORT_UNAVAILABLE_TEXT);
    return "soporte_ayuda";
  }
  if (command) {
    await reply(chatId, HELP_TEXT);
    return "comando_desconocido";
  }
  return forwardToSupport(message, links);
}

/* --------------------------------------------------------- «Confirmar» -- */

interface ConfirmOutcome {
  /** Lo que ve el profesional al tocar el botón. */
  answer: string;
  /** La cita y su ficha, si el chat es de esa agenda (para rearmar el mensaje). */
  target: { professionalId: string; date: ISODate } | null;
  confirmed: boolean;
  emailed: boolean;
  status: AppointmentStatus | null;
}

/**
 * Confirma una cita pendiente desde Telegram, igual que en el panel con «Avisar al paciente» (RF-022): la misma función
 * (`changeAppointmentStatus`), con el negocio bloqueado, después de comprobar que el chat es de la agenda de esa cita,
 * que el profesional puede confirmarla en el panel y que no empezó. El autor es su usuario y el resumen dice «(por
 * Telegram)»; sin usuario, «<nombre> (por Telegram)».
 */
async function confirmAppointment(chatId: number, appointmentId: string, deps: TelegramInboxDeps): Promise<ConfirmOutcome> {
  const refused = (answer: string, target: ConfirmOutcome["target"] = null): ConfirmOutcome => ({
    answer,
    target,
    confirmed: false,
    emailed: false,
    status: null,
  });
  return transaction(async (db) => {
    const owner = await one<{ businessId: string; professionalId: string }>(
      db,
      `select a.business_id as "businessId", a.professional_id as "professionalId"
         from appointments a join telegram_links l on l.professional_id = a.professional_id and l.chat_id = $2
        where a.id = $1`,
      [appointmentId, chatId],
    );
    if (!owner) return refused("Esta cita no es de tu agenda.");
    await lockBusiness(db, owner.businessId);
    const before = await findOwned<Appointment>(db, "appointments", appointmentColumns(), owner.businessId, appointmentId, "Cita no encontrada.");
    if (before.professionalId !== owner.professionalId) return refused("Esta cita no es de tu agenda.");
    const target = { professionalId: owner.professionalId, date: before.date };
    if (before.status !== "pending") {
      return {
        ...refused(before.status === "confirmed" ? "Esta cita ya estaba confirmada." : "Esta cita ya no está por confirmar.", target),
        status: before.status,
      };
    }
    const started = await one<{ started: boolean }>(
      db,
      `select (a.date + a.start_time) at time zone b.timezone <= now() as started
         from appointments a join businesses b on b.id = a.business_id where a.id = $1`,
      [appointmentId],
    );
    if (started?.started) return refused("Esta cita ya empezó: revísala en el panel.");
    const author = await telegramAuthor(db, owner.professionalId);
    if (!author) return refused("Esta cita no es de tu agenda.");
    if (!author.businessActive) return refused("Este negocio está suspendido. Contacta a soporte.");
    if (author.hasUser) {
      if (!author.actor) return refused("Tu usuario ya no tiene acceso a este negocio: confírmala desde el panel.");
      if (!hasPermission(author.actor.role, "appointments.manage")) return refused("Tu rol no tiene permisos para confirmar citas.");
      assertAppointmentInScope(await agendaScope(db, author.actor, owner.businessId), before);
    }
    await deps.changeAppointmentStatus(db, author.actor, before, "confirmed", true, undefined, {
      summaryNote: "(por Telegram)",
      actorName: author.actorName,
    });
    // Con la confirmación salió el email al paciente (si el negocio los envía y tiene email): en esta transacción.
    const email = await one<{ emailed: boolean }>(
      db,
      `select exists (select 1 from notifications
                       where appointment_id = $1 and type = 'appointment_confirmed' and created_at = now()) as emailed`,
      [appointmentId],
    );
    const emailed = Boolean(email?.emailed);
    return { answer: emailed ? "Cita confirmada. Le avisamos al paciente." : "Cita confirmada.", target, confirmed: true, emailed, status: "confirmed" };
  });
}

/**
 * Rearma el mensaje que tenía el botón con la cita como quedó, sin «Confirmar» y con la línea del resultado. Un mensaje
 * con foto o archivo (el del comprobante) se edita con editMessageCaption.
 */
async function updateConfirmMessage(query: CallbackQuery, appointmentId: string, outcome: ConfirmOutcome): Promise<void> {
  const message = query.message!;
  const target = outcome.target!;
  const sent = await one<{ id: string; kind: NoticeKind; data: NoticeData }>(
    pool,
    `select id, kind, data from telegram_messages
      where telegram_chat_id = $1 and telegram_message_id = $2 and appointment_id = $3
      order by created_at desc limit 1`,
    [message.chat.id, message.message_id, appointmentId],
  );
  const state = sent ? await noticeStateFor(appointmentId, target.professionalId, sent.kind, sent.data, { check: false }) : null;
  const media = Boolean(message.photo || message.document);
  const where = { chat_id: message.chat.id, message_id: message.message_id };
  try {
    if (!sent || !state || typeof state === "string") {
      await callTelegram("editMessageReplyMarkup", {
        ...where,
        reply_markup: keyboard([{ text: "Ver en la agenda", url: agendaUrl({ id: appointmentId, date: target.date }) }]),
      });
      return;
    }
    const text = noticeText(sent.kind, state, sent.data) + confirmedLine({ confirmed: outcome.confirmed, emailed: outcome.emailed, status: outcome.status! });
    const markup = keyboard(noticeButtons(sent.kind, state).filter((button) => !button.callback_data));
    await callTelegram(
      media ? "editMessageCaption" : "editMessageText",
      media
        ? { ...where, caption: text, parse_mode: "HTML", reply_markup: markup }
        : { ...where, text, parse_mode: "HTML", link_preview_options: { is_disabled: true }, reply_markup: markup },
    );
    await pool.query(`update telegram_messages set data = data || '{"confirm": false}'::jsonb where id = $1`, [sent.id]);
  } catch (error) {
    if (!isNotModified(error)) throw error;
  }
}

async function handleCallback(query: CallbackQuery, deps: TelegramInboxDeps): Promise<string> {
  const answer = (text: string) => callTelegram("answerCallbackQuery", { callback_query_id: query.id, text }).catch(() => undefined);
  const data = query.data ?? "";
  const appointmentId = data.startsWith(CONFIRM_PREFIX) ? data.slice(CONFIRM_PREFIX.length) : "";
  const chat = query.message?.chat;
  if (!chat || chat.type !== "private" || !isUuid(appointmentId)) {
    await answer("Este botón ya no sirve.");
    return "boton_desconocido";
  }
  let outcome: ConfirmOutcome;
  try {
    outcome = await confirmAppointment(chat.id, appointmentId, deps);
  } catch (error) {
    if (!(error instanceof AppError)) throw error;
    outcome = { answer: error.message, target: null, confirmed: false, emailed: false, status: null };
  }
  await answer(outcome.answer);
  // Se rearma si cambió o si ya no estaba pendiente; un rechazo con la cita todavía pendiente deja el mensaje igual.
  if (outcome.target && outcome.status) await updateConfirmMessage(query, appointmentId, outcome);
  return outcome.confirmed ? "confirmada" : "confirmar_rechazado";
}

/* -------------------------------------------------------------- Entrada -- */

/** Atiende un mensaje del webhook (o de `npm run telegram:poll`). Devuelve qué pasó, para el registro. */
export async function handleTelegramUpdate(update: TelegramUpdate, deps: TelegramInboxDeps): Promise<string> {
  try {
    const member = update?.my_chat_member;
    if (member) {
      if (member.chat?.type !== "private" || member.new_chat_member?.status !== "kicked") return "ignorado";
      const removed = await unlinkChat(member.chat.id, "blocked");
      return removed ? "bloqueado" : "ignorado";
    }
    if (update?.callback_query) return await handleCallback(update.callback_query, deps);
    const message = update?.message;
    if (message?.chat?.type === "group" || message?.chat?.type === "supergroup") return await handleSupportGroupMessage(message);
    if (!message?.chat || message.chat.type !== "private") return "ignorado";
    return await handleMessage(message);
  } catch (error) {
    console.error(`[telegram] No se pudo atender un mensaje (${error instanceof TelegramError ? error.kind : ((error as { code?: string })?.code ?? "error")}).`);
    return "error";
  }
}
