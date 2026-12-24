import { logAudit } from "../../core/audit.ts";
import { config } from "../../core/config.ts";
import { many, one, pool } from "../../core/db/pool.ts";
import { DEFAULT_TIMEZONE } from "../../shared/lib/constants/app.ts";
import { getZonedNow, startOfMonthISO } from "../../shared/lib/time.ts";
import { agendaMessage, noticeStateFor, outsideAgendaWindow, type NoticeData, type NoticeKind } from "../telegram/index.ts";
import { answerClosing, prepareClosing, queueTeamClosings, waitingClosings, type ClosingDeps } from "./team-closing.ts";
import { LINK_BUDGET_MS, linkDevice, markBlocked, markLoggedOut, unlinkDevice } from "./team-link.ts";
import { maskPhone, normalizePhone } from "./team-phone.ts";
import { queueTeamAgendas, queueTeamReminders } from "./team-queue.ts";
import { openSession, releaseLease, sealSession, takeLease, updateDevice, type DeviceRow } from "./team-session.ts";
import { REPLY_TEXTS, replyKindOf, teamAgendaText, teamNoticeText, teamReminderText, type ReplyKind } from "./team-text.ts";
import { ConnectionClosed, SendRejected, teamTransport, type IncomingMessage, type ReplyButton, type TeamConnection } from "./team-transport.ts";

/**
 * La pasada del WhatsApp del equipo en el cron (spec 071, RF-003): toma el cerrojo; vincula o desvincula si lo pidió
 * el super admin; pone en cola la agenda de la mañana, los recordatorios y el cierre del día (spec 077); y, si hay algo que
 * enviar o pasó media hora, se conecta, lee lo recibido (BAJA, ALTA, los botones del cierre y lo demás), envía con sus
 * topes, guarda la sesión y se desconecta. En el registro, sólo cifras y números enmascarados.
 */

/** Por pasada y por día (de Ecuador), para toda la plataforma: no parecer un envío masivo. */
export const TEAM_PER_PASS = 200;
export const TEAM_DAILY_LIMIT = 1000;
/** Sin nada que enviar, se conecta igual cada media hora: lee las BAJA y mantiene vivo el dispositivo. */
const IDLE_CONNECT_MINUTES = 30;
/** Con citas del cierre sin contestar de estas horas, se conecta en cada pasada: la respuesta no espera media hora. */
const CLOSING_CONNECT_HOURS = 24;
/** Las citas del cierre que se esperan conectado (listenTeamClosings): las enviadas en estas horas. */
const CLOSING_LISTEN_HOURS = 2;
/** Con el número bloqueado, se vuelve a probar cada hora: insistir en cada pasada no ayuda. */
const BLOCKED_RETRY_MINUTES = 60;
/** Sin poder conectarse por más de este tiempo, se avisa una vez: puede ser un bloqueo que WhatsApp no explica. */
const OFFLINE_ALERT_MINUTES = 120;
/** Un aviso que lleva más de un día en cola ya no sirve (p. ej., el chip estuvo desvinculado). */
const MAX_AGE_HOURS = 24;
/** Lo que puede durar el envío de una pasada (el cron reserva como mucho 3 minutos a WhatsApp). */
const SEND_BUDGET_MS = 3 * 60_000;
/** Lo que se deja antes del final de la pasada para guardar la sesión y desconectar. */
const CLOSE_MARGIN_MS = 10_000;

/** Lo que hizo la pasada (sólo cifras: el registro del cron es público). */
export interface WhatsAppTeamReport {
  /** El chip después de la pasada. */
  status: string;
  /** Vincular: «linked» o el motivo («codigo_vencido»…); sin pedido, ausente. */
  link?: string;
  /** WhatsApp cerró la sesión en esta pasada (aviso por ntfy). */
  loggedOut?: boolean;
  /** WhatsApp no deja entrar a la cuenta del chip: el código que dio (0 si ninguno). */
  blocked?: number;
  /** Rechazó un mensaje porque el número está restringido. */
  restricted?: boolean;
  /** Lo que hay que avisar por ntfy en esta pasada (una vez por problema, y cuando se arregla). */
  alert?: "blocked" | "restricted" | "offline" | "recovered";
  /** No se pudo conectar (WhatsApp no respondió): lo pendiente sale en la próxima. */
  unreachable?: boolean;
  /** El código que dio WhatsApp al no dejar conectar, si dio uno. */
  code?: number;
  /** Otra pasada tenía la sesión. */
  busy?: boolean;
  agendas: number;
  reminders: number;
  /** Agendas a las que se les pidió cerrar el día. */
  closings: number;
  /** Citas que se marcaron con su respuesta. */
  answered: number;
  received: number;
  sent: number;
  skipped: number;
  failed: number;
  purged: number;
}

const emptyReport = (status: string): WhatsAppTeamReport => ({
  status,
  agendas: 0,
  reminders: 0,
  closings: 0,
  answered: 0,
  received: 0,
  sent: 0,
  skipped: 0,
  failed: 0,
  purged: 0,
});

const failedStep = (step: string) => (error: unknown) => {
  console.error(`[whatsapp-equipo] Falló «${step}» (${(error as { code?: string })?.code ?? "error"}).`);
  return 0;
};

const minutesSince = (at: string | null) => (at ? (Date.now() - new Date(at).getTime()) / 60_000 : Infinity);

/** No se pudo conectar: lo anota y, si lleva horas así, lo avisa una sola vez. */
async function noteOffline(device: DeviceRow, reason: "sin_conexion" | "error", report: WhatsAppTeamReport): Promise<void> {
  const long = device.status === "linked" && device.lastPassAt !== null && minutesSince(device.lastPassAt) >= OFFLINE_ALERT_MINUTES;
  await updateDevice({ last_error: long ? "sin_conexion_larga" : reason });
  if (long && device.lastError !== "sin_conexion_larga") report.alert = "offline";
}

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/** La pasada. null: sin WHATSAPP_SESSION_KEY (no se vincula ni se envía nada). */
export async function runWhatsAppTeamPass({ deadline, ...deps }: { deadline: number } & ClosingDeps): Promise<WhatsAppTeamReport | null> {
  const target = config.whatsappTeam;
  if (!target) return null;
  const device = await takeLease(Math.ceil((deadline - Date.now()) / 60_000) + 1);
  if (!device) return { ...emptyReport("ocupado"), busy: true };
  const report = emptyReport(device.status);
  const transport = teamTransport(target);
  try {
    if (device.status === "link_requested") {
      report.link = await linkDevice(device, transport, target.sessionKey, Math.min(deadline, Date.now() + LINK_BUDGET_MS));
      report.status = report.link === "linked" ? "linked" : "unlinked";
      // Recién vinculado: los avisos salen en la próxima pasada.
      return report;
    }
    if (device.status === "pairing") {
      // Una pasada anterior se cortó a mitad de la vinculación: el código ya no sirve.
      await updateDevice({ status: "unlinked", session: null, pairing_code: null, pairing_expires_at: null, last_error: "codigo_vencido" });
      report.status = "unlinked";
      return report;
    }
    if (device.status === "unlink_requested") {
      await unlinkDevice(device.session ? openSession(device.session, target.sessionKey) : null, transport, deadline);
      report.status = "unlinked";
      return report;
    }
    if (device.status !== "linked") return report;
    report.agendas = await queueTeamAgendas().catch(failedStep("agenda de la mañana"));
    report.reminders = await queueTeamReminders().catch(failedStep("recordatorios"));
    report.closings = await queueTeamClosings().catch(failedStep("cierre del día"));
    const session = device.session ? openSession(device.session, target.sessionKey) : null;
    if (!session) {
      // Otra clave u otra sesión dañada: como si WhatsApp la hubiera cerrado.
      await markLoggedOut(device);
      return { ...report, status: "logged_out", loggedOut: true };
    }
    const pending = await one<{ count: number }>(pool, "select count(*)::int as count from whatsapp_team_messages where status = 'pending'");
    const since = minutesSince(device.lastPassAt);
    const wasBlocked = device.lastError === "bloqueado";
    const idle = !pending?.count && since < IDLE_CONNECT_MINUTES && !(await waitingClosings(CLOSING_CONNECT_HOURS));
    if (wasBlocked ? since < BLOCKED_RETRY_MINUTES : idle) return report;
    const sendDeadline = Math.min(deadline, Date.now() + SEND_BUDGET_MS);
    const opened = await transport.open(session, { deadline: sendDeadline });
    if (!opened.ok) {
      if (opened.reason === "logged_out") {
        await markLoggedOut(device);
        return { ...report, status: "logged_out", loggedOut: true };
      }
      if (opened.reason === "blocked") {
        await markBlocked(device, opened.code);
        return { ...report, blocked: opened.code ?? 0, ...(!wasBlocked && { alert: "blocked" as const }) };
      }
      await noteOffline(device, "sin_conexion", report);
      return { ...report, unreachable: true, ...(opened.code !== null && { code: opened.code }) };
    }
    if (wasBlocked || device.lastError === "sin_conexion_larga") report.alert = "recovered";
    const connection = opened.connection;
    try {
      await handleReceived(connection.takeReceived(), deps, target.redirectTo, report);
      await sendPending(connection, transport.gapMs, sendDeadline, target.redirectTo, report);
      // Lo que llegó mientras enviaba.
      await handleReceived(connection.takeReceived(), deps, target.redirectTo, report);
    } finally {
      await closeConnection(connection, deps, target.redirectTo, report);
      if (report.restricted && device.lastError !== "restringido") report.alert = "restricted";
      await updateDevice({
        session: sealSession(connection.session(), target.sessionKey),
        last_pass_at: new Date(),
        last_error: report.restricted ? "restringido" : null,
      });
    }
    return report;
  } catch (error) {
    console.error(`[whatsapp-equipo] Falló la pasada (${(error as { code?: string; name?: string })?.code ?? (error as Error)?.name ?? "error"}).`);
    await noteOffline(device, "error", report).catch(() => undefined);
    return report;
  } finally {
    report.purged = await purgeOldTeamMessages().catch(failedStep("limpieza"));
    await releaseLease().catch(() => undefined);
  }
}

/* ------------------------------------------------------------- Esperar las respuestas del cierre -- */

/** Cada cuánto se mira si llegó algo. */
const LISTEN_STEP_MS = 1_000;
/** Cada cuánto, sin que llegue nada, se envía lo que haya en cola y se mira si quedan citas por contestar. */
const LISTEN_CHECK_MS = 20_000;

/**
 * Después de la pasada, si a alguien le llegó el cierre del día y no ha contestado, el chip se queda conectado hasta
 * `deadline`: al tocar un botón, la cita cambia y se le contesta en segundos (spec 077). Va aparte del cron, para no
 * atrasar lo demás. null: no había nada que esperar, o el chip no está listo.
 */
export async function listenTeamClosings({ deadline, ...deps }: { deadline: number } & ClosingDeps): Promise<WhatsAppTeamReport | null> {
  const target = config.whatsappTeam;
  if (!target || !(await waitingClosings(CLOSING_LISTEN_HOURS))) return null;
  const device = await takeLease(Math.ceil((deadline - Date.now()) / 60_000) + 1);
  if (!device) return null;
  const report = emptyReport(device.status);
  try {
    const session = device.status === "linked" && device.lastError !== "bloqueado" && device.session ? openSession(device.session, target.sessionKey) : null;
    if (!session) return null;
    const transport = teamTransport(target);
    const opened = await transport.open(session, { deadline });
    // Lo que haya pasado con el chip lo anota y lo avisa la próxima pasada.
    if (!opened.ok) return { ...report, unreachable: true };
    const connection = opened.connection;
    try {
      let checkedAt = Date.now();
      while (Date.now() < deadline - CLOSE_MARGIN_MS && !connection.isClosed()) {
        const received = await handleReceived(connection.takeReceived(), deps, target.redirectTo, report);
        if (received || Date.now() - checkedAt >= LISTEN_CHECK_MS) {
          checkedAt = Date.now();
          await sendPending(connection, transport.gapMs, deadline, target.redirectTo, report);
          if (!(await waitingClosings(CLOSING_LISTEN_HOURS))) break;
        }
        await sleep(LISTEN_STEP_MS);
      }
    } finally {
      await closeConnection(connection, deps, target.redirectTo, report);
      await updateDevice({
        session: sealSession(connection.session(), target.sessionKey),
        last_pass_at: new Date(),
        ...(report.restricted && { last_error: "restringido" }),
      });
    }
    return report;
  } finally {
    await releaseLease().catch(() => undefined);
  }
}

/* ---------------------------------------------------------------------- Lo recibido (historia 3) -- */

/** Lo más largo que se guarda de una respuesta. */
const RECEIVED_MAX_LENGTH = 2_000;

/** De quién es un número: la agenda y su negocio. */
interface AgendaRef {
  professionalId: string;
  businessId: string;
}

/**
 * La agenda activa de un negocio habilitado que recibe en ese número (spec 074); null si es un desconocido. Si varias
 * reciben en el mismo (el teléfono del negocio), la del último mensaje que se le envió.
 */
async function agendaOfPhone(phone: string): Promise<AgendaRef | null> {
  const agendas = await many<AgendaRef & { userPhone: string | null; businessPhone: string | null }>(
    pool,
    `select p.id as "professionalId", p.business_id as "businessId", u.phone as "userPhone", b.phone as "businessPhone"
       from professionals p
       join businesses b on b.id = p.business_id and b.status = 'active' and b.whatsapp_team
       left join users u on u.id = p.user_id
      where p.is_active
      order by p.created_at`,
  );
  const own = agendas.filter((agenda) => (normalizePhone(agenda.userPhone) ?? normalizePhone(agenda.businessPhone)) === phone);
  if (own.length <= 1) return own[0] ?? null;
  const latest = await one<{ professionalId: string }>(
    pool,
    `select professional_id as "professionalId" from whatsapp_team_messages
      where professional_id = any($1::uuid[]) and status = 'sent' order by sent_at desc limit 1`,
    [own.map((agenda) => agenda.professionalId)],
  );
  return own.find((agenda) => agenda.professionalId === latest?.professionalId) ?? own[0];
}

/** Guarda lo que respondió un profesional, una sola vez; de un archivo sólo que llegó (spec 074). */
async function saveReceived(message: IncomingMessage, phone: string, agenda: AgendaRef): Promise<void> {
  const text = message.text.trim().slice(0, RECEIVED_MAX_LENGTH);
  await pool.query(
    `insert into whatsapp_team_messages (business_id, professional_id, kind, notice, phone, dedupe_key, status, body, created_at)
     values ($1, $2, 'received', $3, $4, $5, 'received', $6, least(now(), to_timestamp($7)))
     on conflict (dedupe_key) do nothing`,
    [agenda.businessId, agenda.professionalId, text ? null : "media", phone, `equipo-recibido:${phone}:${message.id || message.at}`, text || null, message.at],
  );
}

/**
 * BAJA y ALTA cambian la preferencia del número y se confirman. Lo demás que escribe un profesional de un negocio
 * habilitado queda en su chat (spec 074) y recibe la respuesta automática, una vez al día. Lo de un desconocido no se
 * guarda ni se contesta: el dueño puede estar hablando con esa persona desde el mismo número. Si contesta el cierre del
 * día (spec 077), marca la cita y se le dice cómo quedó. Suma lo recibido al informe y devuelve cuántos fueron.
 */
async function handleReceived(
  messages: IncomingMessage[],
  deps: ClosingDeps,
  redirectTo: string | null,
  report: WhatsAppTeamReport,
): Promise<number> {
  const today = getZonedNow(DEFAULT_TIMEZONE).date;
  let handled = 0;
  for (const message of messages) {
    const phone = normalizePhone(message.phone ? `+${message.phone}` : null);
    if (!phone) continue;
    handled++;
    // Uno que falla no se lleva a los demás: WhatsApp ya los dio por entregados y no los repite.
    await handleOne(message, phone, today, deps, redirectTo, report).catch(failedStep("un mensaje recibido"));
  }
  report.received += handled;
  return handled;
}

async function handleOne(message: IncomingMessage, phone: string, today: string, deps: ClosingDeps, redirectTo: string | null, report: WhatsAppTeamReport): Promise<void> {
  const agenda = await agendaOfPhone(phone);
  if (agenda) await saveReceived(message, phone, agenda);
  const closing = await answerClosing(message, phone, deps, destinationOf, redirectTo);
  if (closing) {
    if (closing.answered) report.answered++;
    await pool.query(
      `insert into whatsapp_team_messages (kind, notice, data, phone, dedupe_key, business_id, professional_id)
       values ('reply', 'closing', jsonb_build_object('text', $1::text), $2, $3, $4, $5)
       on conflict (dedupe_key) do nothing`,
      [closing.text, phone, closing.key, closing.businessId, closing.professionalId],
    );
    return;
  }
  const kind = replyKindOf(message.text);
  if (kind === "baja") {
    const added = await pool.query("insert into whatsapp_team_opt_outs (phone) values ($1) on conflict do nothing", [phone]);
    if (added.rowCount) await auditPreference(phone, false);
    await queueReply(phone, "baja", today, agenda);
  } else if (kind === "alta") {
    const removed = await pool.query("delete from whatsapp_team_opt_outs where phone = $1", [phone]);
    if (removed.rowCount) await auditPreference(phone, true);
    await queueReply(phone, "alta", today, agenda);
  } else if (agenda) {
    await queueReply(phone, "auto", today, agenda);
  }
}

/** Cierra y atiende lo que llegó mientras se cerraba: si no, se perdería. Se le contesta en la próxima pasada. */
async function closeConnection(connection: TeamConnection, deps: ClosingDeps, redirectTo: string | null, report: WhatsAppTeamReport): Promise<void> {
  await connection.close().catch(() => undefined);
  await handleReceived(connection.takeReceived(), deps, redirectTo, report);
}

/** Una respuesta por número, tipo y día; en el chat de la agenda, si es de un profesional. */
async function queueReply(phone: string, kind: ReplyKind, day: string, agenda: AgendaRef | null): Promise<void> {
  await pool.query(
    `insert into whatsapp_team_messages (kind, notice, phone, dedupe_key, business_id, professional_id)
     values ('reply', $1, $2, $3, $4, $5)
     on conflict (dedupe_key) do nothing`,
    [kind, phone, `equipo-respuesta:${kind}:${phone}:${day}`, agenda?.businessId ?? null, agenda?.professionalId ?? null],
  );
}

async function auditPreference(phone: string, receives: boolean): Promise<void> {
  await logAudit(pool, {
    businessId: null,
    actor: null,
    actorName: `WhatsApp ${maskPhone(phone)}`,
    action: "platform.whatsapp_team_preference",
    entityType: "platform",
    entityId: null,
    summary: receives
      ? `Un número volvió a recibir los avisos por WhatsApp (respondió ALTA)`
      : `Un número dejó de recibir los avisos por WhatsApp (respondió BAJA)`,
    changes: [{ label: "Avisos por WhatsApp", before: receives ? "No" : "Sí", after: receives ? "Sí" : "No" }],
  });
}

/* ------------------------------------------------------------------------------------- El envío -- */

export interface QueuedMessage {
  id: string;
  professionalId: string | null;
  appointmentId: string | null;
  kind: "notice" | "agenda" | "reminder" | "reply" | "closing";
  notice: string | null;
  data: NoticeData & { date?: string; startTime?: string; text?: string };
  phone: string | null;
  old: boolean;
}

/** El número de una agenda: el celular de su usuario o, si no tiene, el del negocio (que puede ser de varias agendas). */
export interface Destination {
  phone: string | null;
  enabled: boolean;
  /** El nombre de la agenda cuando va al teléfono del negocio. */
  agendaOf: string | null;
}

async function destinationOf(professionalId: string): Promise<Destination> {
  const row = await one<{ userPhone: string | null; businessPhone: string | null; name: string; enabled: boolean }>(
    pool,
    `select nullif(u.phone, '') as "userPhone", nullif(b.phone, '') as "businessPhone", p.display_name as name,
            b.whatsapp_team and b.status = 'active' and p.is_active as enabled
       from professionals p join businesses b on b.id = p.business_id left join users u on u.id = p.user_id
      where p.id = $1`,
    [professionalId],
  );
  if (!row) return { phone: null, enabled: false, agendaOf: null };
  const own = normalizePhone(row.userPhone);
  if (own) return { phone: own, enabled: row.enabled, agendaOf: null };
  return { phone: normalizePhone(row.businessPhone), enabled: row.enabled, agendaOf: row.name || null };
}

/** El texto y el número de un mensaje, o por qué ya no sale. También lo usa el chat del panel con lo que está en cola. */
export async function prepare(message: QueuedMessage): Promise<{ phone: string; text: string; buttons?: ReplyButton[] } | string> {
  if (message.kind === "reply") {
    if (!message.phone) return "sin_numero";
    // La del cierre del día ya viene escrita: dice cómo quedó la cita.
    if (message.notice === "closing") return { phone: message.phone, text: message.data.text ?? "" };
    return { phone: message.phone, text: REPLY_TEXTS[(message.notice ?? "auto") as ReplyKind] ?? REPLY_TEXTS.auto };
  }
  if (message.old) return "viejo";
  if (!message.professionalId) return "sin_ficha";
  const destination = await destinationOf(message.professionalId);
  if (!destination.enabled) return "negocio_apagado";
  if (!destination.phone) return "sin_numero";
  const phone = destination.phone;
  if (message.kind === "agenda") {
    const agenda = await agendaMessage(message.professionalId, 0);
    if (!agenda) return "sin_ficha";
    if (agenda.date !== message.data.date || outsideAgendaWindow(agenda.minutes)) return "tarde";
    if (agenda.count === 0) return "sin_citas";
    const url = agenda.buttons.at(-1)?.url ?? "";
    return { phone, text: teamAgendaText(agenda.text, url, destination.agendaOf) };
  }
  if (message.kind === "closing") {
    const closing = await prepareClosing(message, destination);
    return typeof closing === "string" ? closing : { phone, ...closing };
  }
  if (!message.appointmentId) return "sin_cita";
  if (message.kind === "reminder") {
    const state = await noticeStateFor(message.appointmentId, message.professionalId, "new_appointment", {});
    if (typeof state === "string") return state;
    if (state.date !== message.data.date || state.startTime !== message.data.startTime) return "movida";
    if (state.status !== "pending" && state.status !== "confirmed") return "cerrada";
    const minutes = await one<{ left: number }>(
      pool,
      `select round(extract(epoch from ((a.date + a.start_time) at time zone b.timezone - now())) / 60)::int as left
         from appointments a join businesses b on b.id = a.business_id where a.id = $1`,
      [message.appointmentId],
    );
    return { phone, text: teamReminderText(state, minutes?.left ?? 60, destination.agendaOf) };
  }
  const kind = message.notice as NoticeKind;
  const state = await noticeStateFor(message.appointmentId, message.professionalId, kind, message.data);
  if (typeof state === "string") return state;
  return { phone, text: teamNoticeText(kind, state, message.data, destination.agendaOf) };
}

/**
 * Cierra un mensaje. `text`: lo que salió (o lo que no pudo salir), para el chat del panel (spec 074). `extra`: del cierre
 * del día, el id que le dio WhatsApp (para la respuesta que lo cita) y los botones que llevaba.
 */
async function finish(
  message: QueuedMessage,
  status: "sent" | "skipped" | "failed",
  reason: string | null,
  report: WhatsAppTeamReport,
  text: string | null = null,
  extra: { waId?: string | null; buttons?: string[] } = {},
) {
  await pool.query(
    `update whatsapp_team_messages
        set status = $2, reason = $3, attempts = attempts + 1, sent_at = case when $2 = 'sent' then now() else sent_at end, body = $4,
            data = data || $5::jsonb
      where id = $1`,
    [message.id, status, reason, text, JSON.stringify(extra)],
  );
  report[status]++;
}

/** Enviados hoy (día de Ecuador), para el tope diario. */
async function sentToday(): Promise<number> {
  const today = getZonedNow(DEFAULT_TIMEZONE).date;
  const row = await one<{ count: number }>(
    pool,
    `select count(*)::int as count from whatsapp_team_messages
      where status = 'sent' and sent_at >= ($1::date::timestamp at time zone $2)`,
    [today, DEFAULT_TIMEZONE],
  );
  return row?.count ?? 0;
}

/** Intentos antes de darlo por perdido (un fallo de la conexión, no un número sin WhatsApp). */
const MAX_ATTEMPTS = 3;

async function sendPending(
  connection: TeamConnection,
  gapMs: () => number,
  deadline: number,
  redirectTo: string | null,
  report: WhatsAppTeamReport,
): Promise<void> {
  const room = Math.min(TEAM_PER_PASS, TEAM_DAILY_LIMIT - (await sentToday()));
  if (room <= 0) return;
  // Las respuestas primero (BAJA se confirma enseguida); luego, por orden de llegada.
  const queued = await many<QueuedMessage & { attempts: number }>(
    pool,
    `select id, professional_id as "professionalId", appointment_id as "appointmentId", kind, notice, data, phone, attempts,
            created_at < now() - make_interval(hours => $2) as old
       from whatsapp_team_messages where status = 'pending'
      order by kind = 'reply' desc, created_at limit $1`,
    [room, MAX_AGE_HOURS],
  );
  const optedOut = new Set((await many<{ phone: string }>(pool, "select phone from whatsapp_team_opt_outs")).map((row) => row.phone));
  const addresses = new Map<string, string | null>();
  // Con el número restringido, a quien ya lo rechazó no se le insiste: empeora la restricción.
  const rejected = new Set<string>();
  let sentThisPass = 0;
  for (const message of queued) {
    if (Date.now() > deadline - CLOSE_MARGIN_MS) return;
    let text: string | null = null;
    let phone = "";
    try {
      const prepared = await prepare(message);
      if (typeof prepared === "string") {
        await finish(message, "skipped", prepared, report);
        continue;
      }
      text = prepared.text;
      // BAJA: a ese número sólo le llega la confirmación de la baja (y la de ALTA).
      if (optedOut.has(prepared.phone) && !(message.kind === "reply" && message.notice === "baja")) {
        await finish(message, "skipped", "baja", report);
        continue;
      }
      // Fuera de producción, todo al teléfono de prueba.
      phone = redirectTo ?? prepared.phone;
      if (rejected.has(phone)) {
        await finish(message, "failed", "restringido", report, text);
        continue;
      }
      if (!addresses.has(phone)) addresses.set(phone, await connection.addressOf(phone));
      const address = addresses.get(phone);
      if (!address) {
        await finish(message, "failed", "sin_whatsapp", report, text);
        continue;
      }
      if (sentThisPass > 0) await sleep(gapMs());
      const waId = await connection.send(address, prepared.text, prepared.buttons);
      sentThisPass++;
      await finish(message, "sent", null, report, text, prepared.buttons && { waId, buttons: prepared.buttons.map((button) => button.text) });
    } catch (error) {
      if (error instanceof ConnectionClosed) {
        console.error("[whatsapp-equipo] Se cerró la conexión: lo que queda sale en la próxima pasada.");
        return;
      }
      if (error instanceof SendRejected && error.restricted) {
        report.restricted = true;
        rejected.add(phone);
        await finish(message, "failed", "restringido", report, text);
        continue;
      }
      console.error(`[whatsapp-equipo] No salió el mensaje ${message.kind} ${message.id} (${(error as Error)?.name ?? "error"}).`);
      if (message.attempts + 1 >= MAX_ATTEMPTS) await finish(message, "failed", "error", report, text);
      else await pool.query("update whatsapp_team_messages set attempts = attempts + 1, reason = 'error' where id = $1", [message.id]);
    }
  }
}

/**
 * Limpieza (pedido del dueño, 2026-12-23): al empezar cada mes, en la hora de Ecuador, los chats del anterior. Lo de las
 * últimas 24 horas se queda hasta cumplirlas: sin esas filas, el cierre del último día saldría dos veces y sus botones no
 * harían nada.
 */
export async function purgeOldTeamMessages(at: Date = new Date()): Promise<number> {
  const month = startOfMonthISO(getZonedNow(DEFAULT_TIMEZONE, at).date);
  const result = await pool.query(
    `delete from whatsapp_team_messages
      where created_at < least($1::date::timestamp at time zone $2, $3::timestamptz - interval '24 hours')`,
    [month, DEFAULT_TIMEZONE, at],
  );
  return result.rowCount ?? 0;
}
