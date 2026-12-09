import { daysBetween, timeToMinutes, type ZonedNow } from "../shared/lib/time.ts";

/**
 * Cuándo sale un recordatorio de cita. Lo usan el trabajo que los pone en cola (runReminderJob, en
 * notifications.ts), el envío (mailer.ts), que los vuelve a comprobar antes de mandarlos, y los recordatorios por
 * WhatsApp (src/modules/whatsapp, spec 060).
 */

/** Horas de silencio (en la zona del negocio): ningún recordatorio sale entre las 21:00 y las 7:00. */
export const QUIET_FROM_MINUTES = 21 * 60;
export const QUIET_UNTIL_MINUTES = 7 * 60;

export const isQuietTime = (now: ZonedNow) => now.minutes >= QUIET_FROM_MINUTES || now.minutes < QUIET_UNTIL_MINUTES;

/** Minutos que faltan para las 7:00 del negocio (0 fuera de las horas de silencio). */
export function minutesUntilQuietEnds(now: ZonedNow): number {
  if (!isQuietTime(now)) return 0;
  return now.minutes >= QUIET_FROM_MINUTES ? 1440 - now.minutes + QUIET_UNTIL_MINUTES : QUIET_UNTIL_MINUTES - now.minutes;
}

/** Minutos desde `now` hasta el inicio de la cita (0 o menos: ya empezó). */
export const minutesUntilStart = (date: string, startTime: string, now: ZonedNow) =>
  daysBetween(now.date, date) * 1440 + timeToMinutes(startTime) - now.minutes;

/**
 * ¿Le toca su recordatorio a la cita? Aún no empieza y está dentro de las horas de antelación del negocio
 * (`windowMinutes`), salvo que el negocio envíe confirmaciones y la fecha y hora se hayan fijado ya dentro de esa
 * ventana: el paciente acaba de recibir la confirmación. Lo usan el email (runReminderJob) y el WhatsApp (spec 060).
 */
export function reminderIsDue(input: {
  minutesUntil: number;
  /** Minutos desde que se fijó la fecha y hora (scheduled_at). */
  minutesSinceScheduled: number;
  windowMinutes: number;
  confirmations: boolean;
}): boolean {
  if (input.minutesUntil <= 0 || input.minutesUntil > input.windowMinutes) return false;
  return !(input.confirmations && input.minutesUntil + input.minutesSinceScheduled <= input.windowMinutes);
}

/**
 * Clave del recordatorio (columna dedupe_key, única): la cita, su fecha y hora y cuándo se fijaron
 * (scheduled_at cambia al crearla, reprogramarla o reactivarla). Un recordatorio por cada versión de
 * la cita; uno en cola con otra clave es de una fecha u hora que ya no vale. La migración 027 la
 * calcula igual para los recordatorios anteriores.
 */
export const reminderKeySql = (alias: string) =>
  `'reminder:' || ${alias}.id || ':' || to_char(${alias}.date, 'YYYY-MM-DD') || 'T' || to_char(${alias}.start_time, 'HH24:MI')
   || ':' || floor(extract(epoch from ${alias}.scheduled_at) * 1000)::bigint`;

/**
 * Clave del recordatorio de un paciente de la cita: la del principal es la de la cita (la de siempre;
 * los recordatorios que ya estaban en cola siguen valiendo) y la de cada uno de los otros pacientes
 * (citas con varios pacientes, spec 004) le añade ":<id del paciente>".
 */
export const reminderKeyFor = (reminderKey: string, appointment: { clientId: string }, clientId: string) =>
  clientId === appointment.clientId ? reminderKey : `${reminderKey}:${clientId}`;

/** Clave de la copia del recordatorio al profesional (una por cita y versión, como el del principal). */
export const reminderCopyKey = (reminderKey: string) => `${reminderKey}:copy`;

/**
 * Los recordatorios y sus copias al profesional (tipo appointment_copy, con clave de recordatorio): al
 * enviarlos se comprueban igual y sólo los envía el cron.
 */
export const isReminderSql = (notificationAlias: string) =>
  `(${notificationAlias}.type = 'appointment_reminder' or coalesce(${notificationAlias}.dedupe_key, '') like 'reminder:%')`;

export const isReminderEmail = (email: { type: string; dedupeKey: string | null }) =>
  email.type === "appointment_reminder" || (email.dedupeKey ?? "").startsWith("reminder:");

/**
 * Condición SQL "el recordatorio `notificationAlias` sigue valiendo para la cita `appointmentAlias`": es
 * de su fecha y hora actuales y, si es de uno de los otros pacientes, ese paciente sigue en la cita. La
 * copia al profesional vale mientras valga la fecha y hora.
 */
export const reminderCurrentSql = (notificationAlias: string, appointmentAlias: string) =>
  `(${notificationAlias}.dedupe_key = ${reminderKeySql(appointmentAlias)}
    or ${notificationAlias}.dedupe_key = ${reminderKeySql(appointmentAlias)} || ':copy'
    or exists (select 1 from appointment_clients ac
                where ac.appointment_id = ${appointmentAlias}.id
                  and ${notificationAlias}.dedupe_key = ${reminderKeySql(appointmentAlias)} || ':' || ac.client_id))`;
