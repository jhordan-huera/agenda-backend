import { config, type WhatsAppTarget } from "../../core/config.ts";
import { extraClientIdsSql } from "../../core/db/columns.ts";
import { many, one, pool, transaction, type Db } from "../../core/db/pool.ts";
import { DEFAULT_TIMEZONE } from "../../shared/lib/constants/app.ts";
import { getZonedNow } from "../../shared/lib/time.ts";
import type { NotificationSettings, WhatsAppState } from "../../shared/types/index.ts";
import { appointmentPageUrl } from "../../services/notifications.ts";
import { isQuietTime, minutesUntilStart, reminderKeySql } from "../../services/reminder-rules.ts";
import { connectedNumber, connectionState, sendText } from "./evolution-client.ts";
import { reminderText } from "./message-text.ts";
import { whatsappPhone } from "./whatsapp-reminders.ts";

/**
 * Una pasada de WhatsApp en el cron (spec 060), después de los emails:
 * 1. comprueba el número y guarda su estado en platform_settings (el aviso por ntfy sale si cambió);
 * 2. marca los recordatorios en cola que ya no valen (la cita empezó o ya no está activa);
 * 3. si está conectado, envía los más próximos, espaciados de 15 a 25 s, con un tope por pasada y otro diario
 *    (de Ecuador) para toda la plataforma. Antes de cada uno vuelve a comprobarlo todo.
 * Si el servidor no responde, lo que queda en cola sale en las pasadas siguientes mientras siga en plazo.
 */

const MIN_GAP_MS = 15_000;
const EXTRA_GAP_MS = 10_000;

export interface WhatsAppPassOptions {
  /** El momento de las reglas de tiempo (por defecto, ahora). */
  at?: Date;
  /** Hasta cuándo puede seguir enviando (Date.now()); por defecto, sin límite. */
  deadline?: number;
  /** La espera entre mensajes; las pruebas la cambian para no esperar. */
  sleep?: (ms: number) => Promise<void>;
  random?: () => number;
  /** El servidor (por defecto, config.whatsapp). */
  target?: WhatsAppTarget | null;
}

export interface WhatsAppPassReport {
  state: WhatsAppState;
  /** El estado de la pasada anterior. */
  previous: WhatsAppState;
  /** El estado nuevo si cambió; null si sigue igual. */
  changedTo: WhatsAppState | null;
  sent: number;
  failed: number;
  skipped: number;
  /** Los que siguen en cola al terminar. */
  pending: number;
  /** Recordatorios enviados hoy, con los de esta pasada. */
  sentToday: number;
  /** Se llegó al tope diario con recordatorios en cola, por primera vez hoy (para avisar una sola vez). */
  limitReached: boolean;
}

type Outcome = "sent" | "failed" | "skipped" | "later" | "stop" | "gone";

const sleepFor = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

/** El día de Ecuador de `at` y desde cuándo cuenta (el tope diario es para toda la plataforma). */
function platformDay(at: Date): string {
  return getZonedNow(DEFAULT_TIMEZONE, at).date;
}

async function sentOn(day: string): Promise<number> {
  const row = await one<{ count: number }>(
    pool,
    `select count(*)::int as count from whatsapp_messages
      where kind = 'reminder' and status = 'sent' and sent_at >= ($1::date::timestamp at time zone $2)`,
    [day, DEFAULT_TIMEZONE],
  );
  return row?.count ?? 0;
}

async function pendingCount(): Promise<number> {
  const row = await one<{ count: number }>(pool, "select count(*)::int as count from whatsapp_messages where status = 'pending'");
  return row?.count ?? 0;
}

/** Comprueba el número y lo guarda. Devuelve el estado de antes y el de ahora. */
async function checkConnection(target: WhatsAppTarget | null, at: Date): Promise<{ previous: WhatsAppState; state: WhatsAppState }> {
  const previous = (await one<{ state: WhatsAppState }>(pool, 'select whatsapp_state as state from platform_settings'))?.state ?? "unconfigured";
  const state = await connectionState(target);
  // El número sólo cambia con el servidor conectado; sin configurar se olvida (la reserva deja de ofrecer la casilla).
  const number = state === "connected" ? await connectedNumber(target) : state === "unconfigured" ? "" : null;
  await pool.query(
    `update platform_settings
        set whatsapp_state = $1,
            whatsapp_number = case when $2::text is null or ($2 = '' and $1 = 'connected') then whatsapp_number else $2 end,
            whatsapp_checked_at = $3`,
    [state, number, at.toISOString()],
  );
  return { previous, state };
}

/** Los recordatorios en cola de citas que ya empezaron o ya no están activas: no salen, y queda por qué. */
async function skipStale(at: Date): Promise<number> {
  const result = await pool.query(
    `update whatsapp_messages m
        set status = 'skipped',
            reason = case when a.status not in ('pending', 'confirmed') then 'cancelled' else 'expired' end
       from appointments a, businesses b
      where m.status = 'pending' and m.kind = 'reminder' and a.id = m.appointment_id and b.id = m.business_id
        and (a.status not in ('pending', 'confirmed') or (a.date + a.start_time) at time zone b.timezone <= $1::timestamptz)`,
    [at.toISOString()],
  );
  return result.rowCount ?? 0;
}

const skip = (db: Db, id: string, reason: string) =>
  db.query("update whatsapp_messages set status = 'skipped', reason = $2 where id = $1", [id, reason]);

/** Comprueba un recordatorio en cola y, si sigue valiendo, lo envía. */
async function deliver(db: Db, id: string, at: Date, target: WhatsAppTarget): Promise<Outcome> {
  const row = await one<{
    phone: string;
    dedupeKey: string;
    status: string;
    date: string;
    startTime: string;
    mainClientId: string;
    extraClientIds: string[];
    paymentToken: string | null;
    isVirtual: boolean;
    homeVisit: boolean;
    reminderKey: string;
    businessName: string;
    timezone: string;
    businessStatus: string;
    enabled: boolean;
    settings: NotificationSettings;
    professionalName: string | null;
    appointmentId: string;
  }>(
    db,
    `select m.phone, m.dedupe_key as "dedupeKey", a.id as "appointmentId", a.status, a.date, a.start_time as "startTime",
            a.client_id as "mainClientId", ${extraClientIdsSql("a")} as "extraClientIds", a.payment_token as "paymentToken",
            a.is_virtual as "isVirtual", a.home_visit is not null as "homeVisit", ${reminderKeySql("a")} as "reminderKey",
            b.name as "businessName", b.timezone, b.status as "businessStatus", b.whatsapp_reminders as enabled,
            b.notification_settings as settings, p.display_name as "professionalName"
       from whatsapp_messages m
       join appointments a on a.id = m.appointment_id
       join businesses b on b.id = m.business_id
       left join professionals p on p.id = a.professional_id
      where m.id = $1 and m.status = 'pending'
      for update of m skip locked`,
    [id],
  );
  if (!row) return "gone";
  if (row.businessStatus !== "active" || !row.enabled || !row.settings.reminders) return skip(db, id, "disabled").then(() => "skipped");
  if (!["pending", "confirmed"].includes(row.status)) return skip(db, id, "cancelled").then(() => "skipped");
  if (!row.dedupeKey.startsWith(`${row.reminderKey}:wa:`)) return skip(db, id, "rescheduled").then(() => "skipped");
  const now = getZonedNow(row.timezone, at);
  if (minutesUntilStart(row.date, row.startTime, now) <= 0) return skip(db, id, "expired").then(() => "skipped");
  if (isQuietTime(now)) return "later";

  // Quienes siguen en la cita, siguen aceptando y tienen este teléfono (el principal primero).
  const ids = [row.mainClientId, ...row.extraClientIds];
  const patients = await many<{ id: string; name: string; phone: string }>(
    db,
    "select id, name, phone from clients where id = any($1::uuid[]) and whatsapp_reminders",
    [ids],
  );
  const recipients = ids
    .map((clientId) => patients.find((patient) => patient.id === clientId))
    .filter((patient) => patient && whatsappPhone(patient.phone, row.timezone) === row.phone) as Array<{ id: string; name: string }>;
  if (recipients.length === 0) return skip(db, id, "consent_removed").then(() => "skipped");

  const first = recipients[0];
  const token =
    first.id === row.mainClientId
      ? row.paymentToken
      : ((
          await one<{ token: string }>(db, "select access_token as token from appointment_clients where appointment_id = $1 and client_id = $2", [
            row.appointmentId,
            first.id,
          ])
        )?.token ?? null);
  const text = reminderText({
    names: recipients.map((patient) => patient.name),
    businessName: row.businessName,
    date: row.date,
    startTime: row.startTime,
    today: now.date,
    professionalName: row.professionalName,
    isVirtual: row.isVirtual,
    homeVisit: row.homeVisit,
    appointmentUrl: token ? appointmentPageUrl(token) : null,
  });

  const result = await sendText(row.phone, text, target);
  if (result.ok) {
    await db.query("update whatsapp_messages set status = 'sent', sent_at = $2, attempts = attempts + 1 where id = $1", [id, at.toISOString()]);
    return "sent";
  }
  if (result.error === "no_whatsapp") {
    await db.query("update whatsapp_messages set status = 'failed', reason = 'no_whatsapp', attempts = attempts + 1 where id = $1", [id]);
    return "failed";
  }
  // El servidor no respondió (o la clave no vale): sigue en cola y la pasada se detiene.
  await db.query("update whatsapp_messages set attempts = attempts + 1 where id = $1", [id]);
  return "stop";
}

export async function runWhatsAppPass(options: WhatsAppPassOptions = {}): Promise<WhatsAppPassReport> {
  const at = options.at ?? new Date();
  const target = options.target === undefined ? config.whatsapp : options.target;
  const sleep = options.sleep ?? sleepFor;
  const random = options.random ?? Math.random;
  const deadline = options.deadline ?? Number.POSITIVE_INFINITY;

  const { previous, state } = await checkConnection(target, at);
  const report: WhatsAppPassReport = {
    state,
    previous,
    changedTo: state === previous ? null : state,
    sent: 0,
    failed: 0,
    skipped: await skipStale(at),
    pending: 0,
    sentToday: 0,
    limitReached: false,
  };
  const day = platformDay(at);
  report.sentToday = await sentOn(day);

  if (state === "connected" && target) {
    const ids = await many<{ id: string }>(
      pool,
      `select m.id from whatsapp_messages m join appointments a on a.id = m.appointment_id
        where m.status = 'pending' and m.kind = 'reminder'
        order by a.date, a.start_time, m.created_at
        limit $1`,
      [target.perRun * 4],
    );
    let lastSentAt: number | null = null;
    for (const { id } of ids) {
      if (report.sent >= target.perRun || report.sentToday >= target.dailyLimit) break;
      if (lastSentAt !== null) {
        const gap = MIN_GAP_MS + Math.floor(random() * EXTRA_GAP_MS);
        if (Date.now() + gap > deadline) break;
        await sleep(gap);
      }
      const outcome = await transaction((db) => deliver(db, id, at, target));
      if (outcome === "sent") {
        report.sent++;
        report.sentToday++;
        lastSentAt = Date.now();
      } else if (outcome === "failed") {
        report.failed++;
        lastSentAt = Date.now();
      } else if (outcome === "skipped") report.skipped++;
      else if (outcome === "stop") break;
    }
  }

  report.pending = await pendingCount();
  if (target && report.sentToday >= target.dailyLimit && report.pending > 0) {
    const first = await pool.query(
      `update platform_settings set whatsapp_limit_alerted_on = $1::date
        where whatsapp_limit_alerted_on is distinct from $1::date`,
      [day],
    );
    report.limitReached = (first.rowCount ?? 0) > 0;
  }
  return report;
}
