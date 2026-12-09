// Aviso al paciente en cada cambio de estado de su cita (spec 008): el email que le toca en cada
// cambio, la copia al profesional, la casilla «Avisar al paciente» (notify: false), el interruptor
// «Seguimiento» y el límite de 7 días para Completada y No asistió. Desde la spec 020, ninguna cita vuelve a
// Pendiente y una completada sólo cambia con la corrección del propietario: los recorridos van por ahí.
import { execFileSync } from "node:child_process";
import { cedulaFor } from "./helpers/cedula.mjs";

const BASE = process.env.TEST_API_URL ?? "http://localhost:4100/api";
const DEMO = "demo1234";
let failures = 0;
const ok = (cond: unknown, label: string, extra?: unknown) => {
  if (cond) console.log("  ✓", label);
  else {
    failures++;
    console.log("  ✗", label, extra === undefined ? "" : JSON.stringify(extra).slice(0, 500));
  }
};
let cookie = "";
const call = async (method: string, path: string, body?: unknown) => {
  const res = await fetch(BASE + path, {
    method,
    headers: { "Content-Type": "application/json", "X-Requested-With": "fetch", ...(cookie ? { Cookie: cookie } : {}) },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  for (const c of res.headers.getSetCookie()) cookie = c.split(";")[0];
  const text = await res.text();
  return { status: res.status, body: text ? JSON.parse(text) : undefined };
};
const sql = (query: string) =>
  execFileSync("psql", [process.env.TEST_DATABASE_URL!, "-qAtc", query], { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();

const session = (await call("POST", "/auth/login", { email: "ricardo@demo.com", password: DEMO, remember: true })).body;
const B = `/businesses/${session.businessId}`;
const businessId: string = session.businessId;
const professional = sql(`select id from professionals where business_id = '${businessId}' and is_active order by created_at limit 1`);
const service = sql(`select id from services where business_id = '${businessId}' order by created_at limit 1`);
const copyTo = sql(
  `select coalesce(nullif(p.email, ''), u.email, '') from professionals p left join users u on u.id = p.user_id where p.id = '${professional}'`,
);
const today = sql(`select to_char(now() at time zone 'America/Guayaquil', 'YYYY-MM-DD')`);
const daysAgo = (days: number) => sql(`select to_char((now() at time zone 'America/Guayaquil')::date - ${days}, 'YYYY-MM-DD')`);

let seq = 0;
/** Un paciente con email propio. */
const patient = (name: string) => {
  const email = `estado.${++seq}.${Date.now()}@example.com`;
  const id = sql(
    `insert into clients (business_id, name, document_id, email, phone) values ('${businessId}', '${name}', '${cedulaFor(email)}', '${email}', '') returning id`,
  ).split("\n")[0];
  return { id, email };
};
let minute = 0;
/** Una cita (de hoy o del día que se pida) a una hora libre de la noche. */
const appointment = (clientId: string, status = "confirmed", date = today) => {
  minute += 20;
  const start = `${String(20 + Math.floor(minute / 60)).padStart(2, "0")}:${String(minute % 60).padStart(2, "0")}`;
  return sql(
    `insert into appointments (business_id, client_id, service_id, professional_id, date, start_time, end_time, status, price, source)
     values ('${businessId}', '${clientId}', '${service}', '${professional}', '${date}', '${start}', '${start}'::time + interval '15 minutes', '${status}', 0, 'dashboard')
     returning id`,
  ).split("\n")[0];
};
/** Los emails de una cita desde la última vez que se miraron: "tipo → destino". */
const seen = new Map<string, number>();
const newEmails = (appointmentId: string) => {
  const rows = sql(`select type || ' → ' || to_email from notifications where appointment_id = '${appointmentId}' order by created_at, id`)
    .split("\n")
    .filter(Boolean);
  const fresh = rows.slice(seen.get(appointmentId) ?? 0);
  seen.set(appointmentId, rows.length);
  return fresh;
};
const setStatus = (id: string, status: string, notify?: boolean) =>
  call("PATCH", `${B}/appointments/${id}/status`, {
    status,
    ...(notify === undefined ? {} : { notify }),
    ...(status === "cancelled" ? { cancel: { reason: "patient_notified" } } : {}),
  });
const settings = (patch: Record<string, unknown>) =>
  sql(`update businesses set notification_settings = notification_settings || '${JSON.stringify(patch)}'::jsonb where id = '${businessId}'`);
settings({ confirmations: true, cancellations: true, followUps: true });

console.log("Cada cambio de estado avisa al paciente");
const ana = patient("Ana Estado");
const cita = appointment(ana.id, "pending");
/** «Corregir estado» de una cita completada (spec 020), con «Avisar al paciente» marcada. */
const correct = (id: string, status: string) =>
  call("POST", `${B}/appointments/${id}/correct-status`, {
    status,
    reason: "Se marcó como completada por error.",
    notify: true,
    ...(status === "cancelled" ? { cancelReason: "other" } : {}),
  });
const step = async (status: string, type: string | null, label: string, change = () => setStatus(cita, status)) => {
  const r = await change();
  const emails = newEmails(cita);
  const toPatient = emails.filter((e) => e.endsWith(` → ${ana.email}`));
  ok(
    r.status === 200 && (type ? toPatient.length === 1 && toPatient[0].startsWith(`${type} → `) : toPatient.length === 0),
    label,
    { status: r.status, emails },
  );
  return emails;
};
let emails = await step("confirmed", "appointment_confirmed", "de Pendiente a Confirmada: «está confirmada»");
ok(!copyTo || emails.includes(`appointment_copy → ${copyTo}`), "con su copia al profesional", emails);
let r = await setStatus(cita, "pending");
ok(r.status === 409 && newEmails(cita).length === 0, "de Confirmada a Pendiente, ya no (spec 020): 409 y ningún email", { status: r.status, body: r.body });
emails = await step("completed", "appointment_completed", "a Completada (cita de hoy): «gracias por tu visita»");
ok(!copyTo || emails.includes(`appointment_copy → ${copyTo}`), "también con copia al profesional", emails);
// «Confirmada» sólo se corrige si la cita aún no terminó (spec 020): para no depender de la hora a la que
// corre la prueba, la cita pasa a mañana mientras se corrige y después vuelve a hoy.
sql(`update appointments set date = date + 1 where id = '${cita}'`);
await step("confirmed", "appointment_confirmed", "de Completada a Confirmada (corrección que avisa)", () => correct(cita, "confirmed"));
sql(`update appointments set date = date - 1 where id = '${cita}'`);
await step("no_show", "appointment_no_show", "a No asistió: invitación a elegir otra hora");
await step("confirmed", "appointment_confirmed", "de No asistió a Confirmada");
await step("cancelled", "appointment_cancelled", "a Cancelada: la cancelación");
await step("confirmed", "appointment_updated", "de Cancelada a Confirmada: «vuelve a estar agendada»");

console.log("La casilla «Avisar al paciente»");
r = await setStatus(cita, "no_show", false);
ok(r.status === 200 && newEmails(cita).length === 0, "con notify: false no sale ningún email ni copia", r.body);
ok(
  sql(`select summary from audit_logs where entity_id = '${cita}' order by created_at desc limit 1`).endsWith("(sin avisar al paciente)"),
  "y la actividad lo dice",
);
r = await setStatus(cita, "cancelled", false);
ok(r.status === 200 && newEmails(cita).length === 0, "también al cancelar", r.body);
r = await setStatus(cita, "confirmed", "sí" as never);
ok(r.status === 400, "notify que no es sí o no → 400", r.body);
r = await call("PATCH", `${B}/appointments/${cita}/status`, { status: "confirmed" });
emails = newEmails(cita);
ok(r.status === 200 && emails.some((e) => e.endsWith(` → ${ana.email}`)), "sin notify, avisa (versiones anteriores del panel)", emails);

console.log("Los interruptores");
settings({ followUps: false });
const luis = patient("Luis Estado");
const cita2 = appointment(luis.id, "pending");
newEmails(cita2);
await setStatus(cita2, "no_show");
ok(newEmails(cita2).length === 0, "«Seguimiento» apagado: No asistió no avisa");
await setStatus(cita2, "confirmed");
ok(newEmails(cita2).some((e) => e.startsWith("appointment_confirmed")), "pero Confirmada sí (va con Confirmaciones)");
await setStatus(cita2, "completed");
ok(newEmails(cita2).length === 0, "ni Completada");
settings({ confirmations: false });
const cita3 = appointment(patient("Lucía Estado").id, "pending");
newEmails(cita3);
await setStatus(cita3, "confirmed");
ok(newEmails(cita3).length === 0, "«Confirmaciones» apagado: Confirmada no avisa");
sql(`update businesses set notification_settings = (notification_settings - 'followUps') || '{"confirmations": true}'::jsonb where id = '${businessId}'`);
await setStatus(cita3, "completed");
ok(newEmails(cita3).some((e) => e.startsWith("appointment_completed")), "un negocio guardado sin «Seguimiento» lo tiene encendido");

console.log("El límite de 7 días");
const vieja = appointment(patient("Vera Estado").id, "confirmed", daysAgo(10));
newEmails(vieja);
await setStatus(vieja, "no_show");
ok(newEmails(vieja).length === 0, "una cita de hace 10 días marcada No asistió: sin email");
await setStatus(vieja, "completed");
ok(newEmails(vieja).length === 0, "ni Completada");
const reciente = appointment(patient("Rita Estado").id, "confirmed", daysAgo(7));
newEmails(reciente);
await setStatus(reciente, "completed");
ok(newEmails(reciente).some((e) => e.startsWith("appointment_completed")), "una de hace 7 días, sí");
const futura = appointment(patient("Fede Estado").id, "confirmed", sql(`select to_char((now() at time zone 'America/Guayaquil')::date + 3, 'YYYY-MM-DD')`));
newEmails(futura);
await setStatus(futura, "completed");
ok(newEmails(futura).length === 0, "una futura marcada Completada por error: sin «gracias por tu visita»");

console.log("Varios pacientes");
const pareja = [patient("Pía Pareja"), patient("Pablo Pareja")];
const sesion = appointment(pareja[0].id, "pending");
sql(`insert into appointment_clients (appointment_id, client_id, business_id) values ('${sesion}', '${pareja[1].id}', '${businessId}')`);
newEmails(sesion);
await setStatus(sesion, "confirmed");
emails = newEmails(sesion);
ok(
  pareja.every((p) => emails.includes(`appointment_confirmed → ${p.email}`)) && emails.filter((e) => e.startsWith("appointment_copy")).length <= 1,
  "cada paciente recibe el suyo y la copia sale una sola vez",
  emails,
);

console.log("«Tu cita» en los avisos (spec 010)");
const bodyOf = (id: string, type: string, to: string) =>
  sql(
    `select replace(body, chr(10), ' ') from notifications where appointment_id = '${id}' and type = '${type}' and to_email = '${to}' order by created_at desc limit 1`,
  );
const token = sql(`select payment_token from appointments where id = '${cita}'`);
ok(bodyOf(cita, "appointment_confirmed", ana.email).includes(`/cita/${token}`), "el aviso de una cita activa lleva el enlace a «Tu cita» del paciente");
ok(bodyOf(cita, "appointment_cancelled", ana.email) !== "" && !bodyOf(cita, "appointment_cancelled", ana.email).includes("/cita/"), "la cancelación, no");
const copyBodies = sql(`select replace(body, chr(10), ' ') from notifications where appointment_id = '${cita}' and type = 'appointment_copy'`)
  .split("\n")
  .filter(Boolean);
ok(!copyTo || (copyBodies.length > 0 && copyBodies.every((body) => !body.includes("/cita/"))), "y ninguna copia al profesional, tampoco la de la cancelación", copyBodies.length);

sql(`update businesses set booking_settings = booking_settings || '{"allowCancellations": true, "cancellationNoticeHours": 24}' where id = '${businessId}'`);
const paco = patient("Paco Enlace");
const enlace = appointment(paco.id, "confirmed", sql(`select to_char((now() at time zone 'America/Guayaquil')::date + 3, 'YYYY-MM-DD')`));
const enlaceToken = sql(`select payment_token from appointments where id = '${enlace}'`);
newEmails(enlace);
const cancelled = await fetch(`${BASE}/public/appointments/${enlaceToken}/cancel`, { method: "POST", headers: { "X-Requested-With": "fetch" } });
emails = newEmails(enlace);
ok(
  cancelled.status === 200 && emails.includes(`appointment_cancelled → ${paco.email}`) && (!copyTo || emails.includes(`appointment_copy → ${copyTo}`)),
  "el paciente cancela desde «Tu cita»: la cancelación de siempre, con su copia",
  emails,
);
const { pool } = await import("../src/core/db/pool.ts");
const { findStatusChanges, statusChangeNotice } = await import("../src/services/booking-alerts.ts");
const change = (await findStatusChanges(pool, null, new Date().toISOString(), 500)).changes.find((c) => c.clients[0]?.name === "Paco Enlace");
const notice = change && statusChangeNotice(change);
ok(
  change?.byPatient === true &&
    notice?.title === "Agenda360: cita cancelada por el paciente" &&
    notice.message.includes("Cancelada por el paciente desde su email") &&
    notice.message.includes("Paciente: Paco E.") &&
    !notice.message.includes("Cambiado desde el panel"),
  "y el aviso de ntfy dice que la canceló el paciente",
  notice,
);
await pool.end();

console.log(failures ? `\n${failures} prueba(s) fallaron` : "\nTodas las pruebas de los avisos de cambio de estado pasaron");
process.exitCode = failures ? 1 : 0;
