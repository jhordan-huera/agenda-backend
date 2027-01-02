import { z } from "zod";
import { authorizeSuperAdmin, parseInput, type RequestContext } from "../core/context.ts";
import { many, one, pool, type Db } from "../core/db/pool.ts";
import { DEFAULT_TIMEZONE } from "../shared/lib/constants/app.ts";
import { addDaysISO, addMonthsISO, getZonedNow } from "../shared/lib/time.ts";
import type { BusinessPatients, PatientsAnalytics, PatientsDay, PatientsFigures, PatientsMonth, PatientsPeriod } from "../shared/types/index.ts";
import { windowParams, WINDOWS } from "./analytics-windows.ts";

/**
 * «Pacientes e ingresos» de la analítica del super admin (spec 084): cuántos pacientes tiene cada negocio, cuántos han vuelto y cuánto
 * gana por cita, desde el inicio, en 30 o 90 días y en cada mes. Lo prepara el cron una vez al día y va en la foto de 30 días de hoy, en
 * `patients`; las de días anteriores lo sueltan, para no guardar lo mismo treinta veces.
 *
 * Privacidad: sólo cuentas por negocio. Ninguna consulta lee el nombre, el contacto ni las notas de un paciente.
 */

/** Lo que se guarda de cada negocio: todos sus periodos. El nombre se lee al pedirlo. */
/** Sube cuando cambia lo que se guarda: la próxima pasada del cron lo vuelve a preparar. 2 desde la spec 085 (`days`). */
const PATIENTS_VERSION = 2;
type StoredBusiness = Omit<BusinessPatients, "name" | "figures"> & { periods: Record<PatientsPeriod, PatientsFigures> };
interface StoredPatients {
  version: number;
  computedAt: string;
  businesses: StoredBusiness[];
}

/**
 * Sobre WINDOWS: `p` son los periodos de cada negocio activo, [desde, hasta) en su zona y sin contar hoy, con los meses desde $4. Los
 * registros cuentan hasta hoy (`until`), para que su suma sea el total que se ve. `v`, cada visita (una cita atendida de un paciente, también la de los que van juntos) con su número de orden en ese negocio.
 */
const PERIODS = `${WINDOWS},
  active as (select w.id, w.timezone, w.today, b.currency from win w join businesses b on b.id = w.id where b.status = 'active'),
  p as (
    select w.id, x.key, x.from_day, x.to_day, x.until
      from active w
     cross join lateral (
       values ('all', '-infinity'::date, w.today, 'infinity'::date), ('30', w.today - 30, w.today, 'infinity'::date),
              ('90', w.today - 90, w.today, 'infinity'::date)
       union all
       select to_char(m, 'YYYY-MM'), m::date, least((m + interval '1 month')::date, w.today), (m + interval '1 month')::date
         from generate_series($4::date::timestamp, date_trunc('month', w.today::timestamp), interval '1 month') m
     ) x(key, from_day, to_day, until)
  )`;
const VISITS = `people as (
    select a.business_id, a.client_id, a.id, a.date, a.start_time, a.status from appointments a join active w on w.id = a.business_id
    union all
    select a.business_id, ac.client_id, a.id, a.date, a.start_time, a.status
      from appointment_clients ac join appointments a on a.id = ac.appointment_id join active w on w.id = a.business_id
  ),
  v as (
    select business_id, client_id, date, row_number() over (partition by business_id, client_id order by date, start_time, id) as n
      from people where status = 'completed'
  )`;

interface Keyed {
  businessId: string;
  period: PatientsPeriod;
}

const cents = (value: number) => Math.round(value * 100) / 100;

/** Las cifras de todos los negocios activos, con los datos de la base. */
export async function buildPatients(now: Date = new Date(), db: Db = pool): Promise<StoredPatients> {
  const today = getZonedNow(DEFAULT_TIMEZONE, now).date;
  // Desde el primer mes con una cita. Los pacientes de antes (importados con su fecha) entran en el total del primer mes.
  const first =
    (
      await one<{ month: string | null }>(
        db,
        `select to_char(min(a.date), 'YYYY-MM') || '-01' as month from appointments a join businesses b on b.id = a.business_id
          where b.status = 'active' and a.date <= $1::date`,
        [today],
      )
    )?.month ?? `${today.slice(0, 7)}-01`;
  const params = [...windowParams({ days: 30 }, now), first];
  const [businesses, registered, counts, people, services, demand, days] = await Promise.all([
    many<{ id: string; currency: string; registered: number; upcoming: number }>(
      db,
      `with ${PERIODS}, ${VISITS}
       select w.id, w.currency, (select count(*)::int from clients c where c.business_id = w.id and c.created_at <= $1::timestamptz) as registered,
              (select count(distinct x.client_id)::int from people x
                where x.business_id = w.id and x.date >= w.today and x.status in ('pending', 'confirmed')) as upcoming
         from active w`,
      params,
    ),
    many<Keyed & { registered: number }>(
      db,
      `with ${PERIODS},
       c as (select c.business_id, (c.created_at at time zone w.timezone)::date as day from clients c join active w on w.id = c.business_id
              where c.created_at <= $1::timestamptz)
       select p.id as "businessId", p.key as period, count(*)::int as registered
         from p join c on c.business_id = p.id and c.day >= p.from_day and c.day < p.until
        group by p.id, p.key`,
      params,
    ),
    many<Keyed & Pick<PatientsFigures, "booked" | "online" | "completed" | "noShow" | "cancelled" | "revenue">>(
      db,
      `with ${PERIODS}
       select p.id as "businessId", p.key as period,
              count(*) filter (where a.status <> 'cancelled')::int as booked,
              count(*) filter (where a.status <> 'cancelled' and a.source = 'booking_page')::int as online,
              count(*) filter (where a.status = 'completed')::int as completed,
              count(*) filter (where a.status = 'no_show')::int as "noShow",
              count(*) filter (where a.status = 'cancelled')::int as cancelled,
              coalesce(sum(a.price) filter (where a.status = 'completed'), 0)::float8 as revenue
         from p join appointments a on a.business_id = p.id and a.date >= p.from_day and a.date < p.to_day
        group by p.id, p.key`,
      params,
    ),
    many<Keyed & { attended: number; returned: number; firstTime: number; one: number; few: number; several: number; many: number }>(
      db,
      `with ${PERIODS}, ${VISITS},
       k as (
         select p.id, p.key, v.client_id, count(*) as visits, min(v.n) as first_n, max(v.n) as last_n
           from p join v on v.business_id = p.id and v.date >= p.from_day and v.date < p.to_day
          group by p.id, p.key, v.client_id
       )
       select id as "businessId", key as period, count(*)::int as attended,
              count(*) filter (where last_n > 1)::int as returned,
              count(*) filter (where first_n = 1)::int as "firstTime",
              count(*) filter (where visits = 1)::int as one,
              count(*) filter (where visits between 2 and 3)::int as few,
              count(*) filter (where visits between 4 and 9)::int as several,
              count(*) filter (where visits >= 10)::int as many
         from k group by id, key`,
      params,
    ),
    many<Keyed & { name: string; completed: number; revenue: number }>(
      db,
      `with ${PERIODS}
       select p.id as "businessId", p.key as period, coalesce(s.name, 'Servicio eliminado') as name, count(*)::int as completed,
              coalesce(sum(a.price), 0)::float8 as revenue
         from p join appointments a on a.business_id = p.id and a.date >= p.from_day and a.date < p.to_day and a.status = 'completed'
         left join services s on s.id = a.service_id
        group by p.id, p.key, s.id, s.name
        order by revenue desc, completed desc, name`,
      params,
    ),
    many<Keyed & PatientsFigures["demand"][number]>(
      db,
      `with ${PERIODS}
       select p.id as "businessId", p.key as period, extract(dow from a.date)::int as day, extract(hour from a.start_time)::int as hour,
              count(*)::int as appointments
         from p join appointments a on a.business_id = p.id and a.date >= p.from_day and a.date < p.to_day and a.status <> 'cancelled'
        group by 1, 2, 3, 4
        order by 3, 4`,
      params,
    ),
    // Con las mismas reglas que las cifras: las citas, hasta ayer; los registros, hasta hoy.
    many<{ businessId: string; day: string; registered: number; completed: number; revenue: number; online: number }>(
      db,
      `with ${PERIODS},
       x as (
         select c.business_id, (c.created_at at time zone w.timezone)::date as day, 1 as registered, 0 as completed, 0::numeric as revenue, 0 as online
           from clients c join active w on w.id = c.business_id where c.created_at <= $1::timestamptz
         union all
         select a.business_id, a.date, 0, (a.status = 'completed')::int, case when a.status = 'completed' then a.price else 0 end,
                (a.status <> 'cancelled' and a.source = 'booking_page')::int
           from appointments a join active w on w.id = a.business_id where a.date < w.today
       )
       select business_id as "businessId", day, sum(registered)::int as registered, sum(completed)::int as completed,
              sum(revenue)::float8 as revenue, sum(online)::int as online
         from x join p on p.id = x.business_id and p.key = 'all'
        group by business_id, day having sum(registered + completed + online) > 0
        order by day`,
      params,
    ),
  ]);

  const key = (row: Keyed) => `${row.businessId}:${row.period}`;
  const byKey = <T extends Keyed>(rows: T[]) => new Map(rows.map((row) => [key(row), row]));
  const grouped = <T extends Keyed>(rows: T[]) => {
    const groups = new Map<string, T[]>();
    for (const row of rows) groups.set(key(row), [...(groups.get(key(row)) ?? []), row]);
    return groups;
  };
  const registeredOf = byKey(registered);
  const countsOf = byKey(counts);
  const peopleOf = byKey(people);
  const servicesOf = grouped(services);
  const demandOf = grouped(demand);
  const daysOf = new Map<string, PatientsDay[]>();
  for (const row of days) {
    const own = daysOf.get(row.businessId) ?? [];
    own.push([row.day, row.registered, row.completed, cents(row.revenue), row.online]);
    daysOf.set(row.businessId, own);
  }

  const months: string[] = [];
  for (let month = first; month <= today; month = addMonthsISO(month, 1)) months.push(month.slice(0, 7));

  return {
    version: PATIENTS_VERSION,
    computedAt: now.toISOString(),
    businesses: businesses.map((business): StoredBusiness => {
      const figures = (period: PatientsPeriod): PatientsFigures => {
        const at = `${business.id}:${period}`;
        const c = countsOf.get(at);
        const who = peopleOf.get(at);
        return {
          registered: registeredOf.get(at)?.registered ?? 0,
          attended: who?.attended ?? 0,
          returned: who?.returned ?? 0,
          visits: [who?.one ?? 0, who?.few ?? 0, who?.several ?? 0, who?.many ?? 0],
          booked: c?.booked ?? 0,
          online: c?.online ?? 0,
          completed: c?.completed ?? 0,
          noShow: c?.noShow ?? 0,
          cancelled: c?.cancelled ?? 0,
          revenue: cents(c?.revenue ?? 0),
          services: (servicesOf.get(at) ?? []).map((row) => ({ name: row.name, completed: row.completed, revenue: cents(row.revenue) })),
          demand: (demandOf.get(at) ?? []).map(({ day, hour, appointments }) => ({ day, hour, appointments })),
        };
      };
      const periods = Object.fromEntries(["all", "30", "90", ...months].map((period) => [period, figures(period)]));
      // Los registrados hasta cada mes, hacia atrás desde el total: los de antes del primer mes quedan dentro.
      let total = business.registered;
      const series = [...months].reverse().map((month): PatientsMonth => {
        const own = periods[month];
        const totalRegistered = total;
        total -= own.registered;
        const firstTime = peopleOf.get(`${business.id}:${month}`)?.firstTime ?? 0;
        return {
          month,
          registered: own.registered,
          totalRegistered,
          firstTime,
          returning: own.attended - firstTime,
          completed: own.completed,
          revenue: own.revenue,
        };
      });
      return { ...business, months: series.reverse(), days: daysOf.get(business.id) ?? [], periods };
    }),
  };
}

/** Lo que hizo una pasada del cron con «Pacientes e ingresos»: las preparó, ya estaban, todavía no hay foto de hoy o falló. */
export type PatientsRefresh = "prepared" | "ready" | "waiting" | "failed";

/** Las prepara si la foto de 30 días de hoy no las tiene, y las quita de las de antes. `force` las prepara de nuevo. */
export async function refreshPatients({ now = new Date(), force = false }: { now?: Date; force?: boolean } = {}, db: Db = pool): Promise<PatientsRefresh> {
  const day = getZonedNow(DEFAULT_TIMEZONE, now).date;
  const today = await one<{ ready: boolean }>(
    db,
    "select coalesce((data->'patients'->>'version')::int, 0) >= $2 as ready from analytics_snapshots where period_days = 30 and day = $1",
    [day, PATIENTS_VERSION],
  );
  if (!today) return "waiting";
  if (today.ready && !force) return "ready";
  const patients = await buildPatients(now, db);
  await db.query("update analytics_snapshots set data = jsonb_set(data, '{patients}', $2::jsonb) where period_days = 30 and day = $1", [
    day,
    JSON.stringify(patients),
  ]);
  await db.query("update analytics_snapshots set data = data - 'patients' where day < $1 and data ? 'patients'", [day]);
  return "prepared";
}

const periodSchema = z
  .string({ error: "El periodo es all, 30, 90 o AAAA-MM." })
  .regex(/^(all|30|90|\d{4}-(0[1-9]|1[0-2]))$/, { error: "El periodo es all, 30, 90 o AAAA-MM." });

/** Los días de un periodo en la hora de Ecuador: [from, to), y `until`, hasta dónde cuentan los registros (los de hoy también). */
function rangeOf(period: PatientsPeriod, today: string, businesses: { days: PatientsDay[] }[]): { from: string; to: string; until: string } {
  const until = addDaysISO(today, 2);
  if (period === "30" || period === "90") return { from: addDaysISO(today, -Number(period)), to: today, until };
  if (period !== "all") {
    const end = addMonthsISO(`${period}-01`, 1);
    return { from: `${period}-01`, to: end < today ? end : today, until: end };
  }
  const first = businesses.flatMap((business) => business.days.slice(0, 1).map(([day]) => day)).sort()[0];
  return { from: first ?? today, to: today, until };
}

/** La última preparación, con las cifras de un solo periodo. Un negocio suspendido después sale al momento. */
export async function readPatients(period: PatientsPeriod, db: Db = pool): Promise<PatientsAnalytics | null> {
  const row = await one<{ computedAt: string; businesses: BusinessPatients[] | null }>(
    db,
    `select s.patients->>'computedAt' as "computedAt",
            (select jsonb_agg((b.value - 'periods') || jsonb_build_object('name', x.name, 'figures', b.value->'periods'->$1::text) order by x.name, x.id)
               from jsonb_array_elements(s.patients->'businesses') b
               join businesses x on x.id::text = b.value->>'id' and x.status = 'active') as businesses
       from (select data->'patients' as patients from analytics_snapshots
              where period_days = 30 and data ? 'patients' order by day desc limit 1) s`,
    [period],
  );
  if (!row) return null;
  // Una preparación de antes de la spec 085 no trae los días.
  const businesses = (row.businesses ?? []).map((business) => ({ ...business, days: business.days ?? [] }));
  const today = getZonedNow(DEFAULT_TIMEZONE, new Date(row.computedAt)).date;
  const { from, to, until } = rangeOf(period, today, businesses);
  return {
    computedAt: row.computedAt,
    period,
    from,
    to,
    businesses: businesses.map((business) => ({ ...business, days: business.days.filter(([day]) => day >= from && day < until) })),
  };
}

export const analyticsPatientsService = {
  /** GET /api/admin/analytics/patients?period=all|30|90|AAAA-MM: `{ patients: null }` si todavía no se prepararon. */
  async get(ctx: RequestContext, query: { period?: unknown }): Promise<{ patients: PatientsAnalytics | null }> {
    authorizeSuperAdmin(ctx);
    return { patients: await readPatients(parseInput(periodSchema, query.period ?? "all") as PatientsPeriod) };
  },
};
