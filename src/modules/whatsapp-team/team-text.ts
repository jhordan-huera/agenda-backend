import { shortName } from "../../core/masking.ts";
import { joinNames } from "../../shared/lib/format.ts";
import { agendaUrl, noticeText, type NoticeData, type NoticeKind, type NoticeState } from "../telegram/index.ts";

/**
 * Los textos del WhatsApp del equipo (spec 071): los mismos avisos que Telegram, pasados del HTML de Telegram al
 * formato de WhatsApp (*negrita*, _cursiva_). Sin botones (sólo los lleva el cierre del día): «Confirmar» se hace en el
 * panel, con el enlace al final. El
 * paciente va a medias, como en Telegram; nunca su contacto ni nada clínico.
 */

/** El HTML de Telegram en el formato de WhatsApp. */
export function toWhatsApp(html: string): string {
  return html
    .replace(/<b>([\s\S]*?)<\/b>/g, "*$1*")
    .replace(/<i>([\s\S]*?)<\/i>/g, "_$1_")
    .replace(/<\/?code>/g, "")
    .replace(/<[^>]+>/g, "")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&amp;/g, "&");
}

const CANCEL_KINDS = new Set<NoticeKind>(["cancelled", "series_cancelled", "moved_away"]);

/** La línea de una cita por confirmar: se confirma en el panel (WhatsApp no lleva botones). */
function pendingLine(kind: NoticeKind, state: NoticeState): string {
  if (state.status !== "pending" || CANCEL_KINDS.has(kind)) return "";
  if (kind === "receipt") return "\n⏳ *Por confirmar.* Revisa el comprobante y confírmala en el panel; le avisamos al paciente.";
  if (state.hasReceipt) return "\n🧾 *Con comprobante.* ⏳ Por confirmar: revísalo y confírmala en el panel.";
  return "\n⏳ *Por confirmar.* Confírmala en el panel y le avisamos al paciente.";
}

/** «👤 Agenda de Dra. Ana» cuando el aviso va al teléfono del negocio (puede ser de varias agendas). */
const agendaLine = (agendaOf: string | null) => (agendaOf ? `👤 Agenda de ${agendaOf}\n` : "");

/** Un aviso de una cita, con el enlace a la cita en el panel (salvo si ya no está en su agenda). */
export function teamNoticeText(kind: NoticeKind, state: NoticeState, data: NoticeData, agendaOf: string | null): string {
  // Sin la línea de pendiente de Telegram (habla de sus botones): va la de aquí.
  const base = toWhatsApp(noticeText(kind, { ...state, status: state.status === "pending" ? "confirmed" : state.status }, data));
  const link = CANCEL_KINDS.has(kind) || state.status === "cancelled" ? "" : `\n${agendaUrl(state)}`;
  return `${agendaLine(agendaOf)}${base}${pendingLine(kind, state)}${link}`;
}

/** La agenda de la mañana (el texto de Telegram) con el enlace a la agenda del día. */
export function teamAgendaText(agendaHtml: string, url: string, agendaOf: string | null): string {
  return `${agendaLine(agendaOf)}${toWhatsApp(agendaHtml)}\n\n${url}`;
}

/** El recordatorio de una cita que empieza pronto: «⏰ En 55 minutos · Negocio». */
export function teamReminderText(state: NoticeState, minutesLeft: number, agendaOf: string | null): string {
  const when = minutesLeft >= 60 ? "En 1 hora" : `En ${Math.max(1, minutesLeft)} minutos`;
  const who = `*${joinNames(state.patients.map(shortName))}* · ${state.serviceName}`;
  const pending = state.status === "pending" ? "\n⏳ _Por confirmar_" : "";
  return (
    `${agendaLine(agendaOf)}⏰ *${when}* · ${state.businessName}\n${who}\n` +
    `Hoy, ${state.startTime.slice(0, 5)} a ${state.endTime.slice(0, 5)}${pending}\n${agendaUrl(state)}`
  );
}

/* ----------------------------------------------------------------- El cierre del día (spec 077) -- */

/** Lo que se contesta de una cita: asistió (queda pagada, spec 065), asistió y debe, o no asistió. */
export type ClosingAnswer = "yes" | "unpaid" | "no";

/** Los botones, en su orden (WhatsApp muestra hasta 3). */
export const CLOSING_BUTTONS: Record<ClosingAnswer, string> = {
  yes: "✅ Asistió",
  unpaid: "💵 Asistió, no pagó",
  no: "❌ No asistió",
};

/** El mensaje de entrada, antes de las citas. `rest`: las que no se envían porque son muchas. */
export function closingHeaderText(businessName: string, count: number, rest: number, isToday: boolean, agendaOf: string | null): string {
  const day = isToday ? "de hoy" : "de ayer";
  const what = count === 1 ? `Tienes 1 cita ${day} sin marcar. ¿Cómo te fue?` : `Tienes ${count} citas ${day} sin marcar. ¿Cómo te fue con cada una?`;
  const more = rest > 0 ? `\nVan las primeras ${count - rest}; las demás están en «Por cerrar», en el panel.` : "";
  return (
    `${agendaLine(agendaOf)}🌙 *Cierre del día* · ${businessName}\n${what}${more}\n\n` +
    `_¿No ves los botones? Desliza el mensaje de cada cita para responderlo y escribe *sí*, *no pagó* o *no*._`
  );
}

export const closingCardText = (startTime: string, who: string, serviceName: string): string =>
  `*${startTime.slice(0, 5)} · ${who}*\n${serviceName}`;

/** Cómo quedó la cita, y que el día quedó cerrado si era la última. */
export function closingResultText(who: string, status: "completed" | "no_show", hasPrice: boolean, paid: boolean, last: boolean): string {
  const result =
    status === "no_show"
      ? `❌ *${who}* no asistió. Ya quedó así en tu agenda.`
      : !hasPrice
        ? `✅ *${who}* asistió. La cita quedó completada.`
        : paid
          ? `✅ *${who}* asistió. La cita quedó completada y pagada.`
          : `💵 *${who}* asistió. La cita quedó completada, con el pago pendiente.`;
  return last ? `${result}\n\nListo, cerraste tu día 👏` : result;
}

const ANSWER_WORDS: Record<string, ClosingAnswer> = {
  SI: "yes",
  ASISTIO: "yes",
  SIASISTIO: "yes",
  SIVINO: "yes",
  VINO: "yes",
  NOPAGO: "unpaid",
  ASISTIONOPAGO: "unpaid",
  SINOPAGO: "unpaid",
  NO: "no",
  NOASISTIO: "no",
  NOVINO: "no",
};

/** Una respuesta escrita, si es una de las esperadas (sin tildes, mayúsculas ni signos). */
export const closingAnswerOf = (text: string): ClosingAnswer | null => ANSWER_WORDS[lettersOf(text)] ?? null;

const lettersOf = (text: string): string =>
  text
    .normalize("NFD")
    .replace(/[^a-zA-Z]/g, "")
    .toUpperCase();

/** Las respuestas del chip (historia 3). */
export const REPLY_TEXTS = {
  baja: "Listo, ya no recibirás avisos de Agenda360 por WhatsApp. Para volver a recibirlos, responde ALTA.",
  alta: "Listo, vuelves a recibir aquí los avisos de tu agenda en Agenda360. Para dejar de recibirlos, responde BAJA.",
  auto: "Este número sólo envía los avisos de Agenda360 y no lee los mensajes. Para dejar de recibirlos, responde BAJA.",
} as const;

export type ReplyKind = keyof typeof REPLY_TEXTS;

/** BAJA, ALTA u otra cosa (sin tildes, mayúsculas ni signos: «baja.», «Baja 🙏»). */
export function replyKindOf(text: string): ReplyKind {
  const word = lettersOf(text);
  if (word === "BAJA" || word === "STOP") return "baja";
  if (word === "ALTA") return "alta";
  return "auto";
}
