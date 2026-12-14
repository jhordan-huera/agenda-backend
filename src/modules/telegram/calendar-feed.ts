import { randomBytes } from "node:crypto";
import { config } from "../../core/config.ts";
import { many, one, pool, type Db } from "../../core/db/pool.ts";
import { shortName } from "../../core/masking.ts";
import { escapeIcsText, foldIcsLine } from "../../services/calendar-invites.ts";
import { joinNames } from "../../shared/lib/format.ts";
import { addDaysISO, getZonedNow } from "../../shared/lib/time.ts";
import type { AppointmentStatus, ISODate } from "../../shared/types/index.ts";

/**
 * La agenda del profesional en el calendario del celular (spec 062, RF-014 a RF-017): una suscripción `.ics` por ficha,
 * con un enlace secreto que se puede cambiar. Las citas no canceladas de 30 días atrás a 90 adelante, con el paciente a
 * medias, el lugar y el enlace a la agenda. Funciona aunque Telegram no esté configurado.
 */

/** 32 bytes al azar en base64url. */
const TOKEN_PATTERN = /^[\w-]{43}$/;
const newFeedToken = () => randomBytes(32).toString("base64url");
const DAYS_BACK = 30;
const DAYS_AHEAD = 90;

/** Las direcciones de la suscripción: la página de la web, la del calendario (webcal) y la de Google Calendar. */
export function feedUrls(token: string): { pageUrl: string; webcalUrl: string; googleUrl: string } {
  const webcalUrl = `webcal://${new URL(config.appUrl).host}/api/calendar/${token}.ics`;
  return {
    pageUrl: `${config.appUrl}/calendario/${token}`,
    webcalUrl,
    googleUrl: `https://calendar.google.com/calendar/r?cid=${encodeURIComponent(webcalUrl)}`,
  };
}

interface FeedToken {
  token: string;
  readAt: string | null;
}

const readToken = (db: Db, professionalId: string) =>
  one<FeedToken>(
    db,
    `select calendar_feed_token as token, calendar_feed_read_at as "readAt" from professionals
      where id = $1 and calendar_feed_token is not null`,
    [professionalId],
  );

/** El enlace de la ficha; la primera vez se crea. */
export async function ensureFeedToken(db: Db, professionalId: string): Promise<FeedToken> {
  const current = await readToken(db, professionalId);
  if (current) return current;
  await db.query("update professionals set calendar_feed_token = $2 where id = $1 and calendar_feed_token is null", [
    professionalId,
    newFeedToken(),
  ]);
  return (await readToken(db, professionalId))!;
}

/** «Cambiar el enlace del calendario»: el anterior deja de mostrar citas (RF-017). */
export async function resetFeedToken(db: Db, professionalId: string): Promise<string> {
  const token = newFeedToken();
  await db.query("update professionals set calendar_feed_token = $2, calendar_feed_read_at = null where id = $1", [professionalId, token]);
  return token;
}

interface FeedOwner {
  id: string;
  businessName: string;
  address: string;
  timezone: string;
}

/** El nombre del calendario y sus direcciones, para la página pública; null si el enlace no existe. */
export async function publicFeedInfo(token: string): Promise<{ calendarName: string; webcalUrl: string; googleUrl: string } | null> {
  const owner = await feedOwner(token);
  if (!owner) return null;
  const { webcalUrl, googleUrl } = feedUrls(token);
  return { calendarName: calendarName(owner.businessName), webcalUrl, googleUrl };
}

const calendarName = (businessName: string) => `Agenda360 · ${businessName}`;

function feedOwner(token: string): Promise<FeedOwner | null> {
  if (!TOKEN_PATTERN.test(token)) return Promise.resolve(null);
  return one<FeedOwner>(
    pool,
    `select p.id, b.name as "businessName", b.address, b.timezone
       from professionals p join businesses b on b.id = p.business_id
      where p.calendar_feed_token = $1 and p.is_active and b.status = 'active'`,
    [token],
  );
}

interface FeedEvent {
  id: string;
  date: ISODate;
  status: AppointmentStatus;
  patientConfirmed: boolean;
  isVirtual: boolean;
  homeVisit: boolean;
  clientName: string;
  extraNames: string[];
  serviceName: string;
  startUtc: string;
  endUtc: string;
}

/**
 * El título (decisión del dueño, 2026-12-09): «(No asistió) », «(Por confirmar) » si sigue pendiente (aunque el
 * paciente haya dicho que va) y «✓ » si el negocio la confirmó y el paciente dijo que va.
 */
const eventTitle = (event: FeedEvent) =>
  `${event.status === "no_show" ? "(No asistió) " : event.status === "pending" ? "(Por confirmar) " : event.patientConfirmed ? "✓ " : ""}` +
  `${joinNames([event.clientName, ...event.extraNames].map(shortName))} · ${event.serviceName}`;

const icsStamp = (at: Date) => at.toISOString().replace(/\.\d{3}Z$/, "Z").replace(/[-:]/g, "");

function eventLines(event: FeedEvent, owner: FeedOwner, stamp: string): string[] {
  const location = event.isVirtual ? "Cita virtual" : event.homeVisit ? "A domicilio" : [owner.businessName, owner.address].filter(Boolean).join(", ");
  const url = `${config.appUrl}/dashboard/calendar?date=${event.date}&appointment=${event.id}`;
  return [
    "BEGIN:VEVENT",
    // Otro UID que el de las invitaciones por email (`<id>@agenda360`): un calendario con las dos no las junta.
    `UID:${event.id}@calendario.agenda360`,
    `DTSTAMP:${stamp}`,
    `DTSTART:${event.startUtc}`,
    `DTEND:${event.endUtc}`,
    `SUMMARY:${escapeIcsText(eventTitle(event))}`,
    `LOCATION:${escapeIcsText(location)}`,
    `DESCRIPTION:${escapeIcsText(`Cita en ${owner.businessName}, agendada en Agenda360.\nVer en la agenda: ${url}`)}`,
    `STATUS:${event.status === "pending" ? "TENTATIVE" : "CONFIRMED"}`,
    "BEGIN:VALARM",
    "ACTION:DISPLAY",
    "DESCRIPTION:Cita en 1 hora",
    "TRIGGER:-PT1H",
    "END:VALARM",
    "END:VEVENT",
  ];
}

/**
 * El `.ics` de la suscripción, o null si el enlace no existe (o se cambió). La lectura se anota como mucho una vez por
 * hora: es lo que el panel muestra («Tu calendario la leyó hace 10 minutos»).
 */
export async function calendarFeed(token: string): Promise<string | null> {
  const owner = await feedOwner(token);
  if (!owner) return null;
  const today = getZonedNow(owner.timezone).date;
  const events = await many<FeedEvent>(
    pool,
    `select a.id, to_char(a.date, 'YYYY-MM-DD') as date, a.status, a.client_confirmed_at is not null as "patientConfirmed",
            a.is_virtual as "isVirtual", a.home_visit is not null as "homeVisit", c.name as "clientName", s.name as "serviceName",
            coalesce((select array_agg(ec.name order by ac.created_at, ac.client_id)
                        from appointment_clients ac join clients ec on ec.id = ac.client_id
                       where ac.appointment_id = a.id), '{}') as "extraNames",
            to_char(((a.date + a.start_time) at time zone $4) at time zone 'UTC', 'YYYYMMDD"T"HH24MISS"Z"') as "startUtc",
            to_char(((a.date + a.end_time) at time zone $4) at time zone 'UTC', 'YYYYMMDD"T"HH24MISS"Z"') as "endUtc"
       from appointments a
       join clients c on c.id = a.client_id
       join services s on s.id = a.service_id
      where a.professional_id = $1 and a.status <> 'cancelled' and a.date between $2::date and $3::date
      order by a.date, a.start_time`,
    [owner.id, addDaysISO(today, -DAYS_BACK), addDaysISO(today, DAYS_AHEAD), owner.timezone],
  );
  await pool.query(
    `update professionals set calendar_feed_read_at = now()
      where id = $1 and (calendar_feed_read_at is null or calendar_feed_read_at < now() - interval '1 hour')`,
    [owner.id],
  );
  const stamp = icsStamp(new Date());
  const lines = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//Agenda360//Agenda del profesional//ES",
    "CALSCALE:GREGORIAN",
    "METHOD:PUBLISH",
    `X-WR-CALNAME:${escapeIcsText(calendarName(owner.businessName))}`,
    `X-WR-TIMEZONE:${owner.timezone}`,
    "REFRESH-INTERVAL;VALUE=DURATION:PT15M",
    "X-PUBLISHED-TTL:PT15M",
    ...events.flatMap((event) => eventLines(event, owner, stamp)),
    "END:VCALENDAR",
  ];
  return `${lines.map(foldIcsLine).join("\r\n")}\r\n`;
}
