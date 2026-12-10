import { many, one, pool } from "../../core/db/pool.ts";
import { DAILY_AGENDA_FROM_MINUTES, DAILY_AGENDA_UNTIL_MINUTES } from "../../services/notifications.ts";
import { addDaysISO, getZonedNow } from "../../shared/lib/time.ts";
import type { AppointmentStatus, ISODate } from "../../shared/types/index.ts";
import type { InlineButton } from "./telegram-client.ts";
import { agendaText } from "./telegram-text.ts";

/**
 * La agenda de un día por Telegram (spec 062, RF-012 y RF-013): la de la mañana, en la misma ventana que el email (de
 * 6:00 a 11:00 del negocio, una vez por profesional y día), y la de `/hoy` y `/manana`.
 */

/** La agenda de hoy o de mañana de una ficha, con el día de su negocio; null si la ficha ya no existe. */
export async function agendaMessage(
  professionalId: string,
  plusDays: 0 | 1,
  at: Date = new Date(),
): Promise<{ text: string; buttons: InlineButton[]; date: ISODate; count: number; minutes: number } | null> {
  const owner = await one<{ businessName: string; timezone: string }>(
    pool,
    `select b.name as "businessName", b.timezone from professionals p join businesses b on b.id = p.business_id where p.id = $1`,
    [professionalId],
  );
  if (!owner) return null;
  const now = getZonedNow(owner.timezone, at);
  const date = plusDays ? addDaysISO(now.date, 1) : now.date;
  const rows = await many<{ startTime: string; clientName: string; extraNames: string[]; serviceName: string; status: AppointmentStatus }>(
    pool,
    `select to_char(a.start_time, 'HH24:MI') as "startTime", c.name as "clientName", coalesce(s.name, '') as "serviceName", a.status,
            coalesce((select array_agg(ec.name order by ac.created_at, ac.client_id)
                        from appointment_clients ac join clients ec on ec.id = ac.client_id
                       where ac.appointment_id = a.id), '{}') as "extraNames"
       from appointments a join clients c on c.id = a.client_id left join services s on s.id = a.service_id
      where a.professional_id = $1 and a.date = $2 and a.status <> 'cancelled'
      order by a.start_time`,
    [professionalId, date],
  );
  const lines = rows.map((row) => ({ ...row, patients: [row.clientName, ...row.extraNames] }));
  return { ...agendaText({ businessName: owner.businessName, date, today: plusDays === 0, lines }), date, count: lines.length, minutes: now.minutes };
}

/** La mañana ya pasó (o todavía no empieza) en la zona del negocio: la agenda del día ya no sirve. */
export const outsideAgendaWindow = (minutes: number) => minutes < DAILY_AGENDA_FROM_MINUTES || minutes >= DAILY_AGENDA_UNTIL_MINUTES;

/**
 * Pone en cola la agenda de la mañana de cada profesional conectado con «Enviarle su agenda cada mañana», los días que
 * tiene citas, aunque su ficha no tenga email (RF-012). Una por profesional y día (`agenda:<ficha>:<fecha>`). Devuelve
 * cuántas.
 */
export async function queueTelegramAgendas(at: Date = new Date()): Promise<number> {
  const businesses = await many<{ id: string; timezone: string }>(
    pool,
    `select distinct b.id, b.timezone
       from telegram_links l
       join professionals p on p.id = l.professional_id and p.is_active and p.daily_agenda
       join businesses b on b.id = l.business_id and b.status = 'active'`,
  );
  let queued = 0;
  for (const business of businesses) {
    const now = getZonedNow(business.timezone, at);
    if (outsideAgendaWindow(now.minutes)) continue;
    const result = await pool.query(
      `insert into telegram_messages (business_id, professional_id, kind, data, dedupe_key)
       select l.business_id, p.id, 'daily_agenda', jsonb_build_object('date', $2::text), 'agenda:' || p.id || ':' || $2::text
         from telegram_links l
         join professionals p on p.id = l.professional_id and p.is_active and p.daily_agenda
        where l.business_id = $1
          and exists (select 1 from appointments a
                       where a.professional_id = p.id and a.date = $2::date and a.status in ('pending', 'confirmed'))
       on conflict (dedupe_key) do nothing`,
      [business.id, now.date],
    );
    queued += result.rowCount ?? 0;
  }
  return queued;
}
