import { many, pool, type Db } from "../../core/db/pool.ts";
import { getZonedNow } from "../../shared/lib/time.ts";
import { dedupeKeyOf, outsideAgendaWindow, queueTelegramNotice, type TelegramNoticeInput } from "../telegram/index.ts";

/**
 * La cola del WhatsApp del equipo (spec 071). Los avisos de las citas se ponen en cola en los mismos puntos que los de
 * Telegram, con las mismas reglas (RF-005): `queueTeamNotice` pone los dos. Sólo en los negocios que habilitó el super
 * admin. La fila no guarda el texto: se arma al enviar, con la cita como está en ese momento. Y lo que pone el cron en
 * cada pasada: la agenda de la mañana y el recordatorio 1 hora antes de cada cita.
 */

/**
 * El aviso de una cita al equipo, por Telegram y por WhatsApp, en su punto de guardado: si algo falla, la acción sigue
 * igual. Devuelve si quedó en cola el de Telegram (como antes).
 */
export async function queueTeamNotice(db: Db, input: TelegramNoticeInput): Promise<boolean> {
  const telegram = await queueTelegramNotice(db, input);
  await queueWhatsAppNotice(db, input);
  return telegram;
}

/** El aviso por WhatsApp: las mismas reglas que el de Telegram, en los negocios habilitados. */
async function queueWhatsAppNotice(db: Db, input: TelegramNoticeInput): Promise<boolean> {
  let savepoint = false;
  try {
    await db.query("savepoint aviso_whatsapp_equipo");
    savepoint = true;
    const key = dedupeKeyOf(input);
    const result = await db.query(
      `insert into whatsapp_team_messages (business_id, professional_id, appointment_id, kind, notice, data, dedupe_key)
       select a.business_id, p.id, a.id, 'notice', $2::text, $3::jsonb, $4::text
         from appointments a
         join businesses b on b.id = a.business_id and b.status = 'active' and b.whatsapp_team
         join professionals p on p.id = coalesce($5::uuid, a.professional_id) and p.business_id = a.business_id and p.is_active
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
       on conflict (dedupe_key) do nothing`,
      [
        input.appointmentId,
        input.kind,
        JSON.stringify(input.data ?? {}),
        key ? `equipo:${key}` : null,
        input.professionalId ?? null,
        input.actorUserId,
      ],
    );
    await db.query("release savepoint aviso_whatsapp_equipo");
    return (result.rowCount ?? 0) > 0;
  } catch (error) {
    if (savepoint) await db.query("rollback to savepoint aviso_whatsapp_equipo").catch(() => undefined);
    console.error(`[whatsapp-equipo] No se pudo poner en cola el aviso ${input.kind} (${(error as { code?: string })?.code ?? "error"}).`);
    return false;
  }
}

/**
 * La agenda de la mañana de cada agenda con «Enviarle su agenda cada mañana», en la misma ventana que el email (6:00 a
 * 11:00 del negocio), los días que tiene citas. Una por agenda y día. Devuelve cuántas.
 */
export async function queueTeamAgendas(at: Date = new Date()): Promise<number> {
  const businesses = await many<{ id: string; timezone: string }>(
    pool,
    "select id, timezone from businesses where status = 'active' and whatsapp_team",
  );
  let queued = 0;
  for (const business of businesses) {
    const now = getZonedNow(business.timezone, at);
    if (outsideAgendaWindow(now.minutes)) continue;
    const result = await pool.query(
      `insert into whatsapp_team_messages (business_id, professional_id, kind, data, dedupe_key)
       select p.business_id, p.id, 'agenda', jsonb_build_object('date', $2::text), 'equipo-agenda:' || p.id || ':' || $2::text
         from professionals p
        where p.business_id = $1 and p.is_active and p.daily_agenda
          and exists (select 1 from appointments a
                       where a.professional_id = p.id and a.date = $2::date and a.status in ('pending', 'confirmed'))
       on conflict (dedupe_key) do nothing`,
      [business.id, now.date],
    );
    queued += result.rowCount ?? 0;
  }
  return queued;
}

/** El recordatorio sale entre 65 y 15 minutos antes (el cron pasa cada 10): llega unos 50 a 60 minutos antes. */
const REMINDER_FROM_MINUTES = 65;
const REMINDER_UNTIL_MINUTES = 15;
/** Margen con que se tuvo que crear la cita para que tenga recordatorio. */
const REMINDER_MIN_NOTICE_MINUTES = 60;

/**
 * El recordatorio 1 hora antes de cada cita pendiente o confirmada (historia 2), a su agenda. No sale si la cita se
 * creó con menos de 1 hora de margen. Si la cita se mueve, el de la nueva hora es otro. Devuelve cuántos.
 */
export async function queueTeamReminders(): Promise<number> {
  const result = await pool.query(
    `insert into whatsapp_team_messages (business_id, professional_id, appointment_id, kind, data, dedupe_key)
     select a.business_id, a.professional_id, a.id, 'reminder',
            jsonb_build_object('date', to_char(a.date, 'YYYY-MM-DD'), 'startTime', to_char(a.start_time, 'HH24:MI')),
            'equipo-recordatorio:' || a.id || ':' || to_char(a.date, 'YYYY-MM-DD') || 'T' || to_char(a.start_time, 'HH24:MI')
       from appointments a
       join businesses b on b.id = a.business_id and b.status = 'active' and b.whatsapp_team
       join professionals p on p.id = a.professional_id and p.is_active
      where a.status in ('pending', 'confirmed')
        and a.date between current_date - 1 and current_date + 1
        and (a.date + a.start_time) at time zone b.timezone
              between now() + make_interval(mins => $2) and now() + make_interval(mins => $1)
        and a.created_at <= (a.date + a.start_time) at time zone b.timezone - make_interval(mins => $3)
     on conflict (dedupe_key) do nothing`,
    [REMINDER_FROM_MINUTES, REMINDER_UNTIL_MINUTES, REMINDER_MIN_NOTICE_MINUTES],
  );
  return result.rowCount ?? 0;
}
