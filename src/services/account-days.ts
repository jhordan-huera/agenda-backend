import { many, one, pool } from "../core/db/pool.ts";
import { authorizeSuperAdmin, type RequestContext } from "../core/context.ts";
import { DEFAULT_TIMEZONE } from "../shared/lib/constants/app.ts";
import type { AccountDay } from "../shared/types/index.ts";

/**
 * Cuántas cuentas de los negocios usan el panel cada día (spec 081, parte 2). Sólo la cantidad: qué cuentas fueron no se guarda.
 */

/** Los días que muestra /admin → Usuarios y los que se guardan. */
const SHOWN_DAYS = 30;
const KEEP_DAYS = 400;

/**
 * Anota las de hoy, en la hora de Ecuador: las que iniciaron sesión o usaron una abierta. El último uso de una sesión sólo avanza, así que
 * durante el día no baja; si alguna se cierra o caduca, queda el número más alto. Corre en cada pasada del cron. `now`: el momento.
 */
export async function saveAccountDay(now: Date = new Date()): Promise<number> {
  const row = await one<{ accounts: number }>(
    pool,
    `with t as (select ($1::timestamptz at time zone $2)::date as day),
     used as (
       select s.user_id from sessions s, t where s.last_seen_at >= t.day::timestamp at time zone $2 and s.last_seen_at <= $1
       union
       select a.actor_id from audit_logs a, t
        where a.entity_type = 'session' and a.action = 'session.login' and a.created_at >= t.day::timestamp at time zone $2 and a.created_at <= $1
     )
     insert into daily_active_accounts as d (day, accounts)
     select t.day, (select count(*) from used join users u on u.id = used.user_id where u.platform_role is null) from t
     on conflict (day) do update set accounts = greatest(d.accounts, excluded.accounts)
     returning d.accounts`,
    [now.toISOString(), DEFAULT_TIMEZONE],
  );
  await pool.query("delete from daily_active_accounts where day < ($1::timestamptz at time zone $2)::date - $3::int", [now.toISOString(), DEFAULT_TIMEZONE, KEEP_DAYS]);
  return row!.accounts;
}

/** GET /api/admin/users/days: los últimos días contados, del más antiguo al más nuevo. */
export async function listAccountDays(ctx: RequestContext): Promise<AccountDay[]> {
  authorizeSuperAdmin(ctx);
  return many<AccountDay>(
    pool,
    `select day as date, accounts from daily_active_accounts
      where day > (now() at time zone $1)::date - $2::int
      order by day`,
    [DEFAULT_TIMEZONE, SHOWN_DAYS],
  );
}
