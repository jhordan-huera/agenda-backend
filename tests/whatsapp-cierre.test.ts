// El cierre del día por WhatsApp (spec 077): al terminar la jornada, las citas sin marcar con sus botones, una sola vez;
// tocar un botón (o contestar «sí», «no pagó» o «no») cambia la cita y contesta cómo quedó, sin aceptar la respuesta de
// otro número; lo ya marcado, lo vencido y lo movido; el teléfono del negocio, la espera conectada y el chat del panel.
// El WhatsApp es uno falso en una carpeta (WHATSAPP_TEAM_FAKE_DIR). Datos ficticios.
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { randomBytes, randomUUID } from "node:crypto";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { cedulaFor } from "./helpers/cedula.mjs";
import { checks, count, fakeNtfy, login, runCron, sleep, sql } from "./helpers/harness.ts";
import { closingAnswerOf } from "../src/modules/whatsapp-team/team-text.ts";
import { getZonedNow } from "../src/shared/lib/time.ts";
import type { WhatsAppTeamConversation, WhatsAppTeamStatus } from "../src/shared/types/index.ts";

const { ok, done } = checks();
const ntfy = await fakeNtfy();
const dir = mkdtempSync(join(tmpdir(), "agendo-wa-cierre-"));
const teamEnv = { WHATSAPP_SESSION_KEY: randomBytes(24).toString("hex"), WHATSAPP_TEAM_FAKE_DIR: dir };

let ipSeq = 0;
const as = (email: string) => login(email, { ip: `198.51.100.${(ipSeq++ % 250) + 1}` });
const admin = await as("admin@demo.com");
const ricardo = await as("ricardo@demo.com"); // propietario de la Clínica Dental
const elena = await as("elena@demo.com"); // recepción
const businessId: string = ricardo.session.businessId;
const B = `/businesses/${businessId}`;
const VALERIA = sql(`select p.id from professionals p join users u on u.id = p.user_id where u.email = 'valeria@demo.com' and p.business_id = '${businessId}'`);
const ANDRES = sql(`select id from professionals where business_id = '${businessId}' and display_name = 'Dr. Andrés Vega'`);
const consult = sql(`select id from services where business_id = '${businessId}' and name = 'Consulta odontológica'`);
const VALERIA_PHONE = "593991112233";
const BUSINESS_PHONE = "59322345678";
const STRANGER = "593987654321";
sql(`update users set phone = '099 111 2233' where email = 'valeria@demo.com'`);

// En el negocio son siempre entre las 13:00 y las 14:00: la prueba no depende de la hora en que corre.
const shift = 13 - new Date().getUTCHours();
sql(`update businesses set phone = '(02) 234-5678', timezone = 'Etc/GMT${shift > 0 ? "-" : "+"}${Math.abs(shift)}' where id = '${businessId}'`);
const zone = sql(`select timezone from businesses where id = '${businessId}'`);
const today = getZonedNow(zone).date;
sql(`update professionals set daily_agenda = false where business_id = '${businessId}'`);
// Sin citas demo ese día; y el horario de ese día, el que ponga cada caso.
sql(`update appointments set status = 'cancelled' where business_id = '${businessId}' and date between '${today}'::date - 1 and '${today}'::date + 1`);
const endsAt = (professionalId: string, end: string) =>
  sql(
    `insert into schedules (business_id, professional_id, day_of_week, is_active, intervals)
     values ('${businessId}', '${professionalId}', extract(dow from '${today}'::date)::int, true, '[{"start": "08:00", "end": "${end}"}]')
     on conflict (professional_id, day_of_week) do update set is_active = true, intervals = excluded.intervals`,
  );

const tag = Date.now().toString(36);
const NAMES = ["Martina Zambrano", "Bruno Cárdenas", "Carla Espinoza", "Darío Fuentes", "Eva Guamán", "Fabio Herrera", "Gina Intriago", "Hugo Jaramillo"];
let seq = 0;
async function visit(startTime: string, fields: Record<string, unknown> = {}): Promise<{ id: string; name: string }> {
  const name = NAMES[seq++ % NAMES.length]!;
  const clientId = sql(
    `insert into clients (business_id, name, document_id, email, phone)
     values ('${businessId}', '${name}', '${cedulaFor(`wa-cierre-${tag}-${seq}`)}', 'cierre.${seq}.${tag}@example.com', '0997776655') returning id`,
  ).split("\n")[0];
  const r = await elena("POST", `${B}/appointments`, {
    clientId, serviceId: consult, date: today, startTime, durationMinutes: 30, price: 20, status: "confirmed", notes: "", professionalId: VALERIA, ...fields,
  });
  if (!r.body?.id) throw new Error(`No se creó la cita de las ${startTime}: ${JSON.stringify(r.body)}`);
  return { id: r.body.id, name };
}
const appointment = (id: string) =>
  JSON.parse(sql(`select json_build_object('status', status, 'paid', paid_at is not null, 'origin', coalesce(paid_origin, '')) from appointments where id = '${id}'`)) as {
    status: string; paid: boolean; origin: string;
  };
const lastAudit = (id: string, action: string) =>
  sql(`select actor_name || '|' || summary from audit_logs where entity_id = '${id}' and action = '${action}' order by created_at desc limit 1`);

interface Sent { phone: string; text: string; id?: string; buttons?: { id: string; text: string }[] }
const allSent = (): Sent[] =>
  existsSync(join(dir, "enviados.jsonl")) ? readFileSync(join(dir, "enviados.jsonl"), "utf8").split("\n").filter(Boolean).map((line) => JSON.parse(line) as Sent) : [];
interface Incoming { phone: string; text: string; id?: string; buttonId?: string; quotedId?: string }
const receive = (messages: Incoming[]) => writeFileSync(join(dir, "entrantes.json"), JSON.stringify(messages));
async function run(script: string, env: Record<string, string> = {}) {
  const from = allSent().length;
  const started = Date.now();
  const result = await runCron(ntfy.url, { ...teamEnv, ...env }, script);
  return { ...result, sent: allSent().slice(from), ms: Date.now() - started };
}
const cronPass = () => run("scripts/cron.ts");
/** La espera conectada: deja 10 s para guardar la sesión, así que escucha `seconds`. */
const listen = (seconds = 4) => run("scripts/whatsapp-cierre.ts", { ESCUCHAR_HASTA: String(Math.floor(Date.now() / 1000) + 10 + seconds) });
const press = (card: Sent, index: number, phone = VALERIA_PHONE): Incoming => ({ phone, text: card.buttons![index]!.text, buttonId: card.buttons![index]!.id, quotedId: card.id });

/* ================================================================================================ */
console.log("Lo que cuenta como respuesta escrita");
ok(
  closingAnswerOf("Sí") === "yes" && closingAnswerOf("asistió 👍") === "yes" && closingAnswerOf("No pagó.") === "unpaid" && closingAnswerOf("NO") === "no" &&
    closingAnswerOf("no vino") === "no" && closingAnswerOf("no puedo ahora") === null && closingAnswerOf("BAJA") === null && closingAnswerOf("") === null,
  "«sí», «no pagó» y «no», sin tildes ni signos; una frase, no",
);

// El chip, vinculado, y el negocio, encendido.
await admin("POST", "/admin/whatsapp-team/link", { phone: "0994060930" });
writeFileSync(join(dir, "emparejar"), "1");
await cronPass();
ok(((await admin("GET", "/admin/whatsapp-team")).body as WhatsAppTeamStatus).state === "linked", "el chip queda vinculado");
await admin("PUT", `/admin/businesses/${businessId}/whatsapp-team`, { enabled: true });

/* ================================================================================================ */
console.log("Cuándo sale");

endsAt(VALERIA, "20:00");
endsAt(ANDRES, "20:00");
const first = await visit("09:00");
const second = await visit("10:00");
const free = await visit("11:00", { price: 0 });
sql("delete from whatsapp_team_messages");
let pass = await cronPass();
ok(pass.code === 0 && pass.sent.length === 0, "antes de la hora de cierre no sale nada", pass.sent);
endsAt(VALERIA, "12:30");
pass = await cronPass();
const [header, ...cards] = pass.sent;
ok(pass.sent.length === 4 && pass.sent.every((item) => item.phone === VALERIA_PHONE), "al cerrar, uno de entrada y uno por cita, a su celular", pass.sent);
ok(header!.text.startsWith("🌙 *Cierre del día* · ") && header!.text.includes("Tienes 3 citas de hoy sin marcar") && !header!.buttons, "el de entrada dice cuántas son", header);
ok(
  cards[0]?.text.startsWith("*09:00 · Martina Z.*\n") && cards[1]?.text.startsWith("*10:00 · Bruno C.*\n") && cards[2]?.text.startsWith("*11:00 · Carla E.*\n"),
  "las citas, en orden y con el paciente a medias",
  cards.map((card) => card.text),
);
ok(cards[0]?.buttons?.map((b) => b.text).join("|") === "✅ Asistió|💵 Asistió, no pagó|❌ No asistió", "con los tres botones", cards[0]?.buttons);
ok(cards[2]?.buttons?.map((b) => b.text).join("|") === "✅ Asistió|❌ No asistió", "una cita sin precio no pregunta por el pago", cards[2]?.buttons);
ok(pass.output.includes("cierres 1 (citas marcadas 0)"), "el registro del cron, sólo con cifras", pass.output.slice(-500));
pass = await cronPass();
ok(pass.sent.length === 0, "una sola vez por día", pass.sent);

/* ================================================================================================ */
console.log("Tocar un botón");

const emailsOf = (id: string) => count(`select count(*) from notifications where appointment_id = '${id}'`);
const emailsBefore = emailsOf(first.id); // el de la cita creada
receive([press(cards[0]!, 0)]);
let heard = await listen();
ok(appointment(first.id).status === "completed" && appointment(first.id).paid && appointment(first.id).origin === "completion", "«Asistió»: completada y pagada", appointment(first.id));
ok(heard.sent.length === 1 && heard.sent[0]!.phone === VALERIA_PHONE && heard.sent[0]!.text === "✅ *Martina Z.* asistió. La cita quedó completada y pagada.", "y le contesta cómo quedó, sin la respuesta automática", heard.sent);
ok(/Valeria/.test(lastAudit(first.id, "appointment.completed")) && lastAudit(first.id, "appointment.completed").includes("(por WhatsApp)"), "la actividad dice quién y por dónde", lastAudit(first.id, "appointment.completed"));
ok(emailsOf(first.id) === emailsBefore && emailsBefore > 0, "al paciente no se le escribe", [emailsBefore, emailsOf(first.id)]);
ok(heard.code === 0 && heard.output.includes("citas marcadas 1"), "el registro de la espera, sólo con cifras", heard.output);

receive([press(cards[1]!, 1, STRANGER), press(cards[1]!, 0, BUSINESS_PHONE)]);
pass = await cronPass();
ok(appointment(second.id).status === "confirmed" && !pass.sent.some((item) => item.phone === STRANGER), "el botón tocado desde otro número no cambia nada", { state: appointment(second.id), sent: pass.sent });

receive([{ phone: VALERIA_PHONE, text: "Sí" }]);
heard = await listen();
ok(appointment(second.id).status === "confirmed" && heard.sent.length === 1 && heard.sent[0]!.text.startsWith("Tienes varias citas sin marcar"), "«sí» sin citar, con dos esperando: pregunta cuál", heard.sent);
receive([{ phone: VALERIA_PHONE, text: "No pagó", quotedId: cards[1]!.id }]);
heard = await listen();
ok(appointment(second.id).status === "completed" && !appointment(second.id).paid, "«no pagó», citando el mensaje: completada y sin pagar", appointment(second.id));
ok(heard.sent[0]?.text === "💵 *Bruno C.* asistió. La cita quedó completada, con el pago pendiente.", "y lo dice", heard.sent);
ok(lastAudit(second.id, "appointment.completed").includes("(por WhatsApp, falta el pago)") && lastAudit(second.id, "appointment.paid") === "", "la actividad no anota un pago", lastAudit(second.id, "appointment.completed"));

receive([press(cards[2]!, 1)]);
heard = await listen(30);
ok(appointment(free.id).status === "no_show", "«No asistió»", appointment(free.id));
ok(heard.sent[0]?.text === "❌ *Carla E.* no asistió. Ya quedó así en tu agenda.\n\nListo, cerraste tu día 👏", "con la última, dice que cerró el día", heard.sent);
ok(heard.ms < 20_000, "sin citas por contestar, el chip deja de esperar", heard.ms);
heard = await listen(30);
ok(heard.output.includes("nada que esperar") && heard.ms < 10_000, "y la siguiente espera termina sin conectarse", heard.output);

/* ================================================================================================ */
console.log("Lo que ya está marcado, lo repetido y lo vencido");

receive([press(cards[2]!, 0)]);
sql("update whatsapp_device set last_pass_at = now() - interval '1 hour'");
pass = await cronPass();
ok(appointment(free.id).status === "completed" && pass.sent[0]?.text.startsWith("✅ *Carla E.* asistió. La cita quedó completada."), "un «No asistió» por error se corrige con «Asistió»", pass.sent);
sql("update whatsapp_device set last_pass_at = now() - interval '1 hour'");
receive([{ ...press(cards[0]!, 2), id: "REPETIDO" }]);
pass = await cronPass();
ok(appointment(first.id).status === "completed" && pass.sent.length === 1 && pass.sent[0]!.text.includes("ya está completada") && pass.sent[0]!.text.includes("/dashboard/calendar"), "una completada no cambia: manda al panel", pass.sent);
sql("update whatsapp_device set last_pass_at = now() - interval '1 hour'");
receive([{ ...press(cards[0]!, 2), id: "REPETIDO" }]);
pass = await cronPass();
ok(pass.sent.length === 0, "si WhatsApp reenvía el mismo toque, no contesta dos veces", pass.sent);

sql(`update appointments set status = 'confirmed', paid_at = null, paid_origin = null where id in ('${first.id}', '${second.id}')`);
sql(`update whatsapp_team_messages set sent_at = now() - interval '8 days' where appointment_id = '${first.id}' and kind = 'closing'`);
receive([press(cards[0]!, 0)]);
heard = await listen();
ok(appointment(first.id).status === "confirmed" && heard.sent[0]?.text.startsWith("Ese mensaje ya venció"), "un botón de hace más de 7 días ya no vale", heard.sent);
receive([{ phone: VALERIA_PHONE, text: "sí" }]);
heard = await listen();
ok(appointment(second.id).status === "completed" && appointment(second.id).paid, "«sí» sin citar, con una sola esperando, vale por esa", appointment(second.id));

/* ================================================================================================ */
console.log("El teléfono del negocio, lo marcado en el panel y quien no quiere avisos");

const atDesk = await visit("09:30", { professionalId: ANDRES });
const closedInPanel = await visit("10:30", { professionalId: ANDRES });
sql("delete from whatsapp_team_messages where status = 'pending'");
await elena("PATCH", `${B}/appointments/${closedInPanel.id}/status`, { status: "completed", notify: false });
if (appointment(closedInPanel.id).status !== "completed") sql(`update appointments set status = 'completed' where id = '${closedInPanel.id}'`);
endsAt(ANDRES, "12:00");
pass = await cronPass();
ok(
  pass.sent.length === 2 && pass.sent.every((item) => item.phone === BUSINESS_PHONE) && pass.sent[0]!.text.startsWith("👤 Agenda de Dr. Andrés Vega\n🌙") && pass.sent[0]!.text.includes("Tienes 1 cita de hoy"),
  "sin usuario, al teléfono del negocio, con el nombre de la agenda y sólo lo que falta",
  pass.sent,
);
receive([press(pass.sent[1]!, 0, BUSINESS_PHONE)]);
heard = await listen(30);
ok(appointment(atDesk.id).status === "completed" && lastAudit(atDesk.id, "appointment.completed").startsWith("WhatsApp del negocio|"), "lo marca el teléfono del negocio", lastAudit(atDesk.id, "appointment.completed"));

sql(`delete from whatsapp_team_messages where dedupe_key like 'equipo-cierre%'`);
sql(`update appointments set status = 'confirmed' where id = '${first.id}'`);
sql(`insert into whatsapp_team_opt_outs (phone) values ('${VALERIA_PHONE}')`);
pass = await cronPass();
ok(pass.sent.length === 0 && count("select count(*) from whatsapp_team_messages where kind = 'closing' and reason = 'baja'") === 2, "a quien respondió BAJA no le llega", pass.sent);
sql("delete from whatsapp_team_opt_outs");
sql(`delete from whatsapp_team_messages where dedupe_key like 'equipo-cierre%'`);
await admin("PUT", `/admin/businesses/${businessId}/whatsapp-team`, { enabled: false });
pass = await cronPass();
ok(count("select count(*) from whatsapp_team_messages where kind = 'closing'") === 0 && pass.sent.length === 0, "con el negocio apagado, tampoco");
await admin("PUT", `/admin/businesses/${businessId}/whatsapp-team`, { enabled: true });

/* ================================================================================================ */
console.log("Muchas citas y el chat del panel");

for (let i = 0; i < 11; i++) await visit(`0${Math.floor((60 + i * 30) / 60)}:${i % 2 ? "30" : "00"}`);
sql(`delete from whatsapp_team_messages`);
pass = await cronPass();
ok(pass.sent.length === 11 && pass.sent[0]!.text.includes("Tienes 12 citas") && pass.sent[0]!.text.includes("Van las primeras 10"), "como mucho 10 citas; las demás, en el panel", [pass.sent.length, pass.sent[0]?.text]);
receive([{ ...press(pass.sent[1]!, 0), id: randomUUID() }]);
await listen(2);
await sleep(50);
const talk = (await admin("GET", `/admin/whatsapp-team/chats/${VALERIA}`)).body as WhatsAppTeamConversation;
const shown = talk.messages.filter((message) => message.kind === "closing" && message.notice === "appointment");
ok(shown.length === 10 && shown[0]!.buttons?.length === 3 && shown[0]!.text === pass.sent[1]!.text, "el chat del panel muestra las citas con sus botones", shown[0]);
ok(talk.messages.some((message) => message.direction === "in" && message.text === "✅ Asistió"), "y lo que tocó");

/* ================================================================================================ */
console.log("Lo que llega al cerrar y lo que viene mal");

const visitOf = (card: Sent) => sql(`select appointment_id from whatsapp_team_messages where id = '${card.buttons![0]!.id.split(":")[1]}'`);
const [, , lateCard, afterBad, afterBroken] = pass.sent;
writeFileSync(join(dir, "al-cerrar.json"), JSON.stringify([press(lateCard!, 0)]));
let last = await cronPass();
ok(appointment(visitOf(lateCard!)).status === "completed", "un botón tocado justo cuando el chip se desconecta también cuenta", last.output.slice(-300));
last = await cronPass();
ok(last.sent.some((item) => item.text.startsWith("✅ ")), "y se le contesta en la pasada siguiente", last.sent);
receive([{ phone: STRANGER, text: "hola", buttonId: `cierre:${"-".repeat(36)}:yes` }, press(afterBad!, 0)]);
last = await cronPass();
ok(last.code === 0 && appointment(visitOf(afterBad!)).status === "completed" && !last.output.includes("Falló"), "un botón inventado se ignora", last.output.slice(-300));
receive([{ phone: VALERIA_PHONE, text: "\u0000" }, press(afterBroken!, 0)]);
last = await cronPass();
ok(last.code === 0 && appointment(visitOf(afterBroken!)).status === "completed", "un mensaje que no se puede guardar no se lleva a los que venían con él", last.output.slice(-300));

rmSync(dir, { recursive: true, force: true });
ntfy.close();
done("del cierre del día por WhatsApp");
