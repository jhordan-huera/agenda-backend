// Avisos por WhatsApp al equipo (spec 071): vincular el chip desde el panel del super admin (el código, el vencido y
// desvincular), el interruptor de cada negocio, los mismos avisos que Telegram al celular del usuario de la agenda (o al
// teléfono del negocio), el recordatorio 1 hora antes, la agenda de la mañana, lo vencido y los negocios apagados,
// BAJA/ALTA y la respuesta automática, un número sin WhatsApp, WhatsApp que cierra la sesión, el cerrojo, la limpieza
// y los permisos. El WhatsApp es uno falso en una carpeta (WHATSAPP_TEAM_FAKE_DIR): nunca el de verdad. Datos ficticios.
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { randomBytes } from "node:crypto";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { cedulaFor } from "./helpers/cedula.mjs";
import { agent, checks, count, fakeNtfy, login, runCron, sleep, sql } from "./helpers/harness.ts";
import { getAvailableSlots, scopeToProfessional } from "../src/shared/lib/availability.ts";
import { addDaysISO, getZonedNow } from "../src/shared/lib/time.ts";
import type { Business, PublicBusinessProfile, WhatsAppTeamChat, WhatsAppTeamConversation, WhatsAppTeamStatus } from "../src/shared/types/index.ts";

const { ok, done } = checks();
const ntfy = await fakeNtfy();
const dir = mkdtempSync(join(tmpdir(), "agendo-wa-equipo-"));
const SESSION_KEY = randomBytes(24).toString("hex");
const teamEnv = { WHATSAPP_SESSION_KEY: SESSION_KEY, WHATSAPP_TEAM_FAKE_DIR: dir };

let ipSeq = 0;
const nextIp = () => `198.51.100.${(ipSeq++ % 250) + 1}`;
const as = (email: string) => login(email, { ip: nextIp() });
const visitor = () => agent({ ip: nextIp() });

const admin = await as("admin@demo.com");
const ricardo = await as("ricardo@demo.com"); // propietario de la Clínica Dental (3 agendas)
const elena = await as("elena@demo.com"); // recepción
const valeria = await as("valeria@demo.com"); // rol Profesional, con su agenda
const businessId: string = ricardo.session.businessId;
const B = `/businesses/${businessId}`;
const slug = sql(`select slug from businesses where id = '${businessId}'`);
const agendaOf = (email: string) =>
  sql(`select p.id from professionals p join users u on u.id = p.user_id where u.email = '${email}' and p.business_id = '${businessId}'`);
const VALERIA = agendaOf("valeria@demo.com");
const ANDRES = sql(`select id from professionals where business_id = '${businessId}' and display_name = 'Dr. Andrés Vega'`);
const consult = sql(`select id from services where business_id = '${businessId}' and name = 'Consulta odontológica'`);
sql(
  `update businesses set booking_settings = booking_settings
          || '{"minNoticeHours": 0, "maxClientBookingsPerDay": 0, "chooseProfessional": true}'
    where id = '${businessId}'`,
);
// El celular de Valeria (su usuario) y el del negocio (para Andrés, que no tiene usuario).
const VALERIA_PHONE = "593991112233";
const BUSINESS_PHONE = "59322345678";
sql(`update users set phone = '099 111 2233' where email = 'valeria@demo.com'`);
sql(`update businesses set phone = '(02) 234-5678' where id = '${businessId}'`);
sql(`update professionals set notify_new_appointments = true, daily_agenda = true where business_id = '${businessId}'`);

const tag = Date.now().toString(36);
const SECRET_NOTE = "Le duele la muela desde el lunes";
const martina = sql(
  `insert into clients (business_id, name, document_id, email, phone)
   values ('${businessId}', 'Martina Zambrano Ortega', '${cedulaFor(`wa-equipo-${tag}`)}', 'martina.${tag}@example.com', '0997776655')
   returning id`,
).split("\n")[0];

/* ---------------------------------------------------------------- El WhatsApp falso -- */

interface Sent {
  phone: string;
  text: string;
}
const allSent = (): Sent[] =>
  existsSync(join(dir, "enviados.jsonl"))
    ? readFileSync(join(dir, "enviados.jsonl"), "utf8").split("\n").filter(Boolean).map((line) => JSON.parse(line) as Sent)
    : [];
const setMode = (mode: string) => writeFileSync(join(dir, "modo"), mode);
const receive = (messages: { phone: string | null; text: string; id?: string; at?: number }[]) => writeFileSync(join(dir, "entrantes.json"), JSON.stringify(messages));
/** Lo que salió por WhatsApp mientras corría una pasada del cron, y su registro. */
async function cronPass(env: Record<string, string> = teamEnv): Promise<{ sent: Sent[]; output: string; code: number | null }> {
  const from = allSent().length;
  const cron = await runCron(ntfy.url, env);
  return { sent: allSent().slice(from), output: cron.output, code: cron.code };
}
const status = async () => (await admin("GET", "/admin/whatsapp-team")).body as WhatsAppTeamStatus;
const lastAudit = (action: string) =>
  sql(`select actor_name || '|' || summary from audit_logs where action = '${action}' order by created_at desc limit 1`);
const rows = (appointmentId: string) =>
  JSON.parse(
    sql(`select coalesce(json_agg(json_build_object('kind', kind, 'notice', notice, 'status', status, 'reason', coalesce(reason, ''),
                                                    'professionalId', professional_id) order by created_at), '[]')
           from whatsapp_team_messages where appointment_id = '${appointmentId}'`),
  ) as { kind: string; notice: string | null; status: string; reason: string; professionalId: string }[];
/** Sin la nota, el apellido completo ni el teléfono del paciente. */
const privacy = (text: string) => !text.includes(SECRET_NOTE) && !text.includes("Zambrano Ortega") && !text.includes("0997776655");

let slotSeq = 0;
const today = getZonedNow(sql(`select timezone from businesses where id = '${businessId}'`)).date;
/** Una hora de madrugada (fuera del horario: ahí no hay citas demo), distinta cada vez. */
const nextSlot = () => {
  const n = slotSeq++;
  const minutes = 5 * 60 + (n % 6) * 30;
  return { date: addDaysISO(today, 20 + Math.floor(n / 6)), startTime: `0${Math.floor(minutes / 60)}:${minutes % 60 ? "30" : "00"}` };
};
const input = (fields: Record<string, unknown> = {}) => ({
  clientId: martina,
  serviceId: consult,
  ...nextSlot(),
  durationMinutes: 30,
  price: 20,
  status: "confirmed",
  notes: SECRET_NOTE,
  professionalId: VALERIA,
  ...fields,
});

const usedSlots = new Set<string>();
async function freeSlot(professionalId: string): Promise<{ date: string; startTime: string }> {
  const profile: PublicBusinessProfile = (await visitor()("GET", `/public/businesses/${slug}?t=${Date.now()}`)).body;
  const now = getZonedNow(profile.business.timezone);
  const context = scopeToProfessional({ ...profile, settings: profile.business.bookingSettings, now }, professionalId);
  for (let d = 2; d < 60; d++) {
    const date = addDaysISO(now.date, d);
    for (const startTime of getAvailableSlots(date, 30, context)) {
      if (usedSlots.has(`${professionalId} ${date} ${startTime}`)) continue;
      usedSlots.add(`${professionalId} ${date} ${startTime}`);
      return { date, startTime };
    }
  }
  throw new Error("No hay horas libres para reservar");
}
let bookingSeq = 0;
/** Una reserva por la página, de un paciente nuevo. */
async function book(professionalId: string) {
  const n = bookingSeq++;
  const r = await visitor()("POST", `/public/businesses/${slug}/bookings`, {
    serviceId: consult,
    professionalId,
    ...(await freeSlot(professionalId)),
    documentId: cedulaFor(`wa-equipo-reserva-${tag}-${n}`),
    name: `Camila Reservante${n} Prueba`,
    email: `wa.reserva.${n}.${tag}@example.com`,
    phone: "+593 99 444 5555",
    notes: SECRET_NOTE,
    extraPatients: [],
  });
  return { status: r.status, id: r.body?.appointmentId as string, body: r.body };
}

/* ================================================================================================ */
console.log("Los permisos y el estado inicial");

let r = await ricardo("GET", "/admin/whatsapp-team");
ok(r.status === 403, "el propietario de un negocio no ve el WhatsApp del equipo", r.status);
r = await ricardo("POST", "/admin/whatsapp-team/link", { phone: "0994060930" });
ok(r.status === 403, "ni lo puede vincular", r.status);
r = await ricardo("PUT", `/admin/businesses/${businessId}/whatsapp-team`, { enabled: true });
ok(r.status === 403, "ni habilitar su negocio", r.status);
let state = await status();
ok(state.state === "unlinked" && state.phone === "" && state.pairingCode === null && state.dailyLimit === 1000, "al empezar, sin vincular", state);

let pass = await cronPass({});
ok(pass.code === 0 && !pass.output.includes("WhatsApp del equipo"), "sin WHATSAPP_SESSION_KEY, el cron no hace nada con WhatsApp", pass.output.slice(-300));

/* ================================================================================================ */
console.log("Vincular el chip desde el panel");

r = await admin("POST", "/admin/whatsapp-team/link", { phone: "123" });
ok(r.status === 400, "un número que no es un celular no se acepta", r.body);
setMode("vence");
r = await admin("POST", "/admin/whatsapp-team/link", { phone: "099 406 0930" });
ok(r.status === 200 && r.body.state === "link_requested" && r.body.phone === "+593 99 406 0930", "pedir vincular deja el pedido para el cron", r.body);
ok(lastAudit("platform.whatsapp_team_link_requested").endsWith("Pidió vincular el WhatsApp del equipo (+593•••••••30)"), "y lo anota la actividad, con el número enmascarado", lastAudit("platform.whatsapp_team_link_requested"));
pass = await cronPass();
state = await status();
ok(
  pass.code === 0 && state.state === "unlinked" && state.lastError === "codigo_vencido" && pass.output.includes("vincular: codigo_vencido"),
  "si el código vence sin escribirse, vuelve a «sin vincular» y lo dice",
  { state, output: pass.output.slice(-400) },
);
ok(ntfy.received.some((n: { title: string }) => n.title === "Agenda360: no se vinculó el WhatsApp del equipo"), "y avisa por ntfy");

rmSync(join(dir, "modo"), { force: true });
r = await admin("POST", "/admin/whatsapp-team/link", { phone: "+593 99 406 0930" });
ok(r.status === 200 && r.body.state === "link_requested", "otra vez: pedir vincular", r.body);
const linking = cronPass();
let code: string | null = null;
for (let i = 0; i < 300 && !code; i++) {
  code = (await status()).pairingCode;
  if (!code) await sleep(100);
}
ok(code === "PRUE-BA12", "el panel muestra el código de la pasada, como lo muestra WhatsApp", code);
writeFileSync(join(dir, "emparejar"), "1");
pass = await linking;
state = await status();
ok(pass.code === 0 && state.state === "linked" && state.pairingCode === null && state.linkedAt !== null, "al escribirlo en el celular, queda vinculado", state);
const stored = sql("select session from whatsapp_device");
ok(stored.startsWith("v1.") && !stored.includes("falso") && !stored.includes("593994060930"), "la sesión queda cifrada en la base");
ok(lastAudit("platform.whatsapp_team_linked").startsWith("WhatsApp del equipo|Quedó vinculado"), "la actividad lo anota", lastAudit("platform.whatsapp_team_linked"));
ok(ntfy.received.some((n: { title: string }) => n.title === "Agenda360: WhatsApp del equipo vinculado"), "y avisa por ntfy");
r = await admin("POST", "/admin/whatsapp-team/link", { phone: "0994060930" });
ok(r.status === 409, "vinculado, no se puede vincular otro sin desvincular", r.body);

/* ================================================================================================ */
console.log("El interruptor de cada negocio");

r = await admin("PUT", `/admin/businesses/${businessId}/whatsapp-team`, { enabled: "sí" });
ok(r.status === 400, "el interruptor pide sí o no", r.body);
const booked0 = await book(VALERIA);
ok(booked0.status === 201 || booked0.status === 200, "una reserva con el negocio apagado", booked0.body);
ok(rows(booked0.id).length === 0, "no pone nada en la cola de WhatsApp");
r = await admin("PUT", `/admin/businesses/${businessId}/whatsapp-team`, { enabled: true });
ok(r.status === 200 && (r.body as Business).whatsappTeam === true, "el super admin lo enciende", r.body?.whatsappTeam);
ok(
  lastAudit("platform.whatsapp_team_changed").endsWith(`Activó los avisos por WhatsApp al equipo en ${r.body.name}`),
  "y queda en la actividad",
  lastAudit("platform.whatsapp_team_changed"),
);
r = await admin("PUT", `/admin/businesses/${businessId}/whatsapp-team`, { enabled: true });
ok(r.status === 200 && count("select count(*) from audit_logs where action = 'platform.whatsapp_team_changed'") === 1, "encenderlo otra vez no repite la entrada");
r = await ricardo("GET", B);
ok(r.body.whatsappTeam === true, "el negocio lo trae", r.body.whatsappTeam);
const profile = (await visitor()("GET", `/public/businesses/${slug}?t=${Date.now()}`)).body as PublicBusinessProfile;
ok(!("whatsappTeam" in profile.business), "la página pública no lo muestra");

/* ================================================================================================ */
console.log("Los avisos: al celular de la agenda o al del negocio");

const booked = await book(VALERIA);
const bookedAndres = await book(ANDRES);
r = await elena("POST", `${B}/appointments`, input());
const byElena = r.body;
r = await valeria("POST", `${B}/appointments`, input());
const byValeria = r.body;
r = await elena("POST", `${B}/appointments`, input());
const cancelledSoon = r.body;
ok(
  rows(booked.id).some((row) => row.notice === "new_booking") &&
    rows(bookedAndres.id).some((row) => row.notice === "new_booking" && row.professionalId === ANDRES) &&
    rows(byElena.id).some((row) => row.notice === "new_appointment"),
  "las reservas y las citas del panel quedan en cola, como en Telegram",
);
ok(rows(byValeria.id).length === 0, "nunca a quien hizo el cambio (Valeria agenda en su propia agenda)");
r = await elena("PATCH", `${B}/appointments/${cancelledSoon.id}/status`, { status: "cancelled", cancel: { reason: "patient_notified" } });
ok(r.status === 200, "Elena cancela una antes de la pasada", r.body);
pass = await cronPass();
const toValeria = pass.sent.filter((item) => item.phone === VALERIA_PHONE);
const toBusiness = pass.sent.filter((item) => item.phone === BUSINESS_PHONE);
const bookingText = toValeria.find((item) => item.text.includes("*Nueva reserva online*"))?.text ?? "";
ok(
  bookingText.startsWith("📅 *Nueva reserva online* · ") &&
    bookingText.includes("*Camila R.* · Consulta odontológica") &&
    bookingText.includes("/dashboard/calendar?date=") &&
    !bookingText.includes("<b>") &&
    privacy(bookingText),
  "a Valeria le llega la reserva en su celular, en el formato de WhatsApp y con el paciente a medias",
  bookingText,
);
const andresText = toBusiness.find((item) => item.text.includes("*Nueva reserva online*"))?.text ?? "";
ok(andresText.startsWith("👤 Agenda de Dr. Andrés Vega\n📅 *Nueva reserva online*"), "la de Andrés (sin usuario) va al teléfono del negocio y dice de qué agenda es", andresText);
ok(toValeria.some((item) => item.text.startsWith("📅 *Nueva cita* · ") && item.text.includes("Agendada por Elena")), "la cita que agendó Elena también", toValeria.map((i) => i.text));
ok(
  rows(cancelledSoon.id).some((row) => row.notice === "new_appointment" && row.status === "skipped" && row.reason === "cancelada") &&
    toValeria.some((item) => item.text.startsWith("❌ *Cita cancelada*") && !item.text.includes("/dashboard")),
  "la cita nueva que se canceló antes de salir no sale; sí su cancelación, sin enlace",
  rows(cancelledSoon.id),
);
ok(
  pass.output.includes(" · WhatsApp del equipo: vinculado · ") &&
    !pass.output.includes(VALERIA_PHONE) &&
    !pass.output.includes("Camila") &&
    !pass.output.includes(SESSION_KEY),
  "el registro del cron sólo lleva cifras",
  pass.output.slice(-500),
);
const sentCount = pass.sent.length;
pass = await cronPass();
ok(pass.sent.length === 0, "lo enviado no se repite en la pasada siguiente", { before: sentCount, now: pass.sent });

/* ================================================================================================ */
console.log("Lo vencido y el negocio apagado");

r = await elena("POST", `${B}/appointments`, input());
const old = r.body;
sql(`update whatsapp_team_messages set created_at = now() - interval '25 hours' where appointment_id = '${old.id}'`);
r = await elena("POST", `${B}/appointments`, input());
const whileOff = r.body;
await admin("PUT", `/admin/businesses/${businessId}/whatsapp-team`, { enabled: false });
r = await elena("POST", `${B}/appointments`, input());
const afterOff = r.body;
pass = await cronPass();
ok(rows(old.id).every((row) => row.status === "skipped" && row.reason === "viejo"), "un aviso de hace más de un día ya no sale", rows(old.id));
ok(rows(whileOff.id).every((row) => row.status === "skipped" && row.reason === "negocio_apagado"), "lo que estaba en cola de un negocio que se apagó no sale", rows(whileOff.id));
ok(rows(afterOff.id).length === 0, "y con el negocio apagado no se pone nada en cola");
await admin("PUT", `/admin/businesses/${businessId}/whatsapp-team`, { enabled: true });

/* ================================================================================================ */
console.log("El recordatorio 1 hora antes y la agenda de la mañana");

// El negocio pasa a una zona donde ahora son las 3 de la madrugada: la cita, en una hora, cae fuera de las citas demo.
const zoneAt = (hour: number) => {
  let offset = (((hour - new Date().getUTCHours()) % 24) + 24) % 24;
  if (offset > 14) offset -= 24;
  return offset === 0 ? "Etc/GMT" : `Etc/GMT${offset > 0 ? "-" : "+"}${Math.abs(offset)}`;
};
const nightZone = zoneAt(3);
sql(`update businesses set timezone = '${nightZone}' where id = '${businessId}'`);
const inAnHour = getZonedNow(nightZone, new Date(Date.now() + 60 * 60_000));
const startMinutes = Math.floor(inAnHour.minutes / 5) * 5;
const hhmm = `${String(Math.floor(startMinutes / 60)).padStart(2, "0")}:${String(startMinutes % 60).padStart(2, "0")}`;
r = await elena("POST", `${B}/appointments`, input({ date: inAnHour.date, startTime: hhmm }));
const soon = r.body;
r = await elena("POST", `${B}/appointments`, input({ date: inAnHour.date, startTime: hhmm, professionalId: ANDRES }));
const soonNew = r.body;
ok(Boolean(soon?.id && soonNew?.id), "dos citas dentro de una hora", r.body);
sql(`update appointments set created_at = now() - interval '2 hours' where id = '${soon.id}'`);
pass = await cronPass();
const reminder = pass.sent.find((item) => item.text.includes("⏰"))?.text ?? "";
ok(
  /^⏰ \*En (1 hora|\d+ minutos)\* · /.test(reminder) && reminder.includes(`Hoy, ${hhmm} a `) && reminder.includes("*Martina Z.*") && privacy(reminder),
  "a Valeria le llega el recordatorio de la cita de dentro de una hora",
  reminder,
);
ok(
  pass.sent.filter((item) => item.text.includes("⏰")).length === 1 && rows(soonNew.id).every((row) => row.kind !== "reminder"),
  "la cita creada con menos de una hora de margen no tiene recordatorio",
  rows(soonNew.id),
);
pass = await cronPass();
ok(!pass.sent.some((item) => item.text.includes("⏰")), "el recordatorio no se repite");

const morningZone = zoneAt(8);
sql(`update businesses set timezone = '${morningZone}' where id = '${businessId}'`);
const morning = getZonedNow(morningZone).date;
// Si la prueba corre entre las 6 y las 11 de Ecuador, la agenda de hoy ya salió en una pasada de arriba.
sql(`update whatsapp_team_messages set dedupe_key = dedupe_key || ':antes' where kind = 'agenda'`);
r = await elena("POST", `${B}/appointments`, input({ date: morning, startTime: "21:00" }));
sql(`update whatsapp_device set last_pass_at = now() - interval '1 hour'`);
pass = await cronPass();
const agendaText = pass.sent.find((item) => item.phone === VALERIA_PHONE && item.text.startsWith("☀️"))?.text ?? "";
ok(
  agendaText.startsWith("☀️ *Tu agenda de hoy, ") && agendaText.includes("21:00  Martina Z. · Consulta odontológica") && agendaText.includes("/dashboard/calendar?date="),
  "a Valeria le llega su agenda de la mañana",
  agendaText,
);
pass = await cronPass();
ok(
  !pass.sent.some((item) => item.text.startsWith("☀️")) &&
    count(`select count(*) from whatsapp_team_messages where kind = 'agenda' and professional_id = '${VALERIA}' and dedupe_key not like '%:antes'`) === 1,
  "la agenda de la mañana sale una sola vez por día",
);

/* ================================================================================================ */
console.log("BAJA, ALTA y la respuesta automática");

const STRANGER = "593987654321";
sql(`update whatsapp_device set last_pass_at = now() - interval '1 hour'`);
receive([
  { phone: VALERIA_PHONE, text: "Baja 🙏" },
  { phone: STRANGER, text: "Hola, ¿tienen turno?" },
  { phone: null, text: "BAJA" },
]);
pass = await cronPass();
ok(count(`select count(*) from whatsapp_team_opt_outs where phone = '${VALERIA_PHONE}'`) === 1, "«Baja» guarda la baja de ese número");
ok(
  pass.sent.some((item) => item.phone === VALERIA_PHONE && item.text.startsWith("Listo, ya no recibirás avisos")) &&
    !pass.sent.some((item) => item.phone === STRANGER) &&
    count(`select count(*) from whatsapp_team_messages where phone = '${STRANGER}'`) === 0,
  "se le confirma la baja; a un desconocido no se le contesta nada ni queda en la cola",
  pass.sent,
);
ok(lastAudit("platform.whatsapp_team_preference").endsWith("Un número dejó de recibir los avisos por WhatsApp (respondió BAJA)"), "la baja va a la actividad");
r = await elena("POST", `${B}/appointments`, input());
const afterBaja = r.body;
pass = await cronPass();
ok(rows(afterBaja.id).every((row) => row.status === "skipped" && row.reason === "baja"), "con la baja, a Valeria no le llega nada", rows(afterBaja.id));
sql(`update whatsapp_device set last_pass_at = now() - interval '1 hour'`);
receive([{ phone: VALERIA_PHONE, text: "alta." }]);
pass = await cronPass();
ok(
  count(`select count(*) from whatsapp_team_opt_outs where phone = '${VALERIA_PHONE}'`) === 0 &&
    pass.sent.some((item) => item.phone === VALERIA_PHONE && item.text.startsWith("Listo, vuelves a recibir")),
  "«alta» la quita y se le confirma",
  pass.sent,
);
sql(`update whatsapp_device set last_pass_at = now() - interval '1 hour'`);
receive([{ phone: STRANGER, text: "BAJA" }]);
pass = await cronPass();
ok(
  count(`select count(*) from whatsapp_team_opt_outs where phone = '${STRANGER}'`) === 1 &&
    pass.sent.some((item) => item.phone === STRANGER && item.text.startsWith("Listo, ya no recibirás avisos")),
  "«BAJA» se confirma también a un desconocido",
  pass.sent,
);
sql(`delete from whatsapp_team_opt_outs where phone = '${STRANGER}'`);
r = await elena("POST", `${B}/appointments`, input());
pass = await cronPass();
ok(pass.sent.some((item) => item.phone === VALERIA_PHONE && item.text.startsWith("📅 *Nueva cita*")), "y vuelven a llegarle los avisos");

/* ================================================================================================ */
console.log("Un número sin WhatsApp, el cerrojo y la limpieza");

writeFileSync(join(dir, "sin-whatsapp"), VALERIA_PHONE);
r = await elena("POST", `${B}/appointments`, input());
const noWhatsApp = r.body;
pass = await cronPass();
ok(rows(noWhatsApp.id).every((row) => row.status === "failed" && row.reason === "sin_whatsapp"), "a un número sin WhatsApp no sale, y lo anota", rows(noWhatsApp.id));
rmSync(join(dir, "sin-whatsapp"), { force: true });

setMode("se-cae");
r = await elena("POST", `${B}/appointments`, input());
const whileDropped = r.body;
pass = await cronPass();
ok(
  rows(whileDropped.id).every((row) => row.status === "pending") &&
    count(`select coalesce(max(attempts), 0) from whatsapp_team_messages where appointment_id = '${whileDropped.id}'`) === 0,
  "si la conexión se cae a mitad de la pasada, lo que queda espera sin gastar intentos",
  rows(whileDropped.id),
);
rmSync(join(dir, "modo"), { force: true });
pass = await cronPass();
ok(rows(whileDropped.id).every((row) => row.status === "sent"), "y sale en la pasada siguiente", rows(whileDropped.id));

sql(`update whatsapp_device set lease_until = now() + interval '5 minutes'`);
r = await elena("POST", `${B}/appointments`, input());
const whileBusy = r.body;
pass = await cronPass();
ok(pass.output.includes("WhatsApp del equipo: otra pasada lo está usando") && rows(whileBusy.id).every((row) => row.status === "pending"), "con otra pasada usando la sesión, espera", pass.output.slice(-300));
sql(`update whatsapp_device set lease_until = null`);
const oldRow = sql(
  `insert into whatsapp_team_messages (kind, notice, phone, status, created_at) values ('reply', 'auto', '${STRANGER}', 'sent', date_trunc('month', now()) - interval '3 days') returning id`,
).split("\n")[0];
pass = await cronPass();
ok(rows(whileBusy.id).every((row) => row.status === "sent"), "en la pasada siguiente sale", rows(whileBusy.id));
ok(count(`select count(*) from whatsapp_team_messages where id = '${oldRow}'`) === 0, "los del mes anterior se borran");

/* ================================================================================================ */
console.log("Los mensajes como un chat (spec 074)");

const CHATS = "/admin/whatsapp-team/chats";
const chats = async () => (await admin("GET", CHATS)).body as WhatsAppTeamChat[];
const chatOf = async (id: string) => (await admin("GET", `${CHATS}/${id}`)).body as WhatsAppTeamConversation;
ok((await ricardo("GET", CHATS)).status === 403 && (await ricardo("GET", `${CHATS}/${VALERIA}`)).status === 403, "sólo el super admin (403 al propietario)");
ok(
  (await admin("GET", `${CHATS}/no-es-un-id`)).status === 404 && (await admin("GET", `${CHATS}/00000000-0000-4000-8000-000000000000`)).status === 404,
  "un chat que no existe: 404",
);
const auditsBefore = count("select count(*) from audit_logs");
let list = await chats();
let talk = await chatOf(VALERIA);
const valeriaChat = list.find((chat) => chat.professionalId === VALERIA);
ok(valeriaChat?.phone === "+593•••••••33" && valeriaChat.enabled && !valeriaChat.toBusinessPhone, "el chat de Valeria, con su número tapado", valeriaChat);
ok(list.find((chat) => chat.professionalId === ANDRES)?.toBusinessPhone === true, "el de Andrés dice que va al teléfono del negocio");
ok(!JSON.stringify([list, talk]).includes(VALERIA_PHONE) && !JSON.stringify([list, talk]).includes("Zambrano"), "sin el número entero ni el apellido del paciente");
ok(count("select count(*) from audit_logs") === auditsBefore, "verlos no va a la actividad");
const sentTexts = allSent().filter((item) => item.phone === VALERIA_PHONE).map((item) => item.text);
const shownTexts = talk.messages.filter((message) => message.status === "sent" && message.text !== null).map((message) => message.text);
ok(sentTexts.length > 5 && JSON.stringify([...shownTexts].sort()) === JSON.stringify([...sentTexts].sort()), "el texto que se ve es el que le llegó, todos y sin cambios", [shownTexts.length, sentTexts.length]);
ok(talk.messages.every((message, i) => i === 0 || message.at >= talk.messages[i - 1].at), "del más viejo al más nuevo");
ok(
  talk.messages.some((message) => message.status === "failed" && message.reason === "sin_whatsapp" && message.text?.includes("Nueva cita")),
  "el que no salió, con su texto y su motivo",
);
ok(talk.messages.some((message) => message.direction === "in" && message.text === "Baja 🙏") && talk.messages.some((message) => message.text === "alta."), "sus «Baja» y «alta» están en su chat");
ok(count(`select count(*) from whatsapp_team_messages where phone = '${STRANGER}' and (kind = 'received' or professional_id is not null)`) === 0, "lo de un desconocido no se guarda");

const wroteAt = Math.floor(Date.now() / 1000) - 600;
sql(`update whatsapp_device set last_pass_at = now() - interval '1 hour'`);
sql(`delete from whatsapp_team_messages where kind = 'reply'`);
receive([
  { phone: VALERIA_PHONE, id: "WA-1", at: wroteAt, text: "Gracias, ya la vi" },
  { phone: VALERIA_PHONE, id: "WA-1", at: wroteAt, text: "Gracias, ya la vi" },
  { phone: VALERIA_PHONE, id: "WA-2", at: wroteAt + 5, text: "" },
  { phone: BUSINESS_PHONE, id: "WA-3", at: wroteAt, text: "Somos la clínica" },
]);
pass = await cronPass();
talk = await chatOf(VALERIA);
const thanks = talk.messages.filter((message) => message.text === "Gracias, ya la vi");
ok(thanks.length === 1 && thanks[0].status === "received" && thanks[0].at === new Date(wroteAt * 1000).toISOString(), "su respuesta, una sola vez y con la hora en que la escribió", thanks);
ok(talk.messages.some((message) => message.direction === "in" && message.notice === "media" && message.text === null), "de una foto, sólo que llegó");
ok(talk.messages.filter((message) => message.kind === "reply" && message.status === "sent" && message.text?.startsWith("Este número sólo envía")).length === 1, "y la respuesta automática, una sola vez y en el mismo chat");
const andresTalk = await chatOf(ANDRES);
ok(andresTalk.messages.some((message) => message.text === "Somos la clínica"), "lo que escribe el teléfono del negocio, en el chat de la agenda que recibe ahí", andresTalk.messages.slice(-3));
ok(!pass.output.includes("Gracias") && !pass.output.includes("Somos la clínica") && !pass.output.includes(VALERIA_PHONE), "el registro del cron sigue sin textos ni números");

r = await elena("POST", `${B}/appointments`, input());
talk = await chatOf(VALERIA);
const queuedMessage = talk.messages.at(-1);
ok(queuedMessage?.status === "pending" && queuedMessage.text?.startsWith("📅 *Nueva cita*"), "el que está en cola, al final y con el texto que saldría", queuedMessage);
list = await chats();
ok(list[0].professionalId === VALERIA && list[0].last?.status === "pending", "su chat pasa a ser el primero de la lista", list[0]);
sql(`insert into whatsapp_team_opt_outs (phone) values ('${VALERIA_PHONE}')`);
ok((await chatOf(VALERIA)).chat.optedOut === true, "si pidió BAJA, el chat lo dice");
sql(`delete from whatsapp_team_opt_outs where phone = '${VALERIA_PHONE}'`);
sql(`update businesses set whatsapp_team = false where id = '${businessId}'`);
list = await chats();
ok(list.find((chat) => chat.professionalId === VALERIA)?.enabled === false, "con el negocio apagado, el chat sigue mientras tenga mensajes");
sql(`update whatsapp_device set last_pass_at = now() - interval '1 hour'`);
receive([{ phone: VALERIA_PHONE, id: "WA-4", text: "¿Sigue activo?" }]);
await cronPass();
ok(count("select count(*) from whatsapp_team_messages where body = '¿Sigue activo?'") === 0, "y lo que escriba ya no se guarda");
sql(`update businesses set whatsapp_team = true where id = '${businessId}'`);

/* ================================================================================================ */
console.log("WhatsApp bloquea o restringe el número, o no deja conectar");

const alerts = (title: string) => ntfy.received.filter((n: { title: string }) => n.title === `Agenda360: ${title}`) as { title: string; priority: number; message: string }[];
const BLOCKED = "WhatsApp bloqueó el número del equipo";
const lastPassAgo = (interval: string) => sql(`update whatsapp_device set last_pass_at = now() - interval '${interval}'`);
setMode("bloqueado");
r = await elena("POST", `${B}/appointments`, input());
const whileBlocked = r.body;
pass = await cronPass();
state = await status();
ok(alerts(BLOCKED).length === 1 && alerts(BLOCKED)[0].priority === 5, "un bloqueo se avisa por ntfy, como urgente", ntfy.received.at(-1));
ok(pass.output.includes("bloqueado por WhatsApp (código 403)"), "y queda en el registro con su código", pass.output.slice(-400));
ok(state.state === "linked" && state.lastError === "bloqueado" && sql("select session is not null from whatsapp_device") === "t", "la sesión se conserva, por si vuelve", state);
ok(rows(whileBlocked.id).every((row) => row.status === "pending"), "los avisos esperan");
ok(lastAudit("platform.whatsapp_team_blocked").endsWith("WhatsApp bloqueó el número del chip del equipo (+593•••••••30, código 403)"), "y va a la actividad", lastAudit("platform.whatsapp_team_blocked"));
rmSync(join(dir, "modo"), { force: true });
pass = await cronPass();
ok(rows(whileBlocked.id).every((row) => row.status === "pending") && pass.sent.length === 0, "no insiste en la pasada siguiente");
setMode("bloqueado");
lastPassAgo("61 minutes");
await cronPass();
ok(alerts(BLOCKED).length === 1 && count("select count(*) from audit_logs where action = 'platform.whatsapp_team_blocked'") === 1, "a la hora prueba otra vez, sin repetir el aviso");
rmSync(join(dir, "modo"), { force: true });
lastPassAgo("61 minutes");
await cronPass();
ok(alerts("el WhatsApp del equipo volvió a funcionar").length === 1 && rows(whileBlocked.id).every((row) => row.status === "sent"), "si vuelve, avisa y sale lo que esperaba", rows(whileBlocked.id));
ok((await status()).lastError === null, "y el panel ya no muestra el problema");

setMode("restringido");
r = await elena("POST", `${B}/appointments`, input());
const restricted = r.body;
await elena("POST", `${B}/appointments`, input());
pass = await cronPass();
ok(rows(restricted.id).every((row) => row.status === "failed" && row.reason === "restringido"), "un mensaje rechazado no queda como enviado", rows(restricted.id));
ok(alerts("WhatsApp restringió el número del equipo").length === 1 && (await status()).lastError === "restringido", "y avisa la restricción una vez, con dos mensajes rechazados");
rmSync(join(dir, "modo"), { force: true });

setMode("caido");
lastPassAgo("40 minutes");
await cronPass();
const OFFLINE = "el WhatsApp del equipo lleva horas sin conectar";
ok(alerts(OFFLINE).length === 0 && (await status()).lastError === "sin_conexion", "un corte corto no molesta");
lastPassAgo("3 hours");
await cronPass();
await cronPass();
ok(alerts(OFFLINE).length === 1, "más de 2 horas sin conectar se avisa, una sola vez", alerts(OFFLINE).length);
rmSync(join(dir, "modo"), { force: true });
await cronPass();
ok(alerts("el WhatsApp del equipo volvió a funcionar").length === 2, "y cuando vuelve también");
ok(!JSON.stringify(ntfy.received).includes("994060930"), "ningún aviso lleva el número");

/* ================================================================================================ */
console.log("WhatsApp desvincula el chip, y desvincular desde el panel");

setMode("desvinculado");
r = await elena("POST", `${B}/appointments`, input());
const whileLoggedOut = r.body;
pass = await cronPass();
state = await status();
ok(state.state === "logged_out" && sql("select coalesce(session, '') from whatsapp_device") === "", "si WhatsApp cerró la sesión, el chip queda «desvinculado» y sin sesión", state);
ok(rows(whileLoggedOut.id).every((row) => row.status === "pending"), "los avisos quedan en espera, sin perderse");
ok(ntfy.received.some((n: { title: string }) => n.title === "Agenda360: se desvinculó el WhatsApp del equipo"), "y avisa por ntfy");
ok(lastAudit("platform.whatsapp_team_logged_out").includes("WhatsApp desvinculó el chip del equipo"), "y lo anota la actividad");
rmSync(join(dir, "modo"), { force: true });

r = await admin("POST", "/admin/whatsapp-team/link", { phone: "0994060930" });
const relinking = cronPass();
for (let i = 0; i < 300 && !(await status()).pairingCode; i++) await sleep(100);
writeFileSync(join(dir, "emparejar"), "1");
await relinking;
ok((await status()).state === "linked", "se vuelve a vincular desde el panel");
pass = await cronPass();
ok(rows(whileLoggedOut.id).every((row) => row.status === "sent"), "y sale lo que estaba en espera", rows(whileLoggedOut.id));

r = await admin("POST", "/admin/whatsapp-team/unlink");
ok(r.status === 200 && r.body.state === "unlink_requested", "desvincular deja el pedido para el cron", r.body);
ok(lastAudit("platform.whatsapp_team_unlinked").endsWith("Desvinculó el WhatsApp del equipo (+593•••••••30)"), "y lo anota la actividad", lastAudit("platform.whatsapp_team_unlinked"));
pass = await cronPass();
state = await status();
ok(state.state === "unlinked" && existsSync(join(dir, "cerrada")) && sql("select coalesce(session, '') from whatsapp_device") === "", "la pasada cierra el dispositivo y borra la sesión", state);
r = await admin("POST", "/admin/whatsapp-team/link", { phone: "0994060930" });
r = await admin("POST", "/admin/whatsapp-team/unlink");
ok(r.status === 200 && r.body.state === "unlinked", "un pedido de vincular que no empezó se cancela al momento", r.body);

/* ================================================================================================ */
console.log("Al empezar cada mes, los chats del anterior se borran");

const { purgeOldTeamMessages } = await import("../src/modules/whatsapp-team/team-pass.ts");
const { pool } = await import("../src/core/db/pool.ts");
sql("delete from whatsapp_team_messages");
// Horas UTC: en Ecuador son 5 menos.
for (const [name, at] of [["primero", "2027-01-01T06:00:00Z"], ["treinta", "2027-01-30T20:00:00Z"], ["ultima-noche", "2027-02-01T01:00:00Z"], ["febrero", "2027-02-01T05:10:00Z"]]) {
  sql(`insert into whatsapp_team_messages (kind, notice, phone, status, created_at, dedupe_key) values ('reply', 'auto', '${STRANGER}', 'sent', '${at}', 'mes:${name}')`);
}
const keptAt = async (at: string) => {
  await purgeOldTeamMessages(new Date(at));
  return sql("select coalesce(string_agg(replace(dedupe_key, 'mes:', ''), ' ' order by created_at), '') from whatsapp_team_messages");
};
let left = await keptAt("2027-02-01T04:50:00Z");
ok(left === "primero treinta ultima-noche febrero", "el 31 a las 23:50 de Ecuador siguen todos, también los del día 1", left);
left = await keptAt("2027-02-01T05:20:00Z");
ok(left === "ultima-noche febrero", "el 1 se borran los del mes anterior, menos los de las últimas 24 horas", left);
left = await keptAt("2027-02-02T01:10:00Z");
ok(left === "febrero", "y ésos, al cumplirlas: sólo queda el mes nuevo", left);
await pool.end();

rmSync(dir, { recursive: true, force: true });
ntfy.close();
done("de los avisos por WhatsApp al equipo");
