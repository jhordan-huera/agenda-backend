// Las gráficas por día de Actividad y de WhatsApp (spec 081, parte 3): lo que cuenta y lo que no, el día en la hora de Ecuador, los días
// vacíos en cero, y quién puede verlas.
import { checks, login, sql } from "./helpers/harness.ts";
import type { ActivityDay, PlatformStats, WhatsAppTeamMonth } from "../src/shared/types/index.ts";

const { ok, done } = checks();
const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
const admin = await login("admin@demo.com");
const owner = await login("ricardo@demo.com");
const ZONE = "America/Guayaquil";
const day = (ago: number) => sql(`select to_char((now() at time zone '${ZONE}')::date - ${ago}, 'YYYY-MM-DD')`);

console.log("Actividad");
{
  const days = async () => (await admin("GET", "/admin/activity/days")).body as ActivityDay[];
  const before = await days();
  ok(before.length === 14 && before[0].date === day(13) && before.at(-1)?.date === day(0), "los últimos 14 días, hoy al final, también los vacíos", before.map((item) => item.date));
  const log = (action: string, entity: string, ago: number, time: string) =>
    sql(`insert into audit_logs (actor_name, action, entity_type, summary, created_at)
         values ('Prueba días', '${action}', '${entity}', 'x', ((now() at time zone '${ZONE}')::date - ${ago} + time '${time}') at time zone '${ZONE}')`);
  log("appointment.created", "appointment", 3, "00:05");
  log("client.updated", "client", 3, "23:55");
  log("session.login", "session", 3, "10:00");
  log("session.login_failed", "session", 3, "10:00");
  log("clinical.viewed", "clinical_record", 3, "10:00");
  log("client.updated", "client", 14, "23:55");
  const after = await days();
  const change = (ago: number) => {
    const at = 13 - ago;
    return [after[at].actions - before[at].actions, after[at].failedLogins - before[at].failedLogins];
  };
  ok(same(change(3), [2, 1]), "cuenta las acciones y, aparte, los intentos fallidos; no los inicios de sesión ni la historia clínica", change(3));
  ok(same(change(2), [0, 0]) && same(change(4), [0, 0]) && same(change(13), [0, 0]), "cada cosa en su día de Ecuador, también cerca de medianoche");
  ok((await owner("GET", "/admin/activity/days")).status === 403, "un propietario, 403");
}

console.log("WhatsApp");
{
  sql("delete from whatsapp_team_messages");
  const [one, two] = sql("select id || '|' || business_id from professionals order by id limit 2").split("\n").map((line) => line.split("|"));
  const message = ([professional, business]: string[], kind: string, status: string, at: string) =>
    sql(`insert into whatsapp_team_messages (business_id, professional_id, kind, status, created_at, sent_at)
         values ('${business}', '${professional}', '${kind}', '${status}', ${at}, ${status === "sent" ? at : "null"})`);
  const first = `date_trunc('month', now() at time zone '${ZONE}') at time zone '${ZONE}'`;
  message(one, "notice", "sent", first);
  message(one, "agenda", "sent", first);
  message(one, "received", "received", first);
  message(two, "notice", "sent", first);
  message(two, "notice", "failed", first);
  message(two, "notice", "skipped", first);
  message(two, "notice", "pending", first);
  message(two, "received", "received", `${first} - interval '1 minute'`);
  message(two, "notice", "sent", `${first} - interval '1 minute'`);
  const month = (await admin("GET", "/admin/whatsapp-team/days")).body as WhatsAppTeamMonth;
  ok(month.days.length === Number(day(0).slice(8)) && month.days[0].date === `${day(0).slice(0, 8)}01`, "del día 1 a hoy", month.days.length);
  ok(same([month.days[0].sent, month.days[0].failed, month.days[0].received], [3, 1, 1]), "los que salieron, los que fallaron y los que respondieron; no lo que está en cola ni lo que ya no iba", month.days[0]);
  ok(month.reached === 2 && month.replied === 1, "cuántos profesionales recibieron algo y cuántos de ellos respondieron este mes", [month.reached, month.replied]);
  ok((await owner("GET", "/admin/whatsapp-team/days")).status === 403, "un propietario, 403");
  sql("delete from whatsapp_team_messages");
  const empty = (await admin("GET", "/admin/whatsapp-team/days")).body as WhatsAppTeamMonth;
  ok(empty.reached === 0 && empty.replied === 0 && empty.days.every((item) => item.sent === 0), "sin mensajes, en cero");
}

console.log("El estado de la plataforma");
const stats = (await admin("GET", "/admin/stats")).body as PlatformStats;
ok(stats.health.prospectsKey === false, "dice si falta la clave del aviso de los prospectos, sin decir cuál es", stats.health.prospectsKey);

sql("begin; set local agenda.audit_cleanup = 'on'; delete from audit_logs where actor_name = 'Prueba días'; commit;");
done("de las gráficas por día");
