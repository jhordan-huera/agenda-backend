import { extraClientIdsSql } from "../../core/db/columns.ts";
import { many, one, type Db } from "../../core/db/pool.ts";
import { comparablePhone } from "../../core/people.ts";
import { getTimezoneInfo } from "../../shared/lib/constants/business.ts";
import { addDaysISO, getZonedNow } from "../../shared/lib/time.ts";
import type { NotificationSettings } from "../../shared/types/index.ts";
import { isQuietTime, minutesUntilStart, reminderIsDue, reminderKeySql } from "../../services/reminder-rules.ts";

/**
 * Pone en cola los recordatorios por WhatsApp de un negocio (spec 060). Las mismas reglas de tiempo que el email
 * (reminder-rules.ts): la antelación del negocio, sin las horas de silencio y uno por versión de la cita. Sólo a los
 * pacientes que aceptaron y tienen un teléfono válido; dos pacientes de la cita con el mismo teléfono reciben uno solo.
 * El texto se arma al enviar (whatsapp-sender.ts), que vuelve a comprobarlo todo.
 */

/** Un teléfono válido: al menos 7 dígitos además del código del país (como en la reserva online). */
export function whatsappPhone(phone: string, timezone: string): string | null {
  if (!phone.trim()) return null;
  const digits = comparablePhone(phone, timezone);
  const minimum = getTimezoneInfo(timezone).callingCode.length + 7;
  return digits.length >= minimum && digits.length <= 15 ? digits : null;
}

/** La clave del recordatorio por WhatsApp: la versión de la cita y el teléfono (dedupe_key). */
export const whatsappReminderKey = (reminderKey: string, phone: string) => `${reminderKey}:wa:${phone}`;

/** Los recordatorios que puso en cola (0 si el negocio no está habilitado o son horas de silencio). */
export async function queueWhatsAppReminders(db: Db, businessId: string, at: Date = new Date()): Promise<number> {
  const business = await one<{ timezone: string; settings: NotificationSettings }>(
    db,
    `select timezone, notification_settings as settings from businesses
      where id = $1 and status = 'active' and whatsapp_reminders`,
    [businessId],
  );
  if (!business || !business.settings.reminders) return 0;
  const now = getZonedNow(business.timezone, at);
  if (isQuietTime(now)) return 0;
  const windowMinutes = business.settings.reminderHoursBefore * 60;
  const lastDate = addDaysISO(now.date, Math.ceil(windowMinutes / 1440) + 1);

  // Sólo las citas con algún paciente que aceptó.
  const candidates = await many<{
    id: string;
    clientId: string;
    extraClientIds: string[];
    date: string;
    startTime: string;
    scheduledAt: string;
    reminderKey: string;
  }>(
    db,
    `select a.id, a.client_id as "clientId", ${extraClientIdsSql("a")} as "extraClientIds", a.date, a.start_time as "startTime",
            a.scheduled_at as "scheduledAt", ${reminderKeySql("a")} as "reminderKey"
       from appointments a
      where a.business_id = $1
        and a.status in ('pending', 'confirmed')
        and a.date between $2 and $3
        and exists (select 1 from clients c
                     where c.whatsapp_reminders and c.phone <> ''
                       and (c.id = a.client_id
                            or c.id in (select ac.client_id from appointment_clients ac where ac.appointment_id = a.id)))`,
    [businessId, now.date, lastDate],
  );

  let queued = 0;
  for (const appointment of candidates) {
    const minutesUntil = minutesUntilStart(appointment.date, appointment.startTime, now);
    const minutesSinceScheduled = (at.getTime() - Date.parse(appointment.scheduledAt)) / 60_000;
    if (!reminderIsDue({ minutesUntil, minutesSinceScheduled, windowMinutes, confirmations: business.settings.confirmations })) continue;

    const ids = [appointment.clientId, ...appointment.extraClientIds];
    const patients = await many<{ id: string; phone: string }>(
      db,
      "select id, phone from clients where id = any($1::uuid[]) and whatsapp_reminders",
      [ids],
    );
    // Un mensaje por teléfono, a nombre del primero de la cita que lo tiene (el principal primero).
    const byPhone = new Map<string, string>();
    for (const id of ids) {
      const patient = patients.find((candidate) => candidate.id === id);
      const phone = patient && whatsappPhone(patient.phone, business.timezone);
      if (phone && !byPhone.has(phone)) byPhone.set(phone, id);
    }
    for (const [phone, clientId] of byPhone) {
      const inserted = await db.query(
        `insert into whatsapp_messages (business_id, appointment_id, client_id, kind, phone, dedupe_key)
         values ($1, $2, $3, 'reminder', $4, $5)
         on conflict (dedupe_key) do nothing`,
        [businessId, appointment.id, clientId, phone, whatsappReminderKey(appointment.reminderKey, phone)],
      );
      queued += inserted.rowCount ?? 0;
    }
  }
  return queued;
}
