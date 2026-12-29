// /admin → Cobros por mes (spec 068): lo que entra en la vista de cada mes (en el actual, todo lo abierto aunque sea de
// antes; en uno pasado, sólo lo suyo; lo pagado y lo anulado, en el mes en que se confirmó o se anuló, en la zona del
// negocio y también cerca de medianoche), las sumas de cada estado, los días de atraso, los meses del selector, el
// orden y el tope. Con la fecha fija, para no depender del día. Y por la API: el mes mal escrito, quién entra, las
// cifras del menú y la respuesta de siempre sin mes.
import { checks, login, sql } from "./helpers/harness.ts";
import { getZonedNow } from "../src/shared/lib/time.ts";
import type { RequestContext } from "../src/core/context.ts";
import type { AdminBillingFilter, AdminBillingList, AdminPending } from "../src/shared/types/index.ts";

const { ok, done } = checks();
const { pool, transaction } = await import("../src/core/db/pool.ts");
const { adminBillingService, ensureCharge, upcomingCharges } = await import("../src/services/billing-service.ts");

const admin = await login("admin@demo.com");
const owner = await login("jhordan@demo.com"); // Propietario de «Centro Profesional».
const idOf = (slug: string) => sql(`select id from businesses where slug = '${slug}'`);
const CENTRO = idOf("jhordan");
const DENTAL = idOf("dental-sonrisa");
const FISIO = idOf("fisioactiva");
const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

sql("delete from billing_charges");
/** Un cobro con sus fechas; `closed` es cuándo se pagó o se anuló (UTC). */
const charge = (business: string, dueDate: string, amount: number, status: string, closed?: string) =>
  sql(`insert into billing_charges (business_id, due_date, base_amount, amount, status, paid_at, updated_at)
       values ('${business}', '${dueDate}', ${amount}, ${amount}, '${status}',
               ${status === "paid" ? `'${closed}'` : "null"}, ${closed ? `'${closed}'` : "now()"}) returning id`).split("\n")[0]!;

const reviewMarch = charge(CENTRO, "2031-03-18", 18.49, "in_review");
const reviewFebruary = charge(DENTAL, "2031-02-25", 39.99, "in_review");
const lateMarch = charge(FISIO, "2031-03-15", 10, "due");
const onTime = charge(DENTAL, "2031-03-16", 5.01, "due");
const lateFebruary = charge(FISIO, "2031-02-10", 7.77, "due");
const rejected = charge(CENTRO, "2031-02-05", 3.33, "rejected");
// En Ecuador, el 28 de febrero a las 23:30 y el 1 de marzo a las 00:30: en UTC, los dos son del 1 de marzo.
const paidFebruary = charge(CENTRO, "2031-02-28", 14.99, "paid", "2031-03-01T04:30:00Z");
const paidMarch = charge(DENTAL, "2031-01-30", 29.99, "paid", "2031-03-01T05:30:00Z");
const paidZero = charge(CENTRO, "2031-01-28", 0, "paid", "2031-03-10T15:00:00Z");
const voided = charge(FISIO, "2031-01-10", 14.99, "void", "2031-03-05T15:00:00Z");

const ctx = {
  user: { id: sql("select id from users where email = 'admin@demo.com'"), firstName: "Admin", lastName: "Agenda360", platformRole: "super_admin", isActive: true },
  sessionId: null,
  twoFactorEnabled: true,
} as unknown as RequestContext;
const AT = new Date("2031-03-20T15:00:00Z");
const view = (query: Record<string, unknown>, at = AT) => adminBillingService.list(ctx, query, at);
const ids = (list: AdminBillingList) => list.charges.map((item) => item.id);
/** Las cifras sumadas a mano con los cobros de la lista, en centavos para no arrastrar decimales. */
const byHand = (list: AdminBillingList) => {
  const filterOf = (item: AdminBillingList["charges"][number]): AdminBillingFilter =>
    item.status === "due" && item.overdueInDays === 0 ? "overdue" : item.status;
  return (Object.keys(list.counts) as AdminBillingFilter[]).every((filter) => {
    const own = list.charges.filter((item) => filterOf(item) === filter);
    const cents = own.reduce((sum, item) => sum + Math.round(item.amount * 100), 0);
    return list.counts[filter] === own.length && Math.round(list.amounts[filter] * 100) === cents;
  });
};

console.log("El mes actual (20 de marzo de 2031)");
const march = await view({ month: "2031-03" });
ok(
  same(march.counts, { in_review: 2, due: 1, overdue: 2, paid: 2, rejected: 1, void: 1 }),
  "trae lo abierto de cualquier mes y lo pagado y anulado en marzo",
  march.counts,
);
ok(
  same(march.amounts, { in_review: 58.48, due: 5.01, overdue: 17.77, paid: 29.99, rejected: 3.33, void: 14.99 }),
  "con la suma de cada estado, al centavo",
  march.amounts,
);
ok(byHand(march), "que coincide con los cobros de la lista");
ok(
  same(ids(march), [reviewFebruary, reviewMarch, lateFebruary, lateMarch, rejected, onTime, paidZero, paidMarch, voided]),
  "en orden: por revisar, atrasados, por pagar y rechazados (el más antiguo primero), pagados (el último primero) y anulados",
  march.charges.map((item) => [item.status, item.dueDate]),
);
ok(!ids(march).includes(paidFebruary), "lo pagado el 28 de febrero a las 23:30 de Ecuador no es de marzo");

console.log("Un mes pasado");
const february = await view({ month: "2031-02" });
ok(same(ids(february), [reviewFebruary, lateFebruary, rejected, paidFebruary]), "sólo lo suyo: lo que sigue abierto de febrero y lo pagado en febrero", february.charges.map((item) => [item.status, item.dueDate]));
ok(byHand(february), "con sus sumas");
const january = await view({ month: "2031-01" });
ok(january.charges.length === 0 && january.amounts.paid === 0, "un cobro de enero pagado en marzo cuenta en marzo, no en enero", january);

console.log("Los meses del selector");
ok(same(march.months, ["2031-03", "2031-02"]), "los que tienen algo en su vista, del más nuevo al más antiguo, sin repetir", march.months);
const april = await view({ month: "2031-04" }, new Date("2031-04-02T15:00:00Z"));
ok(same(april.months, ["2031-04", "2031-03", "2031-02"]), "y siempre el actual, aunque todavía no tenga cobros", april.months);
ok(april.counts.paid === 0 && april.counts.in_review === 2 && april.counts.overdue === 3, "en abril sigue saliendo todo lo abierto", april.counts);

console.log("Los días de atraso");
const late = (list: AdminBillingList, id: string) => list.charges.find((item) => item.id === id)?.daysLate;
ok(late(march, lateMarch) === 5 && late(march, lateFebruary) === 38 && late(march, onTime) === 4, "desde el día de pago", march.charges.map((item) => item.daysLate));
ok(late(march, reviewMarch) === 0 && late(march, rejected) === 0, "sólo en los que están por pagar");
const midnight = await view({ month: "2031-03" }, new Date("2031-03-21T04:30:00Z"));
ok(late(midnight, lateMarch) === 5 && midnight.counts.overdue === 2, "a las 23:30 de Ecuador sigue siendo el mismo día", late(midnight, lateMarch));

console.log("Con el mes y un estado");
const paid = await view({ month: "2031-02", status: "paid" });
ok(same(ids(paid), [paidFebruary]) && same(paid.counts, february.counts), "la lista es de ese estado y las cifras, de todo el mes", paid.counts);

console.log("Lo cobrado en seis meses y quién paga a tiempo (spec 081)");
ok(
  same(march.paid?.byMonth.map((item) => [item.month, item.amount]), [["2030-10", 0], ["2030-11", 0], ["2030-12", 0], ["2031-01", 0], ["2031-02", 14.99], ["2031-03", 29.99]]),
  "los seis meses, del más antiguo al elegido",
  march.paid,
);
ok(march.paid?.current === march.amounts.paid && march.paid.previous === 0, "este mes, lo mismo que «Cobrado»; el 28 de febrero todavía no cuenta el 20 de marzo", march.paid);
ok((await view({ month: "2031-03" }, new Date("2031-03-29T15:00:00Z"))).paid?.previous === 14.99, "el 29 de marzo se compara con todo febrero, que fue más corto");
ok(february.paid?.current === 14.99 && february.paid.byMonth.at(-1)?.month === "2031-02", "un mes pasado termina en ese mes", february.paid);
ok(april.paid?.current === 0 && april.paid.previous === 29.99, "en abril, frente a lo cobrado en marzo", april.paid);
// En la ventana: pagados a tiempo, el del 28 de febrero; tarde, los dos de enero; y dos atrasados sin pagar.
ok(same(march.onTime, { total: 5, count: 1 }), "a tiempo, 1 de 5: los anulados y los que siguen en plazo no cuentan", march.onTime);
sql(`insert into billing_receipts (charge_id, status, file_name, content_type, size_bytes, storage_path, created_at)
     values ('${paidMarch}', 'ready', 'pago.png', 'image/png', 10, 'prueba/a-tiempo.png', '2031-01-31T15:00:00Z')`);
ok(same((await view({ month: "2031-03" })).onTime, { total: 5, count: 2 }), "cuenta el día en que mandó el comprobante, no el de la revisión");
sql("delete from billing_receipts where storage_path = 'prueba/a-tiempo.png'");
ok((await view({})).paid === undefined, "sin mes no se calcula");

console.log("El tope de la lista");
sql(`insert into billing_charges (business_id, due_date, base_amount, amount, status, paid_at)
     select '${FISIO}', date '2000-01-01' + n, 1, 1, 'paid', '2031-03-12T15:00:00Z' from generate_series(1, 205) n`);
const full = await view({ month: "2031-03" });
ok(full.charges.length === 200 && full.counts.paid === 207, "200 cobros, y las cifras siguen sumando todos", [full.charges.length, full.counts.paid]);
ok(same(ids(full).slice(0, 6), [reviewFebruary, reviewMarch, lateFebruary, lateMarch, rejected, onTime]), "lo pendiente nunca se queda fuera");

console.log("Por la API");
sql("delete from billing_charges");
const today = getZonedNow("America/Guayaquil").date;
const ago = (days: number, status: string) =>
  sql(`insert into billing_charges (business_id, due_date, base_amount, amount, status, paid_at)
       values ('${DENTAL}', '${today}'::date - ${days}, 9.99, 9.99, '${status}', ${status === "paid" ? "now()" : "null"})`);
ago(40, "in_review");
ago(5, "due");
ago(4, "due");
ago(100, "rejected");
ago(70, "paid");
let r = await admin("GET", `/admin/billing?month=${today.slice(0, 7)}`);
const list = r.body as AdminBillingList;
ok(r.status === 200 && list.charges.length === 5 && list.months[0] === today.slice(0, 7), "el mes actual trae los cinco", r.body);
const menu = (await admin("GET", "/admin/pending")).body as AdminPending;
ok(
  list.counts.in_review === menu.billing.inReview && list.counts.overdue === menu.billing.overdue && menu.billing.overdue === 1,
  "«Por revisar» y «Atrasado» son los del número del menú",
  [list.counts, menu.billing],
);
for (const month of ["2031-13", "2031-3", "marzo", ""]) {
  r = await admin("GET", `/admin/billing?month=${month}`);
  ok(r.status === 400, `«${month}»: 400`, r.status);
}
r = await owner("GET", `/admin/billing?month=${today.slice(0, 7)}`);
ok(r.status === 403, "un propietario, 403", r.status);
r = await admin("GET", "/admin/billing");
ok(r.status === 200 && r.body.charges.length === 1 && r.body.charges[0].status === "in_review", "sin mes ni estado, los comprobantes por revisar, como siempre", r.body.charges);
r = await admin("GET", "/admin/billing?status=paid");
ok(r.body.charges.length === 1 && r.body.counts.rejected === 1, "y sin mes, un estado con todos sus meses", r.body.counts);

console.log("Los próximos cobros (spec 069)");
// Sólo se cobran los que se preparan aquí: el resto, sin día de pago.
sql("delete from billing_charges");
sql("update businesses set referred_by = null, referral_reward_applied_at = null");
sql("update subscriptions set billing_day = null, billing_start = null");
const NUTRI = idOf("nutrivida");
const BELLA = idOf("estudio-bella");
const schedule = (business: string, plan: string, fee: string, day: number) =>
  sql(`update subscriptions set plan = '${plan}', monthly_fee = ${fee}, billing_day = ${day}, billing_start = '2031-01-${String(day).padStart(2, "0")}'
        where business_id = '${business}'`);
schedule(CENTRO, "pro", "20", 25);
schedule(DENTAL, "pro", "15", 20);
schedule(FISIO, "pro", "0", 10); // Cortesía.
schedule(NUTRI, "pro", "9.99", 22);
sql(`update businesses set status = 'suspended' where id = '${NUTRI}'`);
schedule(BELLA, "free", "null", 21);
// Una recomendación de Centro que ya se quedó (activa y con más de 30 días) y está libre.
sql(`update businesses set referred_by = '${CENTRO}', status = 'active', created_at = now() - interval '40 days' where id = '${BELLA}'`);

let upcoming = await upcomingCharges(pool, AT);
ok(
  same(upcoming.map((item) => [item.business.id, item.dueDate, item.amount]), [[DENTAL, "2031-03-20", 15], [CENTRO, "2031-03-25", 18.5]]),
  "salen los que se cobran, por fecha: Dental hoy (sin cobro todavía) y Centro el 25 con su recomendación; ni la cortesía, ni el suspendido, ni el gratuito",
  upcoming,
);
ok(
  upcoming[1]!.baseAmount === 20 && upcoming[1]!.referralDiscount === 1.5 && upcoming[1]!.referralCount === 1,
  "el desglose: la mensualidad, el descuento y cuántas recomendaciones",
  upcoming[1],
);
await transaction((db) => ensureCharge(db, DENTAL, AT));
upcoming = await upcomingCharges(pool, AT);
ok(upcoming[0]?.business.id === CENTRO && upcoming[1]?.dueDate === "2031-04-20", "con el cobro de hoy ya creado, el de Dental pasa al mes siguiente", upcoming);
await transaction((db) => ensureCharge(db, CENTRO, new Date("2031-03-25T15:00:00Z")));
ok(
  sql(`select amount || ' ' || base_amount || ' ' || referral_discount || ' ' || cardinality(referral_ids) from billing_charges where business_id = '${CENTRO}' and due_date = '2031-03-25'`) ===
    "18.50 20.00 1.50 1",
  "el monto esperado es el del cobro que se crea ese día, al centavo",
  sql(`select amount, base_amount, referral_discount from billing_charges where business_id = '${CENTRO}'`),
);
const marchView = await view({ month: "2031-03" });
ok(marchView.upcoming.length === 2, "el mes actual trae los próximos cobros", marchView.upcoming);
ok((await view({ month: "2031-02" })).upcoming.length === 0 && (await view({})).upcoming.length === 0, "un mes pasado, o sin mes, no los trae");
r = await owner("GET", `/admin/billing?month=${today.slice(0, 7)}`);
ok(r.status === 403 && r.body.upcoming === undefined, "un propietario no los ve", r.status);

await pool.end();
done("de los cobros por mes");
