// Recordatorios por WhatsApp (spec 060): sólo con el servidor configurado, el negocio habilitado, un paciente que
// aceptó y un teléfono válido; las mismas reglas de tiempo que el email (horas de silencio, confirmaciones, uno por
// versión de la cita); lo que no sale y por qué (cancelada, empezada, movida, sin consentimiento, sin WhatsApp); el
// texto; el número desconectado y de vuelta; los topes y las esperas; el aviso del cron sin teléfonos ni nombres; y,
// para el propietario, la cifra de pacientes que aceptaron y la lista de mensajes. Con el Evolution falso de
// scripts/test.ts (TEST_EVOLUTION_URL).
import { checks, count, fakeNtfy, login, runCron, sql } from "./helpers/harness.ts";
import type { WhatsAppMessage, WhatsAppSummary } from "../src/shared/types/index.ts";

const { ok, done } = checks();
const EVOLUTION = process.env.TEST_EVOLUTION_URL!;
const evolution = {
  received: async () => (await (await fetch(`${EVOLUTION}/recibidos`)).json()) as { apikey: string; number: string; text: string }[],
  clear: () => fetch(`${EVOLUTION}/recibidos`, { method: "DELETE" }),
  mode: (mode: "normal" | "cerrado" | "caido" | "sin-envio") => fetch(`${EVOLUTION}/modo`, { method: "POST", body: mode }),
  withoutWhatsApp: (phone: string) => fetch(`${EVOLUTION}/sin-whatsapp`, { method: "POST", body: phone }),
};

const { pool, transaction } = await import("../src/core/db/pool.ts");
const { config } = await import("../src/core/config.ts");
const { purgeOldMessages, queueWhatsAppReminders, runWhatsAppPass } = await import("../src/modules/whatsapp/index.ts");
const { reminderText } = await import("../src/modules/whatsapp/message-text.ts");

/** Un momento en hora de Ecuador (GMT-5, sin horario de verano). */
const ecuador = (date: string, time: string) => new Date(`${date}T${time}:00-05:00`);
const longAgo = new Date("2031-03-01T12:00:00Z");

const ricardo = await login("ricardo@demo.com"); // propietario de la Clínica Dental Sonrisa
const elena = await login("elena@demo.com"); // Recepción
const jhordan = await login("jhordan@demo.com"); // propietario de otro negocio
const businessId: string = ricardo.session.businessId;
const B = `/businesses/${businessId}`;
const setReminders = (settings: Record<string, unknown>) =>
  sql(`update businesses set notification_settings = notification_settings || '${JSON.stringify(settings)}' where id = '${businessId}'`);
sql(`update businesses set timezone = 'America/Guayaquil', whatsapp_reminders = true where id = '${businessId}'`);
setReminders({ reminders: true, confirmations: true, reminderHoursBefore: 24 });
const businessName = sql(`select name from businesses where id = '${businessId}'`);
const [serviceId, serviceName] = sql(
  `select id || '|' || name from services where business_id = '${businessId}' and is_active order by name limit 1`,
).split("|");
// Una agenda sin citas demo: las de la prueba van en 2031.
const professional = sql(
  `insert into professionals (business_id, display_name) values ('${businessId}', 'Dra. Prueba WhatsApp') returning id`,
).split("\n")[0];

let serial = 0;
/** Los nombres y teléfonos de los pacientes de la prueba: no pueden aparecer en el registro del cron ni en ntfy. */
const personal: string[] = [];
/** Un paciente creado en la base; `consent`: si aceptó los recordatorios por WhatsApp. */
const patient = (name: string, phone: string, consent = true) => {
  const digits = phone.replace(/\D/g, "");
  // Los últimos 9 dígitos: sirven para el número escrito con el 0 y con el código del país.
  personal.push(name, digits.length >= 9 ? digits.slice(-9) : "");
  return sql(
    `insert into clients (business_id, name, phone, email, notes, whatsapp_reminders, whatsapp_reminders_at, whatsapp_reminders_source)
     values ('${businessId}', '${name}', '${phone}', '', 'Nota privada ${++serial}', ${consent}, ${consent ? "now()" : "null"}, ${consent ? "'team'" : "null"})
     returning id`,
  ).split("\n")[0];
};
/** Una cita confirmada de 30 min en la agenda de prueba, con su fecha y hora fijadas en `scheduledAt`. */
function appointment(clientId: string, date: string, startTime: string, options: { scheduledAt?: Date; extra?: string[]; virtual?: boolean } = {}) {
  const id = sql(
    `insert into appointments (business_id, client_id, service_id, professional_id, date, start_time, end_time, status, price, scheduled_at, is_virtual, notes)
     values ('${businessId}', '${clientId}', '${serviceId}', '${professional}', '${date}', '${startTime}', '${startTime}'::time + interval '30 minutes',
             'confirmed', 45, '${(options.scheduledAt ?? longAgo).toISOString()}', ${options.virtual ?? false}, 'Notas de la cita')
     returning id`,
  ).split("\n")[0];
  for (const extra of options.extra ?? []) {
    sql(`insert into appointment_clients (appointment_id, client_id, business_id) values ('${id}', '${extra}', '${businessId}')`);
  }
  return id;
}
const queue = (at: Date) => transaction((db) => queueWhatsAppReminders(db, businessId, at));
const gaps: number[] = [];
const pass = (at: Date, options: Parameters<typeof runWhatsAppPass>[0] = {}) =>
  runWhatsAppPass({ at, sleep: async (ms) => void gaps.push(ms), random: () => 0.5, ...options });
/** Los WhatsApp de una cita: «teléfono|estado|motivo», en el orden en que se pusieron en cola. */
const rows = (appointmentId: string) =>
  sql(
    `select phone || '|' || status || '|' || coalesce(reason, '') from whatsapp_messages
      where appointment_id = '${appointmentId}' order by created_at, phone`,
  )
    .split("\n")
    .filter(Boolean);
const pendingCount = () => count("select count(*) from whatsapp_messages where status = 'pending'");
const target = config.whatsapp!;
ok(target && target.redirectTo === null && target.perRun === 12 && target.dailyLimit === 150, "el servidor de prueba está configurado", target);

console.log("Sólo con las cuatro condiciones");
const day1 = "2031-03-11"; // martes
const at7 = ecuador(day1, "07:00");
const ana = patient("Ana María Torres", "099 111 1111");
const aAna = appointment(ana, day1, "10:00");
const aNoConsent = appointment(patient("Bruno Sin Permiso", "0992222222", false), day1, "10:30");
const aBadPhone = appointment(patient("Carla Número Corto", "12345"), day1, "11:00");
const aNoPhone = appointment(patient("Diego Sin Teléfono", ""), day1, "11:30");
const aAfternoon = appointment(ana, day1, "15:00");
sql(`update businesses set whatsapp_reminders = false where id = '${businessId}'`);
ok((await queue(at7)) === 0 && rows(aAna).length === 0, "nada si el super admin no habilitó el negocio");
sql(`update businesses set whatsapp_reminders = true where id = '${businessId}'`);
setReminders({ reminders: false });
ok((await queue(at7)) === 0 && rows(aAna).length === 0, "ni con los recordatorios del negocio apagados");
setReminders({ reminders: true });
sql(`update businesses set status = 'suspended' where id = '${businessId}'`);
ok((await queue(at7)) === 0, "ni con el negocio suspendido");
sql(`update businesses set status = 'active' where id = '${businessId}'`);
ok((await queue(at7)) === 2, "con todo, sí");
ok(rows(aAna).join() === "593991111111|pending|" && rows(aAna).length === 1, "en cola, con el teléfono completo", rows(aAna));
ok(rows(aAfternoon).length === 1, "y el de su otra cita del día", rows(aAfternoon));
ok(rows(aNoConsent).length + rows(aBadPhone).length + rows(aNoPhone).length === 0, "ninguno para quien no aceptó, ni con un teléfono corto o vacío");
let report = await pass(at7, { target: null });
ok(
  report.state === "unconfigured" && report.sent === 0 && pendingCount() === 2 && sql("select whatsapp_state from platform_settings") === "unconfigured",
  "sin el servidor configurado no sale nada y la cola espera",
  report,
);

console.log("El envío y el texto");
await evolution.clear();
gaps.length = 0;
report = await pass(ecuador(day1, "07:05"));
ok(report.state === "connected" && report.previous === "unconfigured" && report.changedTo === "connected", "con el servidor, el número figura conectado", report);
ok(report.sent === 2 && report.pending === 0 && report.sentToday === 2, "y salen los dos", report);
ok(rows(aAna).join() === "593991111111|sent|", "marcado como enviado", rows(aAna));
ok(sql("select whatsapp_number || '|' || whatsapp_state from platform_settings") === "593990000000|connected", "se guarda el número conectado");
let inbox = await evolution.received();
ok(
  inbox.length === 2 && inbox.every((message) => message.number === "593991111111" && message.apikey === process.env.EVOLUTION_API_KEY),
  "a su teléfono, con la clave de la instancia",
  inbox.map((message) => message.number),
);
ok(gaps.length === 1 && gaps[0] === 20_000, "con 15 a 25 s entre uno y otro", gaps);
const anaToken = sql(`select payment_token from appointments where id = '${aAna}'`);
const lines = inbox[0].text.split("\n");
ok(
  lines[0] === `Hola Ana, te recordamos tu cita en ${businessName} hoy, martes 11 de marzo, a las 10:00, con Dra. Prueba WhatsApp.`,
  "el texto: el primer nombre, el negocio, el día, la hora y el profesional",
  lines[0],
);
ok(lines[1].startsWith("Tu cita: http") && lines[1].endsWith(anaToken), "el enlace a «Tu cita»", lines[1]);
ok(lines[2] === "Este número sólo envía recordatorios. Para no recibirlos más, responde BAJA." && lines.length === 3, "y cómo darse de baja", lines);
ok(
  ![serviceName, "$", "Nota privada", "Notas de la cita"].some((secret) => inbox[0].text.includes(secret)),
  "sin el servicio, el precio ni las notas",
  inbox[0].text,
);
const base = { names: ["Ana María Torres"], businessName: "Clínica", startTime: "10:00", professionalName: null, isVirtual: false, homeVisit: false, appointmentUrl: null };
ok(reminderText({ ...base, date: "2031-03-12", today: "2031-03-11" }).startsWith("Hola Ana, te recordamos tu cita en Clínica mañana, miércoles 12 de marzo, a las 10:00."), "«mañana», sin profesional");
ok(reminderText({ ...base, date: "2031-03-13", today: "2031-03-11" }).startsWith("Hola Ana, te recordamos tu cita en Clínica el jueves 13 de marzo a las 10:00."), "más adelante, el día");
ok(reminderText({ ...base, date: "2031-03-13", today: "2031-03-11", homeVisit: true }).includes("\nEs a domicilio.\n"), "a domicilio");
ok((await queue(ecuador(day1, "08:00"))) === 0 && rows(aAna).length === 1, "no se repite en las pasadas siguientes", rows(aAna));

console.log("Al mover la cita, uno nuevo; y el de la hora anterior no sale");
sql(`update appointments set start_time = '12:00', end_time = '12:30', scheduled_at = '2031-03-02T12:00:00Z' where id = '${aAna}'`);
ok((await queue(ecuador(day1, "08:00"))) === 1 && rows(aAna).length === 2, "en cola el de la nueva hora", rows(aAna));
sql(`update appointments set start_time = '12:30', end_time = '13:00', scheduled_at = '2031-03-03T12:00:00Z' where id = '${aAna}'`);
report = await pass(ecuador(day1, "08:05"));
ok(rows(aAna)[1] === "593991111111|skipped|rescheduled" && report.skipped === 1 && report.sent === 0, "movida otra vez antes de enviarlo: no sale", [rows(aAna), report]);
await queue(ecuador(day1, "08:10"));
await evolution.clear();
report = await pass(ecuador(day1, "08:15"));
inbox = await evolution.received();
ok(rows(aAna)[2] === "593991111111|sent|" && inbox.length === 1 && inbox[0].text.includes("a las 12:30"), "sale el de la hora que vale", [rows(aAna), inbox]);

console.log("Cancelada, empezada o sin consentimiento: no sale, y queda por qué");
const aCancelled = appointment(patient("Eva Cancelada", "0993333333"), day1, "14:00");
const aStarted = appointment(patient("Fede Tarde", "0994444444"), day1, "09:00");
const lucia = patient("Lucía Arrepentida", "0995555555");
const aWithdrawn = appointment(lucia, day1, "16:00");
ok((await queue(ecuador(day1, "08:20"))) === 3, "los tres en cola");
sql(`update appointments set status = 'cancelled' where id = '${aCancelled}'`);
sql(`update clients set whatsapp_reminders = false where id = '${lucia}'`);
report = await pass(ecuador(day1, "09:05"));
ok(rows(aCancelled).join() === "593993333333|skipped|cancelled", "la cancelada", rows(aCancelled));
ok(rows(aStarted).join() === "593994444444|skipped|expired", "la que ya empezó", rows(aStarted));
ok(rows(aWithdrawn).join() === "593995555555|skipped|consent_removed", "la de quien ya no acepta", rows(aWithdrawn));
ok(report.skipped === 3 && report.sent === 0, "y el informe lo cuenta", report);

console.log("Horas de silencio (21:00 a 7:00) y confirmaciones");
const day2 = "2031-03-12";
const aQuiet = appointment(patient("Gabriela Temprano", "0996666666"), day2, "10:00");
ok((await queue(ecuador(day1, "22:30"))) === 0 && (await queue(ecuador(day2, "02:00"))) === 0, "de noche no se pone en cola");
ok((await queue(ecuador(day1, "20:50"))) === 1, "a las 20:50 de la víspera, sí");
await evolution.clear();
report = await pass(ecuador(day1, "21:30"));
ok(report.sent === 0 && rows(aQuiet).join() === "593996666666|pending|", "pero a las 21:30 ya no sale: espera a la mañana", [report, rows(aQuiet)]);
report = await pass(ecuador(day2, "07:05"));
inbox = await evolution.received();
ok(report.sent === 1 && inbox[0]?.text.includes("hoy, miércoles 12 de marzo, a las 10:00"), "y sale a las 7:05", [report, inbox]);
const aFresh = appointment(patient("Hugo Recién Agendado", "0997777777"), day2, "11:00", { scheduledAt: ecuador(day2, "07:30") });
ok((await queue(ecuador(day2, "08:00"))) === 0, "una cita agendada dentro de la ventana no lleva: ya le llegó la confirmación");
setReminders({ confirmations: false });
ok((await queue(ecuador(day2, "08:00"))) === 1 && rows(aFresh).length === 1, "sin confirmaciones, sí");
setReminders({ confirmations: true });

console.log("Varios pacientes en la cita");
const day3 = "2031-03-13";
const iris = patient("Iris Madre", "0998888888");
const juan = patient("Juan Hijo", "+593 99 888 8888");
const karla = patient("Karla Prima", "0991212121");
const aGroup = appointment(iris, day3, "10:00", { extra: [juan, karla] });
const aVirtual = appointment(patient("Mateo Virtual", "0991313131"), day3, "10:30", { virtual: true });
ok((await queue(ecuador(day3, "07:00"))) === 3, "uno por teléfono", rows(aGroup));
ok(rows(aGroup).join() === "593991212121|pending|,593998888888|pending|", "dos para la cita de tres pacientes: dos comparten el teléfono", rows(aGroup));
ok(
  sql(`select client_id from whatsapp_messages where appointment_id = '${aGroup}' and phone = '593998888888'`) === iris,
  "el del teléfono compartido, a nombre del principal",
);
await evolution.clear();
report = await pass(ecuador(day3, "07:05"));
inbox = await evolution.received();
const shared = inbox.find((message) => message.number === "593998888888")?.text ?? "";
const own = inbox.find((message) => message.number === "593991212121")?.text ?? "";
ok(shared.startsWith("Hola Iris y Juan, ") && shared.includes(sql(`select payment_token from appointments where id = '${aGroup}'`)), "un saludo para los dos, con el enlace del principal", shared);
ok(
  own.startsWith("Hola Karla, ") &&
    own.includes(sql(`select access_token from appointment_clients where appointment_id = '${aGroup}' and client_id = '${karla}'`)),
  "y la otra, con su propio enlace",
  own,
);
ok(inbox.find((message) => message.number === "593991313131")?.text.includes("\nEs por videollamada: el enlace para entrar está en «Tu cita».\n"), "la de videollamada lo dice", inbox);

console.log("Sin WhatsApp, el número desconectado y de vuelta");
const aNoWhatsApp = appointment(patient("Nico Sin WhatsApp", "0991414141"), day3, "11:00");
const aOlga = appointment(patient("Olga Espera", "0991515151"), day3, "11:30");
const aPablo = appointment(patient("Pablo Espera", "0991616161"), day3, "12:00");
await queue(ecuador(day3, "08:00"));
await evolution.withoutWhatsApp("593991414141");
await evolution.mode("cerrado");
report = await pass(ecuador(day3, "08:05"));
ok(report.state === "disconnected" && report.changedTo === "disconnected" && report.sent === 0 && report.pending === 3, "con el número desconectado no sale nada", report);
report = await pass(ecuador(day3, "08:10"));
ok(report.state === "disconnected" && report.changedTo === null, "y el cambio se informa una sola vez", report);
await evolution.mode("caido");
report = await pass(ecuador(day3, "08:15"));
ok(report.state === "disconnected" && report.changedTo === null && report.pending === 3, "con el servidor caído, lo mismo", report);
await evolution.mode("sin-envio");
report = await pass(ecuador(day3, "08:20"));
ok(report.changedTo === "connected" && report.previous === "disconnected" && report.sent === 0 && report.pending === 3, "si el envío falla, la pasada se detiene", report);
ok(
  sql(`select string_agg(attempts::text, ',' order by phone) from whatsapp_messages where appointment_id in ('${aNoWhatsApp}', '${aOlga}', '${aPablo}')`) === "1,0,0",
  "después del primero, con su intento anotado",
);
await evolution.mode("normal");
await evolution.clear();
report = await pass(ecuador(day3, "08:25"));
ok(report.changedTo === null && report.sent === 2 && report.failed === 1 && report.pending === 0, "de vuelta, salen los que esperaban", report);
ok(rows(aNoWhatsApp).join() === "593991414141|failed|no_whatsapp", "y el número sin WhatsApp queda anotado", rows(aNoWhatsApp));
ok((await evolution.received()).every((message) => message.number !== "593991414141"), "sin enviarle nada");

console.log("Los topes y las esperas");
const day4 = "2031-03-14";
const capped = ["Quique", "Rosa", "Sara", "Tomás"].map((name, i) => appointment(patient(`${name} Tope`, `09920000${i}0`), day4, `${10 + i}:00`));
ok((await queue(ecuador(day4, "07:00"))) === 4, "cuatro en cola");
let mark = gaps.length;
report = await pass(ecuador(day4, "07:05"), { target: { ...target, perRun: 2 }, random: () => 0.999 });
ok(report.sent === 2 && report.pending === 2 && report.sentToday === 2, "el tope por pasada", report);
ok(gaps.slice(mark).join() === "24990", "y a lo más 25 s entre uno y otro", gaps.slice(mark));
report = await pass(ecuador(day4, "07:10"), { target: { ...target, dailyLimit: 2 } });
ok(report.sent === 0 && report.limitReached && report.pending === 2, "el tope del día (de toda la plataforma), con su aviso", report);
report = await pass(ecuador(day4, "07:15"), { target: { ...target, dailyLimit: 2 } });
ok(report.sent === 0 && !report.limitReached, "que sale una sola vez al día", report);
mark = gaps.length;
report = await pass(ecuador(day4, "07:20"), { deadline: Date.now() + 5_000, random: () => 0 });
ok(report.sent === 1 && report.pending === 1 && gaps.length === mark, "sin tiempo para esperar 15 s, la pasada termina", report);
report = await pass(ecuador(day4, "07:25"));
ok(report.sent === 1 && report.pending === 0 && capped.every((id) => rows(id)[0]?.includes("|sent|")), "y el resto sale en la siguiente", report);
ok(gaps.length >= 5 && gaps.every((gap) => gap >= 15_000 && gap < 25_000), "nunca menos de 15 s entre mensajes", gaps);

console.log("El cron avisa el cambio del número, sin teléfonos ni nombres");
const ntfy = await fakeNtfy();
const cronEnv = {
  EVOLUTION_API_URL: process.env.EVOLUTION_API_URL,
  EVOLUTION_API_KEY: process.env.EVOLUTION_API_KEY,
  EVOLUTION_INSTANCE: process.env.EVOLUTION_INSTANCE,
};
await evolution.mode("cerrado");
let cron = await runCron(ntfy.url, cronEnv);
const offline = ntfy.received.find((notice) => notice.title === "Agenda360: WhatsApp desconectado");
ok(cron.code === 0 && offline?.priority === 4, "«WhatsApp desconectado», con prioridad alta", [cron.code, ntfy.received.map((notice) => notice.title)]);
await evolution.mode("normal");
cron = await runCron(ntfy.url, cronEnv);
ok(ntfy.received.some((notice) => notice.title === "Agenda360: WhatsApp conectado otra vez"), "y «conectado otra vez» al volver", ntfy.received.map((notice) => notice.title));
cron = await runCron(ntfy.url, cronEnv);
ok(ntfy.received.filter((notice) => notice.title.includes("WhatsApp")).length === 2, "una vez cada cambio", ntfy.received.map((notice) => notice.title));
const published = cron.output + JSON.stringify(ntfy.received);
ok(
  /WhatsApp: conectado/.test(cron.output) && personal.every((secret) => !secret || !published.includes(secret)),
  "el registro dice el estado y las cifras, sin teléfonos ni nombres",
  cron.output.split("\n").filter((line) => line.includes("WhatsApp")),
);
ntfy.close();

console.log("Lo que ve el propietario");
let r = await ricardo("GET", `${B}/whatsapp`);
const consenting = count(`select count(*) from clients where business_id = '${businessId}' and whatsapp_reminders and is_active`);
ok(r.status === 200 && (r.body as WhatsAppSummary).enabled && r.body.state === "connected" && r.body.consenting === consenting, "cuántos pacientes aceptaron", r.body);
r = await elena("GET", `${B}/whatsapp`);
ok(r.status === 403, "sólo el propietario", r.status);
r = await jhordan("GET", `${B}/whatsapp`);
ok(r.status === 403 || r.status === 404, "ni el de otro negocio", r.status);
r = await ricardo("GET", `${B}/whatsapp/messages`);
const list = r.body as WhatsAppMessage[];
ok(r.status === 200 && list.length === count(`select count(*) from whatsapp_messages where business_id = '${businessId}'`), "la lista de mensajes", r.body?.length);
ok(
  Object.keys(list[0]).sort().join() === "clientName,createdAt,id,kind,reason,sentAt,status" &&
    personal.filter((secret) => /^\d+$/.test(secret)).every((phone) => !JSON.stringify(list).includes(phone)),
  "sin los teléfonos",
  list[0],
);
ok(list.some((message) => message.clientName === "Nico Sin WhatsApp" && message.status === "failed" && message.reason === "no_whatsapp"), "con lo que no salió y por qué");
r = await elena("GET", `${B}/whatsapp/messages`);
ok(r.status === 403, "y la lista, también sólo el propietario", r.status);

console.log("Se borran a los 180 días");
const old = (days: number) =>
  sql(
    `insert into whatsapp_messages (business_id, kind, phone, dedupe_key, status, created_at)
     values ('${businessId}', 'auto_reply', '593990000001', 'prueba-${days}', 'sent', now() - interval '${days} days') returning id`,
  ).split("\n")[0];
const kept = old(179);
const gone = old(181);
ok((await purgeOldMessages()) === 1, "el de hace 181 días");
ok(count(`select count(*) from whatsapp_messages where id in ('${kept}', '${gone}')`) === 1, "y el de hace 179 sigue");

await pool.end();
done("de los recordatorios por WhatsApp");
