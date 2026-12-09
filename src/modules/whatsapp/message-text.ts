import { addDaysISO } from "../../shared/lib/time.ts";
import { formatDate, joinNames } from "../../shared/lib/format.ts";

/**
 * Los textos de los WhatsApp (spec 060). El recordatorio no dice el servicio, las notas, el precio ni nada de la
 * historia clínica (RF-003): sólo el negocio, el día, la hora, el profesional, cómo es la cita y el enlace a «Tu cita».
 */

const OPT_OUT_HINT = "Este número sólo envía recordatorios. Para no recibirlos más, responde BAJA.";

export interface ReminderTextData {
  /** Los nombres de quienes reciben el mensaje (dos pacientes de la cita pueden compartir el teléfono). */
  names: string[];
  businessName: string;
  date: string;
  startTime: string;
  /** El día de hoy en la zona del negocio: «hoy» o «mañana» en lugar de sólo la fecha. */
  today: string;
  professionalName: string | null;
  isVirtual: boolean;
  homeVisit: boolean;
  /** El enlace a «Tu cita»; null si no tiene. */
  appointmentUrl: string | null;
}

/** «Ana» de «Ana María Torres»: el saludo va con el primer nombre. */
const firstName = (name: string) => name.trim().split(/\s+/)[0] ?? "";

export function reminderText(data: ReminderTextData): string {
  const day = formatDate(data.date, "EEEE d 'de' MMMM");
  const when = data.date === data.today ? `hoy, ${day},` : data.date === addDaysISO(data.today, 1) ? `mañana, ${day},` : `el ${day}`;
  const greeting = joinNames(data.names.map(firstName).filter(Boolean));
  const withWhom = data.professionalName ? `, con ${data.professionalName}` : "";
  const lines = [
    `Hola${greeting ? ` ${greeting}` : ""}, te recordamos tu cita en ${data.businessName} ${when} a las ${data.startTime.slice(0, 5)}${withWhom}.`,
  ];
  if (data.isVirtual) lines.push("Es por videollamada: el enlace para entrar está en «Tu cita».");
  else if (data.homeVisit) lines.push("Es a domicilio.");
  if (data.appointmentUrl) lines.push(`Tu cita: ${data.appointmentUrl}`);
  lines.push(OPT_OUT_HINT);
  return lines.join("\n");
}

/** La confirmación de la baja. */
export function optOutText(): string {
  return [
    "Listo, ya no te enviaremos recordatorios por WhatsApp. Te seguirán llegando por email.",
    "Si cambias de opinión, pídeselo a tu consultorio.",
  ].join("\n");
}

/** El negocio del último recordatorio a ese teléfono, para la respuesta automática. */
export interface ReplyContact {
  name: string;
  phone: string;
  email: string;
}

/**
 * La respuesta a cualquier otro mensaje: el número no lee lo que le escriben. Da el teléfono (o el email) del
 * negocio de su último recordatorio; sin él, le recuerda el enlace a «Tu cita».
 */
export function autoReplyText(contact: ReplyContact | null): string {
  const lines = ["Hola. Este número sólo envía recordatorios de citas de Agenda360 y no lee los mensajes."];
  if (contact?.phone) lines.push(`Para hablar con ${contact.name}, escribe o llama al ${contact.phone}.`);
  else if (contact?.email) lines.push(`Para hablar con ${contact.name}, escríbele a ${contact.email}.`);
  else lines.push("Para cambiar o cancelar tu cita, usa el enlace «Tu cita» del recordatorio o comunícate con tu consultorio.");
  lines.push("Para no recibir más recordatorios, responde BAJA.");
  return lines.join("\n");
}
