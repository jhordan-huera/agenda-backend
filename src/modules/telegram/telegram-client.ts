import { config, type TelegramBot } from "../../core/config.ts";

/**
 * Las llamadas a la Bot API de Telegram (spec 062), con `fetch` y un tiempo máximo. Los errores llegan clasificados
 * (TelegramError) para decidir qué hacer: reintentar, esperar lo que pide Telegram o desvincular el chat. Nunca se
 * registra la dirección (lleva el token), el texto ni la descripción del error de Telegram.
 */

export type TelegramFailure =
  /** 429: esperar `retryAfter` segundos. */
  | "rate_limited"
  /** 403: el profesional bloqueó el bot o borró su cuenta. Se desvincula. */
  | "blocked"
  /** 400 «chat not found»: se desvincula. */
  | "chat_not_found"
  /** Otro 400: Telegram no acepta ese mensaje; no se reintenta. */
  | "bad_request"
  /** 401 o 404: el token no vale. */
  | "unauthorized"
  /** Sin respuesta, tiempo agotado o un 5xx: se reintenta. */
  | "unreachable";

export class TelegramError extends Error {
  readonly kind: TelegramFailure;
  readonly method: string;
  readonly retryAfter: number | null;
  /** La descripción de Telegram («Bad Request: message is not modified»): para decidir, nunca para el registro. */
  readonly description: string;

  constructor(kind: TelegramFailure, method: string, retryAfter: number | null = null, description = "") {
    super(`Telegram ${method}: ${kind}`);
    this.name = "TelegramError";
    this.kind = kind;
    this.method = method;
    this.retryAfter = retryAfter;
    this.description = description;
  }
}

/** Telegram ya no deja escribirle a ese chat: el vínculo se borra. */
export const isGoneChat = (error: unknown) =>
  error instanceof TelegramError && (error.kind === "blocked" || error.kind === "chat_not_found");

/** Editar un mensaje sin cambios: Telegram lo rechaza, pero ya está como debe. */
export const isNotModified = (error: unknown) => error instanceof TelegramError && /message is not modified/i.test(error.description);

const DEFAULT_TIMEOUT_MS = 10_000;

interface ApiReply<T> {
  ok?: boolean;
  result?: T;
  description?: string;
  parameters?: { retry_after?: number };
}

function bot(method: string): TelegramBot {
  if (!config.telegram) throw new TelegramError("unauthorized", method);
  return config.telegram;
}

function classify(method: string, status: number, reply: ApiReply<unknown> | null): TelegramError {
  const description = typeof reply?.description === "string" ? reply.description : "";
  if (status === 429) return new TelegramError("rate_limited", method, Math.max(1, Number(reply?.parameters?.retry_after) || 30), description);
  if (status === 403 || /blocked by the user|user is deactivated|bot was kicked/i.test(description)) {
    return new TelegramError("blocked", method, null, description);
  }
  if (/chat not found/i.test(description)) return new TelegramError("chat_not_found", method, null, description);
  if (status === 400) return new TelegramError("bad_request", method, null, description);
  if (status === 401 || status === 404) return new TelegramError("unauthorized", method, null, description);
  return new TelegramError("unreachable", method, null, description);
}

async function request<T>(method: string, body: string | FormData, timeoutMs: number): Promise<T> {
  const { apiUrl, token } = bot(method);
  let response: Response;
  try {
    response = await fetch(`${apiUrl}/bot${token}/${method}`, {
      method: "POST",
      ...(typeof body === "string" ? { headers: { "Content-Type": "application/json" } } : {}),
      body,
      signal: AbortSignal.timeout(Math.max(1_000, timeoutMs)),
    });
  } catch {
    throw new TelegramError("unreachable", method);
  }
  const reply = (await response.json().catch(() => null)) as ApiReply<T> | null;
  if (response.ok && reply?.ok) return reply.result as T;
  throw classify(method, response.status, reply);
}

/** Un método de la Bot API con sus parámetros en JSON. */
export function callTelegram<T = unknown>(method: string, params: Record<string, unknown> = {}, options: { timeoutMs?: number } = {}): Promise<T> {
  return request<T>(method, JSON.stringify(params), options.timeoutMs ?? DEFAULT_TIMEOUT_MS);
}

/** Un método que sube un archivo (sendPhoto, sendDocument), en multipart. */
export function uploadToTelegram<T = unknown>(method: string, form: FormData, options: { timeoutMs?: number } = {}): Promise<T> {
  return request<T>(method, form, options.timeoutMs ?? DEFAULT_TIMEOUT_MS * 3);
}

/** Un botón bajo el mensaje: abre una dirección o manda `callback_data` al bot. */
export interface InlineButton {
  text: string;
  url?: string;
  callback_data?: string;
}

/** Lo que devuelve Telegram de un mensaje enviado (lo que se usa). */
export interface SentMessage {
  message_id: number;
}

export interface TelegramChat {
  id: number;
  type: string;
}

export interface TelegramUser {
  id: number;
  is_bot?: boolean;
  first_name?: string;
  last_name?: string;
  username?: string;
}

/** Un mensaje que llega al bot (lo que se usa). `date`: segundos desde 1970. */
export interface TelegramMessage {
  message_id: number;
  chat: TelegramChat;
  from?: TelegramUser;
  date?: number;
  text?: string;
  caption?: string;
  photo?: unknown[];
  document?: unknown;
  reply_to_message?: { message_id: number; from?: TelegramUser; date?: number };
}

/** Un botón por fila, como en la prueba del dueño. */
export const keyboard = (buttons: InlineButton[]) => ({ inline_keyboard: buttons.map((button) => [button]) });

/**
 * Un mensaje en HTML. Telegram rechaza los botones con direcciones de este equipo (http://localhost, en desarrollo): en
 * ese caso sale sin ellos y con una nota, salvo los que mandan algo al bot.
 */
export async function sendText(
  chatId: number | string,
  text: string,
  buttons: InlineButton[] = [],
  options: { timeoutMs?: number } = {},
): Promise<SentMessage> {
  const params = { chat_id: chatId, text, parse_mode: "HTML", link_preview_options: { is_disabled: true } };
  try {
    return await callTelegram<SentMessage>("sendMessage", buttons.length ? { ...params, reply_markup: keyboard(buttons) } : params, options);
  } catch (error) {
    if (!withoutLocalLinks(error, buttons)) throw error;
    const kept = buttons.filter((button) => !button.url);
    const note = "\n\n<i>(Telegram no acepta los botones con la dirección de este equipo.)</i>";
    return callTelegram<SentMessage>(
      "sendMessage",
      { ...params, text: text + note, ...(kept.length ? { reply_markup: keyboard(kept) } : {}) },
      options,
    );
  }
}

/** Telegram rechazó un botón con dirección: sólo pasa con direcciones de este equipo. */
export const withoutLocalLinks = (error: unknown, buttons: InlineButton[]) =>
  error instanceof TelegramError &&
  error.kind === "bad_request" &&
  /url|button/i.test(error.description) &&
  buttons.some((button) => button.url);
