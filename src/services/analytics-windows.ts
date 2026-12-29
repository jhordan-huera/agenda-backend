import { DEFAULT_TIMEZONE } from "../shared/lib/constants/app.ts";
import type { AnalyticsPeriod } from "../shared/types/index.ts";

/**
 * Los periodos de cada negocio, en su zona: $1 es «ahora» (timestamptz), $2 los días (null en un mes) y $3 el
 * día 1 del mes (null en 30 o 90 días). `cur_from` y `cur_to` son el periodo [desde, hasta) y `prev_from` y
 * `prev_to`, el anterior:
 * - N días: [hoy − N, hoy), frente a los N días de antes;
 * - un mes cerrado: del día 1 al último, frente al mes anterior completo;
 * - el mes en curso: del día 1 hasta hoy (sin contarlo), frente a los mismos días del mes anterior, o al mes
 *   anterior completo si es más corto (spec 057).
 * `month_*` es el mes en curso (el tope del plan). Una zona que no existe (guardada antes de validarlas) cuenta
 * como la de Ecuador: un negocio así no deja sin foto a todos los demás.
 */
export const WINDOWS = `zones as materialized (select name from pg_timezone_names),
  win as (
    select x.id, x.timezone, x.today, p.cur_from, p.cur_to, p.prev_from, p.prev_to,
           date_trunc('month', x.today)::date as month_from,
           (date_trunc('month', x.today) + interval '1 month')::date as month_to,
           p.cur_from::timestamp at time zone x.timezone as cur_from_at,
           p.cur_to::timestamp at time zone x.timezone as cur_to_at
      from (select b.id, z.timezone, ($1::timestamptz at time zone z.timezone)::date as today
              from businesses b
             cross join lateral (select coalesce((select zones.name from zones where zones.name = b.timezone), '${DEFAULT_TIMEZONE}') as timezone) z) x
     cross join lateral (
       select m.cur_from, m.cur_to, m.prev_from,
              case when $3::date is null or m.cur_to >= m.month_end then m.cur_from
                   else least(m.cur_from, m.prev_from + (m.cur_to - m.cur_from)) end as prev_to
         from (select case when $3::date is null then x.today - $2::int else $3::date end as cur_from,
                      case when $3::date is null then x.today
                           else least(($3::date + interval '1 month')::date, x.today) end as cur_to,
                      case when $3::date is null then x.today - 2 * $2::int
                           else ($3::date - interval '1 month')::date end as prev_from,
                      ($3::date + interval '1 month')::date as month_end) m
     ) p
  )`;

/** Los parámetros de WINDOWS: «ahora», los días y el día 1 del mes. */
export const windowParams = (period: AnalyticsPeriod, now: Date): unknown[] =>
  "month" in period ? [now.toISOString(), null, `${period.month}-01`] : [now.toISOString(), period.days, null];
