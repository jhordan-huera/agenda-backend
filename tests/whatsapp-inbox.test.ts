// Recordatorios por WhatsApp (spec 060), lo que no es el envío: el super admin habilita cada negocio (con su
// actividad) y ve el estado del número; la casilla de la reserva online sólo aparece con el negocio habilitado y el
// número conocido, y sólo vale para la ficha con el teléfono escrito; la marca del equipo en la ficha (con su
// actividad, el 403 y el 409); y lo que llega al número por el webhook: la clave, lo que se ignora, la baja (en todos
// los negocios, con la confirmación y la actividad) y la respuesta automática, una al día y con el contacto del
// negocio. Con el Evolution falso de scripts/test.ts (TEST_EVOLUTION_URL).
import { randomUUID } from "node:crypto";
import { cedulaFor } from "./helpers/cedula.mjs";
import { BASE, agent, checks, count, login, sql } from "./helpers/harness.ts";
import { getAvailableSlots, scopeToProfessional } from "../src/shared/lib/availability.ts";
import { addDaysISO, getZonedNow } from "../src/shared/lib/time.ts";
import type { Business, Client, PublicBusinessProfile, WhatsAppStatus } from "../src/shared/types/index.ts";

const { ok, done } = checks();
const EVOLUTION = process.env.TEST_EVOLUTION_URL!;
const evolution = {
  received: async () => (await (await fetch(`${EVOLUTION}/recibidos`)).json()) as { number: string; text: string }[],
  clear: () => fetch(`${EVOLUTION}/recibidos`, { method: "DELETE" }),
};
const { runWhatsAppPass } = await import("../src/modules/whatsapp/index.ts");
const { isOptOut } = await import("../src/modules/whatsapp/whatsapp-inbox.ts");
const { pool } = await import("../src/core/db/pool.ts");

const admin = await login("admin@demo.com");
const ricardo = await login("ricardo@demo.com"); // propietario de la Clínica Dental Sonrisa
const elena = await login("elena@demo.com"); // Recepción
const jhordan = await login("jhordan@demo.com"); // propietario de otro negocio
const businessId: string = ricardo.session.businessId;
const otherId: string = jhordan.session.businessId;
const B = `/businesses/${businessId}`;
const business = (await ricardo("GET", B)).body as Business;
const slug = business.slug;
const visitor = agent();
const publicProfile = async () => (await visitor("GET", `/public/businesses/${slug}?t=${Date.now()}`)).body as PublicBusinessProfile;
const switchBusiness = (enabled: unknown, who = admin) => who("PUT", `/admin/businesses/${businessId}/whatsapp-reminders`, { enabled });
const consent = (clientId: string) =>
  sql(
    `select whatsapp_reminders || '|' || coalesce(whatsapp_reminders_source, '') || '|' || (whatsapp_reminders_at is not null)
       from clients where id = '${clientId}'`,
  );
/** La última entrada de la actividad de esa acción sobre esa ficha o negocio: «quién|cambios». */
const lastAudit = (action: string, entityId: string) =>
  sql(
    `select actor_name || '|' || changes::text from audit_logs
      where action = '${action}' and entity_id = '${entityId}' order by created_at desc limit 1`,
  );

console.log("El super admin habilita el negocio");
// Una pasada con el servidor conectado guarda su estado y su número.
await runWhatsAppPass({ sleep: async () => {} });
let r = await admin("GET", "/admin/whatsapp");
const status = r.body as WhatsAppStatus;
ok(
  r.status === 200 && status.state === "connected" && status.number === "+593 99 000 0000" && status.checkedAt && status.dailyLimit === 150,
  "el estado del número, el número y el tope del día",
  r.body,
);
ok((await ricardo("GET", "/admin/whatsapp")).status === 403, "sólo el super admin lo ve");
ok((await publicProfile()).whatsapp === null, "sin habilitar, la reserva no ofrece la casilla");
await ricardo("PATCH", B, { whatsappReminders: true });
ok((await ricardo("GET", B)).body.whatsappReminders === false, "el propietario no puede habilitarlo");
r = await switchBusiness(true, ricardo);
ok(r.status === 403, "ni con la ruta del super admin", r.status);
r = await switchBusiness("sí");
ok(r.status === 400, "el valor tiene que ser sí o no", r.body);
r = await switchBusiness(true);
ok(r.status === 200 && (r.body as Business).whatsappReminders === true, "el super admin lo habilita", r.body?.whatsappReminders);
ok(
  lastAudit("platform.whatsapp_reminders_changed", businessId).endsWith('|[{"after": "Sí", "label": "Recordatorios por WhatsApp", "before": "No"}]'),
  "y queda en la actividad del negocio",
  lastAudit("platform.whatsapp_reminders_changed", businessId),
);
r = await switchBusiness(true);
ok(r.status === 200 && count(`select count(*) from audit_logs where action = 'platform.whatsapp_reminders_changed'`) === 1, "habilitarlo otra vez no repite la entrada");
ok((await admin("GET", "/admin/whatsapp")).body.enabledBusinesses === 1, "el super admin ve cuántos negocios lo tienen");
ok((await publicProfile()).whatsapp?.from === "+593 99 000 0000", "la reserva ofrece la casilla, con el número que escribirá", (await publicProfile()).whatsapp);
ok(!("whatsappReminders" in (await publicProfile()).business), "sin el interruptor en los datos públicos del negocio");
sql("update platform_settings set whatsapp_state = 'unconfigured', whatsapp_number = ''");
ok((await publicProfile()).whatsapp === null, "sin el número, tampoco");
sql("update platform_settings set whatsapp_state = 'disconnected', whatsapp_number = '593990000000'");
ok((await publicProfile()).whatsapp?.from === "+593 99 000 0000", "desconectado un rato, sí: el consentimiento vale para cuando vuelva");
sql("update platform_settings set whatsapp_state = 'connected'");

console.log("La casilla de la reserva online");
await ricardo("PATCH", B, { bookingSettings: { ...business.bookingSettings, chooseProfessional: true, maxClientBookingsPerDay: 1, minNoticeHours: 0 } });
const agendas = (await ricardo("GET", `${B}/professionals`)).body as { id: string; displayName: string }[];
const valeriaAgenda = agendas.find((p) => p.displayName === "Dra. Valeria Cruz")!;
sql(`update professionals set all_services = true where id = '${valeriaAgenda.id}'`);
const profile = await publicProfile();
const service = profile.services.find((s) => s.modes.includes("business") && s.peoplePerSession === 1)!;
const tag = Date.now().toString(36);
let seed = 600;
const person = (name: string) => {
  seed++;
  return { documentId: cedulaFor(`${tag}-${seed}`), name, email: `${name.split(" ")[0].normalize("NFD").replace(/\p{Diacritic}/gu, "").toLowerCase()}.${seed}.${tag}@correo.ec`, phone: `+593 98 ${seed} 4567` };
};
type Person = ReturnType<typeof person>;
const used = new Set<string>();
/** Una hora libre de la agenda de Valeria, una por día (una cita por persona al día). */
async function freeSlot(): Promise<{ date: string; startTime: string }> {
  const current = await publicProfile();
  const now = getZonedNow(current.business.timezone);
  const context = scopeToProfessional({ ...current, settings: current.business.bookingSettings, now }, valeriaAgenda.id);
  for (let d = 2; d < 120; d++) {
    const date = addDaysISO(now.date, d);
    if (used.has(date)) continue;
    const [startTime] = getAvailableSlots(date, service.durationMinutes, context);
    if (startTime) {
      used.add(date);
      return { date, startTime };
    }
  }
  throw new Error("No hay horas libres");
}
const book = async (who: Person, whatsappReminders?: boolean) =>
  visitor("POST", `/public/businesses/${slug}/bookings`, {
    serviceId: service.id,
    ...(await freeSlot()),
    professionalId: valeriaAgenda.id,
    notes: "",
    ...who,
    extraPatients: [],
    ...(whatsappReminders === undefined ? {} : { whatsappReminders }),
  });
const clientByEmail = (email: string) => sql(`select id from clients where business_id = '${businessId}' and email = '${email}'`);

const newcomer = person("Nora Nueva");
r = await book(newcomer, true);
const noraId = clientByEmail(newcomer.email);
ok(r.status === 200 && consent(noraId) === "true|booking|true", "una paciente nueva que marca la casilla acepta", [r.status, consent(noraId)]);
ok(lastAudit("client.whatsapp_reminders_changed", noraId).startsWith("Reserva online|"), "y queda en la actividad como «Reserva online»", lastAudit("client.whatsapp_reminders_changed", noraId));
const nora = (await ricardo("GET", `${B}/clients/${noraId}`)).body as Client;
ok(nora.whatsappReminders === true && nora.whatsappRemindersSource === "booking" && nora.whatsappRemindersAt, "la ficha lo muestra, con la fecha y el origen", nora);
const unticked = person("Omar Sin Casilla");
r = await book(unticked);
ok(r.status === 200 && consent(clientByEmail(unticked.email)) === "false||false", "sin la casilla, no", consent(clientByEmail(unticked.email)));
const known = person("Paula Conocida");
const knownId: string = (await ricardo("POST", `${B}/clients`, { ...known, address: "", notes: "", isActive: true })).body.id;
r = await book(known, true);
ok(r.status === 200 && consent(knownId) === "true|booking|true", "una paciente con ficha y el mismo teléfono, sí", [r.status, consent(knownId)]);
const moved = person("Quena Otro Teléfono");
const movedId: string = (await ricardo("POST", `${B}/clients`, { ...moved, address: "", notes: "", isActive: true })).body.id;
r = await book({ ...moved, phone: "+593 99 765 0000" }, true);
ok(r.status === 200 && consent(movedId).startsWith("false|"), "con otro teléfono que el de su ficha, no", [r.status, consent(movedId)]);
await switchBusiness(false);
const late = person("Raúl Deshabilitado");
r = await book(late, true);
ok(r.status === 200 && consent(clientByEmail(late.email)).startsWith("false|"), "con el negocio sin habilitar, la casilla no vale aunque llegue", r);
await switchBusiness(true);

console.log("La marca del equipo en la ficha");
const sofia = person("Sofía Mostrador");
const sofiaId: string = (await ricardo("POST", `${B}/clients`, { ...sofia, address: "", notes: "", isActive: true })).body.id;
r = await elena("PUT", `${B}/clients/${sofiaId}/whatsapp-reminders`, { enabled: true });
ok(
  r.status === 200 && (r.body as Client).whatsappReminders && r.body.whatsappRemindersSource === "team" && r.body.whatsappRemindersAt,
  "Recepción la marca cuando la paciente lo pide",
  r.body,
);
const elenaName = sql("select first_name || ' ' || last_name from users where email = 'elena@demo.com'");
ok(
  lastAudit("client.whatsapp_reminders_changed", sofiaId) ===
    `${elenaName}|[{"after": "Sí", "label": "Recordatorios por WhatsApp", "before": "No"}]`,
  "con su entrada en la actividad: No → Sí",
  lastAudit("client.whatsapp_reminders_changed", sofiaId),
);
ok(sql(`select whatsapp_reminders_by = (select id from users where email = 'elena@demo.com') from clients where id = '${sofiaId}'`) === "t", "y quién la marcó");
r = await elena("PUT", `${B}/clients/${sofiaId}/whatsapp-reminders`, { enabled: "si" });
ok(r.status === 400, "el valor tiene que ser sí o no", r.body);
r = await jhordan("PUT", `${B}/clients/${sofiaId}/whatsapp-reminders`, { enabled: false });
ok(r.status === 403 && consent(sofiaId).startsWith("true|"), "nadie de otro negocio puede tocarla", r.status);
r = await jhordan("PUT", `/businesses/${otherId}/clients/${sofiaId}/whatsapp-reminders`, { enabled: false });
ok(r.status === 404 && consent(sofiaId).startsWith("true|"), "ni desde su negocio", r.status);
await switchBusiness(false);
const tomas = person("Tomás Tarde");
const tomasId: string = (await ricardo("POST", `${B}/clients`, { ...tomas, address: "", notes: "", isActive: true })).body.id;
r = await elena("PUT", `${B}/clients/${tomasId}/whatsapp-reminders`, { enabled: true });
ok(r.status === 409 && r.body.error.message === "Los recordatorios por WhatsApp no están habilitados en este negocio.", "con el negocio sin habilitar no se puede marcar", r.body);
r = await elena("PUT", `${B}/clients/${sofiaId}/whatsapp-reminders`, { enabled: false });
ok(r.status === 200 && r.body.whatsappReminders === false && consent(sofiaId) === "false|team|true", "pero sí quitarla", r.body);
await switchBusiness(true);
r = await ricardo("GET", B);
ok(r.status === 200 && r.body.whatsappReminders === true, "el propietario ve que su negocio está habilitado");
r = await ricardo("GET", `${B}/whatsapp`);
ok(r.status === 200 && r.body.enabled && r.body.consenting === 2, "y cuántos aceptaron (Nora y Paula)", r.body);

console.log("Lo que llega al número: la clave");
const SECRET = process.env.WHATSAPP_WEBHOOK_SECRET!;
/** Un evento de Evolution, sin la cabecera anti-CSRF ni la sesión (Evolution no las manda). */
async function webhook(body: unknown, secret: string | null = SECRET) {
  const res = await fetch(`${BASE}/whatsapp/webhook`, {
    method: "POST",
    headers: { "Content-Type": "application/json", ...(secret === null ? {} : { "x-webhook-secret": secret }) },
    body: JSON.stringify(body),
  });
  return { status: res.status, body: await res.json().catch(() => null) };
}
const incoming = (phone: string, message: Record<string, unknown>, key: Record<string, unknown> = {}) => ({
  event: "messages.upsert",
  instance: "agenda360-pruebas",
  data: { key: { remoteJid: `${phone}@s.whatsapp.net`, fromMe: false, id: randomUUID(), ...key }, pushName: "Paciente", message },
});
const text = (phone: string, conversation: string, key: Record<string, unknown> = {}) => incoming(phone, { conversation }, key);
const messages = () => count("select count(*) from whatsapp_messages");

r = await webhook(text("593991234567", "BAJA"), null);
ok(r.status === 401, "sin la clave, 401", r);
r = await webhook(text("593991234567", "BAJA"), "x".repeat(SECRET.length));
ok(r.status === 401, "con otra, 401", r);
r = await webhook(text("593991234567", "BAJA"), SECRET.slice(1));
ok(r.status === 401 && messages() === 0, "y con una más corta", r);

console.log("Lo que se ignora");
await evolution.clear();
const ignored = [
  text("593991234567", "BAJA", { fromMe: true }),
  { ...text("593991234567", "BAJA"), event: "connection.update" },
  { event: "messages.upsert", data: { key: { remoteJid: "120363000000000000@g.us", fromMe: false, id: "g1" }, message: { conversation: "BAJA" } } },
  { event: "messages.upsert", data: { key: { remoteJid: "status@broadcast", fromMe: false, id: "s1" }, message: { conversation: "BAJA" } } },
  { event: "messages.upsert", data: { key: { remoteJid: "123456789012345@lid", fromMe: false, id: "l1" }, message: { conversation: "BAJA" } } },
  incoming("593991234567", { imageMessage: { mimetype: "image/jpeg" } }),
  text("593991234567", "   "),
  text("593990000000", "BAJA"),
  {},
];
const replies = await Promise.all(ignored.map((body) => webhook(body)));
ok(replies.every((reply) => reply.status === 200 && reply.body?.ok === true), "responde bien (así Evolution no lo reintenta)", replies);
ok(messages() === 0 && (await evolution.received()).length === 0, "pero no hace ni contesta nada: los propios, otros eventos, grupos, estados, sin número, sin texto y los del mismo número", messages());
ok(
  ["BAJA", "Baja.", "  stop! ", "Salir", "No", "BÁJA"].every(isOptOut) && !["no puedo ir", "bájame", "baja por favor no"].some(isOptOut),
  "la baja es la palabra sola, sin importar mayúsculas, tildes ni signos",
);

console.log("La baja");
const dental = sql(
  `insert into clients (business_id, name, phone, email, whatsapp_reminders, whatsapp_reminders_source)
   values ('${businessId}', 'Úrsula Dos Negocios', '0991234567', '', true, 'team') returning id`,
).split("\n")[0];
const elsewhere = sql(
  `insert into clients (business_id, name, phone, email, whatsapp_reminders, whatsapp_reminders_source)
   values ('${otherId}', 'Úrsula en otro negocio', '+593 99 123 4567', '', true, 'team') returning id`,
).split("\n")[0];
const lookalike = sql(
  `insert into clients (business_id, name, phone, email, whatsapp_reminders, whatsapp_reminders_source)
   values ('${otherId}', 'Víctor Parecido', '0981234567', '', true, 'team') returning id`,
).split("\n")[0];
sql(
  `insert into whatsapp_messages (business_id, client_id, kind, phone, dedupe_key)
   values ('${businessId}', '${dental}', 'reminder', '593991234567', 'prueba-baja')`,
);
const messageId = randomUUID();
r = await webhook(text("593991234567", " Baja. ", { id: messageId }));
ok(r.status === 200, "llega la baja", r);
ok(consent(dental) === "false|reply|true" && consent(elsewhere) === "false|reply|true", "deja de aceptar en los dos negocios", [consent(dental), consent(elsewhere)]);
ok(consent(lookalike).startsWith("true|"), "y no toca otro número que termina igual", consent(lookalike));
ok(
  lastAudit("client.whatsapp_reminders_changed", dental) === `Paciente (por WhatsApp)|[{"after": "No", "label": "Recordatorios por WhatsApp", "before": "Sí"}]` &&
    lastAudit("client.whatsapp_reminders_changed", elsewhere).startsWith("Paciente (por WhatsApp)|"),
  "con su entrada en la actividad de cada negocio",
  lastAudit("client.whatsapp_reminders_changed", dental),
);
ok(sql("select status || '|' || reason from whatsapp_messages where dedupe_key = 'prueba-baja'") === "skipped|consent_removed", "el recordatorio que esperaba ya no sale");
let inbox = await evolution.received();
ok(
  inbox.length === 1 && inbox[0].number === "593991234567" && inbox[0].text.startsWith("Listo, ya no te enviaremos recordatorios por WhatsApp."),
  "y le confirma la baja",
  inbox,
);
r = await webhook(text("593991234567", "BAJA", { id: messageId }));
ok(r.status === 200 && (await evolution.received()).length === 1, "si Evolution entrega el mismo mensaje dos veces, contesta una", (await evolution.received()).length);

console.log("La respuesta automática");
await evolution.clear();
const contact = sql(`select name || '|' || phone || '|' || email from businesses where id = '${businessId}'`).split("|");
sql(
  `insert into whatsapp_messages (business_id, client_id, kind, phone, dedupe_key, status, sent_at)
   values ('${businessId}', '${knownId}', 'reminder', '593997654321', 'prueba-respuesta', 'sent', now())`,
);
await webhook(text("593997654321", "¿Puedo cambiar la hora?"));
await webhook(text("593997654321", "Hola???"));
inbox = await evolution.received();
const expectedContact = contact[1] ? `Para hablar con ${contact[0]}, escribe o llama al ${contact[1]}.` : `Para hablar con ${contact[0]}, escríbele a ${contact[2]}.`;
ok(
  inbox.length === 1 &&
    inbox[0].text ===
      ["Hola. Este número sólo envía recordatorios de citas de Agenda360 y no lee los mensajes.", expectedContact, "Para no recibir más recordatorios, responde BAJA."].join("\n"),
  "contesta una vez al día, con el contacto del negocio de su último recordatorio",
  inbox,
);
ok(consent(knownId).startsWith("true|"), "y no cambia nada más");
await webhook(incoming("593990001111", { extendedTextMessage: { text: "hola" } }));
inbox = await evolution.received();
ok(inbox.length === 2 && inbox[1].text.includes("usa el enlace «Tu cita» del recordatorio"), "sin recordatorios a ese número, le dice dónde cambiar su cita", inbox[1]);
const today = count("select count(*) from whatsapp_messages where kind = 'auto_reply'");
for (let i = today; i < 50; i++) {
  sql(`insert into whatsapp_messages (kind, phone, dedupe_key, status) values ('auto_reply', '5939900${String(i).padStart(5, "0")}', 'prueba-tope-${i}', 'sent')`);
}
await webhook(text("593990002222", "hola"));
ok((await evolution.received()).length === 2, "hasta 50 respuestas al día en total");

await pool.end();
done("de lo que llega al número de WhatsApp");
