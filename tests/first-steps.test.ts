// «Primeros pasos» de un negocio nuevo y el aviso al super admin de los que siguen sin citas (spec 082). La lista se marca sola con el logo, un
// servicio con precio, el enlace compartido y la primera cita; la ve quien gestiona el negocio, y ocultarla vale para todos. El aviso sale una
// sola vez por negocio, a los días que elige el super admin (0: no se avisa), con el nombre y los días.
import { agent, checks, count, login, sql } from "./helpers/harness.ts";
import type { AdminBusinessSummary, AuditLog, FirstSteps, StalledNotice } from "../src/shared/types/index.ts";

const { ok, done } = checks();
const { runPushJobs } = await import("../src/services/push-notices.ts");

let ipSeq = 0;
const as = (email: string) => login(email, { ip: `198.18.4.${++ipSeq}` });
const admin = await as("admin@demo.com");
const ricardo = await as("ricardo@demo.com"); // propietario
const elena = await as("elena@demo.com"); // recepción
const valeria = await as("valeria@demo.com"); // rol Profesional
const jhordan = await as("jhordan@demo.com"); // propietario de otro negocio
const businessId: string = ricardo.session.businessId;
const PATH = `/businesses/${businessId}/first-steps`;
const get = async () => (await ricardo("GET", PATH)).body as FirstSteps;
const doneOf = (steps: FirstSteps["steps"] | undefined) => (steps ?? []).map((step) => `${step.key}:${step.done ? 1 : 0}`).join(" ");
const logsOf = async (action: string) => ((await ricardo("GET", `/businesses/${businessId}/audit-logs?action=${action}&limit=100`)).body.entries ?? []) as AuditLog[];
const pass = () => runPushJobs({ since: null, until: new Date().toISOString(), accountChanges: [], loginAttacks: [] });

/* ======================================================================================== */
console.log("Quién ve la lista");
let r = await agent({ ip: "198.18.4.200" })("GET", PATH);
ok(r.status === 401, "sin sesión: 401", r.status);
ok((await elena("GET", PATH)).status === 403 && (await valeria("GET", PATH)).status === 403, "Recepción y el rol Profesional: 403");
ok((await jhordan("GET", PATH)).status !== 200, "el propietario de otro negocio, tampoco");
ok((await elena("POST", `${PATH}/close`)).status === 403 && (await elena("POST", `${PATH}/link`)).status === 403, "ni la cambian");

/* ======================================================================================== */
console.log("Los pasos se marcan solos");
// El negocio demo, como si acabara de registrarse.
sql(`delete from appointments where business_id = '${businessId}'`);
sql(`update businesses set logo_url = null, first_steps_link_at = null, first_steps_closed_at = null, created_at = now() where id = '${businessId}'`);
const prices = sql(`select string_agg(id || '=' || price, ',') from services where business_id = '${businessId}'`);
sql(`update services set price = 0 where business_id = '${businessId}'`);
let state = await get();
ok(state.open && doneOf(state.steps) === "logo:0 services:0 link:0 appointment:0", "recién registrado, faltan los cuatro", state);
sql(`update businesses set logo_url = 'https://ejemplo.com/logo.png' where id = '${businessId}'`);
for (const pair of prices.split(",").slice(0, 1)) sql(`update services set price = 25, is_active = true where id = '${pair.split("=")[0]}'`);
ok(doneOf((await get()).steps) === "logo:1 services:1 link:0 appointment:0", "el logo y un servicio con precio", await get());

r = await admin("POST", `${PATH}/link`);
ok(r.status === 200 && doneOf((await get()).steps).includes("link:0"), "el super admin en modo soporte no cuenta como compartirlo");
r = await ricardo("POST", `${PATH}/link`);
await ricardo("POST", `${PATH}/link`);
ok(r.status === 200 && doneOf((await get()).steps).includes("link:1"), "compartir el enlace");
ok((await logsOf("business.booking_link_shared")).length === 1, "a la actividad va sólo la primera vez");

/* ======================================================================================== */
console.log("El aviso al super admin");
const noticesOf = () => count(`select count(*) from panel_notices where kind = 'business_stalled' and url like '%${businessId}'`);
const others = () => count("select count(*) from panel_notices where kind = 'business_stalled'") - noticesOf();
sql("update businesses set stalled_notified_at = null");
await pass();
ok(noticesOf() === 0, "recién registrado, todavía no");
sql(`update businesses set created_at = now() - interval '3 days 1 hour' where id = '${businessId}'`);
r = await admin("GET", "/admin/stalled-notice");
ok(r.status === 200 && r.body.days === 3 && (r.body as StalledNotice).businesses.some((b) => b.id === businessId && b.days === 3), "a los 3 días sale en «Por resolver»", r.body);
await pass();
const notice = sql(`select title || ' | ' || body || ' | ' || url from panel_notices where kind = 'business_stalled' and url like '%${businessId}'`);
ok(
  notice === `Un negocio nuevo sigue sin citas | Clínica Dental Sonrisa · 3 días desde que se registró | /admin/businesses/${businessId}`,
  "y en la campana, con el nombre y los días",
  notice,
);
await pass();
sql(`delete from panel_notices where kind = 'business_stalled'`);
await pass();
ok(noticesOf() === 0, "una sola vez, aunque la campana ya lo haya borrado");
ok(others() === 0, "los negocios con citas no salen", others());

const listed = ((await admin("GET", "/admin/businesses")).body as AdminBusinessSummary[]).find((item) => item.business.id === businessId);
ok(doneOf(listed?.firstSteps) === "logo:1 services:1 link:1 appointment:0", "la ficha de /admin dice qué pasos le faltan", listed?.firstSteps);

r = await ricardo("PUT", "/admin/stalled-notice", { days: 5 });
ok(r.status === 403 && (await ricardo("GET", "/admin/stalled-notice")).status === 403, "sólo el super admin elige los días: 403", r.status);
for (const days of [-1, 31, 2.5, "3", null]) ok((await admin("PUT", "/admin/stalled-notice", { days })).status === 400, `unos días no válidos (${String(days)}): 400`);
r = await admin("PUT", "/admin/stalled-notice", { days: 5 });
ok(r.status === 200 && r.body.days === 5 && r.body.businesses.length === 0, "a los 5 días, todavía no sale", r.body);
r = await admin("PUT", "/admin/stalled-notice", { days: 0 });
sql(`update businesses set stalled_notified_at = null, created_at = now() - interval '9 days' where id = '${businessId}'`);
await pass();
ok(r.body.days === 0 && noticesOf() === 0, "con «No avisar», nada");
await admin("PUT", "/admin/stalled-notice", { days: 0 });
ok(count("select count(*) from audit_logs where action = 'platform.stalled_notice_changed'") === 2, "cada cambio va a la actividad; repetirlo, no");
await admin("PUT", "/admin/stalled-notice", { days: 3 });
sql(`update businesses set status = 'suspended' where id = '${businessId}'`);
ok((await admin("GET", "/admin/stalled-notice")).body.businesses.length === 0, "un negocio suspendido no cuenta");
sql(`update businesses set status = 'active' where id = '${businessId}'`);

/* ======================================================================================== */
console.log("La primera cita y ocultar la lista");
const client = sql(`select id from clients where business_id = '${businessId}' limit 1`);
const service = sql(`select id from services where business_id = '${businessId}' limit 1`);
const professional = sql(`select id from professionals where business_id = '${businessId}' limit 1`);
sql(
  `insert into appointments (business_id, client_id, service_id, professional_id, date, start_time, end_time, status, price, source)
   values ('${businessId}', '${client}', '${service}', '${professional}', current_date + 40, '10:00', '10:30', 'confirmed', 0, 'dashboard')`,
);
state = await get();
ok(!state.open && state.steps.every((step) => step.done), "con los cuatro, la lista se cierra sola", state);
ok((await admin("GET", "/admin/stalled-notice")).body.businesses.length === 0, "y el negocio sale de «Por resolver»");
sql(`update businesses set logo_url = null where id = '${businessId}'`);
ok((await get()).open, "si falta uno, sigue abierta");
r = await ricardo("POST", `${PATH}/close`);
await ricardo("POST", `${PATH}/close`);
ok(r.status === 200 && !(await get()).open, "«Ocultar» la quita para todo el negocio");
ok((await logsOf("business.first_steps_closed")).length === 1, "con una sola entrada en la actividad");

done("de los primeros pasos");
process.exit();
