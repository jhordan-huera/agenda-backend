import { sendAlert } from "../../core/alerts.ts";
import { authorizeSuperAdmin, type RequestContext } from "../../core/context.ts";
import { config } from "../../core/config.ts";
import { many, one, pool } from "../../core/db/pool.ts";
import { queueProspectsNotice } from "../../services/push-notices.ts";
import { DEFAULT_TIMEZONE } from "../../shared/lib/constants/app.ts";
import { dailyList, readSheet } from "../../shared/lib/prospects.ts";
import { getDayOfWeek, getZonedNow, timeToMinutes } from "../../shared/lib/time.ts";
import type { ProspectDaily, ProspectOptions } from "../../shared/types/index.ts";
import { callSheet } from "./google-sheet.ts";
import { sheetConnection } from "./sheet-connection.ts";

/**
 * El aviso de la mañana de los prospectos (spec 079): cuántos hay para escribirles hoy, sin nombres. Lo pide el cron de GitHub en
 * cada pasada (`requestDailyNotice`), pero lo arma la API (`sendDailyNotice`): es la que tiene la clave que descifra el enlace de la
 * hoja. Sale una vez al día. Nunca escribe a un prospecto.
 */

/** Pasadas estas horas (GitHub caído, la hoja que no contesta…), ese día ya no sale. */
const GRACE_MINUTES = 4 * 60;
/** Leer la hoja puede tardar: Google contesta en unos segundos, a veces en más de 20. */
const REQUEST_TIMEOUT_MS = 60_000;

export type DailyNoticeStatus = "sent" | "empty" | "not_due";

/** Los teléfonos que pidieron no recibir más mensajes de este número: tampoco se les ofrece escribirles. */
const optOutPhones = async () => (await many<{ phone: string }>(pool, "select phone from whatsapp_team_opt_outs")).map(({ phone }) => phone);

export async function readOptOuts(ctx: RequestContext): Promise<string[]> {
  authorizeSuperAdmin(ctx);
  return optOutPhones();
}

function isDueNow({ notify, time, days }: ProspectDaily, notifiedOn: string | null, at: Date): boolean {
  const { date, minutes } = getZonedNow(DEFAULT_TIMEZONE, at);
  const late = minutes - timeToMinutes(time);
  return notify && notifiedOn !== date && days.includes(getDayOfWeek(date)) && late >= 0 && late < GRACE_MINUTES;
}

/** Lo configurado, si ahora toca avisar; si no, null. */
async function dueOptions(at: Date): Promise<ProspectOptions | null> {
  const row = await one<{ options: ProspectOptions; notifiedOn: string | null }>(
    pool,
    `select options, to_char(notified_on, 'YYYY-MM-DD') as "notifiedOn" from prospects_options`,
  );
  return row?.options.daily && isDueNow(row.options.daily, row.notifiedOn, at) ? row.options : null;
}

/** En la API. Si la hoja no contesta, falla sin darlo por hecho: la próxima pasada lo vuelve a intentar. */
export async function sendDailyNotice(at: Date = new Date()): Promise<DailyNoticeStatus> {
  const options = await dueOptions(at);
  if (!options?.daily) return "not_due";
  const today = getZonedNow(DEFAULT_TIMEZONE, at).date;
  const connection = await sheetConnection();
  // El Excel lo lee el panel, no la API: el aviso va sin números.
  const list = connection && dailyList(readSheet(await callSheet(connection, { accion: "leer" }), options), options.daily, today, { optOuts: await optOutPhones() });
  if (list && list.pending.length === 0) {
    await markNotified(today);
    return "empty";
  }
  const { text, devices } = await queueProspectsNotice(today, list && { followUps: list.followUps, fresh: list.fresh });
  // Sin ningún celular con los avisos de Agenda360 activados, llega por ntfy.
  if ((await markNotified(today)) && devices === 0) sendAlert({ title: text.title, message: text.body, priority: 3, tags: ["speech_balloon"], click: text.url });
  return "sent";
}

/** Una sola vez, aunque lleguen dos pedidos a la vez. */
async function markNotified(today: string): Promise<boolean> {
  const marked = await pool.query("update prospects_options set notified_on = $1 where notified_on is distinct from $1::date", [today]);
  return Boolean(marked.rowCount);
}

/** Lo que dice el registro del cron, que es público: ni cuántos ni quiénes. */
export type DailyNoticeRequest = DailyNoticeStatus | "no_key" | "failed";

/** En el cron: si toca, se lo pide a la API. No lanza: el cron sigue con lo suyo. */
export async function requestDailyNotice(at: Date = new Date()): Promise<DailyNoticeRequest> {
  try {
    if (!(await dueOptions(at))) return "not_due";
    const target = config.prospectsCron;
    if (!target) return "no_key";
    const response = await fetch(`${target.url}/api/prospects/daily-notice`, {
      method: "POST",
      headers: { "x-cron-secret": target.secret },
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    });
    if (!response.ok) throw new Error(`respondió ${response.status}`);
    return ((await response.json()) as { status: DailyNoticeStatus }).status;
  } catch (error) {
    console.error(`[prospectos] No salió el aviso del día (${error instanceof Error ? error.message.slice(0, 120) : "error"}); se reintenta en la próxima pasada.`);
    return "failed";
  }
}
