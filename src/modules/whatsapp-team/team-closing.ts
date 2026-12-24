import { agendaScope, assertAppointmentInScope } from "../../core/agenda-scope.ts";
import { lockBusiness } from "../../core/context.ts";
import { appointmentColumns } from "../../core/db/columns.ts";
import { findOwned } from "../../core/db/find-owned.ts";
import { isUuid, many, one, pool, transaction, type Db } from "../../core/db/pool.ts";
import { AppError } from "../../core/http/errors.ts";
import { shortName } from "../../core/masking.ts";
import { OPEN_STATUSES } from "../../shared/lib/constants/appointment-status.ts";
import { joinNames } from "../../shared/lib/format.ts";
import { hasPermission } from "../../shared/lib/permissions.ts";
import { getZonedNow } from "../../shared/lib/time.ts";
import type { Appointment, AppointmentStatus } from "../../shared/types/index.ts";
import { agendaUrl, noticeStateFor, telegramAuthor, type ChangeAppointmentStatus } from "../telegram/index.ts";
import type { Destination, QueuedMessage } from "./team-pass.ts";
import { CLOSING_BUTTONS, closingAnswerOf, closingCardText, closingHeaderText, closingResultText, type ClosingAnswer } from "./team-text.ts";
import type { IncomingMessage, ReplyButton } from "./team-transport.ts";

/**
 * El cierre del día por WhatsApp (spec 077): cuando termina la jornada de una agenda, sus citas de hoy que siguen sin
 * marcar le llegan una por una, con los botones «Asistió», «Asistió, no pagó» y «No asistió». Al tocar uno, la cita cambia
 * como desde el panel (`changeAppointmentStatus`, que entra como parámetro igual que en Telegram) y el chip contesta cómo
 * quedó. Los botones no son oficiales de WhatsApp para un número así: también sirve contestar «sí», «no pagó» o «no».
 */

export interface ClosingDeps {
  changeAppointmentStatus: ChangeAppointmentStatus;
}

/** Sale desde la hora de cierre y hasta estas horas después (si el cron estuvo detenido o el chip, sin conexión). */
const CLOSING_WINDOW_HOURS = 3;
/** Las citas que se envían, como mucho, por agenda: las demás se cierran en el panel. */
export const CLOSING_MAX = 10;
/** Un botón viejo ya no cambia nada: esa cita se cierra en el panel. */
const ANSWER_MAX_DAYS = 7;
/** Una respuesta escrita sin citar el mensaje sólo vale para lo enviado en estas horas. */
const LOOSE_ANSWER_HOURS = 24;

/** Las citas del cierre de los últimos `hours` que nadie ha marcado (ni por WhatsApp ni en el panel). */
export async function waitingClosings(hours: number): Promise<number> {
  const row = await one<{ count: number }>(
    pool,
    `select count(*)::int as count
       from whatsapp_team_messages m
       join appointments a on a.id = m.appointment_id
       join businesses b on b.id = m.business_id and b.status = 'active' and b.whatsapp_team
      where m.kind = 'closing' and m.status = 'sent' and m.sent_at > now() - make_interval(hours => $1)
        and a.status in ('pending', 'confirmed')`,
    [hours],
  );
  return row?.count ?? 0;
}

/* -------------------------------------------------------------------------------------- La cola -- */

/**
 * Pone en cola el cierre de cada agenda cuya jornada ya terminó: el final de su horario de ese día o el de su última cita,
 * lo que acabe más tarde. Un mensaje de entrada y uno por cita, una sola vez por agenda y día. Devuelve cuántas agendas.
 */
export async function queueTeamClosings(at: Date = new Date()): Promise<number> {
  const due = await many<{ businessId: string; professionalId: string; date: string }>(
    pool,
    `with days as (
       select b.id as business_id, b.timezone, d.day
         from businesses b
         cross join lateral (
           select distinct x as day
             from (values ((($1::timestamptz - make_interval(hours => $2)) at time zone b.timezone)::date),
                          (($1::timestamptz at time zone b.timezone)::date)) v (x)) d
        where b.status = 'active' and b.whatsapp_team),
     agendas as (
       select d.business_id, d.timezone, d.day, p.id as professional_id,
              (select max((i ->> 'end')::time)
                 from schedules s cross join lateral jsonb_array_elements(s.intervals) i
                where s.professional_id = p.id and s.day_of_week = extract(dow from d.day)::int and s.is_active) as schedule_end,
              (select max(a.end_time) from appointments a
                where a.professional_id = p.id and a.date = d.day and a.status <> 'cancelled') as last_end
         from days d join professionals p on p.business_id = d.business_id and p.is_active)
     select business_id as "businessId", professional_id as "professionalId", to_char(day, 'YYYY-MM-DD') as date
       from (select agendas.*, (day + greatest(schedule_end, last_end)) at time zone timezone as closes_at
               from agendas where last_end is not null) closing
      where closes_at <= $1::timestamptz and closes_at > $1::timestamptz - make_interval(hours => $2)
        and exists (select 1 from appointments a
                     where a.professional_id = closing.professional_id and a.date = closing.day and a.status in ('pending', 'confirmed'))
        and not exists (select 1 from whatsapp_team_messages m
                         where m.dedupe_key = 'equipo-cierre:' || closing.professional_id || ':' || to_char(closing.day, 'YYYY-MM-DD'))`,
    [at, CLOSING_WINDOW_HOURS],
  );
  let queued = 0;
  for (const agenda of due) {
    queued += await transaction(async (db) => {
      const header = await one(
        db,
        `insert into whatsapp_team_messages (business_id, professional_id, kind, notice, data, dedupe_key)
         values ($1::uuid, $2::uuid, 'closing', 'header', jsonb_build_object('date', $3::text), 'equipo-cierre:' || $2::uuid || ':' || $3::text)
         on conflict (dedupe_key) do nothing returning id`,
        [agenda.businessId, agenda.professionalId, agenda.date],
      );
      if (!header) return 0;
      // Se envían por `created_at`: el de entrada primero y las citas en su orden.
      await db.query(
        `insert into whatsapp_team_messages (business_id, professional_id, appointment_id, kind, notice, data, dedupe_key, created_at)
         select $1::uuid, $2::uuid, a.id, 'closing', 'appointment', jsonb_build_object('date', $3::text), 'equipo-cierre-cita:' || a.id || ':' || $3::text,
                now() + make_interval(secs => 0.001 * row_number() over (order by a.start_time, a.id))
           from (select id, start_time from appointments
                  where professional_id = $2::uuid and date = $3::text::date and status in ('pending', 'confirmed')
                  order by start_time, id limit $4) a
         on conflict (dedupe_key) do nothing`,
        [agenda.businessId, agenda.professionalId, agenda.date, CLOSING_MAX],
      );
      return 1;
    });
  }
  return queued;
}

/** Las citas de una agenda que siguen sin marcar ese día. */
async function openOn(db: Db, professionalId: string, date: string): Promise<number> {
  const row = await one<{ count: number }>(
    db,
    "select count(*)::int as count from appointments where professional_id = $1 and date = $2::date and status in ('pending', 'confirmed')",
    [professionalId, date],
  );
  return row?.count ?? 0;
}

/** Lo que sale de un mensaje del cierre con la cita como está ahora, o por qué ya no sale. */
export async function prepareClosing(
  message: QueuedMessage,
  destination: Destination,
): Promise<{ text: string; buttons?: ReplyButton[] } | string> {
  const professionalId = message.professionalId!;
  if (message.notice === "header") {
    const business = await one<{ name: string; timezone: string }>(
      pool,
      "select b.name, b.timezone from professionals p join businesses b on b.id = p.business_id where p.id = $1",
      [professionalId],
    );
    const date = message.data.date;
    if (!business || !date) return "sin_ficha";
    const count = await openOn(pool, professionalId, date);
    if (count === 0) return "cerrada";
    const isToday = getZonedNow(business.timezone).date === date;
    return { text: closingHeaderText(business.name, count, Math.max(0, count - CLOSING_MAX), isToday, destination.agendaOf) };
  }
  if (!message.appointmentId) return "sin_cita";
  // Sin comprobar si ya empezó (aquí siempre): sólo que siga en su agenda, ese día y sin marcar.
  const state = await noticeStateFor(message.appointmentId, professionalId, "new_appointment", {}, { check: false });
  if (typeof state === "string") return state;
  const current = await one<{ professionalId: string; asksPayment: boolean }>(
    pool,
    `select professional_id as "professionalId", price > 0 and paid_at is null as "asksPayment" from appointments where id = $1`,
    [message.appointmentId],
  );
  if (current?.professionalId !== professionalId) return "otra_agenda";
  if (state.date !== message.data.date) return "movida";
  if (!OPEN_STATUSES.has(state.status)) return "cerrada";
  const answers: ClosingAnswer[] = current.asksPayment ? ["yes", "unpaid", "no"] : ["yes", "no"];
  return {
    text: closingCardText(state.startTime, joinNames(state.patients.map(shortName)), state.serviceName),
    buttons: answers.map((answer) => ({ id: `cierre:${message.id}:${answer}`, text: CLOSING_BUTTONS[answer] })),
  };
}

/* --------------------------------------------------------------------------------- La respuesta -- */

interface ClosingRow {
  id: string;
  businessId: string;
  professionalId: string;
  appointmentId: string;
  date: string;
  expired: boolean;
}

const ROW_SQL = `select m.id, m.business_id as "businessId", m.professional_id as "professionalId", m.appointment_id as "appointmentId",
                        m.data ->> 'date' as date, m.sent_at < now() - make_interval(days => ${ANSWER_MAX_DAYS}) as expired
                   from whatsapp_team_messages m
                  where m.kind = 'closing' and m.appointment_id is not null and m.status = 'sent'`;

const BUTTON_ID = /^cierre:([0-9a-f-]{36}):(yes|unpaid|no)$/;

/** Lo que se contesta y en el chat de qué agenda queda. */
export interface ClosingReply {
  text: string;
  key: string;
  businessId: string;
  professionalId: string;
  answered: boolean;
}

/**
 * Si lo que llegó contesta el cierre (un botón, o «sí», «no pagó» o «no» citando el mensaje de la cita), cambia la cita y
 * devuelve qué contestar; null si no es del cierre. `destinationOf`: el número de cada agenda, para no aceptar la respuesta
 * de otro. Escrito sin citar vale si sólo hay una cita esperando; con varias, se le pide que cite.
 */
export async function answerClosing(
  incoming: IncomingMessage,
  phone: string,
  deps: ClosingDeps,
  destinationOf: (professionalId: string) => Promise<Destination>,
  redirectTo: string | null,
): Promise<ClosingReply | null> {
  const button = BUTTON_ID.exec(incoming.buttonId ?? "");
  // Un botón inventado, no uno nuestro.
  if (button && !isUuid(button[1])) return null;
  const answer = button ? (button[2] as ClosingAnswer) : closingAnswerOf(incoming.text);
  if (!answer) return null;
  /** Fuera de producción todo va al teléfono de prueba: sus respuestas valen por las de cualquier agenda. */
  const isTheirs = async (row: ClosingRow) => {
    const destination = await destinationOf(row.professionalId);
    return destination.enabled && (phone === destination.phone || (redirectTo !== null && phone === redirectTo));
  };
  let row: ClosingRow | null = null;
  if (button) row = await one<ClosingRow>(pool, `${ROW_SQL} and m.id = $1`, [button[1]]);
  else if (incoming.quotedId) row = await one<ClosingRow>(pool, `${ROW_SQL} and m.data ->> 'waId' = $1`, [incoming.quotedId]);
  else {
    const waiting = await many<ClosingRow>(
      pool,
      `${ROW_SQL} and m.sent_at > now() - make_interval(hours => ${LOOSE_ANSWER_HOURS})
          and exists (select 1 from appointments a where a.id = m.appointment_id and a.status in ('pending', 'confirmed'))
        order by m.sent_at`,
    );
    const theirs: ClosingRow[] = [];
    for (const candidate of waiting) if (await isTheirs(candidate)) theirs.push(candidate);
    if (theirs.length > 1) {
      const [{ businessId, professionalId }] = theirs;
      return {
        text: "Tienes varias citas sin marcar. Desliza el mensaje de la cita para responderlo y escribe *sí*, *no pagó* o *no*.",
        key: `equipo-cierre-cual:${phone}:${incoming.id}`,
        businessId,
        professionalId,
        answered: false,
      };
    }
    row = theirs[0] ?? null;
  }
  if (!row || !(await isTheirs(row))) return null;
  const { businessId, professionalId } = row;
  const result = await saveAnswer(row, answer, (await destinationOf(professionalId)).agendaOf !== null, deps);
  return { ...result, key: `equipo-cierre-respuesta:${row.id}:${incoming.id}`, businessId, professionalId };
}

const CLOSED_AS: Partial<Record<AppointmentStatus, string>> = { completed: "completada", no_show: "«No asistió»", cancelled: "cancelada" };

/**
 * Marca la cita como en el panel, sin escribirle al paciente («Por cerrar» tampoco lo hace): el autor es el usuario de la
 * agenda, con «(por WhatsApp)» en el resumen; desde el teléfono del negocio o sin usuario, sólo el nombre. Una que quedó en
 * «No asistió» se puede corregir a «Asistió»; una completada queda fija (spec 020) y se corrige en el panel.
 */
async function saveAnswer(
  row: ClosingRow,
  answer: ClosingAnswer,
  fromBusinessPhone: boolean,
  deps: ClosingDeps,
): Promise<{ text: string; answered: boolean }> {
  const refused = (text: string) => ({ text, answered: false });
  try {
    return await transaction(async (db) => {
      await lockBusiness(db, row.businessId);
      const before = await findOwned<Appointment>(db, "appointments", appointmentColumns(), row.businessId, row.appointmentId, "Esa cita ya no está en tu agenda.");
      if (before.professionalId !== row.professionalId) return refused("Esa cita ahora es de otra agenda.");
      const state = await noticeStateFor(row.appointmentId, row.professionalId, "new_appointment", {}, { check: false });
      if (typeof state === "string") return refused("Esa cita ya no está en tu agenda.");
      const who = joinNames(state.patients.map(shortName));
      const panel = agendaUrl(state);
      if (row.expired) return refused(`Ese mensaje ya venció. Marca la cita de *${who}* en el panel:\n${panel}`);
      if (before.date !== row.date) return refused(`La cita de *${who}* se movió a otro día: ya no hay que marcarla.`);
      const next: AppointmentStatus = answer === "no" ? "no_show" : "completed";
      const fixesNoShow = before.status === "no_show" && next === "completed";
      if (!OPEN_STATUSES.has(before.status) && !fixesNoShow) {
        if (before.status === next && !(answer === "unpaid" && before.paidAt !== null)) return refused(`La cita de *${who}* ya estaba marcada así.`);
        return refused(`La cita de *${who}* ya está ${CLOSED_AS[before.status]}. Si hay un error, corrígela en el panel:\n${panel}`);
      }
      const author = await telegramAuthor(db, row.professionalId);
      if (!author) return refused("Esa cita ya no está en tu agenda.");
      if (!author.businessActive) return refused("Este negocio está suspendido. Contacta a soporte.");
      const actor = fromBusinessPhone ? null : author.actor;
      if (!fromBusinessPhone && author.hasUser) {
        if (!actor) return refused("Tu usuario ya no tiene acceso a este negocio.");
        if (!hasPermission(actor.role, "appointments.manage")) return refused("Tu rol no tiene permisos para marcar citas.");
        assertAppointmentInScope(await agendaScope(db, actor, row.businessId), before);
      }
      const saved = await deps.changeAppointmentStatus(db, actor, before, next, false, undefined, {
        summaryNote: answer === "unpaid" ? "(por WhatsApp, falta el pago)" : "(por WhatsApp)",
        actorName: fromBusinessPhone ? "WhatsApp del negocio" : `${author.displayName} (por WhatsApp)`,
        unpaid: answer === "unpaid",
      });
      await db.query("update whatsapp_team_messages set data = data || jsonb_build_object('answer', $2::text) where id = $1", [row.id, answer]);
      const left = await openOn(db, row.professionalId, row.date);
      return { text: closingResultText(who, next, saved.price > 0, saved.paidAt !== null, left === 0), answered: true };
    });
  } catch (error) {
    if (error instanceof AppError) return refused(`No se pudo marcar: ${error.message}`);
    console.error(`[whatsapp-equipo] No se pudo guardar una respuesta del cierre (${(error as { code?: string })?.code ?? "error"}).`);
    return refused("No se pudo guardar. Tócalo otra vez o marca la cita en el panel.");
  }
}
