// «Quiénes entran cada día» en /admin → Usuarios (spec 081, parte 2): cuántas cuentas de los negocios usaron el panel, una vez cada una y sin
// el super admin; que el número del día no baje al cerrar sesión; el día en la hora de Ecuador, y que no se guarde quiénes fueron.
import { checks, count, login, sql } from "./helpers/harness.ts";
import type { AccountDay, AdminUserSummary } from "../src/shared/types/index.ts";

const { ok, done } = checks();
const { pool } = await import("../src/core/db/pool.ts");
const { saveAccountDay } = await import("../src/services/account-days.ts");

const admin = await login("admin@demo.com");
const owner = await login("ricardo@demo.com");
const idOf = (email: string) => sql(`select id from users where email = '${email}'`);
const [RICARDO, JHORDAN, ADMIN] = ["ricardo@demo.com", "jhordan@demo.com", "admin@demo.com"].map(idOf);

// Un día fijo del futuro, para no contar lo que hicieron otras pruebas: 10 de marzo de 2031 en Ecuador, de 05:00 a 05:00 UTC.
const NOON = new Date("2031-03-10T17:00:00Z");
const session = (user: string, seen: string) =>
  sql(`insert into sessions (user_id, token_hash, expires_at, last_seen_at) values ('${user}', 'dias-' || gen_random_uuid(), '2031-04-01', '${seen}')`);
const signIn = (user: string, at: string) =>
  sql(`insert into audit_logs (actor_id, actor_name, action, entity_type, summary, created_at) values ('${user}', 'Prueba', 'session.login', 'session', 'Entró', '${at}')`);
const saved = (day: string) => Number(sql(`select coalesce((select accounts from daily_active_accounts where day = '${day}'), -1)`));

console.log("El conteo del día");
{
  session(RICARDO, "2031-03-10T14:00:00Z");
  session(RICARDO, "2031-03-10T15:00:00Z");
  signIn(RICARDO, "2031-03-10T14:00:00Z");
  session(ADMIN, "2031-03-10T15:00:00Z");
  session(JHORDAN, "2031-03-10T04:30:00Z");
  ok((await saveAccountDay(NOON)) === 1 && saved("2031-03-10") === 1, "cada cuenta una vez, sin el super admin ni quien entró ayer a las 23:30", saved("2031-03-10"));
  signIn(JHORDAN, "2031-03-10T16:00:00Z");
  ok((await saveAccountDay(NOON)) === 2, "quien inició sesión cuenta, aunque su sesión ya no esté");
  sql("delete from sessions where token_hash like 'dias-%'");
  signIn(JHORDAN, "2031-03-11T15:00:00Z");
  await saveAccountDay(new Date("2031-03-11T17:00:00Z"));
  ok(saved("2031-03-11") === 1 && saved("2031-03-10") === 2, "otro día es otra fila, y el de antes no cambia", [saved("2031-03-10"), saved("2031-03-11")]);
  session(RICARDO, "2031-03-10T15:00:00Z");
  sql("update daily_active_accounts set accounts = 9 where day = '2031-03-10'");
  ok((await saveAccountDay(NOON)) === 9, "el número del día nunca baja");
  sql("insert into daily_active_accounts values ('2029-01-01', 3)");
  await saveAccountDay(NOON);
  ok(saved("2029-01-01") === -1, "los días de hace más de 400 se borran");
  ok(sql("select string_agg(column_name, ',' order by ordinal_position) from information_schema.columns where table_name = 'daily_active_accounts'") === "day,accounts", "sólo se guarda el día y la cantidad");
}

console.log("Por la API");
{
  sql("delete from daily_active_accounts");
  sql("insert into daily_active_accounts select (now() at time zone 'America/Guayaquil')::date - n, n from generate_series(0, 40) n");
  const r = await admin("GET", "/admin/users/days");
  const days = r.body as AccountDay[];
  ok(r.status === 200 && days.length === 30 && days[0].accounts === 29 && days.at(-1)?.accounts === 0 && /^\d{4}-\d\d-\d\d$/.test(days[0].date), "los últimos 30 días, del más antiguo al más nuevo", days.slice(0, 2));
  ok((await owner("GET", "/admin/users/days")).status === 403, "un propietario, 403");
  const users = (await admin("GET", "/admin/users")).body as AdminUserSummary[];
  ok(Boolean(users.find((row) => row.user.id === RICARDO)?.lastSignInAt), "la lista de cuentas trae la última vez que entró cada una");
  ok(users.some((row) => row.lastSignInAt === null), "y null en las que nunca entraron");
}

sql("delete from daily_active_accounts");
sql("delete from sessions where token_hash like 'dias-%'");
sql("begin; set local agenda.audit_cleanup = 'on'; delete from audit_logs where actor_name = 'Prueba' and created_at > '2031-01-01'; commit;");
ok(count("select count(*) from audit_logs where created_at > '2031-01-01'") === 0, "la prueba queda limpia");
await pool.end();
done("de las cuentas de cada día");
