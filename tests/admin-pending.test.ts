// Los números del menú de /admin (spec 067): lo que espera una respuesta del super admin en Cobros (comprobantes por
// revisar y mensualidades atrasadas, no las que siguen en plazo), Planes (solicitudes sin responder) y Resumen
// (descuentos por referidos sin aplicar). Cada número baja al resolverlo en su página y coincide con lo que ella
// muestra; sólo lo ve el super admin y la respuesta lleva cifras y nada más.
import { agent, checks, login, sql } from "./helpers/harness.ts";
import type { AdminPending, AdminPlanRequest, PlatformStats, ReferralReward } from "../src/shared/types/index.ts";

const { ok, done } = checks();

const admin = await login("admin@demo.com");
const owner = await login("jhordan@demo.com"); // Propietario de «Centro Profesional» (Pro).
const idOf = (slug: string) => sql(`select id from businesses where slug = '${slug}'`);
const CENTRO = idOf("jhordan");
const DENTAL = idOf("dental-sonrisa");

const pending = async () => (await admin("GET", "/admin/pending")).body as AdminPending;
const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

console.log("Sin nada pendiente");
sql("delete from billing_charges");
sql("update businesses set referred_by = null");
let r = await admin("GET", "/admin/pending");
const empty = { billing: { inReview: 0, overdue: 0 }, planRequests: 0, referralRewards: 0 };
ok(r.status === 200 && same(r.body, empty), "todo en 0, y la respuesta sólo lleva las cifras", r.body);

console.log("Cobros");
const charge = (status: string, daysAgo: number) =>
  sql(`insert into billing_charges (business_id, due_date, base_amount, amount, status)
       values ('${DENTAL}', (now() at time zone 'America/Guayaquil')::date - ${daysAgo}, 9.99, 9.99, '${status}') returning id`).split("\n")[0];
const review = charge("in_review", 40);
const overdue = charge("due", 5);
charge("due", 4); // En plazo: es el quinto día.
charge("paid", 70);
charge("rejected", 100);
let now = await pending();
ok(now.billing.inReview === 1 && now.billing.overdue === 1, "1 comprobante por revisar y 1 atrasada; ni la que sigue en plazo, ni la pagada, ni la rechazada", now);
const stats = (await admin("GET", "/admin/stats")).body as PlatformStats;
// El Resumen trae además lo cobrado y de quién es lo más antiguo (spec 080); las cifras, las mismas.
ok(same({ inReview: stats.billing?.inReview, overdue: stats.billing?.overdue }, now.billing), "las mismas cifras que el Resumen", [stats.billing, now.billing]);
r = await admin("POST", `/admin/billing/charges/${review}/approve`);
now = await pending();
ok(r.status < 300 && now.billing.inReview === 0 && now.billing.overdue === 1, "al aprobar el comprobante, baja", [r.status, now]);
r = await admin("POST", `/admin/billing/charges/${overdue}/void`, { reason: "Prueba del menú" });
now = await pending();
ok(r.status < 300 && now.billing.overdue === 0, "al anular la atrasada, queda en 0", [r.status, r.body, now]);

console.log("Planes");
r = await owner("POST", `/businesses/${CENTRO}/subscription/request`, { plan: "business" });
now = await pending();
const listed = ((await admin("GET", "/admin/plan-requests")).body as AdminPlanRequest[]).filter((request) => request.status === "pending");
ok(r.status === 200 && now.planRequests === 1 && listed.length === 1, "1 solicitud sin responder, la misma que lista su página", [r.status, now, listed.length]);
await admin("GET", "/admin/plan-requests");
ok((await pending()).planRequests === 1, "verla no baja el número");
r = await admin("POST", `/admin/plan-requests/${listed[0]!.id}/reject`, { reason: "" });
ok(r.status === 204 && (await pending()).planRequests === 0, "al rechazarla, queda en 0", r.body);

console.log("Resumen");
sql(`update businesses set referred_by = '${CENTRO}', referral_reward_applied_at = null, created_at = now() - interval '29 days' where id = '${DENTAL}'`);
ok((await pending()).referralRewards === 0, "antes de los 30 días, el descuento no cuenta");
sql(`update businesses set created_at = now() - interval '31 days' where id = '${DENTAL}'`);
now = await pending();
const rewards = (await admin("GET", "/admin/referral-rewards")).body as ReferralReward[];
ok(now.referralRewards === 1 && rewards.length === 1, "ganado: 1, el mismo que lista «Descuentos por referidos»", [now, rewards.length]);
const using = sql(`insert into billing_charges (business_id, due_date, base_amount, amount, status, referral_ids)
     values ('${CENTRO}', (now() at time zone 'America/Guayaquil')::date, 9.99, 8.49, 'due', array['${DENTAL}']::uuid[]) returning id`).split("\n")[0];
ok((await pending()).referralRewards === 0, "si ya va en un cobro abierto, se aplica solo: no cuenta");
sql(`delete from billing_charges where id = '${using}'`);
r = await admin("POST", `/admin/referral-rewards/${DENTAL}/apply`);
ok(r.status === 204 && (await pending()).referralRewards === 0, "al marcarlo como aplicado, queda en 0", r.body);

console.log("Permisos");
r = await owner("GET", "/admin/pending");
ok(r.status === 403, "un propietario, 403", r.status);
r = await agent()("GET", "/admin/pending");
ok(r.status === 401, "sin sesión, 401", r.status);

done("de los números del menú de /admin");
