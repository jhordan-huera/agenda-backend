// «Pacientes e ingresos» de la analítica del super admin (spec 084), con cifras contadas a mano y un «hoy» fijo, el 10 de diciembre de 2026:
// los registrados y su total mes a mes, quién ha vuelto, quién venía por primera vez, los que van juntos a una cita, lo ganado por
// servicio, los bordes de cada periodo, otra zona horaria, los suspendidos, la pasada del cron (una vez al día, y las fotos de antes la
// sueltan), la ruta y la privacidad.
import { businessInput } from "./helpers/business.mjs";
import { cedulaFor } from "./helpers/cedula.mjs";
import { checks, login, sql } from "./helpers/harness.ts";
import type { BusinessPatients, PatientsPeriod } from "../src/shared/types/index.ts";

const { ok, done } = checks();
const { buildPatients, readPatients, refreshPatients } = await import("../src/services/analytics-patients.ts");
const { buildSnapshot, latestSnapshot, saveSnapshot } = await import("../src/services/analytics-service.ts");
const { pool } = await import("../src/core/db/pool.ts");
const { minutesToTime } = await import("../src/shared/lib/time.ts");

/** 10 de diciembre de 2026, 11:00 en Ecuador. */
const NOW = new Date("2026-12-10T16:00:00Z");
const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

const admin = await login("admin@demo.com");
const owner = await login("ricardo@demo.com");
ok((await owner("GET", "/admin/analytics/patients")).status === 403, "un propietario recibe 403");

// Sólo los negocios de abajo.
sql("update businesses set status = 'suspended'");
sql("delete from analytics_snapshots");
let seq = 0;

async function createBiz(key: string, timezone = "America/Guayaquil") {
  const r = await admin(
    "POST",
    "/admin/businesses",
    businessInput({ name: `Pacientes ${key}`, slug: `pacientes-${key.toLowerCase()}`, services: [{ name: "Consulta", durationMinutes: 30, price: 30 }] }),
  );
  if (r.status !== 200) throw new Error(`No se pudo crear ${key}: ${JSON.stringify(r.body)}`);
  const id: string = r.body.business.id;
  sql(`update businesses set timezone = '${timezone}', created_at = '2026-09-01' where id = '${id}'`);
  return {
    id,
    professional: sql(`select id from professionals where business_id = '${id}' limit 1`),
    service: sql(`select id from services where business_id = '${id}' limit 1`),
  };
}
type Biz = Awaited<ReturnType<typeof createBiz>>;

function patient(biz: Biz, createdAt: string, source = "dashboard"): string {
  seq++;
  return sql(
    `insert into clients (business_id, name, email, phone, document_id, source, created_at)
     values ('${biz.id}', 'Paciente Secreto ${seq}', 'secreto${seq}@paciente.ec', '0987${String(seq).padStart(6, "0")}', '${cedulaFor(`pacientes-${seq}`)}', '${source}', '${createdAt}')
     returning id`,
  ).split("\n")[0];
}

let slot = 0;
function visit(biz: Biz, client: string, date: string, status = "completed", { price = 30, online = false, service = biz.service } = {}): string {
  const start = 7 * 60 + (slot++ % 20) * 30;
  return sql(
    `insert into appointments (business_id, client_id, service_id, professional_id, date, start_time, end_time, status, price, source)
     values ('${biz.id}', '${client}', '${service}', '${biz.professional}', '${date}', '${minutesToTime(start)}', '${minutesToTime(start + 25)}', '${status}', ${price},
             '${online ? "booking_page" : "dashboard"}') returning id`,
  ).split("\n")[0];
}

const A = await createBiz("A");
const evaluation = sql(
  `insert into services (business_id, name, duration_minutes, price) values ('${A.id}', 'Evaluación', 30, 200) returning id`,
).split("\n")[0];
// Ana: 3 visitas (oct, nov, dic). Beto: 2 en noviembre. Caro: una, acompañando a Beto. Dani: no asistió. Eva: registrada hoy, con cita por venir.
// Fede: importado en agosto, antes de la primera cita; sin citas.
const ana = patient(A, "2026-10-05 10:00-05");
const beto = patient(A, "2026-11-01 00:30-05");
const caro = patient(A, "2026-11-30 23:30-05");
const dani = patient(A, "2026-11-10 10:00-05");
const eva = patient(A, "2026-12-10 09:00-05");
patient(A, "2026-08-01 10:00-05", "import");
visit(A, ana, "2026-10-31", "completed", { online: true });
visit(A, ana, "2026-11-01");
visit(A, ana, "2026-12-09", "completed", { price: 0 });
visit(A, beto, "2026-11-12", "completed", { price: 200, service: evaluation });
const together = visit(A, beto, "2026-11-20");
sql(`insert into appointment_clients (appointment_id, client_id, business_id) values ('${together}', '${caro}', '${A.id}')`);
visit(A, dani, "2026-11-25", "no_show");
visit(A, dani, "2026-11-26", "cancelled", { online: true });
// Hoy no cuenta en las cifras, pero sí como próxima cita.
visit(A, eva, "2026-12-10", "confirmed");
visit(A, ana, "2026-12-17", "pending");
visit(A, dani, "2026-12-18", "cancelled");

// En Auckland ya es el 11: la cita del 10 cuenta.
const Z = await createBiz("Z", "Pacific/Auckland");
visit(Z, patient(Z, "2026-12-09 10:00-05"), "2026-12-10");
const S = await createBiz("S");
visit(S, patient(S, "2026-11-01 10:00-05"), "2026-11-05");
sql(`update businesses set status = 'suspended' where id = '${S.id}'`);

console.log("Las cifras");
const built = await buildPatients(NOW);
const a = built.businesses.find((business) => business.id === A.id)!;
const figures = (period: PatientsPeriod) => a.periods[period];
ok(a.registered === 6, "registrados: todos, también el importado y el de hoy", a.registered);
ok(a.upcoming === 2, "con próxima cita: pendiente o confirmada, sin la cancelada", a.upcoming);
const all = figures("all");
ok(all.registered === 6 && all.attended === 3 && all.returned === 2, "desde el inicio: 3 atendidos y 2 han vuelto", all);
ok(same(all.visits, [1, 2, 0, 0]), "cuántas veces vinieron: una vez 1, de 2 a 3 veces 2", all.visits);
ok(all.completed === 5 && all.revenue === 290 && all.noShow === 1 && all.cancelled === 1, "5 atendidas, $290, una inasistencia y una cancelada", all);
ok(all.booked === 6 && all.online === 1, "las reservas online, sin la cancelada", all);
ok(same(all.services, [{ name: "Evaluación", completed: 1, revenue: 200 }, { name: "Consulta", completed: 4, revenue: 90 }]), "por servicio, de más a menos", all.services);
ok(all.demand.reduce((total, item) => total + item.appointments, 0) === 6, "la demanda suma las citas sin canceladas", all.demand);
const november = figures("2026-11");
ok(november.attended === 3 && november.returned === 2 && november.revenue === 260, "noviembre: los bordes del mes, y vuelve quien ya había venido", november);
ok(figures("2026-12").completed === 1 && figures("2026-12").returned === 1, "diciembre va hasta ayer", figures("2026-12"));
ok(figures("30").completed === 3 && figures("90").completed === 5, "30 y 90 días", [figures("30"), figures("90")]);
ok(
  same(a.months, [
    { month: "2026-10", registered: 1, totalRegistered: 2, firstTime: 1, returning: 0, completed: 1, revenue: 30 },
    { month: "2026-11", registered: 3, totalRegistered: 5, firstTime: 2, returning: 1, completed: 3, revenue: 260 },
    { month: "2026-12", registered: 1, totalRegistered: 6, firstTime: 0, returning: 1, completed: 1, revenue: 0 },
  ]),
  "mes a mes: los de antes del primer mes están en el total y los de hoy en el mes en curso",
  a.months,
);
ok(built.businesses.find((business) => business.id === Z.id)?.periods.all.completed === 1, "cada negocio, en su zona horaria");
ok(!built.businesses.some((business) => business.id === S.id), "los suspendidos no están");
ok(
  same(a.days, [
    ["2026-08-01", 1, 0, 0, 0],
    ["2026-10-05", 1, 0, 0, 0],
    ["2026-10-31", 0, 1, 30, 1],
    ["2026-11-01", 1, 1, 30, 0],
    ["2026-11-10", 1, 0, 0, 0],
    ["2026-11-12", 0, 1, 200, 0],
    ["2026-11-20", 0, 1, 30, 0],
    ["2026-11-30", 1, 0, 0, 0],
    ["2026-12-09", 0, 1, 0, 0],
    ["2026-12-10", 1, 0, 0, 0],
  ]),
  "día por día: sin los que no tienen nada, y de hoy sólo los registros",
  a.days,
);

console.log("La pasada del cron");
ok((await refreshPatients({ now: NOW })) === "waiting", "sin la foto de hoy, espera");
ok((await readPatients("all")) === null, "y la página dice que todavía no hay");
await saveSnapshot(await buildSnapshot(30, NOW), "2026-12-10");
ok((await refreshPatients({ now: NOW })) === "prepared", "con la foto, las prepara");
ok((await refreshPatients({ now: NOW })) === "ready", "una sola vez al día");
ok(!("patients" in (await latestSnapshot(30))!), "no van en la foto de las otras pestañas");
const TOMORROW = new Date(NOW.getTime() + 86_400_000);
await saveSnapshot(await buildSnapshot(30, TOMORROW), "2026-12-11");
ok((await readPatients("all"))?.computedAt === NOW.toISOString(), "hasta la nueva preparación se ven las de ayer");
await refreshPatients({ now: TOMORROW });
ok(sql("select count(*) from analytics_snapshots where data ? 'patients'") === "1", "las de ayer se sueltan al preparar las de hoy");

for (const period of ["all", "30", "90", "2026-10", "2026-11", "2026-12"] as const) {
  const read = (await readPatients(period))!;
  const b = read.businesses.find((business) => business.id === A.id)!;
  const sum = [1, 2, 3, 4].map((index) => b.days.reduce((total, day) => total + Number(day[index]), 0));
  const f = b.figures!;
  ok(same(sum, [f.registered, f.completed, f.revenue, f.online]), `los días suman lo mismo que las cifras (${period})`, [sum, f, b.days, read.from, read.to]);
}
const range = (await readPatients("2026-11"))!;
ok(range.from === "2026-11-01" && range.to === "2026-12-01" && (await readPatients("all"))!.from === "2026-08-01", "desde y hasta de cada periodo", range);
sql("update analytics_snapshots set data = jsonb_set(data, '{patients,version}', '1') where data ? 'patients'");
ok((await refreshPatients({ now: TOMORROW })) === "prepared", "una preparación de una versión anterior se vuelve a hacer");

console.log("La ruta");
const response = await admin("GET", "/admin/analytics/patients?period=2026-11");
const mine = (response.body.patients?.businesses as BusinessPatients[] | undefined)?.find((business) => business.id === A.id);
ok(response.status === 200 && mine?.figures?.revenue === 260 && mine.name === "Pacientes A", "un mes, con el nombre del negocio", response.body);
ok(!("periods" in (mine ?? {})), "sólo viaja el periodo pedido");
const unknown = await admin("GET", "/admin/analytics/patients?period=2020-01");
ok(unknown.status === 200 && unknown.body.patients.businesses.every((business: BusinessPatients) => business.figures === null), "un mes sin preparar llega vacío");
ok((await admin("GET", "/admin/analytics/patients?period=7")).status === 400, "un periodo que no existe da 400");
sql(`update businesses set status = 'suspended' where id = '${Z.id}'`);
ok((await readPatients("all"))?.businesses.length === 1, "un negocio suspendido sale al momento");
ok(!/Secreto|secreto|paciente\.ec|0987/.test(sql("select string_agg(data::text, '') from analytics_snapshots")), "ningún dato de un paciente queda guardado");

await pool.end();
done();
