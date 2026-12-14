// Completada es pagada (spec 065): completar una cita la deja pagada desde la ficha, «Cerrar todas», la creación y
// la edición, con el origen «al completarla» y su entrada en la actividad. Salir de Completada («Corregir estado»)
// quita el pago que no puso nadie a mano. Para el paciente, sólo el pago puesto a mano está confirmado: con el otro
// sigue viendo las cuentas. La migración 066 marca las completadas de antes, con una entrada por negocio, y se puede
// deshacer. Las fechas son de los últimos días (dentro de «Tu cita» y después de PENDING_PAYMENTS_SINCE) y a horas de
// la noche, sin chocar con los datos demo. Datos ficticios.
import { readFileSync } from "node:fs";
import { cedulaFor } from "./helpers/cedula.mjs";
import { agent, checks, count, login, sql } from "./helpers/harness.ts";
import { addDaysISO, durationInMinutes } from "../src/shared/lib/time.ts";
import type { Appointment, ClientActivity } from "../src/shared/types/index.ts";

const { ok, done } = checks();

let ipSeq = 0;
const as = (email: string) => login(email, { ip: `198.51.100.${(ipSeq++ % 250) + 1}` });
type Browser = Awaited<ReturnType<typeof as>>;

const tag = Date.now().toString(36);
const startedAt = sql("select now()");

/* ======================================================================================== */
console.log("La Clínica Dental Sonrisa: el propietario y Recepción");
const ricardo = await as("ricardo@demo.com"); // propietario
const elena = await as("elena@demo.com"); // Recepción
const dental: string = ricardo.session.businessId;
const B = `/businesses/${dental}`;
const ricardoAgenda = sql(
  `select id from professionals where business_id = '${dental}' and user_id = (select id from users where email = 'ricardo@demo.com')`,
);
const service = sql(`select id from services where business_id = '${dental}' and name = 'Consulta odontológica'`);
const zone = sql(`select timezone from businesses where id = '${dental}'`);
const today = sql(`select (now() at time zone '${zone}')::date`);
ok(Boolean(ricardoAgenda && service && zone), "la agenda, el servicio y la zona", { ricardoAgenda, service, zone });
// La página de pago necesita cuentas en la agenda: si la demo no le puso, se copian las de otra.
sql(
  `update professionals set bank_accounts = (select bank_accounts from professionals where jsonb_array_length(bank_accounts) > 0 limit 1)
    where id = '${ricardoAgenda}' and coalesce(jsonb_array_length(bank_accounts), 0) = 0`,
);

let seq = 0;
const patient = (name: string) => {
  const email = `pagada.${++seq}.${tag}@example.com`;
  return sql(
    `insert into clients (business_id, name, document_id, email, phone)
     values ('${dental}', '${name}', '${cedulaFor(email)}', '${email}', '') returning id`,
  ).split("\n")[0];
};
const day = (offset: number) => addDaysISO(today, offset);
let minute = 0;
/** Una cita creada directamente en la base, de hace unos días y a una hora de la noche. */
const appointment = (input: { clientId: string; status?: string; price?: number; paid?: "manual" | "completion" | "backfill"; date?: string }) => {
  minute += 20;
  const start = `${String(19 + Math.floor(minute / 60)).padStart(2, "0")}:${String(minute % 60).padStart(2, "0")}`;
  const origin = input.paid && input.paid !== "manual" ? `'${input.paid}'` : "null";
  return sql(
    `insert into appointments (business_id, client_id, service_id, professional_id, date, start_time, end_time, status, price,
                               paid_at, paid_origin, notes, source)
     values ('${dental}', '${input.clientId}', '${service}', '${ricardoAgenda}', '${input.date ?? day(-2)}',
             '${start}', '${start}'::time + interval '15 minutes', '${input.status ?? "confirmed"}', ${input.price ?? 25},
             ${input.paid ? "now() - interval '3 days'" : "null"}, ${origin}, 'Primera nota', 'dashboard')
     returning id`,
  ).split("\n")[0];
};
const paymentOf = (id: string) =>
  sql(`select coalesce(to_char(paid_at, 'YYYY-MM-DD HH24:MI:SS.US'), 'sin pagar') || '|' || coalesce(paid_origin, 'a mano') from appointments where id = '${id}'`);
const isPaid = (id: string) => sql(`select paid_at is not null from appointments where id = '${id}'`) === "t";
const originOf = (id: string) => sql(`select coalesce(paid_origin, '') from appointments where id = '${id}'`);
/** Las entradas de la actividad de esa cita desde que empezó la prueba: "acción|resumen". */
const auditOf = (id: string) =>
  sql(
    `select coalesce(string_agg(action || '|' || summary, E'\\n' order by created_at, action), '') from audit_logs
      where entity_id = '${id}' and created_at >= '${startedAt}'`,
  )
    .split("\n")
    .filter(Boolean);
const hasEntry = (id: string, action: string, text: string) => auditOf(id).some((line) => line.startsWith(`${action}|`) && line.includes(text));
const getAppointment = async (id: string): Promise<Appointment> => (await ricardo("GET", `${B}/appointments/${id}`)).body;
const setStatus = (browser: Browser, id: string, status: string) => browser("PATCH", `${B}/appointments/${id}/status`, { status, notify: false });
const setPaid = (browser: Browser, id: string, paid: boolean) => browser("PATCH", `${B}/appointments/${id}/payment`, { paid });
const correct = (id: string, status: string) =>
  ricardo("POST", `${B}/appointments/${id}/correct-status`, {
    status,
    reason: "Se marcó como completada por error.",
    notify: false,
    ...(status === "cancelled" ? { cancelReason: "patient_notified" } : {}),
  });
/** Lo que manda «Editar» con la cita tal como está (y los cambios que se pidan). */
const formOf = (a: Appointment, patch: Record<string, unknown> = {}) => ({
  clientId: a.clientId,
  extraClientIds: a.extraClientIds,
  serviceId: a.serviceId,
  professionalId: a.professionalId,
  date: a.date,
  startTime: a.startTime,
  durationMinutes: durationInMinutes(a.startTime, a.endTime),
  price: a.price,
  status: a.status,
  notes: a.notes,
  homeVisit: a.homeVisit,
  isVirtual: a.isVirtual,
  ...patch,
});
const pendingOf = async (clientId: string) => {
  const rows: ClientActivity[] = (await ricardo("GET", `${B}/clients/activity`)).body;
  return rows.find((row) => row.clientId === clientId)?.pendingCount ?? 0;
};
const tokenOf = (id: string) => sql(`select payment_token from appointments where id = '${id}'`);
const anonymous = agent();
const visitor = (path: string) => anonymous("GET", path);

/* ======================================================================================== */
console.log("\nCompletar desde la ficha la deja pagada (historia 1)");
const ana = patient("Ana Pagada");
const fromSheet = appointment({ clientId: ana });
let r = await setStatus(elena, fromSheet, "completed");
ok(r.status === 200 && r.body.status === "completed" && r.body.paidAt !== null && r.body.paidOrigin === "completion", "Recepción la completa y queda pagada, al completarla", r.body);
ok(hasEntry(fromSheet, "appointment.completed", "Marcó como completada"), "la actividad tiene el cambio de estado", auditOf(fromSheet));
ok(hasEntry(fromSheet, "appointment.paid", "Marcó como pagada la cita de Ana Pagada") && hasEntry(fromSheet, "appointment.paid", "al completarla"), "y el pago, «al completarla»", auditOf(fromSheet));
ok((await pendingOf(ana)) === 0, "no sale en «Por cobrar»");

const free = appointment({ clientId: ana, price: 0 });
r = await setStatus(ricardo, free, "completed");
ok(r.status === 200 && r.body.paidOrigin === "completion", "con precio 0 también queda pagada", r.body);

const prepaid = appointment({ clientId: ana, paid: "manual" });
const prepaidBefore = paymentOf(prepaid);
r = await setStatus(ricardo, prepaid, "completed");
ok(r.status === 200 && paymentOf(prepaid) === prepaidBefore && originOf(prepaid) === "", "una ya pagada a mano conserva su pago y su fecha", paymentOf(prepaid));
ok(!auditOf(prepaid).some((line) => line.startsWith("appointment.paid|")), "sin una segunda entrada de pago", auditOf(prepaid));

/* ======================================================================================== */
console.log("\n«Cerrar todas», la creación y la edición");
const bruno = patient("Bruno Pagado");
const closeA = appointment({ clientId: bruno, date: day(-3) });
const closeB = appointment({ clientId: bruno, date: day(-3) });
r = await ricardo("POST", `${B}/appointments/close-all`, { status: "completed", ids: [closeA, closeB], notify: false });
ok(r.status === 200 && r.body.closed === 2, "«Cerrar todas» cierra las dos", r.body);
ok(originOf(closeA) === "completion" && originOf(closeB) === "completion", "y las dos quedan pagadas al completarlas", [paymentOf(closeA), paymentOf(closeB)]);
ok(hasEntry(closeA, "appointment.paid", "al completarla") && hasEntry(closeB, "appointment.paid", "al completarla"), "cada una con su entrada");

const template = await getAppointment(closeA);
r = await ricardo("POST", `${B}/appointments`, formOf(template, { date: day(-4), startTime: "22:30", durationMinutes: 15, status: "completed", notes: "" }));
const created = r.body as Appointment;
ok(r.status === 200 && created.status === "completed" && created.paidOrigin === "completion" && created.paidAt !== null, "una cita registrada ya Completada queda pagada", r.body);
ok(hasEntry(created.id, "appointment.created", "Creó la cita") && hasEntry(created.id, "appointment.paid", "al completarla"), "con la creación y el pago en la actividad", auditOf(created.id));

const toEdit = appointment({ clientId: bruno, date: day(-5) });
r = await ricardo("PUT", `${B}/appointments/${toEdit}`, formOf(await getAppointment(toEdit), { status: "completed" }));
ok(r.status === 200 && r.body.status === "completed" && r.body.paidOrigin === "completion", "pasar a Completada desde «Editar» la deja pagada", r.body);

/* ======================================================================================== */
console.log("\n«Quitar el pago» y «Marcar como pagada»");
r = await setPaid(ricardo, toEdit, false);
ok(r.status === 200 && r.body.paidAt === null && !r.body.paidOrigin, "«Quitar el pago» la deja sin pagar", r.body);
ok(hasEntry(toEdit, "appointment.payment_cleared", "Quitó el pago"), "con su entrada", auditOf(toEdit));
ok((await pendingOf(bruno)) === 1, "y vuelve a «Por cobrar»");
r = await ricardo("PUT", `${B}/appointments/${toEdit}`, formOf(await getAppointment(toEdit), { notes: "Nota corregida" }));
ok(r.status === 200 && r.body.notes === "Nota corregida" && !isPaid(toEdit), "editar la nota de la completada no le vuelve a poner el pago", r.body);

r = await setPaid(ricardo, closeA, true);
ok(r.status === 200 && r.body.paidAt !== null && !r.body.paidOrigin, "«Marcar como pagada» sobre un pago puesto al completar lo deja a mano", r.body);
ok(
  auditOf(closeA).filter((line) => line.startsWith("appointment.paid|")).length === 2 && hasEntry(closeA, "appointment.paid", "Marcó como pagada la cita de Bruno Pagado ("),
  "y deja su entrada: ahora el paciente ve «Pago confirmado»",
  auditOf(closeA),
);
const entriesBefore = auditOf(closeA).length;
r = await setPaid(ricardo, closeA, true);
ok(r.status === 200 && auditOf(closeA).length === entriesBefore, "marcarla otra vez no repite la entrada", auditOf(closeA));

/* ======================================================================================== */
console.log("\nSalir de Completada (historia 2)");
const carla = patient("Carla Corrige");
const wrong = appointment({ clientId: carla });
await setStatus(ricardo, wrong, "completed");
sql(`update appointments set receipt_at = now() where id = '${wrong}'`);
r = await correct(wrong, "no_show");
ok(r.status === 200 && r.body.status === "no_show" && r.body.paidAt === null && !r.body.paidOrigin, "corregir a «No asistió» quita el pago puesto al completar", r.body);
ok(hasEntry(wrong, "appointment.payment_cleared", "al cambiar su estado"), "y la actividad lo dice", auditOf(wrong));
ok(sql(`select receipt_at is not null from appointments where id = '${wrong}'`) === "t", "el comprobante sigue en la cita");
r = await setStatus(ricardo, wrong, "completed");
ok(r.status === 200 && r.body.paidOrigin === "completion", "completarla de nuevo vuelve a pagarla", r.body);

const handPaid = appointment({ clientId: carla, paid: "manual" });
await setStatus(ricardo, handPaid, "completed");
const handPaidBefore = paymentOf(handPaid);
r = await correct(handPaid, "cancelled");
ok(r.status === 200 && r.body.status === "cancelled" && paymentOf(handPaid) === handPaidBefore, "un pago puesto a mano se conserva al corregir", paymentOf(handPaid));
ok(!auditOf(handPaid).some((line) => line.startsWith("appointment.payment_cleared|")), "sin entrada de pago quitado", auditOf(handPaid));

const old = appointment({ clientId: carla, status: "completed", paid: "backfill" });
r = await correct(old, "no_show");
ok(r.status === 200 && r.body.paidAt === null && !r.body.paidOrigin, "uno de las completadas de antes también se quita", r.body);

/* ======================================================================================== */
console.log("\nLo que ve el paciente (historia 4)");
const diego = patient("Diego Paciente");
const visit = appointment({ clientId: diego, price: 30 });
await setStatus(ricardo, visit, "completed");
r = await visitor(`/public/payments/${tokenOf(visit)}`);
ok(r.status === 200 && r.body.paid === false && r.body.bankAccounts.length > 0, "con el pago puesto al completar, la página de pago sigue con las cuentas", r.body);
r = await visitor(`/public/appointments/${tokenOf(visit)}`);
ok(r.status === 200 && r.body.payment === true, "y «Tu cita» también", r.body);
r = await anonymous("POST", `/public/payments/${tokenOf(visit)}/receipts`, { fileName: "transferencia.png", contentType: "image/png", sizeBytes: 2000 });
ok(r.status === 200 && r.body.upload?.method === "PUT", "y puede subir el comprobante", r.body);
await setPaid(ricardo, visit, true);
r = await visitor(`/public/payments/${tokenOf(visit)}`);
ok(r.status === 200 && r.body.paid === true, "con el pago puesto a mano, «Pago confirmado»", r.body);
r = await visitor(`/public/appointments/${tokenOf(visit)}`);
ok(r.status === 200 && r.body.payment === false, "y «Tu cita» ya no muestra las cuentas", r.body);

/* ======================================================================================== */
console.log("\nLas completadas de antes: la migración 066 (historia 3)");
const migration = readFileSync(new URL("../db/migrations/066_completada_es_pagada.sql", import.meta.url), "utf8").replace(/--.*$/gm, "");
const eva = patient("Eva Antes");
const beforeA = appointment({ clientId: eva, status: "completed", date: day(-6) });
const midnight = sql(
  `insert into appointments (business_id, client_id, service_id, professional_id, date, start_time, end_time, status, price, source)
   values ('${dental}', '${eva}', '${service}', '${ricardoAgenda}', '${day(-7)}', '23:45', '24:00', 'completed', 25, 'dashboard') returning id`,
).split("\n")[0];
const keptManual = appointment({ clientId: eva, status: "completed", paid: "manual", date: day(-6) });
const keptManualBefore = paymentOf(keptManual);
const stillOpen = appointment({ clientId: eva, status: "confirmed", date: day(-6) });
const otherBusiness = sql(`select id from businesses where id <> '${dental}' order by created_at limit 1`);
const expected = new Map(
  sql(`select business_id || '=' || count(*) from appointments where status = 'completed' and paid_at is null group by business_id`)
    .split("\n")
    .filter(Boolean)
    .map((line) => line.split("=") as [string, string]),
);
const markedMonth = sql(`select date_trunc('month', '${day(-6)}'::date)::date`);
sql(`insert into analytics_month_snapshots (month, data) values ('${markedMonth}', '{}') on conflict (month) do nothing`);
sql(`insert into analytics_month_snapshots (month, data) values ('2001-01-01', '{}') on conflict (month) do nothing`);
const backfillEntries = () =>
  sql(
    `select coalesce(string_agg(business_id || '|' || actor_name || '|' || summary, E'\\n' order by business_id), '') from audit_logs
      where action = 'appointment.paid_backfill' and created_at >= '${startedAt}'`,
  )
    .split("\n")
    .filter(Boolean);

sql(migration);
ok(originOf(beforeA) === "backfill" && originOf(midnight) === "backfill", "marca las completadas sin pagar", [paymentOf(beforeA), paymentOf(midnight)]);
ok(
  sql(`select paid_at = (date + end_time) at time zone '${zone}' from appointments where id = '${beforeA}'`) === "t" &&
    sql(`select paid_at = ('${day(-6)}'::date + time '00:00') at time zone '${zone}' from appointments where id = '${midnight}'`) === "t",
  "con la hora en que terminó la cita (24:00 es la medianoche siguiente)",
  [paymentOf(beforeA), paymentOf(midnight)],
);
ok(paymentOf(keptManual) === keptManualBefore && !isPaid(stillOpen), "no toca las pagadas a mano ni las abiertas", [paymentOf(keptManual), paymentOf(stillOpen)]);
const entries = backfillEntries();
ok(entries.length === expected.size && expected.size >= 1, "una entrada por negocio con citas así", { entries, expected: [...expected] });
ok(
  entries.every((line) => {
    const [businessId, actor, summary] = line.split("|");
    const n = Number(expected.get(businessId));
    return (
      actor === "Agenda360" &&
      (n === 1 ? summary.startsWith("Marcó como pagada 1 cita completada de antes") : summary.startsWith(`Marcó como pagadas ${n} citas completadas de antes`))
    );
  }),
  "del sistema, sólo con la cifra",
  entries,
);
ok(expected.has(otherBusiness) === entries.some((line) => line.startsWith(`${otherBusiness}|`)), "y ninguna en los negocios sin citas así");
ok(
  count(`select count(*) from analytics_month_snapshots where month = '${markedMonth}'`) === 0 &&
    count(`select count(*) from analytics_month_snapshots where month = '2001-01-01'`) === 1,
  "borra sólo las fotos de los meses con citas marcadas",
);
const snapshot = sql(`select string_agg(id || paid_at::text || coalesce(paid_origin, ''), ',' order by id) from appointments`);
sql(migration);
ok(backfillEntries().length === entries.length && sql(`select string_agg(id || paid_at::text || coalesce(paid_origin, ''), ',' order by id) from appointments`) === snapshot, "repetirla no cambia nada");

const marked = count(`select count(*) from appointments where paid_origin = 'backfill'`);
sql(`update appointments set paid_at = null, paid_origin = null where paid_origin = 'backfill'`);
ok(
  marked >= 2 && !isPaid(beforeA) && !isPaid(midnight) && paymentOf(keptManual) === keptManualBefore,
  "y se deshace de una vez sin tocar las pagadas a mano",
  { marked, keptManual: paymentOf(keptManual) },
);

done("de «Completada es pagada»");
