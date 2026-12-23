import { waitUntil } from "@vercel/functions";
import { config } from "../../core/config.ts";
import { many, one, pool, type Db } from "../../core/db/pool.ts";
import { receiptStorage } from "../../core/file-storage.ts";
import { RECEIPT_MAX_BYTES } from "../../shared/lib/validations/payment.ts";
import type { ISODate } from "../../shared/types/index.ts";
import { agendaMessage, outsideAgendaWindow } from "./telegram-agenda.ts";
import {
  callTelegram,
  isGoneChat,
  isNotModified,
  keyboard,
  sendText,
  TelegramError,
  uploadToTelegram,
  withoutLocalLinks,
  type InlineButton,
  type SentMessage,
} from "./telegram-client.ts";
import { unlinkChat } from "./telegram-links.ts";
import { noticeButtons, noticeText, type NoticeData, type NoticeKind, type NoticeState } from "./telegram-text.ts";

/**
 * La cola de los avisos por Telegram (spec 062, RF-007 a RF-011). Los enganches de las citas sólo ponen una fila en
 * cola, en su punto de guardado (`aviso_telegram`): si algo falla, la acción sigue igual. La fila no guarda el texto:
 * se arma al enviar, con la cita como está en ese momento. Sale al momento (en Lambda, antes de responder; en local y
 * en Vercel, un segundo después) y el cron reintenta lo que quedó. Se descarta lo que ya no sirve (la cita empezó, se
 * canceló o se pasó a otra agenda) y se borra a los 30 días. En el registro, sólo el tipo y los ids.
 */

export type TelegramKind = NoticeKind | "daily_agenda";

export interface TelegramNoticeInput {
  kind: NoticeKind;
  appointmentId: string;
  /** La agenda que recibe el aviso; por defecto, la de la cita (al pasarla a otra, el aviso a la anterior). */
  professionalId?: string;
  /** Quien hizo el cambio: a la ficha de esa persona no se le avisa. null: el paciente o el sistema. */
  actorUserId: string | null;
  data?: NoticeData;
}

/** Un aviso por cita y tipo cuando no tiene sentido repetirlo (también lo usa el WhatsApp del equipo, spec 071). */
export function dedupeKeyOf(input: TelegramNoticeInput): string | null {
  switch (input.kind) {
    case "new_booking":
      return `reserva:${input.appointmentId}`;
    case "new_series":
      return `serie:${input.appointmentId}`;
    case "receipt":
      return `comprobante:${input.appointmentId}`;
    case "patient_confirmed":
      return `confirmo:${input.appointmentId}:${input.data?.clientId ?? ""}`;
    default:
      return null;
  }
}

/**
 * Pone un aviso en cola si la ficha está conectada y lo quiere (RF-007): las citas nuevas, con «Avisarle de cada cita
 * nueva»; el comprobante, con las reglas de su email (en los negocios que lo piden, siempre); lo demás, siempre. Nunca
 * a quien hizo el cambio, ni de una cita que ya empezó. Devuelve si quedó en cola.
 */
export async function queueTelegramNotice(db: Db, input: TelegramNoticeInput): Promise<boolean> {
  if (!config.telegram) return false;
  let savepoint = false;
  try {
    await db.query("savepoint aviso_telegram");
    savepoint = true;
    const queued = await one(
      db,
      `insert into telegram_messages (business_id, professional_id, appointment_id, kind, data, dedupe_key)
       select a.business_id, p.id, a.id, $2::text, $3::jsonb, $4::text
         from appointments a
         join businesses b on b.id = a.business_id and b.status = 'active'
         join professionals p on p.id = coalesce($5::uuid, a.professional_id) and p.business_id = a.business_id and p.is_active
         join telegram_links l on l.professional_id = p.id
        where a.id = $1
          and ($6::uuid is null or p.user_id is distinct from $6::uuid)
          and (a.date + a.start_time) at time zone b.timezone > now()
          and case $2::text
                when 'receipt' then b.payment_reminders or p.notify_new_appointments
                when 'new_booking' then p.notify_new_appointments
                when 'new_appointment' then p.notify_new_appointments
                when 'new_series' then p.notify_new_appointments
                else true
              end
       on conflict (dedupe_key) do nothing
       returning id`,
      [input.appointmentId, input.kind, JSON.stringify(input.data ?? {}), dedupeKeyOf(input), input.professionalId ?? null, input.actorUserId],
    );
    await db.query("release savepoint aviso_telegram");
    if (queued) scheduleTelegramDelivery();
    return Boolean(queued);
  } catch (error) {
    if (savepoint) await db.query("rollback to savepoint aviso_telegram").catch(() => undefined);
    console.error(`[telegram] No se pudo poner en cola el aviso ${input.kind} (${(error as { code?: string })?.code ?? "error"}).`);
    return false;
  }
}

/* ------------------------------------------------------------------ Envío -- */

interface QueuedMessage {
  id: string;
  businessId: string;
  professionalId: string;
  appointmentId: string | null;
  kind: TelegramKind;
  data: NoticeData & { date?: ISODate; confirm?: boolean };
  attempts: number;
  createdAt: string;
}

/** Lo que hizo una pasada (sólo cifras). */
export interface TelegramQueueReport {
  sent: number;
  skipped: number;
  failed: number;
  retrying: number;
}

const emptyReport = (): TelegramQueueReport => ({ sent: 0, skipped: 0, failed: 0, retrying: 0 });

const BATCH_SIZE = 10;
/** Un lote queda reservado este tiempo mientras se envía: si el proceso muere, vuelve a la cola. */
const CLAIM_MINUTES = 2;
/** Intentos antes de darlo por perdido (los 429 no cuentan como fallo, pero sí como intento). */
const MAX_ATTEMPTS = 8;

function claimBatch(): Promise<QueuedMessage[]> {
  return many<QueuedMessage>(
    pool,
    `update telegram_messages set attempts = attempts + 1, next_attempt_at = now() + make_interval(mins => $2)
      where id in (select id from telegram_messages
                    where status = 'pending' and next_attempt_at <= now()
                    order by created_at limit $1 for update skip locked)
      returning id, business_id as "businessId", professional_id as "professionalId", appointment_id as "appointmentId",
                kind, data, attempts, created_at as "createdAt"`,
    [BATCH_SIZE, CLAIM_MINUTES],
  ).then((rows) => rows.sort((a, b) => String(a.createdAt).localeCompare(String(b.createdAt))));
}

async function finish(message: QueuedMessage, status: "sent" | "skipped" | "failed", reason: string | null, report: TelegramQueueReport) {
  await pool.query(
    `update telegram_messages set status = $2, reason = $3, sent_at = case when $2 = 'sent' then now() else sent_at end where id = $1`,
    [message.id, status, reason],
  );
  report[status]++;
}

/** Vuelve a la cola: dentro de `seconds` segundos. */
async function retryLater(message: QueuedMessage, seconds: number, reason: string, report: TelegramQueueReport) {
  await pool.query(
    "update telegram_messages set reason = $2, next_attempt_at = now() + make_interval(secs => $3) where id = $1",
    [message.id, reason, seconds],
  );
  report.retrying++;
}

/** La cita como la cuentan los avisos, con lo que hace falta para decidir si el aviso todavía sirve. */
interface AppointmentRow extends Omit<NoticeState, "patients" | "confirmedBy"> {
  professionalId: string;
  clientName: string;
  extraNames: string[];
  started: boolean;
}

function appointmentRow(appointmentId: string, professionalId: string): Promise<AppointmentRow | null> {
  return one<AppointmentRow>(
    pool,
    `select a.id, to_char(a.date, 'YYYY-MM-DD') as date, to_char(a.start_time, 'HH24:MI') as "startTime",
            to_char(a.end_time, 'HH24:MI') as "endTime", a.status, a.professional_id as "professionalId",
            b.name as "businessName", coalesce(s.name, '') as "serviceName", c.name as "clientName",
            coalesce((select array_agg(ec.name order by ac.created_at, ac.client_id)
                        from appointment_clients ac join clients ec on ec.id = ac.client_id
                       where ac.appointment_id = a.id), '{}') as "extraNames",
            a.receipt_at is not null as "hasReceipt",
            exists (select 1 from telegram_messages m
                     where m.appointment_id = a.id and m.professional_id = $2 and m.kind = 'receipt' and m.status = 'sent') as "receiptNotice",
            a.cancelled_by_name as "cancelledByName", coalesce(p.display_name, '') as "professionalName",
            (a.date + a.start_time) at time zone b.timezone <= now() as started
       from appointments a
       join businesses b on b.id = a.business_id
       join clients c on c.id = a.client_id
       left join services s on s.id = a.service_id
       left join professionals p on p.id = a.professional_id
      where a.id = $1`,
    [appointmentId, professionalId],
  );
}

/** Por qué un aviso de esa cita ya no sirve (la cita empezó, se canceló o se pasó a otra agenda); null: sirve. */
function staleReason(row: AppointmentRow, kind: NoticeKind, professionalId: string): string | null {
  if (row.started) return "empezo";
  if (kind === "cancelled" || kind === "series_cancelled") return row.status === "cancelled" ? null : "ya_no_cancelada";
  if (kind === "moved_away") return row.professionalId === professionalId ? "volvio_a_su_agenda" : null;
  if (row.status === "cancelled") return "cancelada";
  return row.professionalId === professionalId ? null : "otra_agenda";
}

/**
 * La cita como está ahora, lista para el texto; o por qué el aviso ya no sirve. `check: false` sólo para rearmar un
 * aviso ya enviado (después de «Confirmar»): no descarta nada.
 */
export async function noticeStateFor(
  appointmentId: string,
  professionalId: string,
  kind: NoticeKind,
  data: NoticeData,
  options: { check?: boolean } = {},
): Promise<NoticeState | string> {
  const row = await appointmentRow(appointmentId, professionalId);
  if (!row) return "sin_cita";
  const stale = options.check === false ? null : staleReason(row, kind, professionalId);
  if (stale) return stale;
  const confirmedBy = data.clientId
    ? ((await one<{ name: string }>(pool, "select name from clients where id = $1", [data.clientId]))?.name ?? null)
    : null;
  const { clientName, extraNames, started: _started, professionalId: _professionalId, ...state } = row;
  return { ...state, patients: [clientName, ...extraNames], confirmedBy };
}

const PHOTO_TYPES = new Set(["image/jpeg", "image/png", "image/webp"]);
/** El texto de una foto o un archivo (caption): Telegram no acepta más. */
const CAPTION_MAX = 1024;

/**
 * El aviso del comprobante con el archivo que subió el paciente (decisión del dueño, 2026-12-09): foto si es JPG, PNG o
 * WebP; archivo si es PDF o HEIC, con el aviso como su texto y los botones. Se sube en multipart (no por dirección). Sin
 * archivo, o si no se puede leer o Telegram no lo acepta, sale el aviso de texto.
 */
async function sendReceiptNotice(
  chatId: string,
  caption: string,
  buttons: InlineButton[],
  appointmentId: string,
  timeoutMs: number,
): Promise<SentMessage> {
  const file = await one<{ storagePath: string; contentType: string; fileName: string }>(
    pool,
    `select storage_path as "storagePath", content_type as "contentType", file_name as "fileName" from payment_receipts
      where appointment_id = $1 and status = 'ready' order by created_at desc limit 1`,
    [appointmentId],
  );
  const content =
    file && receiptStorage && caption.length <= CAPTION_MAX
      ? await receiptStorage.readHead(file.storagePath, RECEIPT_MAX_BYTES).catch(() => {
          console.error(`[telegram] No se pudo leer el comprobante de la cita ${appointmentId}: sale el aviso sin el archivo.`);
          return null;
        })
      : null;
  if (!file || !content || content.length === 0) return sendText(chatId, caption, buttons, { timeoutMs });
  const asPhoto = PHOTO_TYPES.has(file.contentType);
  const extension = file.storagePath.includes(".") ? file.storagePath.slice(file.storagePath.lastIndexOf(".")) : "";
  const upload = (withButtons: InlineButton[]) => {
    const form = new FormData();
    form.append("chat_id", chatId);
    form.append("caption", caption);
    form.append("parse_mode", "HTML");
    if (withButtons.length) form.append("reply_markup", JSON.stringify(keyboard(withButtons)));
    form.append(
      asPhoto ? "photo" : "document",
      new Blob([new Uint8Array(content)], { type: file.contentType }),
      asPhoto ? `comprobante${extension}` : file.fileName || `comprobante${extension}`,
    );
    return uploadToTelegram<SentMessage>(asPhoto ? "sendPhoto" : "sendDocument", form, { timeoutMs });
  };
  try {
    return await upload(buttons);
  } catch (error) {
    if (withoutLocalLinks(error, buttons)) return upload(buttons.filter((button) => !button.url));
    if (!(error instanceof TelegramError && error.kind === "bad_request")) throw error;
    console.error(`[telegram] Telegram no aceptó el archivo del comprobante de la cita ${appointmentId}: sale el aviso sin él.`);
    return sendText(chatId, caption, buttons, { timeoutMs });
  }
}

/**
 * Llegó el comprobante y su aviso ya salió: los avisos anteriores de esa cita que tenían «✅ Confirmar» (la reserva)
 * lo pierden y remiten al del comprobante, que lleva la foto y su propio «Confirmar» (RF-022). Se edita el texto, no
 * sólo los botones. Si falla, el aviso anterior queda como estaba.
 */
async function stripEarlierConfirm(message: QueuedMessage, timeoutMs: number): Promise<void> {
  const earlier = await many<{ id: string; kind: NoticeKind; data: NoticeData; chatId: string; messageId: string }>(
    pool,
    `select id, kind, data, telegram_chat_id as "chatId", telegram_message_id as "messageId" from telegram_messages
      where appointment_id = $1 and professional_id = $2 and status = 'sent' and kind <> 'receipt'
        and (data ->> 'confirm')::boolean and telegram_message_id is not null`,
    [message.appointmentId, message.professionalId],
  );
  for (const row of earlier) {
    const state = await noticeStateFor(message.appointmentId!, message.professionalId, row.kind, row.data);
    if (typeof state === "string") continue;
    try {
      await callTelegram(
        "editMessageText",
        {
          chat_id: row.chatId,
          message_id: Number(row.messageId),
          text: noticeText(row.kind, state, row.data),
          parse_mode: "HTML",
          link_preview_options: { is_disabled: true },
          reply_markup: keyboard(noticeButtons(row.kind, state)),
        },
        { timeoutMs },
      );
    } catch (error) {
      if (!isNotModified(error)) {
        console.error(`[telegram] No se pudo quitar «Confirmar» del aviso ${row.id} (${error instanceof TelegramError ? error.kind : "error"}).`);
        continue;
      }
    }
    await pool.query(`update telegram_messages set data = data || '{"confirm": false}'::jsonb where id = $1`, [row.id]);
  }
}

/** Envía un aviso: el mensaje enviado, o por qué ya no sirve. */
async function sendNotice(message: QueuedMessage, chatId: string, timeoutMs: number): Promise<{ sent: SentMessage; confirm: boolean } | string> {
  if (message.kind === "daily_agenda") {
    const agenda = await agendaMessage(message.professionalId, 0);
    if (!agenda) return "sin_ficha";
    if (agenda.date !== message.data.date || outsideAgendaWindow(agenda.minutes)) return "tarde";
    if (agenda.count === 0) return "sin_citas";
    return { sent: await sendText(chatId, agenda.text, agenda.buttons, { timeoutMs }), confirm: false };
  }
  if (!message.appointmentId) return "sin_cita";
  const state = await noticeStateFor(message.appointmentId, message.professionalId, message.kind, message.data);
  if (typeof state === "string") return state;
  const text = noticeText(message.kind, state, message.data);
  const buttons = noticeButtons(message.kind, state);
  const confirm = buttons.some((button) => button.callback_data);
  if (message.kind !== "receipt") return { sent: await sendText(chatId, text, buttons, { timeoutMs }), confirm };
  const sent = await sendReceiptNotice(chatId, text, buttons, message.appointmentId, timeoutMs);
  return { sent, confirm };
}

async function deliver(message: QueuedMessage, deadline: number, report: TelegramQueueReport): Promise<void> {
  const link = await one<{ chatId: string }>(pool, `select chat_id as "chatId" from telegram_links where professional_id = $1`, [
    message.professionalId,
  ]);
  if (!link) return finish(message, "skipped", "sin_vinculo", report);
  const timeoutMs = Math.min(10_000, deadline - Date.now());
  try {
    const outcome = await sendNotice(message, link.chatId, timeoutMs);
    if (typeof outcome === "string") return finish(message, "skipped", outcome, report);
    await pool.query(
      `update telegram_messages
          set status = 'sent', reason = null, sent_at = now(), telegram_chat_id = $2, telegram_message_id = $3,
              data = data || jsonb_build_object('confirm', $4::boolean)
        where id = $1`,
      [message.id, link.chatId, outcome.sent.message_id, outcome.confirm],
    );
    report.sent++;
    if (message.kind === "receipt") await stripEarlierConfirm(message, timeoutMs);
  } catch (error) {
    await deliveryFailed(message, link.chatId, error, report);
  }
}

async function deliveryFailed(message: QueuedMessage, chatId: string, error: unknown, report: TelegramQueueReport): Promise<void> {
  const kind = error instanceof TelegramError ? error.kind : "error";
  console.error(`[telegram] No salió el aviso ${message.kind} ${message.id} (${kind}, intento ${message.attempts}).`);
  if (isGoneChat(error)) {
    // Bloqueó el bot (o el chat ya no existe): se desvincula de todos sus negocios, con la actividad (RF-004).
    await unlinkChat(chatId, kind === "blocked" ? "blocked" : "unreachable").catch(() => undefined);
    return finish(message, "failed", kind, report);
  }
  if (error instanceof TelegramError && error.kind === "rate_limited") return retryLater(message, error.retryAfter ?? 30, kind, report);
  if (error instanceof TelegramError && error.kind === "bad_request") return finish(message, "failed", kind, report);
  if (message.attempts >= MAX_ATTEMPTS) return finish(message, "failed", kind, report);
  // 1, 2, 4, 8… minutos, como mucho una hora: el cron pasa cada 10.
  return retryLater(message, Math.min(60, 2 ** (message.attempts - 1)) * 60, kind, report);
}

let processing = false;
let pendingRun = false;

/**
 * Envía lo que está en cola y ya toca, uno detrás de otro, hasta `deadline`. Lo que no alcanza vuelve a la cola. Con
 * `maxBatches`, como mucho esos lotes (lo de al momento: uno). Si ya está enviando, se repite al terminar.
 */
export async function processTelegramQueue(options: { deadline: number; maxBatches?: number }): Promise<TelegramQueueReport> {
  const report = emptyReport();
  if (!config.telegram) return report;
  if (processing) {
    pendingRun = true;
    return report;
  }
  processing = true;
  const hasTime = () => Date.now() < options.deadline - 1_000;
  let batches = 0;
  try {
    do {
      pendingRun = false;
      const batch = await claimBatch();
      for (const [index, message] of batch.entries()) {
        if (!hasTime()) {
          await pool.query("update telegram_messages set attempts = attempts - 1, next_attempt_at = now() where id = any($1::uuid[])", [
            batch.slice(index).map((rest) => rest.id),
          ]);
          return report;
        }
        await deliver(message, options.deadline, report);
      }
      batches++;
      // Lote completo: puede haber más en cola.
      if (batch.length === BATCH_SIZE) pendingRun = true;
    } while (pendingRun && hasTime() && batches < (options.maxBatches ?? Number.POSITIVE_INFINITY));
  } catch (error) {
    console.error(`[telegram] Error al enviar la cola (${(error as { code?: string })?.code ?? "error"}).`);
  } finally {
    processing = false;
    // Quedó algo para la pasada siguiente (llegó mientras enviaba, o el lote estaba lleno).
    if (pendingRun) scheduleTelegramDelivery();
  }
  return report;
}

/** El tiempo de un envío al momento (en Lambda, antes de responder). */
const FLUSH_BUDGET_MS = 4_000;

let scheduled: NodeJS.Timeout | null = null;
/** Lambda: esta petición puso avisos en cola (se envían al responder). */
let deliveryRequested = false;
let immediateDelivery = true;

/** Para el cron de GitHub: envía él mismo, en su pasada, lo que pone en cola. */
export function disableImmediateTelegramDelivery(): void {
  immediateDelivery = false;
}

/**
 * Pide un envío en breve. El segundo de espera deja que termine la transacción que lo puso en cola (si aún no terminó,
 * lo recoge la pasada siguiente o el cron). Nunca retrasa la respuesta, salvo en Lambda: ahí sale al responder.
 */
export function scheduleTelegramDelivery(): void {
  if (!config.telegram || !immediateDelivery) return;
  if (config.onLambda) {
    deliveryRequested = true;
    return;
  }
  if (scheduled) return;
  const delivery = new Promise<void>((resolve) => {
    scheduled = setTimeout(() => {
      scheduled = null;
      void processTelegramQueue({ deadline: Date.now() + FLUSH_BUDGET_MS * 2, maxBatches: 1 }).finally(() => resolve());
    }, 1_000);
  });
  if (config.onVercel) waitUntil(delivery);
}

/**
 * Lambda congela la ejecución al responder: los avisos que la petición puso en cola se envían justo antes (lo llama
 * app.ts, junto a los emails), con 4 s como mucho; lo demás lo envía el cron. Sin avisos pendientes no hace nada.
 */
export async function flushTelegramDelivery(): Promise<void> {
  if (!deliveryRequested) return;
  deliveryRequested = false;
  await processTelegramQueue({ deadline: Date.now() + FLUSH_BUDGET_MS, maxBatches: 1 });
}

/** Días que se guardan los avisos (con cualquier estado). */
export const TELEGRAM_MESSAGE_DAYS = 30;

/** Limpieza del cron: avisos de más de 30 días. */
export async function purgeOldTelegramMessages(): Promise<number> {
  const result = await pool.query("delete from telegram_messages where created_at < now() - make_interval(days => $1)", [
    TELEGRAM_MESSAGE_DAYS,
  ]);
  return result.rowCount ?? 0;
}

