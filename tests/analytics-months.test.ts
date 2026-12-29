// La analítica del super admin por mes (spec 057): la foto de un mes del calendario con negocios de cifras conocidas
// (contadas a mano abajo) y un «hoy» fijo, el 10 de diciembre de 2026. El mes cerrado frente al anterior completo
// (los bordes del 31 de octubre y del 1 de diciembre), el mes en curso frente a los mismos días, marzo frente a
// febrero, otra zona horaria, los negocios nuevos y los creados después, los suspendidos, las cifras que no bajan al
// volver a preparar un mes y sus marcas de «incompleto», el cron (una vez por día, nada el día 1, el relleno de los
// meses pasados, 24 por pasada y sin duplicar), «Mes a mes», las rutas y la privacidad.
import { isDeepStrictEqual } from "node:util";
import { describeAnalyticsLine } from "../scripts/cron.ts";
import { businessInput } from "./helpers/business.mjs";
import { cedulaFor } from "./helpers/cedula.mjs";
import { checks, login, sql } from "./helpers/harness.ts";
import type { AnalyticsMonths, AnalyticsSnapshot, BusinessAnalytics } from "../src/shared/types/index.ts";

const { ok, done } = checks();
const analytics = await import("../src/services/analytics-service.ts");
const { pool } = await import("../src/core/db/pool.ts");
const { getZonedNow, minutesToTime } = await import("../src/shared/lib/time.ts");
const { buildSnapshot, keepPurged, monthSnapshot, monthsSeries, periodRange, refreshAnalytics, refreshMonths, saveMonthSnapshot } = analytics;

const ZONE = "America/Guayaquil";
/** El «hoy» de la suite: 10 de diciembre de 2026, 11:00 en Ecuador (en Auckland ya es el 11 a las 05:00). */
const NOW = new Date("2026-12-10T16:00:00Z");
/** Una hora (Ecuador, UTC−5) de un día. */
const ecuador = (date: string, time = "07:00") => new Date(`${date}T${time}:00-05:00`);
const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
/** Igual sin mirar el orden de las claves (jsonb las ordena a su manera) y con las fechas como texto. */
const equal = (a: unknown, b: unknown) => isDeepStrictEqual(JSON.parse(JSON.stringify(a ?? null)), JSON.parse(JSON.stringify(b ?? null)));
const TYPE = "speech_therapy";

const admin = await login("admin@demo.com");
const owner = await login("ricardo@demo.com");

/* --------------------------------------------------------- Las rutas (403) ---- */

console.log("Sólo el super admin");
ok((await owner("GET", "/admin/analytics?month=2026-11")).status === 403, "un propietario recibe 403 con un mes");
ok((await owner("GET", "/admin/analytics/months")).status === 403, "y en «Mes a mes»");

/* ------------------------------------------------------------ Los datos ---- */

// Los negocios demo tienen citas alrededor del día real de la prueba: se suspenden para que la foto tenga sólo los
// de abajo (y los totales de la plataforma se puedan contar a mano).
sql("update businesses set status = 'suspended'");

interface Biz {
  key: string;
  id: string;
  professional: string;
  service: string;
}
type Status = "pending" | "confirmed" | "completed" | "cancelled" | "no_show";
interface Row {
  date: string;
  status: Status;
  price?: number;
  online?: boolean;
  paid?: boolean;
  /** Recibió el recordatorio y el paciente confirmó («Confirmo que voy»). */
  confirmed?: boolean;
}

const slots = new Map<string, number>();
let patientSeq = 0;

async function createBiz(key: string, createdAt: string, fields: { timezone?: string; currency?: string } = {}): Promise<Biz> {
  const r = await admin(
    "POST",
    "/admin/businesses",
    businessInput({ name: `Meses ${key}`, slug: `meses-${key.toLowerCase()}`, category: TYPE, services: [{ name: "Consulta", durationMinutes: 30, price: 25 }] }),
  );
  if (r.status !== 200) throw new Error(`No se pudo crear ${key}: ${JSON.stringify(r.body)}`);
  const id: string = r.body.business.id;
  sql(
    `update businesses set created_at = '${createdAt}', timezone = '${fields.timezone ?? ZONE}', currency = '${fields.currency ?? "USD"}' where id = '${id}'`,
  );
  return {
    key,
    id,
    professional: sql(`select id from professionals where business_id = '${id}' order by created_at limit 1`),
    service: sql(`select id from services where business_id = '${id}' order by created_at limit 1`),
  };
}

/** Un paciente ficticio con nombre, email, teléfono y cédula únicos (para buscarlos después en las fotos). */
function patient(biz: Biz, createdAt: string): string {
  patientSeq++;
  return sql(
    `insert into clients (business_id, name, email, phone, document_id, source, created_at)
     values ('${biz.id}', 'Paciente Secreto ${biz.key}${patientSeq}', 'secreto${patientSeq}.${biz.key.toLowerCase()}@paciente.ec',
             '0986${String(patientSeq).padStart(6, "0")}', '${cedulaFor(`meses-${patientSeq}`)}', 'dashboard', '${createdAt}')
     returning id`,
  ).split("\n")[0];
}

/** Una cita (cada día del negocio, de 30 en 30 minutos desde las 07:00). Devuelve su id. */
function appointment(biz: Biz, client: string, row: Row): string {
  const key = `${biz.id}:${row.date}`;
  const slot = slots.get(key) ?? 0;
  slots.set(key, slot + 1);
  const start = minutesToTime(7 * 60 + slot * 30);
  const id = sql(
    `insert into appointments (business_id, client_id, service_id, professional_id, date, start_time, end_time, status, price, source, paid_at, client_confirmed_at)
     values ('${biz.id}', '${client}', '${biz.service}', '${biz.professional}', '${row.date}', '${start}', '${minutesToTime(7 * 60 + slot * 30 + 25)}',
             '${row.status}', ${row.price ?? 25}, '${row.online ? "booking_page" : "dashboard"}', ${row.paid ? `'${row.date} 21:00:00-05'` : "null"},
             ${row.confirmed ? `'${row.date} 06:00:00-05'` : "null"})
     returning id`,
  ).split("\n")[0];
  if (row.confirmed) {
    sql(`insert into notifications (business_id, type, to_email, subject, body, appointment_id, status, sent_at, created_at)
         values ('${biz.id}', 'appointment_reminder', 'recordatorio@paciente.ec', 'Recordatorio', '', '${id}', 'sent', '${row.date} 05:00:00-05', '${row.date} 05:00:00-05')`);
  }
  return id;
}

console.log("Preparando los negocios de prueba");
// M (Ecuador, de diciembre de 2025): el principal.
//   Octubre: 3 citas (1, 15 y 31) y una cancelada el 20.
//   Noviembre: 6 citas sin cancelar: el 1 ($40, online y pagada), el 9 ($40), el 10 (no asistió), el 20 (pendiente,
//   $40), el 25 (gratis) y el 30 ($40, con recordatorio y confirmada); y una cancelada el 15, 48 h antes (con tiempo).
//   Diciembre: el 1 (online) y el 9; el 10 es hoy y no cuenta.
//   Febrero (1 y 28) y marzo (1, 30 y 31) de 2026.
const M = await createBiz("M", "2025-12-15 10:00:00-05");
const m = [1, 2, 3].map(() => patient(M, "2025-12-20 10:00:00-05"));
patient(M, "2026-10-31 23:30:00-05");
patient(M, "2026-11-01 00:30:00-05");
patient(M, "2026-11-30 23:30:00-05");
patient(M, "2026-12-01 00:10:00-05");
const ids: Record<string, string> = {};
for (const date of ["2026-10-01", "2026-10-15", "2026-10-31"]) appointment(M, m[0], { date, status: "completed" });
appointment(M, m[1], { date: "2026-10-20", status: "cancelled" });
ids.nov1 = appointment(M, m[0], { date: "2026-11-01", status: "completed", price: 40, online: true, paid: true });
appointment(M, m[1], { date: "2026-11-09", status: "completed", price: 40 });
appointment(M, m[2], { date: "2026-11-10", status: "no_show", price: 40 });
ids.nov15 = appointment(M, m[0], { date: "2026-11-15", status: "cancelled", price: 40 });
ids.nov20 = appointment(M, m[1], { date: "2026-11-20", status: "pending", price: 40 });
appointment(M, m[2], { date: "2026-11-25", status: "completed", price: 0 });
appointment(M, m[0], { date: "2026-11-30", status: "completed", price: 40, confirmed: true });
appointment(M, m[1], { date: "2026-12-01", status: "completed", price: 40, online: true });
appointment(M, m[2], { date: "2026-12-09", status: "completed", price: 40 });
appointment(M, m[0], { date: "2026-12-10", status: "confirmed", price: 40 });
for (const date of ["2026-02-01", "2026-02-28", "2026-03-01", "2026-03-30", "2026-03-31"]) appointment(M, m[1], { date, status: "completed" });
// Lo que se borra con el tiempo: un aviso leído el 12 de noviembre, una importación el 20 y la cancelación con tiempo.
const adminId = sql("select id from users where email = 'admin@demo.com'");
const notice = sql(
  `insert into panel_notices (business_id, kind, appointment_id, created_at) values ('${M.id}', 'booking', '${ids.nov1}', '2026-11-12 10:00:00-05') returning id`,
).split("\n")[0];
sql(`insert into panel_notice_reads (user_id, notice_id, read_at) values ('${adminId}', '${notice}', '2026-11-12 10:00:00-05')`);
sql(`insert into audit_logs (business_id, actor_id, actor_name, action, entity_type, summary, created_at)
     values ('${M.id}', null, 'Prueba', 'client.imported', 'client', 'Importó 1 paciente', '2026-11-20 10:00:00-05')`);
sql(`insert into audit_logs (business_id, actor_id, actor_name, action, entity_type, entity_id, summary, created_at)
     values ('${M.id}', null, 'Prueba', 'appointment.client_cancelled', 'appointment', '${ids.nov15}', 'Canceló', '2026-11-13 07:00:00-05')`);

// Y (Ecuador): creado el 15 de noviembre, «nuevo» en noviembre. Un paciente del 16 y 2 citas ($25).
const Y = await createBiz("Y", "2026-11-15 10:00:00-05");
const y = patient(Y, "2026-11-16 10:00:00-05");
for (const date of ["2026-11-20", "2026-11-21"]) appointment(Y, y, { date, status: "completed" });

// W (Auckland, en euros): el 10 de noviembre y el 10 de diciembre. Su paciente del 31 de octubre a las 12:00 UTC es
// del 1 de noviembre en Auckland (en Ecuador sería de octubre).
const W = await createBiz("W", "2025-12-01 10:00:00-05", { timezone: "Pacific/Auckland", currency: "EUR" });
const w = patient(W, "2025-12-02 10:00:00-05");
patient(W, "2026-10-31T12:00:00Z");
for (const date of ["2026-11-10", "2026-12-10"]) appointment(W, w, { date, status: "completed" });

// Z (Ecuador): creado el 5 de diciembre, después de noviembre. Una cita el 8.
const Z = await createBiz("Z", "2026-12-05 10:00:00-05");
appointment(Z, patient(Z, "2026-12-05 10:00:00-05"), { date: "2026-12-08", status: "completed" });

// H (Ecuador): suspendido, con citas desde julio de 2025.
const H = await createBiz("H", "2025-06-01 10:00:00-05");
const h = patient(H, "2025-06-02 10:00:00-05");
for (const date of ["2025-07-10", "2026-11-12"]) appointment(H, h, { date, status: "completed" });
sql(`update businesses set status = 'suspended' where id = '${H.id}'`);

const of = (snapshot: AnalyticsSnapshot, biz: Biz): BusinessAnalytics | undefined => snapshot.businesses.find((b) => b.id === biz.id);

/* ------------------------------------------------------ Las fechas ---- */

console.log("Las fechas de cada periodo (en la hora de Ecuador)");
const range = (month: string, now: Date) => periodRange({ month }, now);
const info = (partial: boolean, previousFrom: string, previousTo: string, bell = false, activity = false) => ({ partial, previousFrom, previousTo, incomplete: { bell, activity } });
const expectRange = (month: string, now: Date, from: string, to: string, days: number, rest: ReturnType<typeof info>, label: string) => {
  const got = range(month, now);
  ok(same(got, { from, to, days, month: { month, ...rest } }), label, got);
};
expectRange("2026-11", NOW, "2026-11-01", "2026-12-01", 30, info(false, "2026-10-01", "2026-11-01", true), "noviembre (cerrado): del 1 al 30, frente a octubre completo; la campana, incompleta");
expectRange("2026-12", NOW, "2026-12-01", "2026-12-10", 9, info(true, "2026-11-01", "2026-11-10"), "diciembre (en curso): del 1 al 9, frente al 1 al 9 de noviembre");
expectRange("2026-03", ecuador("2026-03-31", "10:00"), "2026-03-01", "2026-03-31", 30, info(true, "2026-02-01", "2026-03-01"), "el 31 de marzo: 30 días frente a febrero completo (28)");
expectRange("2026-03", ecuador("2026-03-15", "10:00"), "2026-03-01", "2026-03-15", 14, info(true, "2026-02-01", "2026-02-15"), "el 15 de marzo: 14 días frente a los 14 de febrero");
expectRange("2026-10", ecuador("2026-10-31", "10:00"), "2026-10-01", "2026-10-31", 30, info(true, "2026-09-01", "2026-10-01"), "el 31 de octubre: 30 días frente a septiembre completo (30)");
expectRange("2027-01", ecuador("2027-01-31", "10:00"), "2027-01-01", "2027-01-31", 30, info(true, "2026-12-01", "2026-12-31"), "el 31 de enero: 30 días frente al 1 al 30 de diciembre");
expectRange("2026-12", ecuador("2027-01-01", "07:00"), "2026-12-01", "2027-01-01", 31, info(false, "2026-11-01", "2026-12-01", true), "el 1 de enero, diciembre ya está cerrado (31 días)");
ok(range("2026-09", NOW).month!.incomplete.activity && !range("2026-10", NOW).month!.incomplete.activity, "la actividad (3 meses): septiembre incompleto el 10 de diciembre, octubre completo");
ok(range("2026-11", NOW).month!.incomplete.bell && !range("2026-12", NOW).month!.incomplete.bell, "la campana (30 días): noviembre incompleto, diciembre completo");
ok(same(periodRange({ days: 30 }, NOW), { from: "2026-11-10", to: "2026-12-10", days: 30 }), "30 días, como siempre: [hoy − 30, hoy)");

/* ------------------------------------------------ Noviembre, cerrado ---- */

console.log("Noviembre (cerrado) frente a octubre");
const nov = await buildSnapshot({ month: "2026-11" }, NOW);
ok(nov.version === 3 && nov.periodDays === 30 && nov.from === "2026-11-01" && nov.to === "2026-12-01" && nov.month?.month === "2026-11", "la foto: versión 3, 30 días, su mes", [nov.version, nov.periodDays, nov.from, nov.to, nov.month]);
ok(
  same(nov.businesses.map((b) => b.id).sort(), [M.id, Y.id, W.id].sort()),
  "M, Y y W: sin Z (creado en diciembre), sin H (suspendido) ni los demo",
  nov.businesses.map((b) => b.name),
);
const mNov = of(nov, M)!;
ok(mNov.appointments === 6 && mNov.previousAppointments === 3 && mNov.growth === 1, "M: 6 citas (con el 1 y el 30) frente a 3 de octubre (con el 31): +100 %", [mNov.appointments, mNov.previousAppointments, mNov.growth]);
ok(
  same(mNov.counts, { completed: 4, noShow: 1, cancelled: 1, total: 7, online: 1, reached: 1, confirmedReached: 1, createdInPeriod: false }),
  "M: 4 atendidas, 1 no asistió, 1 cancelada (7 en total), 1 online y 1 confirmada de 1 con recordatorio",
  mNov.counts,
);
ok(mNov.noShowRate === 0.2 && mNov.cancelRate === 0.1429 && mNov.onlineRate === 0.1667 && mNov.confirmRate === 1, "M: sus tasas", [mNov.noShowRate, mNov.cancelRate, mNov.onlineRate, mNov.confirmRate]);
ok(mNov.estimatedRevenue === 120 && mNov.collected === 40 && mNov.averageTicket === 40 && mNov.unclosed === 1, "M: $120 estimados (la gratis no cuenta en el ticket), $40 cobrados, 1 sin cerrar", [mNov.estimatedRevenue, mNov.collected, mNov.averageTicket, mNov.unclosed]);
ok(mNov.newClients === 2, "M: 2 pacientes nuevos (el de las 00:30 del 1 y el de las 23:30 del 30; no el de las 23:30 del 31 de octubre)", mNov.newClients);
ok(mNov.features.bell && mNov.features.clientImport && mNov.value.timelyCancellations === 1, "M: la campana, la importación y 1 cancelación con tiempo", [mNov.features, mNov.value]);
const yNov = of(nov, Y)!;
ok(yNov.growth === "new" && yNov.counts?.createdInPeriod === true && yNov.appointments === 2 && yNov.newClients === 1, "Y, creado en noviembre: «nuevo», con 2 citas y 1 paciente nuevo", yNov);
const wNov = of(nov, W)!;
ok(wNov.appointments === 1 && wNov.newClients === 1 && wNov.growth === "new", "W (Auckland): 1 cita y su paciente del 1 de noviembre en Auckland", wNov);
ok(
  same(
    {
      booked: nov.platform.booked,
      outcomes: nov.platform.outcomes,
      rates: nov.platform.rates,
      revenue: nov.platform.revenue,
      businessesWithAppointments: nov.platform.businessesWithAppointments,
      newBusinesses: nov.platform.newBusinesses,
      newClients: nov.platform.newClients,
      online: nov.platform.online,
      appointments: nov.platform.appointments,
    },
    {
      booked: 9,
      outcomes: { completed: 7, noShow: 1, cancelled: 1, unclosed: 1 },
      rates: { onlineRate: 0.1111, noShowRate: 0.125, cancelRate: 0.1, confirmRate: 1 },
      revenue: { estimated: 170, collected: 40, otherCurrency: 1 },
      businessesWithAppointments: 3,
      newBusinesses: 1,
      newClients: 4,
      online: 1,
      appointments: 10,
    },
  ),
  "la plataforma: 9 citas, cómo terminaron, las tasas con todas juntas, $170 en dólares (W va en euros: aparte) y 1 negocio nuevo",
  nov.platform,
);
const demand = nov.categories.find((category) => category.id === TYPE)?.demand;
const total = (items: { appointments: number }[] | undefined) => (items ?? []).reduce((sum, item) => sum + item.appointments, 0);
ok(
  demand !== undefined && total(demand.days) === 9 && total(demand.hours) === 9 && same(demand.days.map((d) => d.day), [...demand.days.map((d) => d.day)].sort()),
  "la demanda del tipo: las 9 citas por día de la semana y por hora, en orden",
  demand,
);

console.log("Octubre: lo de después no cuenta");
const oct = await buildSnapshot({ month: "2026-10" }, NOW);
ok(of(oct, Y) === undefined && of(oct, M)!.appointments === 3 && of(oct, M)!.newClients === 1, "octubre: sin Y (creado en noviembre); M con 3 citas y el paciente de las 23:30 del 31", of(oct, M));
ok(of(oct, W)!.newClients === 0, "W en octubre: su paciente del 31 a las 12:00 UTC ya es de noviembre en Auckland", of(oct, W)?.newClients);
ok(!of(oct, M)!.features.clientImport && !of(oct, M)!.features.bell, "la importación y el aviso de noviembre no cuentan en octubre", of(oct, M)?.features);

/* ------------------------------------------------- Diciembre, en curso ---- */

console.log("Diciembre (en curso) frente a los mismos días de noviembre");
const dec = await buildSnapshot({ month: "2026-12" }, NOW);
ok(dec.periodDays === 9 && dec.from === "2026-12-01" && dec.to === "2026-12-10" && dec.month?.partial === true, "del 1 al 9 de diciembre, «hasta hoy»", [dec.periodDays, dec.from, dec.to, dec.month]);
const mDec = of(dec, M)!;
ok(mDec.appointments === 2 && mDec.previousAppointments === 2 && mDec.growth === 0, "M: el 1 y el 9 (el 10 es hoy) frente al 1 y el 9 de noviembre (no el 10)", [mDec.appointments, mDec.previousAppointments, mDec.growth]);
ok(mDec.newClients === 1, "M: el paciente de las 00:10 del 1 de diciembre", mDec.newClients);
const wDec = of(dec, W)!;
ok(wDec.appointments === 1 && wDec.previousAppointments === 1 && wDec.growth === 0, "W: en Auckland ya es el 11, el 10 cuenta, frente al 1 al 10 de noviembre", [wDec.appointments, wDec.previousAppointments]);
const zDec = of(dec, Z)!;
ok(zDec !== undefined && zDec.growth === "new" && zDec.appointments === 1 && zDec.counts?.createdInPeriod === true, "Z, creado el 5: está y es «nuevo»", zDec);
ok(of(dec, Y)!.growth === 0 && of(dec, Y)!.counts?.createdInPeriod === false, "Y: sin citas en ninguno de los dos, 0 (ya no es nuevo)", of(dec, Y)?.growth);
ok(dec.platform.booked === 4 && dec.platform.businessesWithAppointments === 3 && dec.platform.newBusinesses === 1, "la plataforma: 4 citas, 3 negocios con citas y 1 nuevo", dec.platform);

console.log("Marzo frente a febrero");
const marPartial = await buildSnapshot({ month: "2026-03" }, ecuador("2026-03-31", "10:00"));
const mMarPartial = of(marPartial, M)!;
ok(
  mMarPartial.appointments === 2 && mMarPartial.previousAppointments === 2 && marPartial.month?.previousTo === "2026-03-01",
  "el 31 de marzo: el 1 y el 30 frente a febrero completo (el 1 y el 28)",
  [mMarPartial.appointments, mMarPartial.previousAppointments],
);
ok(of(marPartial, Y) === undefined && of(marPartial, Z) === undefined, "Y y Z todavía no existían");
const mar = await buildSnapshot({ month: "2026-03" }, NOW);
ok(of(mar, M)!.appointments === 3 && of(mar, M)!.previousAppointments === 2 && of(mar, M)!.growth === 0.5, "marzo cerrado: 3 frente a 2 (+50 %)", of(mar, M));

console.log("30 días sigue igual");
const last30 = await buildSnapshot(30, NOW);
ok(of(last30, M)!.appointments === 6 && of(last30, M)!.previousAppointments === 4 && last30.month === undefined, "M: del 10 de noviembre al 9 de diciembre, 6; del 11 de octubre al 9 de noviembre, 4", [of(last30, M)?.appointments, of(last30, M)?.previousAppointments]);

/* ---------------------------------------- Las cifras que no bajan ---- */

console.log("Volver a preparar un mes: lo que se borra con el tiempo no baja (RF-009)");
sql("delete from analytics_month_snapshots");
const first = await saveMonthSnapshot(await buildSnapshot({ month: "2026-11" }, ecuador("2026-12-01")));
ok(same(first.month?.incomplete, { bell: false, activity: false }), "preparado el 1 de diciembre, noviembre está completo", first.month?.incomplete);
// Se borran el aviso y la actividad (como a los 30 días y a los 5 meses) y la cita del 20 se cierra tarde.
sql(`delete from panel_notices where business_id = '${M.id}'`);
sql(`begin; set local agenda.audit_cleanup = 'on'; delete from audit_logs where business_id = '${M.id}'; commit;`);
sql(`update appointments set status = 'completed' where id = '${ids.nov20}'`);
const fresh = await buildSnapshot({ month: "2026-11" }, NOW);
ok(
  !of(fresh, M)!.features.bell && !of(fresh, M)!.features.clientImport && of(fresh, M)!.value.timelyCancellations === 0 && fresh.month?.incomplete.bell === true,
  "sin esos registros, la foto nueva los pierde (y la campana sale «incompleta»)",
  [of(fresh, M)?.features, of(fresh, M)?.value],
);
const saved = await saveMonthSnapshot(fresh);
const mSaved = of(saved, M)!;
ok(mSaved.features.bell && mSaved.features.clientImport && mSaved.value.timelyCancellations === 1, "al guardarla se quedan la campana, la importación y la cancelación con tiempo", [mSaved.features, mSaved.value]);
ok(mSaved.counts?.completed === 5 && mSaved.unclosed === 0 && mSaved.estimatedRevenue === 160, "y sí cuenta la cita que se cerró tarde (5 atendidas, $160)", mSaved);
ok(same(saved.month?.incomplete, { bell: false, activity: false }), "«incompleto» queda en false: una vez estuvo completo", saved.month?.incomplete);
ok(saved.platform.adoption.bell.businesses === 1 && saved.platform.outcomes?.unclosed === 0, "los totales de la plataforma, sumados otra vez", saved.platform);
ok(equal(await monthSnapshot("2026-11"), saved), "lo guardado es lo que devolvió");
const higher = { ...fresh, businesses: fresh.businesses.map((b) => (b.id === M.id ? { ...b, value: { ...b.value, timelyCancellations: 3 } } : b)) };
ok(of(keepPurged(saved, higher), M)!.value.timelyCancellations === 3, "si la nueva es mayor, queda la nueva");

console.log("Los días de un mes (spec 081)");
{
  const days = mNov.daily!;
  const filled = (values: number[]) => values.flatMap((value, index) => (value ? [[index + 1, value]] : []));
  ok(days.current.appointments.length === 30 && days.previous.appointments.length === 31, "30 días de noviembre frente a los 31 de octubre", [days.current.appointments.length, days.previous.appointments.length]);
  ok(days.current.appointments[0] === 1 && days.current.appointments[29] === 1 && days.previous.appointments[30] === 1, "cada cita en su día: el 1, el 30 y el 31 de octubre", [filled(days.current.appointments), filled(days.previous.appointments)]);
  ok(of(dec, M)!.daily!.current.appointments.length === 9 && of(dec, W)!.daily!.current.appointments.length === 10, "el mes en curso, hasta ayer en la zona de cada negocio");
  // Una foto de antes: sin los días y con una cifra que ya no saldría igual.
  sql(`update analytics_month_snapshots set data = jsonb_set(data, '{businesses}', (select jsonb_agg(b - 'daily') from jsonb_array_elements(data->'businesses') b))`);
  const { fillMonthDays } = await import("../src/services/analytics-daily.ts");
  ok((await fillMonthDays(pool, NOW, 24)) === 1 && (await fillMonthDays(pool, NOW, 24)) === 0, "a un mes ya preparado se le agregan una sola vez");
  ok(equal(await monthSnapshot("2026-11"), saved), "y ninguna otra cifra cambia");
}

console.log("Los suspendidos");
sql(`update businesses set status = 'suspended' where id = '${Y.id}'`);
const withoutY = (await monthSnapshot("2026-11"))!;
sql(`update businesses set status = 'active' where id = '${Y.id}'`);
ok(
  of(withoutY, Y) === undefined && withoutY.platform.booked === 7 && withoutY.platform.newBusinesses === 0 && withoutY.platform.businesses.active === 2,
  "un negocio suspendido después de preparar el mes sale enseguida, y los totales se suman sin él",
  withoutY.platform,
);
ok(equal(await monthSnapshot("2026-11"), saved), "al reactivarlo vuelve, tal como estaba");

/* ---------------------------------------------------------- El cron ---- */

console.log("El cron: los meses");
sql("delete from analytics_month_snapshots");
const months = () => sql("select to_char(month, 'YYYY-MM') from analytics_month_snapshots order by month").split("\n").filter(Boolean);
const preparedAt = (month: string) => sql(`select computed_at from analytics_month_snapshots where month = '${month}-01'`);
let run = await refreshMonths({ now: NOW });
ok(same(run, { prepared: 11, pending: 0 }), "la primera pasada: de febrero (la primera cita de un negocio activo) a diciembre, 11 meses", run);
ok(months()[0] === "2026-02" && months().length === 11 && months().at(-1) === "2026-12", "sin julio de 2025: las citas de H no cuentan, está suspendido", months());

console.log("«Mes a mes»");
let series: AnalyticsMonths = await monthsSeries(NOW);
ok(series.available.length === 11 && series.available[0] === "2026-12" && series.available.at(-1) === "2026-02", "el selector: los 11 meses con foto, del más reciente al más viejo", series.available);
ok(
  series.series.length === 11 && series.series[0].month === "2026-02" && series.series.every((point) => point.status === "ready"),
  "la serie: de febrero (el primero con foto) a diciembre",
  series.series.map((point) => [point.month, point.status]),
);
const point = (month: string) => series.series.find((p) => p.month === month)!;
ok(point("2026-12").partial && !point("2026-11").partial, "diciembre «hasta hoy»; noviembre, cerrado");
ok(point("2026-02").totals?.booked === 2 && point("2026-03").totals?.booked === 3 && point("2026-06").totals?.booked === 0 && point("2026-10").totals?.booked === 3, "las citas de cada mes", series.series.map((p) => [p.month, p.totals?.booked]));
const novSnapshot = (await monthSnapshot("2026-11"))!;
ok(
  same(point("2026-11").totals, {
    booked: 9,
    online: 1,
    rates: { onlineRate: 0.1111, noShowRate: 0.1111, cancelRate: 0.1, confirmRate: 1 },
    revenue: { estimated: 210, collected: 40, otherCurrency: 1 },
    businessesWithAppointments: 3,
    newBusinesses: 1,
    newClients: 4,
  }),
  "noviembre: 9 citas, las tasas, $210 en dólares, 3 negocios con citas, 1 nuevo y 4 pacientes nuevos",
  point("2026-11").totals,
);
ok(
  point("2026-11").totals?.booked === novSnapshot.platform.booked &&
    equal(point("2026-11").totals?.rates, novSnapshot.platform.rates) &&
    equal(point("2026-11").totals?.revenue, novSnapshot.platform.revenue),
  "las mismas cifras que la foto del mes («Comparar»)",
);
ok(equal(point("2026-11").businesses, { [M.id]: 6, [Y.id]: 2, [W.id]: 1 }), "las citas de cada negocio (la línea de su hoja)", point("2026-11").businesses);
sql(`update businesses set status = 'suspended' where id = '${Y.id}'`);
series = await monthsSeries(NOW);
sql(`update businesses set status = 'active' where id = '${Y.id}'`);
ok(point("2026-11").totals?.booked === 7 && !(Y.id in point("2026-11").businesses), "un suspendido sale de todos los meses", point("2026-11"));

console.log("El cron: una vez por día");
const novAt = preparedAt("2026-11");
run = await refreshMonths({ now: new Date(NOW.getTime() + 3_600_000) });
ok(same(run, { prepared: 0, pending: 0 }) && preparedAt("2026-11") === novAt && months().length === 11, "una hora después no repite nada", run);
const octAt = preparedAt("2026-10");
run = await refreshMonths({ now: new Date("2026-12-11T16:00:00Z") });
ok(same(run, { prepared: 2, pending: 0 }) && preparedAt("2026-11") !== novAt && preparedAt("2026-10") === octAt, "al día siguiente, noviembre y diciembre otra vez (no octubre)", run);
sql("delete from analytics_month_snapshots where month = '2026-06-01'");
series = await monthsSeries(new Date("2026-12-11T16:00:00Z"));
ok(point("2026-06").status === "pending" && point("2026-06").totals === null && !series.available.includes("2026-06"), "un mes sin foto en medio: «pendiente», y no sale en el selector", point("2026-06"));

console.log("El cron: el día 1");
const jan1 = ecuador("2027-01-01");
run = await refreshMonths({ now: jan1 });
ok(same(run, { prepared: 2, pending: 0 }) && !months().includes("2027-01") && months().includes("2026-06"), "el 1 de enero: diciembre (ya cerrado) y junio, que faltaba; enero todavía no", [run, months()]);
series = await monthsSeries(jan1);
ok(
  series.series.length === 12 &&
    series.series[0].month === "2026-02" &&
    same(point("2027-01"), {
      month: "2027-01",
      status: "ready",
      partial: true,
      computedAt: null,
      totals: { booked: 0, online: 0, rates: { onlineRate: null, noShowRate: null, cancelRate: null, confirmRate: null }, revenue: { estimated: 0, collected: 0, otherCurrency: 0 }, businessesWithAppointments: 0, newBusinesses: 0, newClients: 0 },
      businesses: {},
    }),
  "los 12 meses: enero en cero, «hasta hoy»",
  point("2027-01"),
);
ok(!point("2026-12").partial && point("2026-12").status === "ready", "diciembre ya cerrado");

console.log("El cron: los meses pasados, 24 por pasada");
appointment(M, m[2], { date: "2023-11-15", status: "completed" });
run = await refreshMonths({ now: ecuador("2027-01-02") });
ok(same(run, { prepared: 26, pending: 3 }), "desde noviembre de 2023 faltan 27: prepara 24 y los 2 de cada día", run);
ok(months().includes("2023-11") && months().includes("2025-10") && !months().includes("2025-11"), "del más viejo al más reciente", months().slice(0, 26));
run = await refreshMonths({ now: ecuador("2027-01-03") });
ok(same(run, { prepared: 5, pending: 0 }) && months().length === 39, "al día siguiente, los 3 que faltaban: 39 meses, de noviembre de 2023 a enero de 2027", [run, months().length]);
run = await refreshMonths({ now: ecuador("2027-01-03", "08:00"), force: true });
ok(same(run, { prepared: 39, pending: 0 }) && months().length === 39, "con force (npm run analytics:refresh), todos otra vez, sin duplicar", run);

console.log("refreshAnalytics y el registro del cron");
let refresh = await refreshAnalytics({ now: ecuador("2027-01-04", "05:59") });
ok(refresh.status === "early" && refresh.months === undefined, "antes de las 06:00, nada (tampoco los meses)", refresh);
refresh = await refreshAnalytics({ now: ecuador("2027-01-04", "06:00") });
ok(refresh.status === "prepared" && same(refresh.months, { prepared: 2, pending: 0 }), "a las 06:00, las de 30 y 90 días y los dos meses de cada día", refresh);
const line = (months?: { prepared: number; pending: number; failed?: true }) =>
  describeAnalyticsLine({ analytics: { status: "prepared", businesses: 3, purged: 0, months } } as Parameters<typeof describeAnalyticsLine>[0]);
ok(line({ prepared: 2, pending: 0 }) === " · analítica: preparada (3 negocios), meses: 2 preparados", "«meses: 2 preparados»", line({ prepared: 2, pending: 0 }));
ok(line({ prepared: 24, pending: 1 }) === " · analítica: preparada (3 negocios), meses: 24 preparados, 1 pendiente para mañana", "«24 preparados, 1 pendiente para mañana»", line({ prepared: 24, pending: 1 }));
ok(line({ prepared: 0, pending: 0, failed: true }).endsWith(", meses: fallaron (se reintentan en la próxima pasada)"), "si fallan, lo dice");
ok(line({ prepared: 0, pending: 0 }) === " · analítica: preparada (3 negocios)" && line() === " · analítica: preparada (3 negocios)", "sin nada que decir de los meses, nada");

/* ---------------------------------------------------------- La API ---- */

console.log("GET /api/admin/analytics?month= y /analytics/months");
for (const bad of ["2026-13", "noviembre", "2026-1", "2026-00"]) {
  const r = await admin("GET", `/admin/analytics?month=${bad}`);
  ok(r.status === 400 && r.body.error.code === "validation", `«${bad}»: 400`, r.body);
}
let r = await admin("GET", "/admin/analytics?month=2999-01");
ok(r.status === 400 && r.body.error.message === "Ese mes todavía no empieza.", "un mes que no empieza: 400", r.body);
r = await admin("GET", "/admin/analytics?month=2020-01");
ok(r.status === 200 && same(r.body, { snapshot: null }), "un mes sin foto: { snapshot: null }", r.body);
r = await admin("GET", "/admin/analytics?month=2026-11");
const fromApi = r.body.snapshot as AnalyticsSnapshot;
ok(r.status === 200 && fromApi.month?.month === "2026-11" && of(fromApi, M)?.appointments === 6, "la foto de noviembre", fromApi?.month);
r = await admin("GET", "/admin/analytics/months");
const fromMonths = r.body as AnalyticsMonths;
const realMonth = getZonedNow(ZONE).date.slice(0, 7);
ok(
  r.status === 200 && fromMonths.available.includes("2026-11") && fromMonths.available.includes("2023-11") && fromMonths.series.at(-1)?.month === realMonth && fromMonths.series.length <= 12,
  "«Mes a mes»: los meses con foto y los últimos 12, hasta el mes de hoy",
  [fromMonths.available?.length, fromMonths.series?.at(-1)],
);

/* -------------------------------------------------------- Privacidad ---- */

console.log("Privacidad: las fotos de los meses no tienen datos de pacientes");
const photos = JSON.stringify((await pool.query("select data from analytics_month_snapshots")).rows) + JSON.stringify(fromMonths) + JSON.stringify(fromApi);
const patients = sql("select name || '|' || email || '|' || phone || '|' || document_id from clients").split("\n").map((row) => row.split("|"));
const leaks = patients.flatMap((fields) => fields.filter((value) => value.trim().length >= 4 && photos.includes(value)));
ok(patients.length > 10 && leaks.length === 0, `ni nombres, ni emails, ni teléfonos, ni cédulas de los ${patients.length} pacientes`, leaks.slice(0, 5));
ok(!photos.includes("Paciente Secreto") && !photos.includes("@paciente.ec"), "ni los pacientes de prueba");

await pool.end();
done("de la analítica por mes");
