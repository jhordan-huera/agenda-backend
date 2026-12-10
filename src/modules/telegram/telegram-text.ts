import { config } from "../../core/config.ts";
import { shortName } from "../../core/masking.ts";
import { APPOINTMENT_STATUS_CONFIG } from "../../shared/lib/constants/appointment-status.ts";
import { capitalize, formatDate, joinNames } from "../../shared/lib/format.ts";
import type { AppointmentStatus, ISODate } from "../../shared/types/index.ts";
import type { InlineButton } from "./telegram-client.ts";

/**
 * Los textos del bot (spec 062), en el HTML de Telegram, iguales a la prueba que validó el dueño. El paciente va a
 * medias («María P.»); nunca el contacto, las notas, el precio, el motivo ni la nota de una cancelación, ni nada
 * clínico (RF-008). Lo que escribe la gente (nombres, servicios, negocios) va escapado.
 */

/** Los avisos de una cita; la agenda de la mañana es aparte (agendaText). */
export type NoticeKind =
  | "new_booking"
  | "new_appointment"
  | "new_series"
  | "rescheduled"
  | "moved_away"
  | "cancelled"
  | "series_cancelled"
  | "patient_confirmed"
  | "receipt";

/** Lo que guarda la fila del aviso: sin nombres de pacientes. */
export interface NoticeData {
  /** Quien hizo el cambio desde el panel (alguien del equipo). */
  actorName?: string;
  /** Antes de moverla. */
  before?: { date: ISODate; startTime: string };
  /** Las citas de la serie (nueva o cancelada). */
  count?: number;
  /** La canceló el paciente desde «Tu cita». */
  byPatient?: boolean;
  /** Llegó desde otra agenda (al pasarla). */
  movedIn?: boolean;
  /** Quién confirmó que va, en una sesión con varias personas (su id). */
  clientId?: string;
}

/** La cita como está al enviar el aviso. */
export interface NoticeState {
  id: string;
  date: ISODate;
  startTime: string;
  endTime: string;
  status: AppointmentStatus;
  businessName: string;
  serviceName: string;
  /** Los nombres completos, el principal primero: el texto los pone a medias. */
  patients: string[];
  hasReceipt: boolean;
  /** El aviso del comprobante (con el archivo) ya le llegó por Telegram. */
  receiptNotice: boolean;
  /** Quien la canceló («Recepción», «Paciente (desde su email)»…). */
  cancelledByName: string | null;
  /** La agenda que la tiene ahora. */
  professionalName: string;
  /** Quien confirmó que va (`data.clientId`), si es una sesión con varias personas. */
  confirmedBy: string | null;
}

/** Escapa lo que va dentro del HTML de Telegram. */
export const esc = (value: string) => value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

const hhmm = (time: string) => time.slice(0, 5);
/** «Martes 9 de diciembre». */
export const dayText = (date: ISODate) => capitalize(formatDate(date, "EEEE d 'de' MMMM"));
const whenText = (state: Pick<NoticeState, "date" | "startTime" | "endTime">) =>
  `${dayText(state.date)}, ${hhmm(state.startTime)} a ${hhmm(state.endTime)}`;

/** La cita en el panel (el mismo enlace que la copia del email). */
export const agendaUrl = (state: Pick<NoticeState, "id" | "date">) =>
  `${config.appUrl}/dashboard/calendar?date=${state.date}&appointment=${state.id}`;

export const CONFIRM_PREFIX = "confirmar:";

const CANCEL_KINDS = new Set<NoticeKind>(["cancelled", "series_cancelled", "moved_away"]);

/**
 * La línea de una cita pendiente (decisión del dueño, 2026-12-09): sin comprobante se confirma aquí; con el aviso del
 * comprobante en el chat, se confirma ahí, junto a la foto; con comprobante que no llegó por aquí, en el panel.
 */
function pendingLine(kind: NoticeKind, state: NoticeState): string {
  if (state.status !== "pending" || CANCEL_KINDS.has(kind)) return "";
  if (kind === "receipt") return "\n⏳ <b>Por confirmar.</b> Revisa el comprobante y confírmala aquí; le avisamos al paciente.";
  if (state.hasReceipt && state.receiptNotice) {
    return "\n🧾 <b>Ya subió el comprobante.</b> Míralo y confírmala en el mensaje del comprobante.";
  }
  if (state.hasReceipt) return "\n🧾 <b>Con comprobante.</b> ⏳ Por confirmar: revísalo en el panel y confírmala ahí.";
  return "\n⏳ <b>Por confirmar, sin comprobante.</b> Puedes confirmarla aquí y le avisamos al paciente.";
}

/** El texto de un aviso de una cita. */
export function noticeText(kind: NoticeKind, state: NoticeState, data: NoticeData): string {
  const at = ` · ${esc(state.businessName)}`;
  const who = `<b>${esc(joinNames(state.patients.map(shortName)))}</b> · ${esc(state.serviceName)}`;
  const when = whenText(state);
  const actor = esc(data.actorName || "alguien del equipo");
  const pending = pendingLine(kind, state);
  const count = data.count ?? 1;
  switch (kind) {
    case "new_booking":
      return `📅 <b>Nueva reserva online</b>${at}\n${who}\n${when}\nReservada por el paciente en la página${pending}`;
    case "new_appointment":
      return data.movedIn
        ? `📅 <b>Nueva cita en tu agenda</b>${at}\n${who}\n${when}\nLa pasó ${actor} a tu agenda desde el panel${pending}`
        : `📅 <b>Nueva cita</b>${at}\n${who}\n${when}\nAgendada por ${actor} desde el panel${pending}`;
    case "new_series":
      return `📅 <b>Nuevas citas</b>${at}\n${who}\n${count} citas desde el ${dayText(state.date).toLowerCase()}, ${hhmm(state.startTime)} a ${hhmm(state.endTime)}\nAgendadas por ${actor} desde el panel${pending}`;
    case "rescheduled": {
      const before = data.before ? `\nAntes: ${dayText(data.before.date)}, ${hhmm(data.before.startTime)}` : "";
      return `🔁 <b>Cita movida</b>${at}\n${who}${before}\nAhora: ${when}\nMovida por ${actor}${pending}`;
    }
    case "moved_away":
      return `↪️ <b>Cita pasada a otra agenda</b>${at}\n${who}\n${when}\nLa pasó ${actor} a la agenda de ${esc(state.professionalName)}. Ya no está en la tuya`;
    case "cancelled":
      return data.byPatient
        ? `❌ <b>Cita cancelada</b>${at}\n${who}\n${when}\nLa canceló el paciente desde «Tu cita». El horario quedó libre`
        : `❌ <b>Cita cancelada</b>${at}\n${who}\n${when}\nLa canceló ${esc(state.cancelledByName || data.actorName || "alguien del equipo")}. El horario quedó libre`;
    case "series_cancelled":
      return `❌ <b>Citas canceladas</b>${at}\n${who}\n${count === 1 ? "1 cita" : `${count} citas`} de la serie desde el ${dayText(state.date).toLowerCase()}, ${hhmm(state.startTime)}\nLas canceló ${actor}. Los horarios quedaron libres`;
    case "patient_confirmed": {
      const by = state.confirmedBy && state.patients.length > 1 ? `\nConfirmó: ${esc(shortName(state.confirmedBy))}` : "";
      return `✅ <b>El paciente confirmó que asiste</b>${at}\n${who}\n${when}${by}${pending}`;
    }
    case "receipt":
      return `🧾 <b>Llegó un comprobante de pago</b>${at}\n${who}\n${when}${pending}`;
  }
}

/**
 * Los botones de un aviso (RF-008 y RF-022): «✅ Confirmar» en la reserva pendiente sin comprobante y en el aviso del
 * comprobante; «Ver en el panel» si está pendiente, «🧾 Ver el comprobante» en el del comprobante y «Ver en la agenda»
 * en los demás. Una cita cancelada o que ya no es de su agenda no lleva botones.
 */
export function noticeButtons(kind: NoticeKind, state: NoticeState): InlineButton[] {
  if (CANCEL_KINDS.has(kind) || state.status === "cancelled") return [];
  const url = agendaUrl(state);
  const confirm: InlineButton = { text: "✅ Confirmar", callback_data: `${CONFIRM_PREFIX}${state.id}` };
  if (kind === "receipt") {
    const view = { text: "🧾 Ver el comprobante", url };
    return state.status === "pending" ? [confirm, view] : [view];
  }
  if (state.status !== "pending") return [{ text: "Ver en la agenda", url }];
  const panel = { text: "Ver en el panel", url };
  return state.hasReceipt ? [panel] : [confirm, panel];
}

/** La línea que se agrega al aviso después de tocar «Confirmar». */
export function confirmedLine(outcome: { confirmed: boolean; emailed: boolean; status: AppointmentStatus }): string {
  if (outcome.confirmed) return `\n✅ <b>Confirmada desde Telegram.</b>${outcome.emailed ? " Le avisamos al paciente por email." : ""}`;
  return `\nEstado: <b>${APPOINTMENT_STATUS_CONFIG[outcome.status].label}</b>`;
}

/* ----------------------------------------------------------- La agenda -- */

export interface AgendaLine {
  startTime: string;
  patients: string[];
  serviceName: string;
  status: AppointmentStatus;
}

/**
 * La agenda de un día de un negocio (la de la mañana, /hoy y /manana): la hora, el paciente a medias y el servicio, con
 * «⏳ Por confirmar» en las pendientes y, si hay alguna, «✅ Confirmar en el panel».
 */
export function agendaText(
  input: { businessName: string; date: ISODate; today: boolean; lines: AgendaLine[] },
): { text: string; buttons: InlineButton[] } {
  const title = input.today ? "Tu agenda de hoy" : "Tu agenda de mañana";
  const lines = input.lines.map(
    (line) =>
      `<code>${hhmm(line.startTime)}</code>  ${esc(joinNames(line.patients.map(shortName)))} · ${esc(line.serviceName)}` +
      (line.status === "pending" ? "  ⏳ <i>Por confirmar</i>" : ""),
  );
  const pending = input.lines.filter((line) => line.status === "pending").length;
  const count =
    (input.lines.length === 1 ? "1 cita" : `${input.lines.length} citas`) +
    (pending ? ` · ⏳ ${pending === 1 ? "1 por confirmar" : `${pending} por confirmar`}` : "");
  const body = lines.length ? `${lines.join("\n")}\n\n${count}` : "No tienes citas.";
  const buttons: InlineButton[] = [{ text: "Abrir la agenda", url: `${config.appUrl}/dashboard/calendar?date=${input.date}` }];
  if (pending) buttons.unshift({ text: "✅ Confirmar en el panel", url: `${config.appUrl}/dashboard` });
  return {
    text: `☀️ <b>${title}, ${dayText(input.date).toLowerCase()}</b> · ${esc(input.businessName)}\n\n${body}`,
    buttons,
  };
}

/* ------------------------------------------------------ Los comandos -- */

export const COMMANDS = [
  { command: "hoy", description: "Tu agenda de hoy" },
  { command: "manana", description: "Tu agenda de mañana" },
  { command: "calendario", description: "Tu agenda en el calendario del celular" },
  { command: "soporte", description: "Escribir al soporte de Agenda360" },
  { command: "stop", description: "Dejar de recibir los avisos" },
];

export const BOT_DESCRIPTION =
  "Aquí te llegan los avisos de tu agenda en Agenda360: citas nuevas, movidas y canceladas, y tu agenda del día.";
export const BOT_SHORT_DESCRIPTION = "Los avisos de tu agenda en Agenda360.";

const COMMAND_HINT = "Escribe /hoy para ver tus citas de hoy, /manana para las de mañana o /stop para dejar de recibirlos.";

export const linkedText = (firstName: string, businessName: string) =>
  `Listo, ${esc(firstName)} ✅\nDesde ahora te llegan aquí los avisos de tu agenda en <b>${esc(businessName)}</b>: ` +
  `citas nuevas, movidas y canceladas.\n\n${COMMAND_HINT}`;

export const ALREADY_LINKED_TEXT = "Ya estás recibiendo aquí los avisos de tu agenda. Escribe /hoy para ver tus citas de hoy.";
export const NOT_LINKED_TEXT = "Para recibir tus avisos, actívalo desde tu agenda en el panel de Agenda360.";
export const EXPIRED_CODE_TEXT =
  "Ese código ya no sirve: vence a los 15 minutos y se usa una sola vez. Pide otro desde tu agenda en el panel de Agenda360.";
export const STOPPED_TEXT = "Listo, ya no te llegarán avisos por aquí. Puedes volver a activarlos desde tu agenda en el panel.";
export const HELP_TEXT =
  "Escribe /hoy para ver tus citas de hoy, /manana para las de mañana, /calendario para tu agenda en el calendario del " +
  "celular, /soporte para escribirle al equipo de Agenda360 o /stop para dejar de recibir los avisos.";

export const calendarText = (businessName: string) =>
  `📆 <b>Tu agenda en el calendario del celular</b> · ${esc(businessName)}\nToca el botón y luego «Suscribirse». Hazlo una ` +
  "sola vez: desde ahí tus citas aparecen solas en el calendario, y las que se muevan o se cancelen se actualizan sin " +
  "que hagas nada.";
export const CALENDAR_BUTTON = "📆 Agregar mi agenda al calendario";

/* ------------------------------------------------------ El soporte (spec 063) -- */

export const SUPPORT_HELP_TEXT =
  "💬 <b>Soporte de Agenda360</b>\nEscríbenos aquí tu duda (texto, fotos o capturas) y te responde el equipo de " +
  "Agenda360 en este mismo chat.\n\n<i>No envíes datos clínicos de tus pacientes.</i>";
export const SUPPORT_UNAVAILABLE_TEXT = "El soporte por Telegram todavía no está disponible. Escríbenos desde el panel de Agenda360.";
export const SUPPORT_RECEIVED_TEXT = "📨 Le llegó al equipo de Agenda360. Te respondemos aquí mismo.";
export const SUPPORT_LIMIT_TEXT =
  "Recibimos muchos mensajes tuyos en la última hora. Espera un momento antes de escribir otro: te respondemos aquí mismo.";
export const SUPPORT_FAILED_TEXT = "No se pudo enviar tu mensaje al equipo de Agenda360. Inténtalo de nuevo en un momento.";
/** La firma de las respuestas del equipo (sin el nombre de quien responde). */
export const SUPPORT_REPLY_TITLE = "💬 <b>Soporte de Agenda360</b>";

/** La línea del grupo de soporte sobre cada mensaje: quién es y de qué negocio (o negocios). */
export const supportHeaderText = (name: string, businesses: string[]) =>
  `💬 <b>${esc(name)} · ${esc(joinNames(businesses))}</b>\n<i>Responde a este mensaje (o al de abajo) para contestarle.</i>`;

/** La respuesta a `/soporteaqui`: el id del grupo y cómo usarlo. No cambia nada. */
export const supportHereText = (groupId: number, isSupport: boolean) =>
  isSupport
    ? `✅ Este es el grupo de soporte (<code>${groupId}</code>): aquí llegan los mensajes de los profesionales. Para ` +
      "contestar, <b>responde</b> al mensaje del profesional."
    : `El identificador de este grupo es <code>${groupId}</code>.\nPara que aquí lleguen los mensajes de soporte de los ` +
      "profesionales, ponlo en <code>TELEGRAM_SUPPORT_CHAT_ID</code> (en la Lambda y en los secretos de GitHub). Hasta " +
      "entonces no cambia nada.";

export const SUPPORT_TOO_OLD_TEXT = "⚠️ No se pudo entregar: ese mensaje tiene más de 30 días. Escríbele por otro medio.";
export const SUPPORT_UNLINKED_TEXT = "⚠️ No se pudo entregar: el profesional ya no tiene su Telegram conectado a Agenda360.";
export const SUPPORT_BLOCKED_TEXT = "⚠️ No se pudo entregar: el profesional bloqueó el bot.";
export const SUPPORT_GONE_TEXT = "⚠️ No se pudo entregar: Telegram ya no deja escribirle a ese chat.";
export const SUPPORT_NOT_DELIVERED_TEXT = "⚠️ No se pudo entregar: Telegram no respondió. Vuelve a responder en un momento.";
