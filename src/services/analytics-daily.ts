import { many, one, type Db } from "../core/db/pool.ts";
import type { AnalyticsDays, AnalyticsMonth, AnalyticsSnapshot, BusinessAnalytics } from "../shared/types/index.ts";
import { windowParams, WINDOWS } from "./analytics-windows.ts";

/**
 * Las citas día a día de la analítica (spec 081), para sus gráficas. Van dentro de cada negocio de la foto: así, al quitar uno
 * suspendido, los días y los totales siguen sumando lo mismo.
 */

type Daily = NonNullable<BusinessAnalytics["daily"]>;

interface DayRow {
  businessId: string;
  isCurrent: boolean;
  day: number;
  appointments: number;
  online: number;
  completed: number;
  noShow: number;
  revenue: number;
}

const emptyDays = (length: number): AnalyticsDays => {
  const zeros = () => Array.from({ length }, () => 0);
  return { appointments: zeros(), online: zeros(), completed: zeros(), noShow: zeros(), revenue: zeros() };
};

/**
 * Cada negocio con sus días, del periodo y del anterior (los de WINDOWS), contados como sus totales: las citas y las online, sin las
 * canceladas; los ingresos, de las atendidas. Un día sin citas va en cero.
 */
export async function dailyFigures(db: Db, params: unknown[]): Promise<(businessId: string) => Daily> {
  const [lengths, rows] = await Promise.all([
    many<{ id: string; current: number; previous: number }>(
      db,
      `with ${WINDOWS} select id, greatest(0, cur_to - cur_from) as current, greatest(0, prev_to - prev_from) as previous from win`,
      params,
    ),
    many<DayRow>(
      db,
      `with ${WINDOWS},
       a as (
         select a.business_id, a.status, a.source, a.price, a.date >= w.cur_from as cur,
                case when a.date >= w.cur_from then a.date - w.cur_from else a.date - w.prev_from end as day
           from appointments a join win w on w.id = a.business_id
          where a.status <> 'cancelled'
            and ((a.date >= w.cur_from and a.date < w.cur_to) or (a.date >= w.prev_from and a.date < w.prev_to))
       )
       select business_id as "businessId", cur as "isCurrent", day, count(*)::int as appointments,
              count(*) filter (where source = 'booking_page')::int as online,
              count(*) filter (where status = 'completed')::int as completed,
              count(*) filter (where status = 'no_show')::int as "noShow",
              coalesce(sum(price) filter (where status = 'completed'), 0)::float8 as revenue
         from a
        group by business_id, cur, day`,
      params,
    ),
  ]);
  const found = new Map(lengths.map((row): [string, Daily] => [row.id, { current: emptyDays(row.current), previous: emptyDays(row.previous) }]));
  for (const row of rows) {
    const days = found.get(row.businessId)?.[row.isCurrent ? "current" : "previous"];
    if (!days) continue;
    days.appointments[row.day] = row.appointments;
    days.online[row.day] = row.online;
    days.completed[row.day] = row.completed;
    days.noShow[row.day] = row.noShow;
    days.revenue[row.day] = Math.round(row.revenue * 100) / 100;
  }
  return (businessId) => found.get(businessId) ?? { current: emptyDays(0), previous: emptyDays(0) };
}

/**
 * A los meses preparados antes de la spec 081 les agrega sus días y nada más: volver a prepararlos cambiaría cifras que ya se vieron. Uno
 * a la vez y hasta `max` por pasada; con todos completos, una sola consulta. Devuelve cuántos completó.
 */
export async function fillMonthDays(db: Db, now: Date, max: number): Promise<number> {
  const months = await many<{ month: AnalyticsMonth }>(
    db,
    `select to_char(month, 'YYYY-MM') as month from analytics_month_snapshots
      where jsonb_path_exists(data, '$.businesses[*] ? (!exists(@.daily))') order by month desc limit $1`,
    [max],
  );
  for (const { month } of months) {
    const row = await one<{ data: AnalyticsSnapshot }>(db, "select data from analytics_month_snapshots where month = $1", [`${month}-01`]);
    if (!row) continue;
    const daysOf = await dailyFigures(db, windowParams({ month }, now));
    const businesses = row.data.businesses.map((business) => ({ ...business, daily: business.daily ?? daysOf(business.id) }));
    await db.query("update analytics_month_snapshots set data = jsonb_set(data, '{businesses}', $2::jsonb) where month = $1", [
      `${month}-01`,
      JSON.stringify(businesses),
    ]);
  }
  return months.length;
}
