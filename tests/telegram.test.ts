// Avisos por Telegram al profesional y su agenda en el calendario del celular (spec 062): el panel y sus permisos, el
// código de un solo uso y `/start`, la entrada del bot (su clave, los comandos y el bloqueo), un aviso por cada cambio
// de la agenda (nunca a quien lo hizo ni de una cita que ya empezó, con el paciente a medias y sin notas ni motivos),
// «✅ Confirmar» igual que en el panel, el comprobante con su archivo (foto, PDF y sin archivo), la cola (429, caídas,
// descartes y la limpieza de 30 días), la agenda de la mañana (una vez al día, también sin email), el `.ics` de la
// suscripción, el bot que se configura solo desde el cron, la API sin Telegram configurado y el envío en Lambda.
// Además, el aislamiento entre negocios y entre agendas (pedido del dueño) y el soporte por el mismo bot (spec 063).
// El Telegram es uno falso en 127.0.0.1 (scripts/test.ts): nunca el de verdad. Datos ficticios.
import { createHash } from "node:crypto";
import { cedulaFor } from "./helpers/cedula.mjs";
import { viaProxy } from "./helpers/proxy.mjs";
import { BASE, agent, checks, count, fakeNtfy, login, runCron, sleep, sql, startApi } from "./helpers/harness.ts";
import { getAvailableSlots, scopeToProfessional } from "../src/shared/lib/availability.ts";
import { addDaysISO, getZonedNow } from "../src/shared/lib/time.ts";
import type { PublicBusinessProfile } from "../src/shared/types/index.ts";

const { ok, done } = checks();
const TELEGRAM = process.env.TEST_TELEGRAM_URL!;
const SECRET = process.env.TELEGRAM_WEBHOOK_SECRET!;
const ORIGIN = new URL(BASE).origin;
const ntfy = await fakeNtfy();

/** Las variables de Telegram para el cron (runCron arranca con un entorno limpio). */
const telegramEnv = {
  TELEGRAM_BOT_TOKEN: process.env.TELEGRAM_BOT_TOKEN,
  TELEGRAM_BOT_USERNAME: process.env.TELEGRAM_BOT_USERNAME,
  TELEGRAM_WEBHOOK_SECRET: SECRET,
  TELEGRAM_API_URL: TELEGRAM,
  API_PUBLIC_URL: "https://api.agenda360.invalid",
};

let ipSeq = 0;
const nextIp = () => `198.51.100.${(ipSeq++ % 250) + 1}`;
const as = (email: string, options: { base?: string } = {}) => login(email, { ip: nextIp(), ...options });
const visitor = (base?: string) => agent({ ip: nextIp(), base });

/* ---------------------------------------------------------------- El Telegram falso -- */

interface TelegramCall {
  method: string;
  params: Record<string, any>;
  messageId?: number;
}
interface Button {
  text: string;
  url?: string;
  callback_data?: string;
}
const telegram = {
  calls: async (): Promise<TelegramCall[]> => (await fetch(`${TELEGRAM}/recibidos`)).json() as Promise<TelegramCall[]>,
  mode: (value: "normal" | "429" | "caido" | "sin-archivos") => fetch(`${TELEGRAM}/modo`, { method: "POST", body: value }),
  block: (chat: number) => fetch(`${TELEGRAM}/bloquear`, { method: "POST", body: String(chat) }),
  forget: (chat: number) => fetch(`${TELEGRAM}/sin-chat`, { method: "POST", body: String(chat) }),
};
const SENDS = new Set(["sendMessage", "sendPhoto", "sendDocument"]);
const textOf = (call?: TelegramCall) => String(call?.params.text ?? call?.params.caption ?? "");
const buttonsOf = (call?: TelegramCall): Button[] => {
  const markup = call?.params.reply_markup;
  const parsed = typeof markup === "string" ? JSON.parse(markup) : markup;
  return (parsed?.inline_keyboard ?? []).flat();
};
const isTo = (chat: number) => (call: TelegramCall) => String(call.params.chat_id) === String(chat);
/** Lo que le llegó a Telegram mientras pasaba `action`. */
async function newCalls(action: () => Promise<unknown>): Promise<TelegramCall[]> {
  const from = (await telegram.calls()).length;
  await action();
  return (await telegram.calls()).slice(from);
}
/** Espera hasta que `read` dé algo (como mucho `ms`). */
async function until<T>(read: () => T | Promise<T>, ms = 8000): Promise<T> {
  const end = Date.now() + ms;
  for (;;) {
    const value = await read();
    if (value || Date.now() > end) return value;
    await sleep(150);
  }
}

/* ------------------------------------------------------------- La entrada del bot -- */

let updateSeq = 1;
let messageSeq = 1;
let callbackSeq = 1;
const webhook = (update: object, secret: string | null = SECRET, base = BASE) =>
  fetch(`${base}/telegram/webhook`, {
    method: "POST",
    headers: { "Content-Type": "application/json", ...(secret === null ? {} : { "X-Telegram-Bot-Api-Secret-Token": secret }) },
    body: JSON.stringify({ update_id: updateSeq++, ...update }),
  });
const say = (chat: number, text: string, from: Record<string, unknown> = {}) =>
  webhook({ message: { message_id: messageSeq++, chat: { id: chat, type: "private" }, from: { id: chat, first_name: "Vale", ...from }, text } });
/** Tocar un botón con `callback_data` en el mensaje `messageId` (con foto o archivo: `media`). */
const tap = (chat: number, messageId: number, data: string, media: Record<string, unknown> = {}) =>
  webhook({
    callback_query: {
      id: `cb-${callbackSeq++}`,
      from: { id: chat, first_name: "Vale" },
      data,
      message: { message_id: messageId, chat: { id: chat, type: "private" }, ...media },
    },
  });
/** Lo que respondió el bot a ese chat (su último mensaje) y al botón. */
const lastTo = (calls: TelegramCall[], chat: number) => calls.filter((call) => SENDS.has(call.method) && isTo(chat)(call)).at(-1);
const answerOf = (calls: TelegramCall[]) => String(calls.find((call) => call.method === "answerCallbackQuery")?.params.text ?? "");

/* ------------------------------------------------------------- El negocio de prueba -- */

const ricardo = await as("ricardo@demo.com"); // propietario de la Clínica Dental (3 agendas)
const elena = await as("elena@demo.com"); // recepción
const valeria = await as("valeria@demo.com"); // rol Profesional, con su agenda
const businessId: string = ricardo.session.businessId;
const B = `/businesses/${businessId}`;
const timezone = sql(`select timezone from businesses where id = '${businessId}'`);
const slug = sql(`select slug from businesses where id = '${businessId}'`);
const businessName = sql(`select name from businesses where id = '${businessId}'`);
const today = getZonedNow(timezone).date;
const day = (offset: number) => addDaysISO(today, offset);
const agendaOf = (email: string) =>
  sql(`select p.id from professionals p join users u on u.id = p.user_id where u.email = '${email}' and p.business_id = '${businessId}'`);
const VALERIA = agendaOf("valeria@demo.com");
const RICARDO = agendaOf("ricardo@demo.com");
const ANDRES = sql(`select id from professionals where business_id = '${businessId}' and display_name = 'Dr. Andrés Vega'`);
const valeriaUser = sql(`select id from users where email = 'valeria@demo.com'`);
const agendaPath = (professionalId: string) => `${B}/professionals/${professionalId}`;
sql(
  `update businesses set booking_settings = booking_settings
          || '{"minNoticeHours": 0, "maxClientBookingsPerDay": 0, "chooseProfessional": true, "allowCancellations": true, "cancellationNoticeHours": 0}'
    where id = '${businessId}'`,
);

const tag = Date.now().toString(36);
const SECRET_NOTE = "Le duele la muela desde el lunes";
const CANCEL_NOTE = "Se cruzó con un viaje de trabajo";
const PATIENT = { name: "Martina Zambrano Ortega", email: `martina.${tag}@example.com`, phone: "0991234567" };
const martina = sql(
  `insert into clients (business_id, name, document_id, email, phone, notes)
   values ('${businessId}', '${PATIENT.name}', '${cedulaFor(`martina-${tag}`)}', '${PATIENT.email}', '${PATIENT.phone}', 'Dato privado de la ficha')
   returning id`,
).split("\n")[0];
const consult = sql(`select id from services where business_id = '${businessId}' and name = 'Consulta odontológica'`);
let slotSeq = 0;
/** Una hora de madrugada (fuera del horario: ahí no hay citas demo), distinta cada vez, desde `fromDay`. */
const nextSlot = (fromDay = 20) => {
  const n = slotSeq++;
  const minutes = 5 * 60 + (n % 6) * 30;
  return { date: day(fromDay + Math.floor(n / 6)), startTime: `0${Math.floor(minutes / 60)}:${minutes % 60 ? "30" : "00"}` };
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

/** Las filas de los avisos de una cita (a una agenda), en orden. */
interface NoticeRow {
  id: string;
  kind: string;
  status: string;
  reason: string;
  messageId: number | null;
  professionalId: string;
  data: Record<string, any>;
}
const noticeRows = (appointmentId: string, professionalId?: string): NoticeRow[] =>
  JSON.parse(
    sql(`select coalesce(json_agg(json_build_object('id', id, 'kind', kind, 'status', status, 'reason', coalesce(reason, ''),
                                                    'messageId', telegram_message_id, 'professionalId', professional_id, 'data', data)
                                  order by created_at), '[]')
           from telegram_messages where appointment_id = '${appointmentId}'
           ${professionalId ? `and professional_id = '${professionalId}'` : ""}`),
  );
/** El aviso de ese tipo de esa cita a esa agenda cuando sale (o se descarta), con lo que recibió Telegram. */
async function notice(appointmentId: string, professionalId: string, kind: string, ms = 8000) {
  const row = await until(() => noticeRows(appointmentId, professionalId).find((r) => r.kind === kind && r.status !== "pending"), ms);
  const call = row?.messageId ? (await telegram.calls()).find((c) => c.messageId === Number(row.messageId)) : undefined;
  return { row, call, text: textOf(call), buttons: buttonsOf(call) };
}
const auditOf = (action: string, entityId: string) =>
  JSON.parse(
    sql(`select coalesce(json_agg(json_build_object('summary', summary, 'actorName', actor_name, 'actorId', actor_id) order by created_at), '[]')
           from audit_logs where action = '${action}' and entity_id = '${entityId}'`),
  ) as { summary: string; actorName: string; actorId: string | null }[];
let pastSeq = 0;
/** Pasa una cita a ayer de madrugada (ya empezó), cada una a otra hora: sin chocar con las demás. */
const toThePast = (appointmentId: string) => {
  const hour = String(pastSeq++).padStart(2, "0");
  sql(`update appointments set date = '${day(-1)}', start_time = '${hour}:00', end_time = '${hour}:30' where id = '${appointmentId}'`);
};
const linkOf = (professionalId: string) => sql(`select coalesce(chat_id::text, '') from telegram_links where professional_id = '${professionalId}'`);

/* --------------------------------------------------------------- Reservas online -- */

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
const FIRST_NAMES = ["Camila", "Bruno", "Dayana", "Esteban", "Fabiola", "Gonzalo", "Helena", "Iván", "Julia", "Kevin"];
/** Una reserva por la página, de un paciente nuevo (nombre y apellidos, email y teléfono propios). */
async function book(professionalId: string) {
  const n = bookingSeq++;
  const name = `${FIRST_NAMES[n % FIRST_NAMES.length]} Reservante${n} Prueba`;
  const r = await visitor()("POST", `/public/businesses/${slug}/bookings`, {
    serviceId: consult,
    professionalId,
    ...(await freeSlot(professionalId)),
    documentId: cedulaFor(`telegram-${tag}-${n}`),
    name,
    email: `reserva.${n}.${tag}@example.com`,
    phone: "+593 99 444 5555",
    notes: SECRET_NOTE,
    extraPatients: [],
  });
  return { status: r.status, body: r.body, id: r.body?.appointmentId as string, token: r.body?.payment?.token as string | undefined, name };
}
const PNG = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==",
  "base64",
);
const PDF = Buffer.from("%PDF-1.4\n1 0 obj << /Type /Catalog >> endobj\ntrailer << /Root 1 0 R >>\n%%EOF\n");
/** El paciente sube su comprobante desde el enlace de pago. */
async function uploadReceipt(token: string, file: { fileName: string; contentType: string; body: Buffer }) {
  const browser = visitor();
  const started = await browser("POST", `/public/payments/${token}/receipts`, {
    fileName: file.fileName,
    contentType: file.contentType,
    sizeBytes: file.body.length,
  });
  if (started.status !== 200) return started;
  await fetch(ORIGIN + started.body.upload.url, { method: "PUT", headers: started.body.upload.headers, body: file.body });
  return browser("POST", `/public/payments/${token}/receipts/${started.body.receipt.id}/complete`);
}

/** Conecta una agenda (de este negocio o de `business`) a un chat con un código nuevo del panel. */
async function linkChat(
  browser: Awaited<ReturnType<typeof as>>,
  professionalId: string,
  chat: number,
  from: Record<string, unknown> = {},
  business = businessId,
) {
  const path = `/businesses/${business}/professionals/${professionalId}/telegram/code`;
  const code = new URL((await browser("POST", path)).body.deepLink).searchParams.get("start")!;
  const calls = await newCalls(() => say(chat, `/start ${code}`, from));
  return lastTo(calls, chat);
}

let chatSeq = 0;
/** Un chat privado de Telegram nuevo (los ids de verdad son números grandes). */
const newChat = () => 7_100_000_000 + Number(tag.slice(-4).replace(/\D/g, "") || 0) * 100 + chatSeq++;

/* ================================================================================================ */
console.log("La entrada del bot: sólo con su clave");
let res = await webhook({ message: { message_id: 1, chat: { id: 1, type: "private" }, text: "/hoy" } }, null);
ok(res.status === 401, "sin la cabecera X-Telegram-Bot-Api-Secret-Token → 401", res.status);
res = await webhook({ message: { message_id: 1, chat: { id: 1, type: "private" }, text: "/hoy" } }, `${SECRET.slice(0, -2)}xx`);
ok(res.status === 401, "con otra clave → 401", res.status);
// Los intentos con la clave equivocada, por IP (spec 070): 20 cada 15 minutos. La de verdad nunca cuenta.
const fromIp = (ip: string, secret: string) =>
  fetch(`${BASE}/telegram/webhook`, {
    method: "POST",
    headers: { "Content-Type": "application/json", "X-Telegram-Bot-Api-Secret-Token": secret, ...viaProxy(ip) },
    body: JSON.stringify({ update_id: updateSeq++, edited_message: { message_id: 9 } }),
  }).then((reply) => reply.status);
const wrongStatuses: number[] = [];
for (let i = 0; i < 21; i++) wrongStatuses.push(await fromIp("198.18.71.5", i % 2 ? "corta" : `${SECRET}x`));
ok(
  wrongStatuses.slice(0, 20).every((status) => status === 401) && wrongStatuses[20] === 429,
  "20 claves equivocadas (largas o cortas) desde una IP → 401; la 21 → 429",
  wrongStatuses,
);
ok((await fromIp("198.18.71.5", SECRET)) === 200, "desde esa misma IP, la clave de verdad sigue entrando");
ok((await fromIp("198.18.71.6", "otra")) === 401, "y otra IP no queda frenada");
const stranger = newChat();
let calls = await newCalls(async () => (res = await say(stranger, "hola")));
ok(
  res.status === 200 && (await res.json()).ok === true && /actívalo desde tu agenda en el panel/.test(textOf(lastTo(calls, stranger))),
  "un chat sin conectar que escribe cualquier cosa: 200 y le dice cómo activarlo",
  calls,
);
calls = await newCalls(() => webhook({ message: { message_id: 2, chat: { id: -100123, type: "supergroup" }, text: "/hoy" } }));
ok(calls.length === 0, "un mensaje de un grupo se ignora", calls);
calls = await newCalls(async () => (res = await webhook({ edited_message: { message_id: 3 } })));
ok(res.status === 200 && calls.length === 0, "lo que no entiende (un mensaje editado), 200 sin responder nada", calls);

/* ================================================================================================ */
console.log("El panel: el estado y sus permisos");
let r = await valeria("GET", `${agendaPath(VALERIA)}/telegram`);
const firstStatus = r.body;
ok(
  r.status === 200 &&
    firstStatus.configured === true &&
    firstStatus.botUsername === "agenda360_pruebas_bot" &&
    firstStatus.link === null &&
    /\/calendario\/[\w-]{43}$/.test(firstStatus.calendar.pageUrl) &&
    /^webcal:\/\/[^/]+\/api\/calendar\/[\w-]{43}\.ics$/.test(firstStatus.calendar.webcalUrl) &&
    firstStatus.calendar.readAt === null,
  "Valeria ve el suyo: configurado, sin conectar y con el enlace del calendario (creado la primera vez)",
  r.body,
);
r = await valeria("GET", `${agendaPath(VALERIA)}/telegram`);
ok(r.body.calendar.pageUrl === firstStatus.calendar.pageUrl, "el enlace del calendario no cambia al volver a mirar", r.body);
r = await ricardo("GET", `${agendaPath(VALERIA)}/telegram`);
ok(r.status === 200, "el propietario (gestiona las agendas) ve el de Valeria", r.status);
r = await elena("GET", `${agendaPath(VALERIA)}/telegram`);
ok(r.status === 403, "recepción no → 403", r.body);
r = await valeria("GET", `${agendaPath(RICARDO)}/telegram`);
ok(r.status === 403, "Valeria no ve el de otra agenda → 403", r.body);
r = await valeria("POST", `${agendaPath(ANDRES)}/telegram/code`);
ok(r.status === 403, "ni pide el código de otra agenda → 403", r.body);
const jhordan = await as("jhordan@demo.com");
r = await jhordan("GET", `${agendaPath(VALERIA)}/telegram`);
ok(r.status === 403 || r.status === 404, "alguien de otro negocio tampoco", r.status);
r = await ricardo("GET", `${B}/professionals/00000000-0000-4000-8000-000000000000/telegram`);
ok(r.status === 404, "una agenda que no existe → 404", r.status);

/* ================================================================================================ */
console.log("Conectar con el código de un solo uso");
r = await valeria("POST", `${agendaPath(VALERIA)}/telegram/code`);
const firstCode = new URL(r.body.deepLink).searchParams.get("start")!;
const minutesLeft = (Date.parse(r.body.expiresAt) - Date.now()) / 60_000;
ok(
  r.status === 200 && r.body.deepLink.startsWith("https://t.me/agenda360_pruebas_bot?start=") && /^[\w-]{32}$/.test(firstCode) && minutesLeft > 14 && minutesLeft <= 15.1,
  "el panel da el enlace del QR (t.me/<bot>?start=<código>), por 15 minutos",
  r.body,
);
const hashOf = (code: string) => createHash("sha256").update(code).digest("hex");
ok(
  count(`select count(*) from telegram_link_codes where code_hash = '${hashOf(firstCode)}'`) === 1 &&
    count(`select count(*) from telegram_link_codes where code_hash = '${firstCode}'`) === 0,
  "la base guarda sólo su huella, no el código",
);
r = await valeria("POST", `${agendaPath(VALERIA)}/telegram/code`);
const secondCode = new URL(r.body.deepLink).searchParams.get("start")!;
ok(count(`select count(*) from telegram_link_codes where professional_id = '${VALERIA}'`) === 1, "pedir otro reemplaza al anterior");
let valeriaChat = newChat();
calls = await newCalls(() => say(valeriaChat, `/start ${firstCode}`));
ok(/Ese código ya no sirve/.test(textOf(lastTo(calls, valeriaChat))) && linkOf(VALERIA) === "", "el código reemplazado ya no sirve", calls);
calls = await newCalls(() => say(valeriaChat, `/start ${secondCode}`, { first_name: "Valeria", last_name: "Cruz" }));
let replyText = textOf(lastTo(calls, valeriaChat));
ok(
  replyText.startsWith("Listo, Valeria ✅") && replyText.includes(`<b>${businessName}</b>`) && linkOf(VALERIA) === String(valeriaChat),
  "con el bueno queda conectada: «Listo, Valeria ✅» con el negocio",
  replyText,
);
let audit = auditOf("telegram.linked", VALERIA);
ok(
  audit.length === 1 &&
    audit[0].summary === "Conectó los avisos por Telegram de la agenda de Dra. Valeria Cruz" &&
    audit[0].actorName === "Valeria Cruz" &&
    audit[0].actorId === valeriaUser,
  "queda en la actividad, como hecho por Valeria",
  audit,
);
ok(count(`select count(*) from telegram_link_codes where professional_id = '${VALERIA}'`) === 0, "el código se borra al usarlo");
const intruder = newChat();
calls = await newCalls(() => say(intruder, `/start ${secondCode}`));
ok(/Ese código ya no sirve/.test(textOf(lastTo(calls, intruder))) && linkOf(VALERIA) === String(valeriaChat), "usarlo otra vez (desde otro chat) no sirve", calls);
calls = await newCalls(() => say(intruder, "/start no-es-un-codigo"));
ok(/Ese código ya no sirve/.test(textOf(lastTo(calls, intruder))), "un código inventado tampoco", calls);
r = await valeria("POST", `${agendaPath(VALERIA)}/telegram/code`);
const lateCode = new URL(r.body.deepLink).searchParams.get("start")!;
sql(`update telegram_link_codes set expires_at = now() - interval '1 minute' where code_hash = '${hashOf(lateCode)}'`);
calls = await newCalls(() => say(intruder, `/start ${lateCode}`));
ok(/Ese código ya no sirve/.test(textOf(lastTo(calls, intruder))) && linkOf(VALERIA) === String(valeriaChat), "uno vencido (más de 15 minutos) tampoco", calls);
calls = await newCalls(() => say(valeriaChat, "/start"));
ok(/Ya estás recibiendo aquí los avisos/.test(textOf(lastTo(calls, valeriaChat))), "`/start` sin código en un chat conectado: ya está", calls);
r = await valeria("GET", `${agendaPath(VALERIA)}/telegram`);
ok(r.body.link?.telegramName === "Valeria Cruz" && Date.parse(r.body.link.linkedAt) > Date.now() - 60_000, "el panel muestra «Conectado como Valeria Cruz»", r.body);

const oldValeriaChat = valeriaChat;
valeriaChat = newChat();
const relinked = await linkChat(valeria, VALERIA, valeriaChat, { first_name: "Valeria", last_name: "C." });
audit = auditOf("telegram.linked", VALERIA);
ok(
  textOf(relinked).startsWith("Listo, Valeria") &&
    linkOf(VALERIA) === String(valeriaChat) &&
    audit.at(-1)?.summary === "Conectó los avisos por Telegram de la agenda de Dra. Valeria Cruz (reemplaza al chat anterior)",
  "conectarla desde otro chat reemplaza al anterior (y la actividad lo dice)",
  audit,
);
calls = await newCalls(() => say(oldValeriaChat, "/hoy"));
ok(/actívalo desde tu agenda/.test(textOf(lastTo(calls, oldValeriaChat))), "el chat anterior ya no recibe nada", calls);

sql(`update professionals set is_active = false where id = '${ANDRES}'`);
r = await ricardo("POST", `${agendaPath(ANDRES)}/telegram/code`);
ok(r.status === 409, "una agenda desactivada no se conecta → 409", r.body);
sql(`update professionals set is_active = true where id = '${ANDRES}'`);

console.log("Sin conectar no hay cola");
r = await elena("POST", `${B}/appointments`, input({ professionalId: ANDRES }));
ok(r.status === 200 && noticeRows(r.body.id).length === 0, "una cita nueva de Andrés (sin Telegram) no pone nada en cola", r.body);

const ricardoChat = newChat();
await linkChat(ricardo, RICARDO, ricardoChat, { first_name: "Ricardo" });
let andresChat = newChat();
const andresLinked = await linkChat(ricardo, ANDRES, andresChat, { first_name: "Andrés" });
ok(
  linkOf(RICARDO) === String(ricardoChat) && linkOf(ANDRES) === String(andresChat) && textOf(andresLinked).startsWith("Listo, Andrés"),
  "el propietario conecta la suya y la de Andrés (sin usuario: el código lo pide quien gestiona las agendas)",
  textOf(andresLinked),
);
audit = auditOf("telegram.linked", ANDRES);
ok(audit[0]?.actorName === "Dr. Andrés Vega (por Telegram)" && audit[0].actorId === null, "lo de Andrés queda a nombre de su ficha", audit);

/* ================================================================================================ */
console.log("Los avisos de lo que pasa en el panel");
r = await elena("POST", `${B}/appointments`, input());
const first = r.body;
let sent = await notice(first.id, VALERIA, "new_appointment");
ok(
  r.status === 200 &&
    sent.row?.status === "sent" &&
    sent.call?.method === "sendMessage" &&
    isTo(valeriaChat)(sent.call) &&
    sent.call.params.parse_mode === "HTML" &&
    sent.text.startsWith(`📅 <b>Nueva cita</b> · ${businessName}\n<b>Martina Z.</b> · Consulta odontológica\n`) &&
    sent.text.includes(`, ${first.startTime} a `) &&
    sent.text.endsWith("Agendada por Elena Suárez desde el panel"),
  "recepción agenda una cita a Valeria: «📅 Nueva cita», el paciente a medias, el día y quién la agendó",
  sent.text,
);
const privacy = (text: string) =>
  !text.includes("Zambrano") && !text.includes(PATIENT.email) && !text.includes(PATIENT.phone) && !text.includes(SECRET_NOTE) && !text.includes("$");
ok(privacy(sent.text), "sin el apellido, el email, el teléfono, las notas ni el precio", sent.text);
ok(
  sent.buttons.length === 1 &&
    sent.buttons[0].text === "Ver en la agenda" &&
    sent.buttons[0].url?.endsWith(`/dashboard/calendar?date=${first.date}&appointment=${first.id}`),
  "con «Ver en la agenda» (la cita en el panel)",
  sent.buttons,
);
ok(JSON.stringify(sent.row?.data ?? {}).includes("Elena") && !JSON.stringify(sent.row?.data ?? {}).includes("Martina"), "la fila no guarda al paciente", sent.row);
ok(noticeRows(first.id, RICARDO).length === 0 && noticeRows(first.id, ANDRES).length === 0, "sólo a la agenda de la cita");

r = await valeria("POST", `${B}/appointments`, input());
ok(r.status === 200 && noticeRows(r.body.id).length === 0, "la que agenda Valeria en su agenda no le avisa a ella", r.body);
const own = r.body;

r = await elena("PUT", `${B}/appointments/${first.id}`, input({ date: first.date, startTime: first.startTime, notes: "Otra nota interna" }));
await sleep(1500);
ok(r.status === 200 && noticeRows(first.id).length === 1, "cambiar sólo las notas no avisa", noticeRows(first.id));
const moved = nextSlot();
r = await elena("PUT", `${B}/appointments/${first.id}`, input({ ...moved }));
sent = await notice(first.id, VALERIA, "rescheduled");
ok(
  r.status === 200 &&
    sent.text.startsWith(`🔁 <b>Cita movida</b> · ${businessName}\n<b>Martina Z.</b>`) &&
    sent.text.includes(`\nAntes: `) &&
    sent.text.includes(`, ${first.startTime}\nAhora: `) &&
    sent.text.includes(`, ${moved.startTime} a `) &&
    sent.text.endsWith("Movida por Elena Suárez"),
  "moverla de día u hora: «🔁 Cita movida» con antes y ahora",
  sent.text,
);
r = await elena("PUT", `${B}/appointments/${first.id}`, input({ ...moved, professionalId: RICARDO }));
const away = await notice(first.id, VALERIA, "moved_away");
const arrived = await notice(first.id, RICARDO, "new_appointment");
ok(
  r.status === 200 &&
    away.text.startsWith(`↪️ <b>Cita pasada a otra agenda</b> · ${businessName}`) &&
    away.text.endsWith(`La pasó Elena Suárez a la agenda de ${sql(`select display_name from professionals where id = '${RICARDO}'`)}. Ya no está en la tuya`) &&
    away.buttons.length === 0 &&
    isTo(ricardoChat)(arrived.call!) &&
    arrived.text.startsWith(`📅 <b>Nueva cita en tu agenda</b>`) &&
    arrived.text.endsWith("La pasó Elena Suárez a tu agenda desde el panel"),
  "pasarla a otra agenda: un aviso a cada una («↪️ pasada» a Valeria, «Nueva cita en tu agenda» a Ricardo)",
  [away.text, arrived.text],
);
r = await elena("PATCH", `${B}/appointments/${first.id}/status`, { status: "cancelled", cancel: { reason: "other", note: CANCEL_NOTE } });
sent = await notice(first.id, RICARDO, "cancelled");
ok(
  r.status === 200 &&
    sent.text.startsWith(`❌ <b>Cita cancelada</b> · ${businessName}\n<b>Martina Z.</b>`) &&
    sent.text.endsWith("La canceló Elena Suárez. El horario quedó libre") &&
    !sent.text.includes(CANCEL_NOTE) &&
    !/motivo/i.test(sent.text) &&
    sent.buttons.length === 0,
  "cancelarla: «❌ Cita cancelada» a su agenda, sin el motivo ni la nota, sin botones",
  sent.text,
);
ok(noticeRows(first.id, VALERIA).filter((row) => row.kind === "cancelled").length === 0, "a Valeria (ya no era suya) no le llega la cancelación");

r = await ricardo("POST", `${B}/appointments`, input({ professionalId: RICARDO }));
ok(r.status === 200 && noticeRows(r.body.id).length === 0, "el propietario agenda en su propia agenda: a él no le avisa", r.body);
r = await elena("PATCH", `${B}/appointments/${own.id}/status`, { status: "cancelled", cancel: { reason: "patient_notified" } });
sent = await notice(own.id, VALERIA, "cancelled");
ok(r.status === 200 && sent.row?.status === "sent", "la de Valeria que cancela recepción sí le avisa", sent.row);

sql(`update professionals set notify_new_appointments = false where id = '${VALERIA}'`);
r = await elena("POST", `${B}/appointments`, input());
const quiet = r.body;
await sleep(1500);
ok(r.status === 200 && noticeRows(quiet.id).length === 0, "sin «Avisarle de cada cita nueva», la cita nueva no le llega…", noticeRows(quiet.id));
r = await elena("PATCH", `${B}/appointments/${quiet.id}/status`, { status: "cancelled", cancel: { reason: "patient_notified" } });
sent = await notice(quiet.id, VALERIA, "cancelled");
ok(sent.row?.status === "sent", "…pero la cancelación sí (siempre)", sent.row);
sql(`update professionals set notify_new_appointments = true where id = '${VALERIA}'`);

r = await elena("POST", `${B}/appointments`, input({ date: day(-1), startTime: "05:00" }));
await sleep(1500);
ok(r.status === 200 && noticeRows(r.body.id).length === 0, "una cita que ya empezó (de ayer) no avisa", [r.status, noticeRows(r.body?.id ?? "")]);

console.log("Una serie: un solo aviso");
const seriesStart = day(70);
const seriesAppointment = {
  clientId: martina,
  serviceId: consult,
  date: seriesStart,
  startTime: "05:00",
  durationMinutes: 30,
  price: 20,
  status: "confirmed",
  notes: SECRET_NOTE,
  homeVisit: null,
  isVirtual: false,
  extraClientIds: [],
  professionalId: VALERIA,
};
r = await elena("POST", `${B}/appointment-series/preview`, { appointment: seriesAppointment, repeat: { frequency: "weekly", count: 3 } });
const seriesDates = (r.body?.dates ?? []).map((row: { date: string; startTime: string }) => ({ date: row.date, startTime: row.startTime, allowOutsideHours: true }));
r = await elena("POST", `${B}/appointment-series`, { appointment: seriesAppointment, repeat: { frequency: "weekly", count: 3 }, dates: seriesDates });
const series: { id: string; date: string }[] = (r.body?.created ?? []).sort((a: { date: string }, b: { date: string }) => a.date.localeCompare(b.date));
sent = await notice(series[0]?.id ?? "", VALERIA, "new_series");
ok(
  r.status === 201 &&
    series.length === 3 &&
    sent.text.startsWith(`📅 <b>Nuevas citas</b> · ${businessName}\n<b>Martina Z.</b> · Consulta odontológica\n3 citas desde el `) &&
    sent.text.endsWith("Agendadas por Elena Suárez desde el panel") &&
    count(`select count(*) from telegram_messages where appointment_id = any(array[${series.map((a) => `'${a.id}'::uuid`).join(",")}])`) === 1,
  "recepción agenda una serie de 3 a Valeria: un solo aviso, «3 citas desde el …»",
  [r.status, sent.text],
);
r = await elena("POST", `${B}/appointments/${series[0]?.id}/cancel-following`, { notify: true, cancel: { reason: "rescheduled" } });
sent = await notice(series[0]?.id ?? "", VALERIA, "series_cancelled");
ok(
  r.status === 200 &&
    sent.text.startsWith(`❌ <b>Citas canceladas</b> · ${businessName}\n<b>Martina Z.</b> · Consulta odontológica\n3 citas de la serie desde el `) &&
    sent.text.endsWith("Las canceló Elena Suárez. Los horarios quedaron libres") &&
    count(`select count(*) from telegram_messages where kind = 'series_cancelled' and appointment_id = any(array[${series.map((a) => `'${a.id}'::uuid`).join(",")}])`) === 1,
  "cancelar esa y las siguientes: un solo «❌ Citas canceladas»",
  [r.status, sent.text],
);

/* ================================================================================================ */
console.log("Reservas online y «✅ Confirmar»");
const booked = await book(VALERIA);
sent = await notice(booked.id, VALERIA, "new_booking");
const bookingNotice = sent;
ok(
  booked.status === 200 &&
    sql(`select status from appointments where id = '${booked.id}'`) === "pending" &&
    sent.text.startsWith(`📅 <b>Nueva reserva online</b> · ${businessName}\n<b>${booked.name.split(" ")[0]} R.</b> · Consulta odontológica\n`) &&
    sent.text.includes("Reservada por el paciente en la página") &&
    sent.text.endsWith("⏳ <b>Por confirmar, sin comprobante.</b> Puedes confirmarla aquí y le avisamos al paciente.") &&
    privacy(sent.text),
  "una reserva por la página (pendiente): «📅 Nueva reserva online», por confirmar y sin comprobante",
  sent.text,
);
ok(
  sent.buttons.length === 2 &&
    sent.buttons[0].text === "✅ Confirmar" &&
    sent.buttons[0].callback_data === `confirmar:${booked.id}` &&
    sent.buttons[1].text === "Ver en el panel" &&
    sent.row?.data.confirm === true,
  "con «✅ Confirmar» y «Ver en el panel»",
  sent.buttons,
);
const emailTypes = (appointmentId: string) =>
  sql(`select coalesce(string_agg(type || '>' || case when to_email like 'reserva.%' then 'paciente' else 'equipo' end, ',' order by type, to_email), '')
         from notifications where appointment_id = '${appointmentId}'`);
const beforeConfirm = emailTypes(booked.id);
calls = await newCalls(async () => (res = await tap(valeriaChat, sent.row!.messageId!, `confirmar:${booked.id}`)));
let edited = calls.find((call) => call.method === "editMessageText" && Number(call.params.message_id) === sent.row!.messageId);
ok(
  res.status === 200 &&
    answerOf(calls) === "Cita confirmada. Le avisamos al paciente." &&
    sql(`select status from appointments where id = '${booked.id}'`) === "confirmed",
  "Valeria toca «✅ Confirmar»: la cita queda confirmada y se lo dice",
  calls,
);
ok(
  textOf(edited).endsWith("\n✅ <b>Confirmada desde Telegram.</b> Le avisamos al paciente por email.") &&
    !textOf(edited).includes("Por confirmar") &&
    buttonsOf(edited).every((button) => !button.callback_data) &&
    buttonsOf(edited)[0]?.text === "Ver en la agenda",
  "el mensaje se rearma: sin «Confirmar», con «Confirmada desde Telegram»",
  edited,
);
const afterConfirm = emailTypes(booked.id);
ok(
  afterConfirm.includes("appointment_confirmed>paciente") && !beforeConfirm.includes("appointment_confirmed"),
  "al paciente le sale el email de cita confirmada (como desde el panel)",
  afterConfirm,
);
audit = auditOf("appointment.confirmed", booked.id);
ok(
  audit.length === 1 && audit[0].summary.startsWith("Confirmó la cita de ") && audit[0].summary.endsWith(" (por Telegram)") && audit[0].actorId === valeriaUser,
  "la actividad: «Confirmó la cita de … (por Telegram)», a nombre de Valeria",
  audit,
);

const panelBooked = await book(VALERIA);
await notice(panelBooked.id, VALERIA, "new_booking");
r = await valeria("PATCH", `${B}/appointments/${panelBooked.id}/status`, { status: "confirmed" });
const panelAudit = auditOf("appointment.confirmed", panelBooked.id);
ok(
  r.status === 200 &&
    emailTypes(panelBooked.id) === afterConfirm &&
    panelAudit[0]?.summary.replace(panelBooked.name, "X").replace(/\(\d{2}\/\d{2}\/\d{4} \d{2}:\d{2}\)/, "(fecha)") + " (por Telegram)" ===
      audit[0].summary.replace(booked.name, "X").replace(/\(\d{2}\/\d{2}\/\d{4} \d{2}:\d{2}\)/, "(fecha)"),
  "confirmar en el panel hace lo mismo: los mismos emails y la misma entrada (sin «por Telegram»)",
  [emailTypes(panelBooked.id), afterConfirm, panelAudit[0]?.summary, audit[0].summary],
);

calls = await newCalls(() => tap(valeriaChat, sent.row!.messageId!, `confirmar:${booked.id}`));
edited = calls.find((call) => call.method === "editMessageText");
ok(
  answerOf(calls) === "Esta cita ya estaba confirmada." && textOf(edited).endsWith("\nEstado: <b>Confirmada</b>") && auditOf("appointment.confirmed", booked.id).length === 1,
  "tocarlo otra vez: «Esta cita ya estaba confirmada.» y nada cambia",
  calls,
);
const ricardoBooked = await book(RICARDO);
await notice(ricardoBooked.id, RICARDO, "new_booking");
calls = await newCalls(() => tap(valeriaChat, 1, `confirmar:${ricardoBooked.id}`));
ok(
  answerOf(calls) === "Esta cita no es de tu agenda." && sql(`select status from appointments where id = '${ricardoBooked.id}'`) === "pending",
  "una cita de otra agenda: «Esta cita no es de tu agenda.» y sigue pendiente",
  calls,
);
const lateBooked = await book(VALERIA);
const lateNotice = await notice(lateBooked.id, VALERIA, "new_booking");
toThePast(lateBooked.id);
calls = await newCalls(() => tap(valeriaChat, lateNotice.row!.messageId!, `confirmar:${lateBooked.id}`));
ok(
  answerOf(calls) === "Esta cita ya empezó: revísala en el panel." && sql(`select status from appointments where id = '${lateBooked.id}'`) === "pending",
  "una que ya empezó: «Esta cita ya empezó» y sigue pendiente",
  calls,
);
calls = await newCalls(() => tap(valeriaChat, 1, "confirmar:no-es-una-cita"));
ok(answerOf(calls) === "Este botón ya no sirve.", "un botón que no es de una cita: «Este botón ya no sirve.»", calls);

const andresBooked = await book(ANDRES);
sent = await notice(andresBooked.id, ANDRES, "new_booking");
calls = await newCalls(() => tap(andresChat, sent.row!.messageId!, `confirmar:${andresBooked.id}`));
audit = auditOf("appointment.confirmed", andresBooked.id);
ok(
  isTo(andresChat)(sent.call!) &&
    answerOf(calls) === "Cita confirmada. Le avisamos al paciente." &&
    sql(`select status from appointments where id = '${andresBooked.id}'`) === "confirmed" &&
    audit[0]?.actorName === "Dr. Andrés Vega (por Telegram)" &&
    audit[0].actorId === null &&
    audit[0].summary.endsWith(" (por Telegram)"),
  "Andrés (su ficha no tiene usuario) también confirma: la actividad, a nombre de su ficha",
  [calls, audit],
);

/* ================================================================================================ */
console.log("El comprobante, con su archivo");
ok(
  sql(`select data->>'confirm' from telegram_messages where id = '${bookingNotice.row!.id}'`) === "false",
  "(el aviso ya confirmado quedó sin «Confirmar» en la cola)",
);
const paying = await book(VALERIA);
const payingNotice = await notice(paying.id, VALERIA, "new_booking");
ok(Boolean(paying.token) && payingNotice.row?.data.confirm === true, "una reserva con el enlace de pago (transferencia)", paying.body?.payment);
r = await uploadReceipt(paying.token!, { fileName: "transferencia.png", contentType: "image/png", body: PNG });
sent = await notice(paying.id, VALERIA, "receipt");
ok(
  r.status === 200 &&
    sent.call?.method === "sendPhoto" &&
    sent.call.params.photo?.fileName === "comprobante.png" &&
    sent.call.params.photo?.type === "image/png" &&
    sent.call.params.photo?.size === PNG.length &&
    sent.text.startsWith(`🧾 <b>Llegó un comprobante de pago</b> · ${businessName}`) &&
    sent.text.endsWith("\n⏳ <b>Por confirmar.</b> Revisa el comprobante y confírmala aquí; le avisamos al paciente."),
  "el paciente sube una foto: llega como foto (multipart), con el aviso como su texto",
  sent.call,
);
ok(
  sent.buttons.map((button) => button.text).join(" | ") === "✅ Confirmar | 🧾 Ver el comprobante" && sent.buttons[0].callback_data === `confirmar:${paying.id}`,
  "con «✅ Confirmar» y «🧾 Ver el comprobante»",
  sent.buttons,
);
ok(sql(`select status from appointments where id = '${paying.id}'`) === "pending", "subir el comprobante no confirma la cita");
edited = await until(async () =>
  (await telegram.calls()).find((call) => call.method === "editMessageText" && Number(call.params.message_id) === payingNotice.row!.messageId),
);
ok(
  textOf(edited).endsWith("\n🧾 <b>Ya subió el comprobante.</b> Míralo y confírmala en el mensaje del comprobante.") &&
    buttonsOf(edited).map((button) => button.text).join(" | ") === "Ver en el panel" &&
    sql(`select data->>'confirm' from telegram_messages where id = '${payingNotice.row!.id}'`) === "false",
  "el aviso de la reserva pierde su «Confirmar» y remite al del comprobante",
  edited,
);
calls = await newCalls(() => tap(valeriaChat, sent.row!.messageId!, `confirmar:${paying.id}`, { photo: [{ file_id: "foto", width: 1, height: 1 }] }));
edited = calls.find((call) => call.method === "editMessageCaption");
ok(
  answerOf(calls) === "Cita confirmada. Le avisamos al paciente." &&
    sql(`select status from appointments where id = '${paying.id}'`) === "confirmed" &&
    Number(edited?.params.message_id) === sent.row!.messageId &&
    String(edited?.params.caption).endsWith("\n✅ <b>Confirmada desde Telegram.</b> Le avisamos al paciente por email.") &&
    buttonsOf(edited).map((button) => button.text).join(" | ") === "🧾 Ver el comprobante",
  "confirmar junto a la foto (con comprobante, sí): se edita su texto (editMessageCaption)",
  calls,
);

const payingPdf = await book(VALERIA);
await notice(payingPdf.id, VALERIA, "new_booking");
r = await uploadReceipt(payingPdf.token!, { fileName: "transferencia banco.pdf", contentType: "application/pdf", body: PDF });
sent = await notice(payingPdf.id, VALERIA, "receipt");
ok(
  r.status === 200 &&
    sent.call?.method === "sendDocument" &&
    sent.call.params.document?.fileName === "transferencia banco.pdf" &&
    sent.call.params.document?.type === "application/pdf" &&
    sent.text.startsWith("🧾 <b>Llegó un comprobante de pago</b>"),
  "un PDF llega como archivo, con su nombre",
  [r.body, sent.call],
);

await telegram.mode("sin-archivos");
const payingText = await book(VALERIA);
await notice(payingText.id, VALERIA, "new_booking");
calls = await newCalls(async () => {
  r = await uploadReceipt(payingText.token!, { fileName: "transferencia.png", contentType: "image/png", body: PNG });
  sent = await notice(payingText.id, VALERIA, "receipt");
});
await telegram.mode("normal");
ok(
  r.status === 200 &&
    sent.row?.status === "sent" &&
    calls.some((call) => call.method === "sendPhoto" && isTo(valeriaChat)(call)) &&
    sent.call?.method === "sendMessage" &&
    sent.text.startsWith("🧾 <b>Llegó un comprobante de pago</b>") &&
    sent.buttons[0]?.text === "✅ Confirmar",
  "si Telegram no acepta el archivo, sale el aviso de texto (con sus botones)",
  [sent.row, sent.call],
);

/* ================================================================================================ */
console.log("Lo que hace el paciente desde «Tu cita»");
r = await elena("POST", `${B}/appointments`, input());
const linkAppointment = r.body;
await notice(linkAppointment.id, VALERIA, "new_appointment");
const linkToken = sql(`select payment_token from appointments where id = '${linkAppointment.id}'`);
r = await visitor()("POST", `/public/appointments/${linkToken}/confirm`);
sent = await notice(linkAppointment.id, VALERIA, "patient_confirmed");
ok(
  r.status === 200 &&
    sent.text.startsWith(`✅ <b>El paciente confirmó que asiste</b> · ${businessName}\n<b>Martina Z.</b>`) &&
    sent.buttons[0]?.text === "Ver en la agenda",
  "el paciente confirma que va: «✅ El paciente confirmó que asiste»",
  [r.status, sent.text],
);
await visitor()("POST", `/public/appointments/${linkToken}/confirm`);
await sleep(1500);
ok(noticeRows(linkAppointment.id).filter((row) => row.kind === "patient_confirmed").length === 1, "confirmarlo otra vez no repite el aviso");
r = await visitor()("POST", `/public/appointments/${linkToken}/cancel`);
sent = await notice(linkAppointment.id, VALERIA, "cancelled");
ok(
  r.status === 200 && sent.text.endsWith("La canceló el paciente desde «Tu cita». El horario quedó libre"),
  "y si la cancela: «La canceló el paciente desde «Tu cita»»",
  [r.status, sent.text],
);

/* ================================================================================================ */
console.log("Los comandos");
r = await elena("POST", `${B}/appointments`, input({ date: day(1), startTime: "05:30" }));
const tomorrow = r.body;
await notice(tomorrow.id, VALERIA, "new_appointment");
calls = await newCalls(() => say(valeriaChat, "/manana"));
replyText = textOf(lastTo(calls, valeriaChat));
ok(
  replyText.startsWith("☀️ <b>Tu agenda de mañana, ") &&
    replyText.includes(`</b> · ${businessName}\n\n`) &&
    replyText.includes("<code>05:30</code>  Martina Z. · Consulta odontológica") &&
    privacy(replyText) &&
    buttonsOf(lastTo(calls, valeriaChat)).some((button) => button.text === "Abrir la agenda" && button.url?.endsWith(`date=${day(1)}`)),
  "/manana: su agenda de mañana, con el paciente a medias",
  replyText,
);
calls = await newCalls(() => say(valeriaChat, "/mañana"));
ok(textOf(lastTo(calls, valeriaChat)).startsWith("☀️ <b>Tu agenda de mañana"), "/mañana (con ñ) también", calls);
calls = await newCalls(() => say(valeriaChat, "/hoy@agenda360_pruebas_bot"));
ok(textOf(lastTo(calls, valeriaChat)).startsWith("☀️ <b>Tu agenda de hoy, "), "/hoy (también con el nombre del bot)", calls);
calls = await newCalls(() => say(valeriaChat, "/calendario"));
const calendarReply = lastTo(calls, valeriaChat);
ok(
  textOf(calendarReply).startsWith("📆 <b>Tu agenda en el calendario del celular</b>") &&
    buttonsOf(calendarReply)[0]?.url === firstStatus.calendar.pageUrl,
  "/calendario: el botón a la página para suscribirse",
  calendarReply,
);
calls = await newCalls(() => say(valeriaChat, "/ayuda"));
ok(/^Escribe \/hoy para ver tus citas de hoy/.test(textOf(lastTo(calls, valeriaChat))), "un comando que no existe: la lista de comandos", calls);

/* ================================================================================================ */
console.log("La agenda en el calendario del celular (.ics)");
const feedToken = firstStatus.calendar.pageUrl.split("/").at(-1);
const feed = (token = feedToken, method = "GET", base = BASE) => fetch(`${base}/calendar/${token}.ics`, { method });
const unfold = (ics: string) => ics.replace(/\r\n /g, "");
sql(`update appointments set client_confirmed_at = null where id = '${tomorrow.id}'`);
// Las del panel nacen confirmadas: la pendiente (como una reserva online) se arma en la base.
r = await elena("POST", `${B}/appointments`, input());
const pendingOne = r.body;
sql(`update appointments set status = 'pending' where id = '${pendingOne.id}'`);
r = await elena("POST", `${B}/appointments`, input());
const noShow = r.body;
sql(`update appointments set status = 'no_show' where id = '${noShow.id}'`);
r = await elena("POST", `${B}/appointments`, input());
const confirmedByPatient = r.body;
sql(`update appointments set client_confirmed_at = now() where id = '${confirmedByPatient.id}'`);
r = await elena("POST", `${B}/appointments`, input());
const farAway = r.body;
sql(`update appointments set date = '${day(95)}' where id = '${farAway.id}'`);
r = await elena("POST", `${B}/appointments`, input());
const lastMonth = r.body;
sql(`update appointments set date = '${day(-29)}' where id = '${lastMonth.id}'`);
res = await feed();
const ics = unfold(await res.text());
const summaryOf = (id: string) => (ics.split("BEGIN:VEVENT").find((event) => event.includes(`UID:${id}@calendario.agenda360`)) ?? "").match(/SUMMARY:(.*)\r\n/)?.[1];
ok(
  res.status === 200 &&
    res.headers.get("content-type")?.startsWith("text/calendar") &&
    ics.startsWith("BEGIN:VCALENDAR\r\n") &&
    ics.includes(`X-WR-CALNAME:Agenda360 · ${businessName}\r\n`) &&
    ics.includes("REFRESH-INTERVAL;VALUE=DURATION:PT15M") &&
    ics.includes("TRIGGER:-PT1H"),
  "el .ics: text/calendar, con el nombre del negocio, se relee cada 15 minutos y avisa 1 hora antes",
  ics.slice(0, 400),
);
ok(
  summaryOf(tomorrow.id) === "Martina Z. · Consulta odontológica" &&
    summaryOf(pendingOne.id) === "(Por confirmar) Martina Z. · Consulta odontológica" &&
    summaryOf(noShow.id) === "(No asistió) Martina Z. · Consulta odontológica" &&
    summaryOf(confirmedByPatient.id) === "✓ Martina Z. · Consulta odontológica",
  "los títulos: el paciente a medias, «(Por confirmar)», «(No asistió)» y «✓» si el paciente dijo que va",
  [summaryOf(tomorrow.id), summaryOf(pendingOne.id), summaryOf(noShow.id), summaryOf(confirmedByPatient.id)],
);
ok(
  !ics.includes(`UID:${own.id}@`) && !ics.includes(`UID:${linkAppointment.id}@`) && !ics.includes(`UID:${first.id}@`),
  "sin las canceladas ni las que pasaron a otra agenda",
);
ok(ics.includes(`UID:${lastMonth.id}@`) && !ics.includes(`UID:${farAway.id}@`), "de 30 días atrás a 90 adelante");
ok(privacy(ics.replace(/\\,/g, ",")) && !ics.includes("Dato privado"), "sin el apellido, el contacto ni las notas", ics.length);
const readAt = sql(`select calendar_feed_read_at from professionals where id = '${VALERIA}'`);
await feed();
ok(readAt !== "" && sql(`select calendar_feed_read_at from professionals where id = '${VALERIA}'`) === readAt, "la lectura se anota una vez por hora como mucho");
r = await valeria("GET", `${agendaPath(VALERIA)}/telegram`);
ok(r.body.calendar.readAt !== null, "el panel muestra cuándo lo leyó su calendario", r.body.calendar);
res = await feed(feedToken, "HEAD");
ok(res.status === 200 && (await res.text()) === "" && res.headers.get("content-type")?.startsWith("text/calendar"), "HEAD también responde (sin cuerpo)", res.status);
r = await visitor()("GET", `/public/calendar/${feedToken}`);
ok(
  r.status === 200 &&
    r.body.calendarName === `Agenda360 · ${businessName}` &&
    r.body.webcalUrl === firstStatus.calendar.webcalUrl &&
    r.body.googleUrl === `https://calendar.google.com/calendar/r?cid=${encodeURIComponent(firstStatus.calendar.webcalUrl)}`,
  "la página «Agregar al calendario» recibe el nombre y las direcciones (webcal y Google)",
  r.body,
);
r = await elena("POST", `${agendaPath(VALERIA)}/calendar-feed/reset`);
ok(r.status === 403, "recepción no cambia el enlace → 403", r.status);
r = await valeria("POST", `${agendaPath(VALERIA)}/calendar-feed/reset`);
const newToken = String(r.body?.pageUrl).split("/").at(-1);
ok(
  r.status === 200 && newToken !== feedToken && r.body.readAt === null && r.body.webcalUrl.endsWith(`/api/calendar/${newToken}.ics`),
  "Valeria cambia el enlace del calendario",
  r.body,
);
ok((await feed()).status === 404 && (await visitor()("GET", `/public/calendar/${feedToken}`)).status === 404, "el anterior ya no muestra nada (404)");
ok((await feed(newToken)).status === 200, "el nuevo sí");
ok((await feed("x".repeat(43))).status === 404 && (await feed("corto")).status === 404, "un enlace inventado → 404");
audit = auditOf("calendar_feed.reset", VALERIA);
ok(
  audit[0]?.summary === "Cambió el enlace del calendario de la agenda de Dra. Valeria Cruz: el anterior dejó de funcionar" && audit[0].actorId === valeriaUser,
  "queda en la actividad",
  audit,
);
sql(`update professionals set calendar_feed_read_at = now() - interval '2 hours' where id = '${VALERIA}'`);
await feed(newToken);
ok(count(`select count(*) from professionals where id = '${VALERIA}' and calendar_feed_read_at > now() - interval '1 minute'`) === 1, "pasada la hora, se vuelve a anotar");

/* ================================================================================================ */
console.log("La cola: 429, caídas, lo que ya no sirve y el cron");
await sleep(1500);
await telegram.mode("429");
r = await elena("POST", `${B}/appointments`, input());
const limited = r.body;
const limitedRow = await until(() => noticeRows(limited.id, VALERIA).find((row) => row.reason === "rate_limited"));
const waitSeconds = Number(sql(`select extract(epoch from next_attempt_at - now()) from telegram_messages where id = '${limitedRow?.id}'`));
ok(limitedRow?.status === "pending" && waitSeconds > 3 && waitSeconds <= 7.5, "un 429: espera lo que pide Telegram (retry_after 7 s)", [limitedRow, waitSeconds]);
await telegram.mode("caido");
r = await elena("POST", `${B}/appointments`, input());
const unreachable = r.body;
const unreachableRow = await until(() => noticeRows(unreachable.id, VALERIA).find((row) => row.reason === "unreachable"));
const retrySeconds = Number(sql(`select extract(epoch from next_attempt_at - now()) from telegram_messages where id = '${unreachableRow?.id}'`));
ok(unreachableRow?.status === "pending" && retrySeconds > 30 && retrySeconds <= 60, "Telegram caído: vuelve a intentarlo en un minuto", [unreachableRow, retrySeconds]);
r = await elena("POST", `${B}/appointments`, input());
const startsSoon = r.body;
await until(() => noticeRows(startsSoon.id, VALERIA).find((row) => row.reason === "unreachable"));
toThePast(startsSoon.id);
await telegram.mode("normal");
sql(`update telegram_messages set next_attempt_at = now() where status = 'pending'`);
// Sin la agenda de la mañana en esta pasada: la prueba de la agenda va después, con su hora.
sql(`update professionals set daily_agenda = false where business_id = '${businessId}'`);
calls = await newCalls(async () => {
  const cron = await runCron(ntfy.url, telegramEnv);
  ok(cron.code === 0 && / · Telegram: bot configurado · agendas \d+ · enviados \d+ · descartados \d+/.test(cron.output), "el cron pasa (y lo cuenta en su línea)", cron.output.slice(-800));
  ok(!cron.output.includes("Martina") && !cron.output.includes(process.env.TELEGRAM_BOT_TOKEN!), "su registro no lleva pacientes ni el token", cron.output.slice(-800));
});
ok(noticeRows(limited.id, VALERIA)[0]?.status === "sent" && noticeRows(unreachable.id, VALERIA)[0]?.status === "sent", "el cron envía lo que quedó (el 429 y la caída)");
ok(
  noticeRows(startsSoon.id, VALERIA)[0]?.status === "skipped" && noticeRows(startsSoon.id, VALERIA)[0]?.reason === "empezo",
  "y descarta el aviso de una cita que ya empezó",
  noticeRows(startsSoon.id, VALERIA),
);
const webhookCall = calls.find((call) => call.method === "setWebhook");
ok(
  webhookCall?.params.url === `https://api.agenda360.invalid/api/telegram/webhook?v=${hashOf(SECRET).slice(0, 8)}` &&
    webhookCall.params.secret_token === SECRET &&
    JSON.stringify(webhookCall.params.allowed_updates) === JSON.stringify(["message", "callback_query", "my_chat_member"]),
  "el cron pone el webhook (la API, con su clave y los mensajes que usa)",
  webhookCall?.params.allowed_updates,
);
ok(
  calls.find((call) => call.method === "setMyCommands")?.params.commands?.map((c: { command: string }) => c.command).join(",") === "hoy,manana,calendario,soporte,stop" &&
    calls.some((call) => call.method === "setMyDescription"),
  "y los comandos y la descripción del bot",
  calls.map((call) => call.method),
);

/* ================================================================================================ */
console.log("La agenda de la mañana (una vez al día, también sin email)");
sql(`update professionals set daily_agenda = true where business_id = '${businessId}'`);
// La hora del negocio pasa a una zona donde ahora son las 8 de la mañana: la prueba no depende de la hora en que corre.
const utcHour = new Date().getUTCHours();
let offset = (((8 - utcHour) % 24) + 24) % 24;
if (offset > 14) offset -= 24;
const morningZone = offset === 0 ? "Etc/GMT" : `Etc/GMT${offset > 0 ? "-" : "+"}${Math.abs(offset)}`;
sql(`update businesses set timezone = '${morningZone}' where id = '${businessId}'`);
const localToday = getZonedNow(morningZone).date;
r = await elena("POST", `${B}/appointments`, input({ date: localToday, startTime: "21:00" }));
const todayValeria = r.body;
r = await elena("POST", `${B}/appointments`, input({ date: localToday, startTime: "22:00", professionalId: ANDRES }));
const todayAndres = r.body;
sql(`update appointments set status = 'pending' where id = '${todayAndres.id}'`);
await notice(todayValeria.id, VALERIA, "new_appointment");
await notice(todayAndres.id, ANDRES, "new_appointment");
ok(sql(`select email from professionals where id = '${ANDRES}'`) === "" && sql(`select coalesce(user_id::text, '') from professionals where id = '${ANDRES}'`) === "", "(Andrés no tiene email ni usuario)");
const oldRow = sql(
  `insert into telegram_messages (business_id, professional_id, kind, status, created_at)
   values ('${businessId}', '${VALERIA}', 'daily_agenda', 'sent', now() - interval '31 days') returning id`,
).split("\n")[0];
r = await valeria("POST", `${agendaPath(VALERIA)}/telegram/code`);
const expiredCode = new URL(r.body.deepLink).searchParams.get("start")!;
sql(`update telegram_link_codes set expires_at = now() - interval '1 minute' where code_hash = '${hashOf(expiredCode)}'`);
calls = await newCalls(async () => {
  const cron = await runCron(ntfy.url, telegramEnv);
  ok(cron.code === 0 && cron.output.includes(" · Telegram: bot al día · "), "el cron: el bot ya está al día", cron.output.slice(-600));
});
ok(!calls.some((call) => call.method === "setWebhook" || call.method === "setMyCommands"), "el webhook y los comandos no se vuelven a poner si no cambiaron", calls.map((c) => c.method));
const agendaTo = (chat: number) => calls.find((call) => call.method === "sendMessage" && isTo(chat)(call) && textOf(call).startsWith("☀️"));
const valeriaAgenda = textOf(agendaTo(valeriaChat));
const andresAgenda = agendaTo(andresChat);
ok(
  valeriaAgenda.startsWith("☀️ <b>Tu agenda de hoy, ") &&
    valeriaAgenda.includes(`</b> · ${businessName}\n\n`) &&
    valeriaAgenda.includes("<code>21:00</code>  Martina Z. · Consulta odontológica") &&
    privacy(valeriaAgenda),
  "a Valeria le llega su agenda de hoy, con el paciente a medias",
  valeriaAgenda,
);
ok(
  textOf(andresAgenda).includes("<code>22:00</code>  Martina Z. · Consulta odontológica  ⏳ <i>Por confirmar</i>") &&
    /\n\n\d+ citas? · ⏳ \d+ por confirmar$/.test(textOf(andresAgenda)) &&
    buttonsOf(andresAgenda)[0]?.text === "✅ Confirmar en el panel",
  "y a Andrés (sin email) la suya, con la pendiente marcada",
  andresAgenda,
);
ok(count(`select count(*) from telegram_messages where id = '${oldRow}'`) === 0, "los avisos de más de 30 días se borran");
ok(count(`select count(*) from telegram_link_codes where code_hash = '${hashOf(expiredCode)}'`) === 0, "y los códigos vencidos");
calls = await newCalls(async () => {
  const rotated = { ...telegramEnv, TELEGRAM_WEBHOOK_SECRET: `${SECRET.slice(0, 10)}rotada` };
  const cron = await runCron(ntfy.url, rotated);
  ok(cron.code === 0, "otra pasada del cron (con la clave del webhook cambiada)", cron.output.slice(-400));
});
ok(
  !calls.some((call) => SENDS.has(call.method) && textOf(call).startsWith("☀️")) &&
    count(`select count(*) from telegram_messages where kind = 'daily_agenda' and professional_id = '${VALERIA}'`) === 1,
  "la agenda de la mañana sale una sola vez por día",
  calls.map((call) => call.method),
);
ok(
  calls.find((call) => call.method === "setWebhook")?.params.url?.endsWith(`?v=${hashOf(`${SECRET.slice(0, 10)}rotada`).slice(0, 8)}`),
  "con otra clave cambia la dirección del webhook y el cron la vuelve a poner",
  calls.map((call) => call.method),
);
calls = await newCalls(async () => {
  const cron = await runCron(ntfy.url);
  ok(cron.code === 0 && !cron.output.includes("Telegram:"), "sin las variables de Telegram, el cron no hace nada de Telegram", cron.output.slice(-400));
});
ok(calls.length === 0, "(ni una llamada)", calls.map((call) => call.method));
// El webhook vuelve a la clave de las pruebas (el Telegram falso no la revisa, pero así queda como estaba).
await runCron(ntfy.url, telegramEnv);
sql(`update businesses set timezone = '${timezone}' where id = '${businessId}'`);

/* ================================================================================================ */
console.log("Desconectar: bloqueo, chat perdido, /stop y el panel");
await telegram.block(ricardoChat);
r = await elena("POST", `${B}/appointments`, input({ professionalId: RICARDO }));
let failed = await notice(r.body.id, RICARDO, "new_appointment");
audit = auditOf("telegram.unlinked", RICARDO);
ok(
  failed.row?.status === "failed" &&
    failed.row.reason === "blocked" &&
    linkOf(RICARDO) === "" &&
    audit.at(-1)?.summary.endsWith(": bloqueó el bot en Telegram"),
  "si Ricardo bloqueó el bot (403), se desconecta y queda en la actividad",
  [failed.row, audit],
);
await telegram.forget(andresChat);
r = await elena("POST", `${B}/appointments`, input({ professionalId: ANDRES }));
failed = await notice(r.body.id, ANDRES, "new_appointment");
audit = auditOf("telegram.unlinked", ANDRES);
ok(
  failed.row?.status === "failed" && linkOf(ANDRES) === "" && audit.at(-1)?.summary.endsWith(": Telegram ya no deja escribirle a ese chat"),
  "un «chat not found» también desconecta",
  [failed.row, audit],
);
andresChat = newChat();
await linkChat(ricardo, ANDRES, andresChat);
res = await webhook({ my_chat_member: { chat: { id: andresChat, type: "private" }, new_chat_member: { status: "kicked" } } });
audit = auditOf("telegram.unlinked", ANDRES);
ok(res.status === 200 && linkOf(ANDRES) === "" && audit.at(-1)?.summary.endsWith(": bloqueó el bot en Telegram"), "bloquear el bot (my_chat_member «kicked») desconecta", audit);
calls = await newCalls(() => say(valeriaChat, "/stop"));
audit = auditOf("telegram.unlinked", VALERIA);
ok(
  /ya no te llegarán avisos por aquí/.test(textOf(lastTo(calls, valeriaChat))) &&
    linkOf(VALERIA) === "" &&
    audit.at(-1)?.summary === "Se desconectaron los avisos por Telegram de la agenda de Dra. Valeria Cruz: con /stop en Telegram" &&
    audit.at(-1)?.actorId === valeriaUser,
  "/stop desconecta (y queda en la actividad, a nombre de Valeria)",
  audit,
);
calls = await newCalls(() => say(valeriaChat, "/stop"));
ok(/actívalo desde tu agenda/.test(textOf(lastTo(calls, valeriaChat))), "/stop otra vez: ya no está conectada", calls);
r = await elena("POST", `${B}/appointments`, input());
await sleep(1500);
ok(noticeRows(r.body.id).length === 0, "desconectada, ya no le llega nada");
valeriaChat = newChat();
await linkChat(valeria, VALERIA, valeriaChat);
r = await elena("POST", `${agendaPath(VALERIA)}/telegram/disconnect`);
ok(r.status === 403 && linkOf(VALERIA) === String(valeriaChat), "recepción no la desconecta → 403", r.status);
r = await valeria("POST", `${agendaPath(VALERIA)}/telegram/disconnect`);
audit = auditOf("telegram.unlinked", VALERIA);
ok(
  r.status === 204 && linkOf(VALERIA) === "" && audit.at(-1)?.summary === "Desconectó los avisos por Telegram de la agenda de Dra. Valeria Cruz, desde el panel",
  "«Desconectar» en el panel: 204 y a la actividad",
  [r.status, audit.at(-1)],
);
r = await valeria("POST", `${agendaPath(VALERIA)}/telegram/disconnect`);
ok(r.status === 204 && auditOf("telegram.unlinked", VALERIA).length === audit.length, "otra vez no cambia nada (ni repite la entrada)", r.status);

/* ================================================================================================ */
console.log("Sin Telegram configurado");
valeriaChat = newChat();
await linkChat(valeria, VALERIA, valeriaChat);
const plain = await startApi({ TELEGRAM_BOT_TOKEN: "" });
try {
  res = await webhook({ message: { message_id: 1, chat: { id: valeriaChat, type: "private" }, text: "/hoy" } }, SECRET, plain.base);
  ok(res.status === 404, "la entrada del bot → 404", res.status);
  const plainValeria = await as("valeria@demo.com", { base: plain.base });
  r = await plainValeria("GET", `${agendaPath(VALERIA)}/telegram`);
  ok(r.status === 200 && r.body.configured === false && r.body.botUsername === null, "el panel: «configured: false»", r.body);
  r = await plainValeria("POST", `${agendaPath(VALERIA)}/telegram/code`);
  ok(r.status === 409 && /todavía no están configurados/.test(r.body.error.message), "pedir el código → 409 con el motivo", r.body);
  const plainElena = await as("elena@demo.com", { base: plain.base });
  r = await plainElena("POST", `${B}/appointments`, input());
  await sleep(1500);
  ok(r.status === 200 && noticeRows(r.body.id).length === 0, "las citas siguen igual y no se pone nada en cola", r.body);
  ok((await feed(newToken, "GET", plain.base)).status === 200, "el calendario funciona igual");
} finally {
  plain.stop();
}

/* ================================================================================================ */
console.log("En AWS Lambda: sale antes de responder");
await sleep(1500);
const lambda = await startApi({
  AWS_LAMBDA_FUNCTION_NAME: "agenda-pruebas",
  TURNSTILE_SITE_KEY: "clave-del-sitio",
  TURNSTILE_SECRET_KEY: "clave-secreta",
  TWO_FACTOR_KEY: "clave-de-pruebas-del-cifrado-de-la-verificacion",
});
try {
  res = await webhook({ message: { message_id: 1, chat: { id: valeriaChat, type: "private" }, text: "hola" } }, null, lambda.base);
  ok(res.status === 401, "la entrada del bot pasa la puerta de la Lambda (sin la firma del proxy), pero sin su clave → 401", res.status);
  calls = await newCalls(async () => (res = await webhook({ message: { message_id: 1, chat: { id: valeriaChat, type: "private" }, text: "/hoy" } }, SECRET, lambda.base)));
  ok(res.status === 200 && textOf(lastTo(calls, valeriaChat)).startsWith("☀️"), "con su clave, sí", calls);
  const lambdaElena = await as("elena@demo.com", { base: lambda.base });
  let appointmentId = "";
  calls = await newCalls(async () => {
    r = await lambdaElena("POST", `${B}/appointments`, input());
    appointmentId = r.body?.id;
  });
  ok(
    r.status === 200 && noticeRows(appointmentId, VALERIA)[0]?.status === "sent" && calls.some((call) => call.method === "sendMessage" && isTo(valeriaChat)(call)),
    "una cita nueva: el aviso ya salió cuando llega la respuesta",
    [r.status, noticeRows(appointmentId)],
  );
  ok(!lambda.output().includes("Martina") && !lambda.output().includes(process.env.TELEGRAM_BOT_TOKEN!), "el registro no lleva pacientes ni el token", lambda.output().slice(-600));
} finally {
  lambda.stop();
}

/* ================================================================================================ */
console.log("Aislamiento: otro negocio y otra agenda del mismo negocio");
const otherBusiness: string = jhordan.session.businessId;
const OB = `/businesses/${otherBusiness}`;
const otherZone = sql(`select timezone from businesses where id = '${otherBusiness}'`);
const otherTomorrow = addDaysISO(getZonedNow(otherZone).date, 1);
const JHORDAN = sql(
  `select p.id from professionals p join users u on u.id = p.user_id where u.email = 'jhordan@demo.com' and p.business_id = '${otherBusiness}'`,
);
const otherService = sql(
  `select id from services where business_id = '${otherBusiness}' and is_active and 'business' = any(modes) order by created_at limit 1`,
);
const newClient = (business: string, name: string) =>
  sql(
    `insert into clients (business_id, name, document_id, email, phone)
     values ('${business}', '${name}', '${cedulaFor(`${name}-${tag}`)}', '${name.split(" ")[0].toLowerCase()}.${tag}@example.com', '0997776655')
     returning id`,
  ).split("\n")[0];
const yago = newClient(otherBusiness, "Yago Ajeno Ruiz");
const zoila = newClient(businessId, "Zoila Intrusa Mora");
const jhordanChat = newChat();
const jhordanLinked = await linkChat(jhordan, JHORDAN, jhordanChat, { first_name: "Jhordan" }, otherBusiness);
ok(linkOf(JHORDAN) === String(jhordanChat) && textOf(jhordanLinked).startsWith("Listo,"), "en el otro negocio, su profesional conecta su chat", textOf(jhordanLinked));
const ricardoChat2 = newChat();
await linkChat(ricardo, RICARDO, ricardoChat2, { first_name: "Ricardo" });

// Mañana: una de Ricardo (mismo negocio), una del otro negocio y la de Valeria (de «Los comandos»).
r = await elena("POST", `${B}/appointments`, input({ clientId: zoila, professionalId: RICARDO, date: day(1), startTime: "05:00" }));
const ricardoTomorrow = r.body;
r = await jhordan("POST", `${OB}/appointments`, {
  clientId: yago,
  serviceId: otherService,
  date: otherTomorrow,
  startTime: "05:00",
  durationMinutes: 30,
  price: 20,
  status: "confirmed",
  notes: "",
  professionalId: JHORDAN,
});
const otherTomorrowAppointment = r.body;
ok(Boolean(ricardoTomorrow?.id) && Boolean(otherTomorrowAppointment?.id), "(una cita de mañana en la agenda de Ricardo y otra en el otro negocio)", [ricardoTomorrow, otherTomorrowAppointment]);
await notice(ricardoTomorrow.id, RICARDO, "new_appointment");
ok(noticeRows(otherTomorrowAppointment.id).length === 0, "la que agenda Jhordan en su agenda no le avisa a él (ni a nadie de otro negocio)");

console.log("«✅ Confirmar» con el id de una cita ajena");
sql(`update appointments set status = 'pending' where id in ('${ricardoTomorrow.id}', '${otherTomorrowAppointment.id}')`);
const confirmations = (id: string) => count(`select count(*) from audit_logs where action = 'appointment.confirmed' and entity_id = '${id}'`);
calls = await newCalls(() => tap(valeriaChat, 1, `confirmar:${otherTomorrowAppointment.id}`));
ok(
  answerOf(calls) === "Esta cita no es de tu agenda." &&
    sql(`select status from appointments where id = '${otherTomorrowAppointment.id}'`) === "pending" &&
    confirmations(otherTomorrowAppointment.id) === 0 &&
    !calls.some((call) => call.method.startsWith("edit")),
  "desde el chat de Valeria, una cita de otro negocio: se rechaza, no cambia ni va a la actividad",
  calls,
);
calls = await newCalls(() => tap(valeriaChat, 1, `confirmar:${ricardoTomorrow.id}`));
ok(
  answerOf(calls) === "Esta cita no es de tu agenda." &&
    sql(`select status from appointments where id = '${ricardoTomorrow.id}'`) === "pending" &&
    confirmations(ricardoTomorrow.id) === 0,
  "una de otra agenda del mismo negocio: igual",
  calls,
);
calls = await newCalls(() => tap(jhordanChat, 1, `confirmar:${ricardoTomorrow.id}`));
ok(
  answerOf(calls) === "Esta cita no es de tu agenda." && sql(`select status from appointments where id = '${ricardoTomorrow.id}'`) === "pending",
  "y al revés: desde el chat del otro negocio, una cita de la Clínica",
  calls,
);
sql(`update appointments set status = 'confirmed' where id in ('${ricardoTomorrow.id}', '${otherTomorrowAppointment.id}')`);

console.log("/hoy y /manana: sólo la agenda de ese chat");
calls = await newCalls(() => say(valeriaChat, "/manana"));
replyText = calls.filter((call) => SENDS.has(call.method) && isTo(valeriaChat)(call)).map(textOf).join("\n---\n");
ok(
  replyText.includes("Martina Z.") && !replyText.includes("Zoila") && !replyText.includes("Yago") && (replyText.match(/☀️/g) ?? []).length === 1,
  "/manana de Valeria: su agenda, sin la de Ricardo ni la del otro negocio",
  replyText,
);
calls = await newCalls(() => say(jhordanChat, "/manana"));
replyText = calls.filter((call) => SENDS.has(call.method) && isTo(jhordanChat)(call)).map(textOf).join("\n---\n");
ok(
  replyText.includes("Yago A.") && !replyText.includes("Martina") && !replyText.includes("Zoila") && !replyText.includes(businessName),
  "/manana del otro negocio: sólo la suya",
  replyText,
);
calls = await newCalls(() => say(valeriaChat, "/hoy"));
replyText = calls.filter((call) => SENDS.has(call.method) && isTo(valeriaChat)(call)).map(textOf).join("\n---\n");
ok(!replyText.includes("Zoila") && !replyText.includes("Yago") && replyText.startsWith("☀️ <b>Tu agenda de hoy"), "/hoy tampoco", replyText);

console.log("El calendario: sólo las citas de su agenda");
const valeriaIcs = unfold(await (await feed(newToken)).text());
const otherToken = String((await jhordan("GET", `${OB}/professionals/${JHORDAN}/telegram`)).body?.calendar?.pageUrl).split("/").at(-1)!;
const otherIcs = unfold(await (await feed(otherToken)).text());
ok(
  valeriaIcs.includes(`UID:${tomorrow.id}@`) &&
    !valeriaIcs.includes(`UID:${ricardoTomorrow.id}@`) &&
    !valeriaIcs.includes(`UID:${otherTomorrowAppointment.id}@`) &&
    !valeriaIcs.includes("Zoila") &&
    !valeriaIcs.includes("Yago"),
  "el .ics de Valeria no trae las de Ricardo ni las del otro negocio",
);
ok(
  otherIcs.includes(`UID:${otherTomorrowAppointment.id}@`) && !otherIcs.includes("Martina") && !otherIcs.includes("Zoila") && !otherIcs.includes(businessName),
  "y el del otro negocio, sólo las suyas",
);
ok((await feed(newChat().toString().padEnd(43, "a"))).status === 404, "un enlace inventado (con la forma de uno real) → 404");


/* ================================================================================================ */
console.log("El soporte por Telegram (spec 063): del profesional al grupo");
const SUPPORT_GROUP = Number(process.env.TELEGRAM_SUPPORT_CHAT_ID);
const OTHER_GROUP = -1005550001;
const BOT = { id: 1, is_bot: true, username: "agenda360_pruebas_bot" };
const nowSeconds = () => Math.floor(Date.now() / 1000);
/** Un mensaje del equipo en un grupo (por defecto, el de soporte). */
const inGroup = (fields: Record<string, unknown>, group = SUPPORT_GROUP) =>
  webhook({
    message: { message_id: messageSeq++, date: nowSeconds(), chat: { id: group, type: "supergroup" }, from: { id: 4242, first_name: "Equipo" }, ...fields },
  });
/** Responder (en el grupo) a un mensaje del bot de hace `ageSeconds`. */
const replyingTo = (messageId: number, ageSeconds = 60) => ({ reply_to_message: { message_id: messageId, from: BOT, date: nowSeconds() - ageSeconds } });
const toGroup = (list: TelegramCall[], group = SUPPORT_GROUP) => list.filter((call) => isTo(group)(call));
const sentToChat = (list: TelegramCall[], chat: number) => list.filter((call) => isTo(chat)(call));
const photoFrom = (chat: number) =>
  webhook({
    message: {
      message_id: messageSeq++,
      chat: { id: chat, type: "private" },
      from: { id: chat, first_name: "Vale" },
      photo: [{ file_id: "captura", width: 10, height: 10 }],
      caption: "Así me sale",
    },
  });

calls = await newCalls(() => say(valeriaChat, "/soporte"));
replyText = textOf(lastTo(calls, valeriaChat));
ok(
  replyText.startsWith("💬 <b>Soporte de Agenda360</b>\nEscríbenos aquí tu duda") && replyText.includes("No envíes datos clínicos") && toGroup(calls).length === 0,
  "/soporte explica cómo escribir, que se responde aquí y que no envíe datos clínicos (y no va al grupo)",
  calls,
);
calls = await newCalls(() => say(valeriaChat, "/ayuda"));
ok(
  textOf(lastTo(calls, valeriaChat)).includes("/soporte para escribirle al equipo de Agenda360") && toGroup(calls).length === 0,
  "un comando que no existe: la lista de comandos, ahora con /soporte (no va al soporte)",
  calls,
);
const questionId = messageSeq;
calls = await newCalls(() => say(valeriaChat, "Hola, ¿cómo cambio mi horario?"));
const valeriaLine = toGroup(calls).find((call) => call.method === "sendMessage");
const valeriaCopy = toGroup(calls).find((call) => call.method === "copyMessage");
ok(
  textOf(valeriaLine) === `💬 <b>Dra. Valeria Cruz · ${businessName}</b>\n<i>Responde a este mensaje (o al de abajo) para contestarle.</i>` &&
    Number(valeriaCopy?.params.from_chat_id) === valeriaChat &&
    valeriaCopy?.params.message_id === questionId,
  "el texto libre de Valeria llega al grupo: la línea con su nombre y su negocio, y debajo su mensaje (lo copia Telegram)",
  calls,
);
ok(textOf(lastTo(calls, valeriaChat)) === "📨 Le llegó al equipo de Agenda360. Te respondemos aquí mismo.", "y a ella le llega «📨 Le llegó al equipo de Agenda360»", calls);
ok(
  count(
    `select count(*) from telegram_support_messages
      where chat_id = ${valeriaChat} and professional_id = '${VALERIA}' and business_id = '${businessId}' and support_chat_id = ${SUPPORT_GROUP}
        and support_message_id in (${valeriaLine?.messageId ?? 0}, ${valeriaCopy?.messageId ?? 0})`,
  ) === 2,
  "se guardan las dos (la línea y la copia) para poder responderle",
);
ok(
  sql(`select string_agg(column_name, ',' order by column_name) from information_schema.columns where table_name = 'telegram_support_messages'`) ===
    "business_id,chat_id,created_at,professional_id,support_chat_id,support_message_id",
  "sin el texto ni los archivos: la base no tiene dónde guardarlos",
);
calls = await newCalls(() => photoFrom(valeriaChat));
ok(
  toGroup(calls).filter((call) => call.method === "copyMessage").length === 1 &&
    toGroup(calls).filter((call) => call.method === "sendMessage").length === 1 &&
    sentToChat(calls, valeriaChat).length === 0,
  "una captura también llega (con su línea); la confirmación no se repite antes de 10 minutos",
  calls,
);
sql(`update telegram_support_messages set created_at = now() - interval '11 minutes' where chat_id = ${valeriaChat}`);
calls = await newCalls(() => say(valeriaChat, "Otra duda: ¿y los feriados?"));
const laterCopy = toGroup(calls).find((call) => call.method === "copyMessage");
ok(textOf(lastTo(calls, valeriaChat)).startsWith("📨 Le llegó"), "pasados 10 minutos, la confirmación vuelve a salir", calls);
// Seis filas en la hora (tres mensajes); con 54 más, el tope de 30 mensajes.
sql(
  `insert into telegram_support_messages (support_message_id, support_chat_id, chat_id, created_at)
   select 900000 + n, ${SUPPORT_GROUP}, ${valeriaChat}, now() - interval '20 minutes' from generate_series(1, 54) n`,
);
calls = await newCalls(() => say(valeriaChat, "El mensaje 31 de la hora"));
ok(
  toGroup(calls).length === 0 && /Espera un momento/.test(textOf(lastTo(calls, valeriaChat))),
  "más de 30 mensajes en una hora: no llega al grupo y le pide esperar",
  calls,
);
sql(`delete from telegram_support_messages where chat_id = ${valeriaChat} and support_message_id between 900001 and 900054`);
const outsider = newChat();
calls = await newCalls(() => say(outsider, "Necesito ayuda con mi cuenta"));
ok(toGroup(calls).length === 0 && /actívalo desde tu agenda/.test(textOf(lastTo(calls, outsider))), "quien no está conectado no llega al soporte", calls);
calls = await newCalls(() => photoFrom(outsider));
ok(toGroup(calls).length === 0, "ni con una foto", calls);

console.log("Del grupo al profesional (sólo al chat que escribió)");
calls = await newCalls(() => say(jhordanChat, "Tengo otra duda"));
const jhordanLine = toGroup(calls).find((call) => call.method === "sendMessage");
const jhordanCopy = toGroup(calls).find((call) => call.method === "copyMessage");
const otherName = sql(`select name from businesses where id = '${otherBusiness}'`);
ok(
  textOf(jhordanLine).startsWith(`💬 <b>${sql(`select display_name from professionals where id = '${JHORDAN}'`)} · ${otherName}</b>`),
  "el del otro negocio también escribe (su línea dice su negocio)",
  textOf(jhordanLine),
);
calls = await newCalls(() => inGroup({ text: "Hola: en Configuración → Horarios. <b>5 > 3</b> & listo", ...replyingTo(valeriaCopy!.messageId!) }));
let answer = lastTo(calls, valeriaChat);
ok(
  textOf(answer) === "💬 <b>Soporte de Agenda360</b>\nHola: en Configuración → Horarios. &lt;b&gt;5 &gt; 3&lt;/b&gt; &amp; listo" && !textOf(answer).includes("Equipo"),
  "la respuesta en el grupo le llega a Valeria, firmada «💬 Soporte de Agenda360» (sin quién respondió, escapada)",
  calls,
);
ok(sentToChat(calls, jhordanChat).length === 0 && calls.filter((call) => SENDS.has(call.method)).length === 1, "y a nadie más", calls);
const reaction = calls.find((call) => call.method === "setMessageReaction");
ok(reaction && isTo(SUPPORT_GROUP)(reaction) && reaction.params.reaction?.[0]?.emoji === "👍", "el bot le pone 👍 a la respuesta en el grupo", reaction);
calls = await newCalls(() => inGroup({ photo: [{ file_id: "respuesta", width: 10, height: 10 }], ...replyingTo(jhordanLine!.messageId!) }));
const toJhordan = sentToChat(calls, jhordanChat);
ok(
  toJhordan.length === 2 &&
    textOf(toJhordan[0]) === "💬 <b>Soporte de Agenda360</b>" &&
    toJhordan[1].method === "copyMessage" &&
    Number(toJhordan[1].params.from_chat_id) === SUPPORT_GROUP &&
    sentToChat(calls, valeriaChat).length === 0,
  "responder a la línea con el nombre, con una foto: le llega al otro (la línea y la foto copiada), no a Valeria",
  calls,
);
calls = await newCalls(() => inGroup({ text: "Y lo de feriados, en Bloqueos", ...replyingTo(laterCopy!.messageId!) }));
ok(sentToChat(calls, valeriaChat).length === 1 && sentToChat(calls, jhordanChat).length === 0, "cada respuesta va al chat de su mensaje", calls);
calls = await newCalls(() => inGroup({ text: "¿Quién atiende hoy el soporte?" }));
ok(calls.length === 0, "lo que el equipo conversa en el grupo (sin responder a nadie) no sale", calls);
calls = await newCalls(() => inGroup({ text: "ok", ...replyingTo(123456789) }));
ok(calls.length === 0, "una respuesta a otro mensaje del bot (que no es de un profesional) tampoco", calls);
calls = await newCalls(() => inGroup({ text: "Respuesta", ...replyingTo(valeriaCopy!.messageId!) }, OTHER_GROUP));
ok(calls.length === 0, "otro grupo: no se lee", calls);
calls = await newCalls(() => inGroup({ text: "/soporteaqui" }, OTHER_GROUP));
replyText = textOf(sentToChat(calls, OTHER_GROUP)[0]);
ok(
  replyText.includes(`<code>${OTHER_GROUP}</code>`) && replyText.includes("TELEGRAM_SUPPORT_CHAT_ID") && calls.length === 1,
  "/soporteaqui en otro grupo: sólo responde con su id y cómo usarlo",
  calls,
);
calls = await newCalls(() => inGroup({ text: "Respuesta", ...replyingTo(valeriaCopy!.messageId!) }, OTHER_GROUP));
ok(calls.length === 0, "y no lo convierte en el de soporte", calls);
calls = await newCalls(() => inGroup({ text: "/soporteaqui@agenda360_pruebas_bot" }));
ok(textOf(sentToChat(calls, SUPPORT_GROUP)[0]).startsWith(`✅ Este es el grupo de soporte (<code>${SUPPORT_GROUP}</code>)`), "en el de soporte lo dice", calls);

console.log("Lo que no se puede entregar");
calls = await newCalls(() => inGroup({ text: "¿Sigues ahí?", ...replyingTo(987654321, 31 * 24 * 3600) }));
let warning = sentToChat(calls, SUPPORT_GROUP)[0];
ok(
  textOf(warning).startsWith("⚠️ No se pudo entregar: ese mensaje tiene más de 30 días") && warning?.params.reply_parameters?.message_id === messageSeq - 1,
  "a un mensaje del bot de hace más de 30 días: lo avisa en el grupo (respondiendo al del equipo)",
  calls,
);
await telegram.block(jhordanChat);
calls = await newCalls(() => inGroup({ text: "¿Pudiste?", ...replyingTo(jhordanCopy!.messageId!) }));
warning = sentToChat(calls, SUPPORT_GROUP).find((call) => call.method === "sendMessage");
ok(
  textOf(warning) === "⚠️ No se pudo entregar: el profesional bloqueó el bot." &&
    linkOf(JHORDAN) === "" &&
    !calls.some((call) => call.method === "setMessageReaction"),
  "si el profesional bloqueó el bot: se avisa en el grupo (sin 👍) y se desconecta",
  calls,
);
calls = await newCalls(() => say(valeriaChat, "/stop"));
calls = await newCalls(() => inGroup({ text: "Te escribo de nuevo", ...replyingTo(valeriaCopy!.messageId!) }));
ok(
  textOf(sentToChat(calls, SUPPORT_GROUP)[0]) === "⚠️ No se pudo entregar: el profesional ya no tiene su Telegram conectado a Agenda360." &&
    sentToChat(calls, valeriaChat).length === 0,
  "si se desconectó: se avisa en el grupo y no le llega",
  calls,
);
sql(`update telegram_support_messages set created_at = now() - interval '31 days' where chat_id = ${valeriaChat}`);
calls = await newCalls(() => inGroup({ text: "¿Sigues ahí?", ...replyingTo(valeriaCopy!.messageId!, 31 * 24 * 3600) }));
ok(textOf(sentToChat(calls, SUPPORT_GROUP)[0]).startsWith("⚠️ No se pudo entregar: ese mensaje tiene más de 30 días"), "su mensaje de hace más de 30 días ya no se entrega", calls);
const purgeRun = await runCron(ntfy.url, telegramEnv);
ok(purgeRun.code === 0 && count(`select count(*) from telegram_support_messages where chat_id = ${valeriaChat}`) === 0, "el cron borra de qué chat era cada mensaje a los 30 días", purgeRun.output.slice(-300));
ok(!purgeRun.output.includes("horario") && !purgeRun.output.includes("Valeria"), "el registro no lleva los mensajes ni los nombres", purgeRun.output.slice(-300));

console.log("Sin grupo de soporte configurado");
const noSupport = await startApi({ TELEGRAM_SUPPORT_CHAT_ID: "" });
try {
  const sayThere = (chat: number, text: string) =>
    webhook({ message: { message_id: messageSeq++, chat: { id: chat, type: "private" }, from: { id: chat, first_name: "Ricardo" }, text } }, SECRET, noSupport.base);
  calls = await newCalls(() => sayThere(ricardoChat2, "Hola, ¿me ayudan?"));
  ok(
    textOf(lastTo(calls, ricardoChat2)) === "El soporte por Telegram todavía no está disponible. Escríbenos desde el panel de Agenda360." &&
      calls.filter((call) => call.method === "copyMessage").length === 0,
    "un profesional conectado que escribe: le dice que el soporte no está disponible (y no se reenvía a ningún lado)",
    calls,
  );
  calls = await newCalls(() => sayThere(ricardoChat2, "/soporte"));
  ok(textOf(lastTo(calls, ricardoChat2)).startsWith("El soporte por Telegram todavía no está disponible"), "/soporte, igual", calls);
  calls = await newCalls(() => sayThere(ricardoChat2, "/hoy"));
  ok(textOf(lastTo(calls, ricardoChat2)).startsWith("☀️"), "lo demás funciona igual", calls);
} finally {
  noSupport.stop();
}


/* ================================================================================================ */
console.log("Un chat: una agenda por negocio");
const sharedChat = newChat();
await linkChat(ricardo, RICARDO, sharedChat, { first_name: "Ricardo" });
await linkChat(jhordan, JHORDAN, sharedChat, { first_name: "Ricardo" }, otherBusiness);
ok(linkOf(RICARDO) === String(sharedChat) && linkOf(JHORDAN) === String(sharedChat), "un chat conectado en dos negocios queda en los dos (spec 062: lo activa en cada uno)");
calls = await newCalls(() => say(sharedChat, "/manana"));
const agendas = calls.filter((call) => SENDS.has(call.method) && isTo(sharedChat)(call)).map(textOf);
ok(
  agendas.length === 2 &&
    agendas.some((text) => text.includes(`· ${businessName}`) && text.includes("Zoila I.") && !text.includes("Yago")) &&
    agendas.some((text) => !text.includes(businessName) && text.includes("Yago A.") && !text.includes("Zoila")),
  "/manana le da las dos agendas, cada una con su negocio y sin mezclar",
  agendas,
);
await linkChat(ricardo, ANDRES, sharedChat, { first_name: "Ricardo" });
audit = auditOf("telegram.unlinked", RICARDO);
ok(
  linkOf(ANDRES) === String(sharedChat) &&
    linkOf(RICARDO) === "" &&
    linkOf(JHORDAN) === String(sharedChat) &&
    audit.at(-1)?.summary === `Se desconectaron los avisos por Telegram de la agenda de ${sql(`select display_name from professionals where id = '${RICARDO}'`)}: ese chat se conectó a la agenda de Dr. Andrés Vega`,
  "conectarlo a otra agenda del mismo negocio deja la anterior (y lo dice la actividad); la del otro negocio sigue",
  audit.at(-1),
);
r = await elena("POST", `${B}/appointments`, input({ professionalId: RICARDO }));
await sleep(1500);
ok(noticeRows(r.body.id).length === 0, "a ese chat ya no le llegan los avisos de la agenda anterior", noticeRows(r.body.id));
r = await elena("POST", `${B}/appointments`, input({ professionalId: ANDRES }));
sent = await notice(r.body.id, ANDRES, "new_appointment");
ok(sent.row?.status === "sent" && isTo(sharedChat)(sent.call!), "sí los de la nueva", sent.row);

ntfy.close();
done("de los avisos por Telegram");
