// Lo que el dueño configura de los prospectos (spec 078): los valores con los que nace, quién entra, qué no se deja guardar, y que
// los estados llegan a la hoja de Google (con el código nuevo y con el anterior). Datos inventados.
import { isDeepStrictEqual } from "node:util";
import { agent, checks, count, login, sql, startApi } from "./helpers/harness.ts";
import { FakeBook, fakeGoogle, ownRule, SCRIPT_PATH } from "./helpers/fake-google-sheet.ts";
import type { ProspectOp, ProspectOptions, ProspectsSheet } from "../src/shared/types/index.ts";

const { ok, done } = checks();
const google = await fakeGoogle();
const api = await startApi({ GOOGLE_SCRIPT_TEST_URL: google.origin });
const admin = await login("admin@demo.com", { base: api.base, ip: "198.51.100.17" });
const ricardo = await login("ricardo@demo.com", { base: api.base, ip: "198.51.100.18" });
const P = "/admin/prospects";
const O = `${P}/options`;
const url = google.origin + SCRIPT_PATH;
const read = async () => (await admin("GET", O)).body as ProspectOptions;
const add = (type: string, name: string): ProspectOp => ({
  op: "add",
  type,
  values: { name, zone: "Quito", phone: "099 000 0001", website: "", status: "Por contactar", nextStep: "", nextDate: null, notes: "" },
});

console.log("Con qué nace y quién entra");
const born = await read();
ok(
  born.statuses.map((status) => status.name).join() === "Por contactar,Contactado,No respondió,Respondió,Interesado,Cliente,No le interesa",
  "los estados de siempre y «No respondió»",
  born.statuses,
);
ok(born.statuses[2].followUp?.days === 7 && born.noteKinds.some((kind) => kind.name === "No respondió" && kind.status === "No respondió"), "con su próximo paso y su anotación");
ok(born.priorities.join() === "Alta,Media,Baja" && born.messages.length === 6 && born.messages.at(-1)?.words.length === 0, "las prioridades y los mensajes");
ok(born.statuses[1].followUpMessages?.length === 3 && born.statuses[2].followUpMessages?.length === 1, "seguimientos para retomar y para cerrar");
ok(born.statuses.filter((status) => status.closed).every((status) => !status.followUpMessages?.length), "sin seguimientos al cerrar");
const legacy = { ...born, statuses: born.statuses.map(({ followUpMessages, ...status }) => status) };
ok((await admin("PUT", O, legacy)).status === 409 && isDeepStrictEqual(await read(), born), "una pestaña anterior no borra los seguimientos");
const custom = structuredClone(born);
custom.statuses[1].followUpMessages = ["Hola, {nombre}. Soy {remitente}. ¿Tiene un minuto?"];
ok((await admin("PUT", O, custom)).status === 200 && isDeepStrictEqual(await read(), custom), "personalizar el seguimiento conserva la presentación");
let r = await admin("PUT", O, born);
ok(r.status === 200 && isDeepStrictEqual(r.body, born) && isDeepStrictEqual(await read(), born), "lo que trae la migración se puede guardar tal cual", r.body);
ok((await ricardo("GET", O)).status === 403 && (await ricardo("PUT", O, born)).status === 403 && (await ricardo("POST", `${P}/sheet/statuses`)).status === 403, "el propietario no (403)");
ok((await agent({ base: api.base, ip: "198.51.100.19" })("GET", O)).status === 401, "sin sesión, 401");

console.log("Lo que no se guarda");
const first = born.statuses[0];
const bad: [string, Partial<ProspectOptions>, RegExp][] = [
  ["un estado repetido, aunque cambien las tildes", { statuses: [...born.statuses, { ...first, name: "RESPONDIO" }] }, /dos veces/],
  ["un estado con coma", { statuses: [...born.statuses, { ...first, name: "Uno, dos" }] }, /comas/],
  ["un estado sin nombre", { statuses: [...born.statuses, { ...first, name: "  " }] }, /Falta el nombre/],
  ["un color que no lo es", { statuses: [{ ...first, color: "rojo" }, ...born.statuses.slice(1)] }, /color/],
  ["un estado que cierra y tiene próximo paso", { statuses: [...born.statuses, { ...first, name: "Cerrado", closed: true, followUp: { step: "x", days: 1 } }] }, /cierra/],
  ["días negativos", { statuses: [...born.statuses, { ...first, name: "Otro", followUp: { step: "x", days: -1 } }] }, /desde 0/],
  ["entrar con un estado que no existe", { initialStatus: "Otro" }, /negocio nuevo/],
  ["entrar con uno que cierra", { initialStatus: "Cliente" }, /negocio nuevo/],
  ["escribirle y pasar a uno que no existe", { wrote: { name: "Le escribí", status: "Otro" } }, /al escribirle/],
  ["una anotación que pasa a uno que no existe", { noteKinds: [{ name: "Visita", status: "Otro" }] }, /«Visita»/],
  ["una anotación que se llama como la de escribirle", { noteKinds: [{ name: "Le escribí", status: null }] }, /dos veces/],
  ["ninguna prioridad", { priorities: [] }, /al menos una prioridad/],
  ["una prioridad con dos puntos", { priorities: ["Alta: ya"] }, /letras y números/],
  ["ningún mensaje para las demás", { messages: born.messages.slice(0, 2) }, /sin palabras/],
  ["dos mensajes para las demás", { messages: [...born.messages, { name: "Otro", words: [], text: "Hola" }] }, /sin palabras/],
  ["un dato que no existe en el mensaje", { messages: [{ name: "Las demás", words: [], text: "Hola, {apellido}" }] }, /\{apellido\}/],
  ["seguimientos repetidos", { statuses: [{ ...first, followUpMessages: ["Hola", " HOLA "] }, ...born.statuses.slice(1)] }, /repetidos/],
  ["seguimiento vacío", { statuses: [{ ...first, followUpMessages: ["  "] }, ...born.statuses.slice(1)] }, /Escribe el mensaje/],
  ["marcador desconocido en el seguimiento", { statuses: [{ ...first, followUpMessages: ["Hola, {apellido}"] }, ...born.statuses.slice(1)] }, /apellido/],
  ["un campo de más", { extra: 1 } as Partial<ProspectOptions>, /./],
];
for (const [what, change, text] of bad) {
  r = await admin("PUT", O, { ...born, ...change });
  ok(r.status === 400 && text.test(r.body.error.message), what, r.body);
}
ok(isDeepStrictEqual(await read(), born), "nada de eso cambió lo guardado");

console.log("En la hoja de Google");
ok((await admin("POST", `${P}/sheet/statuses`)).status === 409 && (await admin("POST", `${P}/sheet/code`, { update: true })).status === 409, "sin una hoja conectada: 409");
const code = (await admin("POST", `${P}/sheet/code`)).body.code as string;
ok(!/Por contactar|Interesado|No le interesa/.test(code), "el código que se pega no trae ningún estado escrito");
const live = new FakeBook();
google.publish(code, live);
r = await admin("POST", `${P}/sheet`, { url, ops: [add("Odontología", "Consultorio Demo")] });
const dental = live.getSheetByName("Odontología")!;
ok(r.status === 200 && (r.body as ProspectsSheet).outdated === false, "se conecta, con el código al día", r.body);
ok(dental.lists.get(5)?.join() === born.statuses.map((status) => status.name).join() && dental.rules.length === 6, "la pestaña nace con la lista de estados y un color por cada uno que tiene", [dental.lists.get(5), dental.rules.length]);
dental.rules.unshift(ownRule(1), ownRule(5, 3));
const renamed = { ...born, statuses: born.statuses.map((status) => (status.name === "No respondió" ? { ...status, name: "Sin respuesta", color: null } : status)), noteKinds: born.noteKinds.filter((kind) => kind.name !== "No respondió") };
r = await admin("PUT", O, renamed);
ok(r.status === 200 && dental.lists.get(5)?.includes("No respondió"), "guardar no espera a Google: la hoja sigue igual", r.body);
r = await admin("POST", `${P}/sheet/statuses`);
ok(r.status === 200 && dental.lists.get(5)?.includes("Sin respuesta") && !dental.lists.get(5)?.includes("No respondió"), "al ponerlos, la lista de la celda cambia", dental.lists.get(5));
ok(dental.rules.length === 7 && dental.rules.filter((rule) => rule.own).length === 2, "los colores se ponen de nuevo, sin repetirse, y los que puso el dueño siguen", dental.rules.length);
r = await admin("POST", `${P}/changes`, { ops: [add("Nutrición", "Nutri Prueba")] });
ok(r.status === 200 && live.getSheetByName("Nutrición")!.lists.get(5)?.includes("Sin respuesta"), "una pestaña nueva nace con los de ahora");
ok(live.rows("Odontología")[0][4] === "Por contactar", "y los negocios no se tocan");

console.log("Con el código anterior pegado");
const update = (await admin("POST", `${P}/sheet/code`, { update: true })).body.code as string;
ok(update === code && sql("select pending_key is null from prospects_sheet") === "t", "el código para actualizar lleva la misma clave: el enlace sigue sirviendo");
const old = update.replace("const VERSION = 2;", "const VERSION = 1;").replace("pedido.accion === 'estados'", "false");
ok(old.includes("const VERSION = 1;") && !old.includes("'estados'"), "(el anterior, de mentira)");
google.publish(old, live);
r = await admin("GET", P);
ok(r.status === 200 && r.body.outdated === true && r.body.tabs.length === 2, "se sigue leyendo, y dice que falta actualizarlo", r.body.outdated);
r = await admin("POST", `${P}/changes`, { ops: [{ op: "set", type: "Odontología", name: "Consultorio Demo", values: { status: "Sin respuesta" } }] });
ok(r.status === 200 && live.rows("Odontología")[0][4] === "Sin respuesta", "un estado nuevo se guarda igual");
r = await admin("POST", `${P}/sheet/statuses`);
ok(r.status === 503 && /código anterior/.test(r.body.error.message), "la lista de la celda no: pide pegar el nuevo", r.body);
google.publish(update, live);
ok((await admin("POST", `${P}/sheet/statuses`)).body.outdated === false, "con el nuevo pegado encima, listo");

ok(count("select count(*) from audit_logs where action like 'platform.prospects%'") === 0, "configurar no deja nada en la actividad");
ok(!sql("select options::text from prospects_options").includes("Consultorio Demo"), "y en las opciones no hay contactos");
await admin("DELETE", `${P}/sheet`);
await admin("PUT", O, born);
api.stop();
await google.close();
done("de lo que se configura de los prospectos");
