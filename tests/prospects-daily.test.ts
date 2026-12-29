// La lista del día de los prospectos (spec 079), en la API: su configuración, los que pidieron BAJA y el aviso de la mañana que pide
// el cron: cuándo sale, una sola vez, sin nombres, por ntfy si no hay celular, y qué pasa si Google no contesta. Datos inventados.
import { checks, fakeNtfy, fakePushService, login, runCron, sleep, sql, startApi } from "./helpers/harness.ts";
import { FakeBook, fakeGoogle, SCRIPT_PATH } from "./helpers/fake-google-sheet.ts";
import { randomBytes } from "node:crypto";
import { DEFAULT_TIMEZONE } from "../src/shared/lib/constants/app.ts";
import { addDaysISO, getDayOfWeek, getZonedNow } from "../src/shared/lib/time.ts";
import type { ProspectOp, ProspectOptions } from "../src/shared/types/index.ts";

const { ok, done } = checks();
const cronKey = randomBytes(24).toString("hex");
const now = getZonedNow(DEFAULT_TIMEZONE);
const today = now.date;
const clock = (minutes: number) => `${String(Math.floor(minutes / 60)).padStart(2, "0")}:${String(minutes % 60).padStart(2, "0")}`;
/** Toca ahora: hace 5 minutos (o la medianoche, si acaba de pasar). */
const due = { limit: 10, maxNew: 5, notify: true, time: clock(Math.max(0, now.minutes - 5)), days: [0, 1, 2, 3, 4, 5, 6] };
const setDaily = (daily: object) => sql(`update prospects_options set notified_on = null, options = options || jsonb_build_object('daily', '${JSON.stringify(daily)}'::jsonb)`);
const notified = () => sql("select coalesce(to_char(notified_on, 'YYYY-MM-DD'), '') from prospects_options");
const notices = () => sql("select coalesce(string_agg(title || ' / ' || body || ' / ' || url, ' | '), '') from panel_notices where kind = 'prospects_today'");

const google = await fakeGoogle();
const ntfy = await fakeNtfy();
const push = await fakePushService();
const api = await startApi({ GOOGLE_SCRIPT_TEST_URL: google.origin, PROSPECTS_CRON_SECRET: cronKey, NTFY_TOPIC: "agendo-pruebas", NTFY_SERVER: ntfy.url });
const admin = await login("admin@demo.com", { base: api.base, ip: "198.51.100.17" });
const ricardo = await login("ricardo@demo.com", { base: api.base, ip: "198.51.100.18" });
const ask = async (key?: string) => {
  const response = await fetch(`${api.base}/prospects/daily-notice`, { method: "POST", headers: key ? { "x-cron-secret": key } : {} });
  return { status: response.status, body: (await response.json()) as { status?: string } };
};

console.log("La configuración");
const options = (await admin("GET", "/admin/prospects/options")).body as ProspectOptions;
ok(JSON.stringify(options.daily) === JSON.stringify({ days: [1, 2, 3, 4, 5, 6], time: "09:00", limit: 10, maxNew: 5, notify: true }) || (options.daily?.limit === 10 && options.daily.maxNew === 5 && options.daily.time === "09:00" && options.daily.days.join() === "1,2,3,4,5,6"), "nace con 10 al día, 5 nuevos, a las 9:00 de lunes a sábado", options.daily);
const save = (daily: object) => admin("PUT", "/admin/prospects/options", { ...options, daily });
for (const [change, text] of [
  [{ limit: 0 }, /Al menos 1/],
  [{ limit: 31 }, /Hasta 30/],
  [{ limit: 3, maxNew: 4 }, /no pueden ser más/],
  [{ time: "25:00" }, /hora/],
  [{ days: [] }, /al menos un día/],
  [{ days: [1, 1] }, /repetido/],
] as const) {
  const reply = await save({ ...options.daily, ...change });
  ok(reply.status === 400 && text.test(JSON.stringify(reply.body)), `no guarda ${JSON.stringify(change)}`, reply.body);
}
ok((await save({ ...options.daily, limit: 8 })).body.daily.limit === 8, "guarda otra cantidad");
const { daily: _daily, ...old } = options;
const kept = await admin("PUT", "/admin/prospects/options", old);
ok(kept.status === 200 && kept.body.daily.limit === 8, "una pestaña de antes, que no la conoce, no la borra", kept.body.daily);

console.log("Quién entra");
sql("insert into whatsapp_team_opt_outs (phone) values ('+593990000003')");
ok(((await admin("GET", "/admin/prospects/opt-outs")).body as string[]).includes("+593990000003"), "el super admin ve quién pidió BAJA");
ok((await ricardo("GET", "/admin/prospects/opt-outs")).status === 403, "los demás no");
ok((await ask()).status === 401 && (await ask(`${cronKey}x`)).status === 401, "sin la clave del cron no se pide el aviso");

console.log("Con el Excel");
setDaily({ ...due, days: [(getDayOfWeek(today) + 1) % 7] });
ok((await ask(cronKey)).body.status === "not_due", "otro día de la semana, nada");
setDaily({ ...due, notify: false });
ok((await ask(cronKey)).body.status === "not_due", "apagado, nada");
if (now.minutes >= 5 * 60) {
  setDaily({ ...due, time: clock(now.minutes - 4 * 60 - 1) });
  ok((await ask(cronKey)).body.status === "not_due", "pasadas 4 horas, ese día ya no sale");
}
setDaily(due);
ok((await ask(cronKey)).body.status === "sent" && notices() === "Tu lista de prospectos de hoy / Ábrela para ver a quién escribirle. / /admin/prospects?lista=hoy", "sin hoja conectada avisa sin números", notices());
for (let i = 0; i < 40 && ntfy.received.length === 0; i++) await sleep(100);
ok(ntfy.received.length === 1 && ntfy.received[0].click?.endsWith("/admin/prospects?lista=hoy"), "sin ningún celular activado, llega por ntfy", ntfy.received);
sql("delete from panel_notices where kind = 'prospects_today'");

console.log("Con la hoja de Google");
const live = new FakeBook();
google.publish((await admin("POST", "/admin/prospects/sheet/code")).body.code, live);
const NAME = "Consultorio Secreto";
const add = (name: string, phone: string, status = "Por contactar", nextDate: string | null = null): ProspectOp => ({
  op: "add",
  type: "Odontología",
  values: { name, zone: "Quito", phone, website: "", status, nextStep: nextDate ? "Volver a escribirle" : "", nextDate, notes: "" },
});
const ops = [
  add(`${NAME} 1`, "099 000 0001"),
  add(`${NAME} 2`, "099 000 0002", "Contactado", today),
  add(`${NAME} 3`, "099 000 0003"),
  add(`${NAME} 4`, "099 000 0004", "Contactado", addDaysISO(today, 1)),
  add(`${NAME} 5`, "02 234 5678"),
];
const connected = await admin("POST", "/admin/prospects/sheet", { url: google.origin + SCRIPT_PATH, ops });
ok(connected.status === 200, "la hoja queda conectada", connected.body);
const device = push.device();
ok((await admin("PUT", "/push/device", device)).status === 200, "el super admin activa los avisos en su celular");
setDaily(due);
google.state.mode = "html";
ok((await ask(cronKey)).status === 503 && notified() === "" && notices() === "", "si Google no contesta, falla y queda por hacer");
google.state.mode = "bien";
ok((await ask(cronKey)).body.status === "sent" && notified() === today, "a la siguiente sale");
ok(notices() === "2 prospectos para hoy / 1 seguimiento y 1 nuevo / /admin/prospects?lista=hoy", "cuenta el seguimiento y el nuevo: ni la BAJA, ni el de mañana, ni el teléfono fijo", notices());
for (let i = 0; i < 40 && push.to(device.endpoint).length === 0; i++) await sleep(100);
const phone = push.to(device.endpoint).filter((item) => item.payload?.kind === "prospects_today");
ok(phone.length === 1 && phone[0].payload?.title === "2 prospectos para hoy" && phone[0].payload.url === "/admin/prospects?lista=hoy", "llega al celular y abre la lista", phone.map((item) => item.payload));
ok(ntfy.received.length === 1, "y con el celular activado no se repite por ntfy");
ok((await ask(cronKey)).body.status === "not_due" && notices().split(" | ").length === 1, "una sola vez al día");

console.log("El cron");
const cronEnv = { PROSPECTS_CRON_SECRET: cronKey, API_PUBLIC_URL: api.base.replace(/\/api$/, "") };
const line = (output: string) => /aviso de los prospectos: ([^·\n]*)/.exec(output)?.[1].trim() ?? null;
let run = await runCron(ntfy.url, cronEnv);
ok(run.code === 0 && line(run.output) === null, "ya avisado: el registro no dice nada", run.output);
setDaily(due);
sql("delete from panel_notices where kind = 'prospects_today'");
run = await runCron(ntfy.url, { ...cronEnv, PROSPECTS_CRON_SECRET: undefined });
ok(run.code === 0 && line(run.output) === "falta PROSPECTS_CRON_SECRET" && notified() === "", "sin la clave lo dice y sigue", line(run.output));
google.state.mode = "html";
run = await runCron(ntfy.url, cronEnv);
ok(run.code === 0 && /^falló/.test(line(run.output) ?? "") && notified() === "", "si falla, el cron sigue y lo reintenta", line(run.output));
google.state.mode = "bien";
run = await runCron(ntfy.url, cronEnv);
ok(run.code === 0 && line(run.output) === "enviado" && notified() === today, "y en la próxima pasada sale", line(run.output));
ok(![run.output, api.output(), notices(), JSON.stringify(ntfy.received)].join().includes(NAME) && !run.output.includes(cronKey), "ni los registros ni los avisos llevan nombres ni la clave");
await admin("POST", "/admin/prospects/changes", { ops: [1, 2].map((n) => ({ op: "set", type: "Odontología", name: `${NAME} ${n}`, values: { status: "No le interesa" } })) });
setDaily(due);
sql("delete from panel_notices where kind = 'prospects_today'");
ok((await ask(cronKey)).body.status === "empty" && notices() === "" && notified() === today, "sin nadie para hoy, no molesta");
ok(sql("select count(*) from audit_logs where action like '%prospect%'") === "0", "nada en la actividad");

// La base es la misma para todas las suites: la hoja no se queda conectada para la siguiente.
await admin("DELETE", "/admin/prospects/sheet");
ok(sql("select count(*) from prospects_sheet") === "0", "la hoja queda desconectada para la suite que sigue");

api.stop();
push.close();
ntfy.close();
await google.close();
done("de la lista del día de los prospectos");
