// Los prospectos en una hoja de Google (spec 076): el código que se pega en la hoja, ejecutado con una falsa (pestañas por
// especialidad, filas movidas, columnas en otro orden, fórmulas, cambios a mano), y la conexión de punta a punta: la clave,
// los errores de Google en palabras, la actividad sin nombres y la base sin contactos. Datos inventados.
import { checks, count, login, sql, startApi } from "./helpers/harness.ts";
import { FakeBook, fakeGoogle, installScript, SCRIPT_PATH } from "./helpers/fake-google-sheet.ts";
import { googleScript } from "../src/modules/prospects/google-script.ts";
import type { ProspectOp, ProspectsSheet, ProspectValues } from "../src/shared/types/index.ts";

const { ok, done } = checks();
const values = (name: string, over: Partial<ProspectValues> = {}): ProspectValues => ({
  name,
  zone: "Quito",
  phone: "099 000 0001",
  website: "https://ejemplo.com",
  status: "Por contactar",
  nextStep: "",
  nextDate: null,
  notes: "",
  ...over,
});
const add = (type: string, name: string, over: Partial<ProspectValues> = {}): ProspectOp => ({ op: "add", type, values: values(name, over) });

/* ------------------------------------------------------------------------------ El código de la hoja -- */
console.log("El código, en una hoja nueva");
const KEY = "clave-de-prueba";
const book = new FakeBook();
const script = installScript(googleScript(KEY), book);
const ask = (body: Record<string, unknown>) => JSON.parse(script.post(JSON.stringify({ clave: KEY, ...body })));
const change = (...cambios: ProspectOp[]) => ask({ accion: "cambiar", cambios });
ok(JSON.parse(script.post("no es json")).error === "pedido", "un pedido que no se entiende");
let r = JSON.parse(script.post(JSON.stringify({ clave: "otra", accion: "leer" })));
ok(r.error === "clave" && !("tabs" in r), "sin la clave no responde nada de la hoja", r);
ok(ask({ accion: "borrar" }).error === "pedido", "una acción que no existe");
r = ask({ accion: "leer" });
ok(r.ok && r.tabs.length === 0 && r.history.length === 0, "vacía al empezar", r);

r = change(add("Odontología", "Consultorio Demo", { nextDate: "2026-12-26" }), add("Psicología", "Centro Ejemplo"), add("Odontología", "Dental Muestra", { notes: "=1+1" }), {
  op: "log",
  date: "2026-12-23",
  name: "Consultorio Demo",
  what: "Le escribí",
  detail: "Hola",
});
ok(r.ok && book.sheets.map((sheet) => sheet.name).join() === "Odontología,Psicología,Historial", "una pestaña por especialidad y el historial; la «Hoja 1» vacía se quita", book.sheets.map((sheet) => sheet.name));
ok(r.tabs[0].type === "Odontología" && r.tabs[0].prospects.length === 2 && r.tabs[1].prospects[0].name === "Centro Ejemplo", "cada negocio en la suya", r.tabs);
ok(r.tabs[0].prospects[0].nextDate === "26/12/2026" && r.history[0].date === "23/12/2026", "las fechas son fechas y no cambian de día", r.history);
ok(r.tabs[0].prospects[1].notes === "=1+1", "un «=» es texto, no una fórmula", r.tabs[0].prospects[1]);
ok(r.tabs[0].prospects[0].phone === "099 000 0001" && book.getSheetByName("Odontología")!.formats.get(3) === "@", "el celular es texto: no pierde el 0");
r = change(add("Odontología", "CONSULTORIO  DEMO"), add("Fisioterapia", "consultorio demo"));
ok(r.ok && r.tabs.length === 2 && r.tabs[0].prospects.length === 2, "uno que ya está no se repite, en ninguna pestaña");

console.log("Varias personas en la hoja");
const dental = book.getSheetByName("Odontología")!;
dental.cells.splice(1, 0, []); // alguien insertó una fila arriba
[dental.cells[2], dental.cells[3]] = [dental.cells[3], dental.cells[2]]; // y ordenó
dental.cells = dental.cells.map((row) => (row.length ? ["mío", ...row] : row)); // y agregó una columna adelante
r = change({ op: "set", type: "Odontología", name: "Consultorio Demo", values: { status: "Interesado", nextDate: null } });
let demo = r.tabs[0].prospects.find((prospect: ProspectValues) => prospect.name === "Consultorio Demo");
let other = r.tabs[0].prospects.find((prospect: ProspectValues) => prospect.name === "Dental Muestra");
ok(demo.status === "Interesado" && demo.nextDate === "" && other.status === "Por contactar", "con filas movidas y columnas de más, el cambio cae en el negocio correcto", r.tabs[0]);
ok(dental.cells[1].length === 0 && dental.cells[2][0] === "mío", "y lo que agregaron sigue ahí");
script.edit(dental, 3, 6, "Contactado");
r = ask({ accion: "leer" });
ok(r.history.length === 2 && r.history[1].name === "Dental Muestra" && r.history[1].detail === "Estado: Por contactar → Contactado (en la hoja)", "un estado cambiado a mano queda en el historial", r.history);
script.edit(dental, 3, 9, "una nota");
script.edit(book.getSheetByName("Historial")!, 2, 4, "corregido");
ok(ask({ accion: "leer" }).history.length === 2, "otra celda, no");
const before = JSON.stringify(book.rows("Odontología"));
r = change({ op: "set", type: "Odontología", name: "Consultorio Demo", values: { status: "Cliente" } }, { op: "set", type: "Odontología", name: "No Existe", values: { status: "Cliente" } });
ok(r.error === "negocio" && r.detalle.includes("No Existe") && JSON.stringify(book.rows("Odontología")) === before, "si uno ya no está, no cambia ninguno", r);
book.insertSheet("Cuentas").getRange(1, 1).setValue("Arriendo");
ok(ask({ accion: "leer" }).tabs.length === 2, "una pestaña del dueño con otra cosa se ignora");
book.getSheetByName("Psicología")!.getRange(1, 6).setValue("Pendiente");
r = ask({ accion: "leer" });
ok(r.error === "columnas" && r.detalle === "En la pestaña «Psicología» falta la columna «Próximo paso».", "si falta una columna, dice cuál y dónde", r);

/* --------------------------------------------------------------------------------------- La conexión -- */
console.log("Conectar desde el panel");
const google = await fakeGoogle();
const api = await startApi({ GOOGLE_SCRIPT_TEST_URL: google.origin });
const admin = await login("admin@demo.com", { base: api.base, ip: "198.51.100.7" });
const ricardo = await login("ricardo@demo.com", { base: api.base, ip: "198.51.100.8" });
const P = "/admin/prospects";
const url = google.origin + SCRIPT_PATH;
const SECRET = "Consultorio Ejemplo Secreto";
ok((await ricardo("POST", `${P}/sheet/code`)).status === 403 && (await ricardo("POST", `${P}/sheet`, { url, ops: [] })).status === 403 && (await ricardo("POST", `${P}/changes`, { ops: [] })).status === 403 && (await ricardo("DELETE", `${P}/sheet`)).status === 403, "sólo el super admin (403)");
let reply = await admin("POST", `${P}/sheet`, { url, ops: [] });
ok(reply.status === 409 && /copia el código/.test(reply.body.error.message), "sin haber copiado el código: 409", reply.body);
const code = (await admin("POST", `${P}/sheet/code`)).body.code as string;
const key = /const CLAVE = '([\w-]{43})';/.exec(code)?.[1] ?? "";
ok(key !== "" && sql("select pending_key like 'v1.%' and key is null from prospects_sheet") === "t" && !sql("select pending_key from prospects_sheet").includes(key), "el código trae su clave, y en la base va cifrada");
ok((await admin("POST", `${P}/sheet/code`)).body.code === code, "pedirlo otra vez antes de conectar da el mismo: se puede volver a mitad de los pasos");
for (const bad of ["https://ejemplo.com/macros/s/" + "A".repeat(40) + "/exec", google.origin + "/otra/cosa", google.origin + SCRIPT_PATH.replace("/exec", "/dev"), "http://169.254.169.254/", "hola"]) {
  if ((await admin("POST", `${P}/sheet`, { url: bad, ops: [] })).status !== 400) ok(false, `no acepta ${bad}`);
}
ok(google.state.posts === 0, "un enlace que no es de Google Apps Script no se llama (5 casos)");
const live = new FakeBook();
google.publish(code, live);
for (const [mode, text] of [["entrar", /Cualquier persona/], ["html", /no respondió como se esperaba/], ["404", /no encuentra ese enlace/]] as const) {
  google.state.mode = mode;
  reply = await admin("POST", `${P}/sheet`, { url, ops: [] });
  ok(reply.status === 503 && text.test(reply.body.error.message), `Google responde «${mode}»: dice qué revisar`, reply.body);
}
google.state.mode = "bien";
google.publish(googleScript("clave-vieja"), live);
reply = await admin("POST", `${P}/sheet`, { url, ops: [] });
ok(reply.status === 503 && /otra conexión/.test(reply.body.error.message), "con el código de otra conexión", reply.body);
ok(sql("select key is null from prospects_sheet") === "t", "nada de eso la deja conectada");
google.publish(code, live);
const start: ProspectOp[] = [add("Odontología", SECRET), add("Psicología", "Centro Ejemplo"), { op: "log", date: "2026-12-22", name: SECRET, what: "Le escribí", detail: "Hola" }];
reply = await admin("POST", `${P}/sheet`, { url: `  ${url}?x=1 `, ops: start });
let sheet = reply.body as ProspectsSheet;
ok(reply.status === 200 && sheet.source === "sheet" && sheet.tabs.length === 2 && sheet.history.length === 1 && sheet.url.startsWith("https://docs.google.com/"), "se conecta y pasa los negocios y el historial", reply.body);
ok(!sql("select url || key from prospects_sheet").includes("macros") && sql("select pending_key is null and connected_at is not null from prospects_sheet") === "t", "el enlace también va cifrado");

console.log("Trabajar con la hoja conectada");
live.getSheetByName("Odontología")!.getRange(2, 5).setValue("Respondió");
sheet = (await admin("GET", P)).body;
ok(sheet.source === "sheet" && sheet.tabs[0].prospects[0].status === "Respondió", "lo que cambian en la hoja se ve en el panel");
reply = await admin("POST", `${P}/changes`, { ops: [{ op: "set", type: "Odontología", name: SECRET, values: { status: "Cliente" } }, add("Nutrición", "Nutri Prueba")] });
ok(reply.status === 200 && live.rows("Odontología")[0][4] === "Cliente" && live.getSheetByName("Nutrición") !== null, "lo que cambia el panel va a la hoja, y una especialidad nueva abre su pestaña", reply.body);
reply = await admin("POST", `${P}/changes`, { ops: [{ op: "set", type: "Odontología", name: "Ya No Está", values: { status: "Cliente" } }] });
ok(reply.status === 409 && /ya no está en la hoja/.test(reply.body.error.message), "uno que quitaron de la hoja: 409", reply.body);
for (const ops of [[], [{ op: "borrar" }], [add("Historial", "x")], [add("a/b", "x")], [add("Odontología", " ")], [{ ...add("Odontología", "x"), extra: 1 }], [{ op: "log", date: "ayer", name: "x", what: "", detail: "" }]]) {
  if ((await admin("POST", `${P}/changes`, { ops })).status !== 400) ok(false, "un cambio mal armado", ops);
}
ok((await admin("PUT", P, { base: null, content: Buffer.from("PK\x03\x04xl/workbook.xml", "latin1").toString("base64") })).status === 409, "con la hoja conectada no se guarda un Excel aparte");
const again = (await admin("POST", `${P}/sheet/code`)).body.code as string;
ok((await admin("GET", P)).status === 200, "pedir otro código no corta la conexión de ahora");
google.publish(again, live);
reply = await admin("POST", `${P}/sheet`, { url, ops: start });
ok(reply.status === 200 && (reply.body as ProspectsSheet).history.length === 1 && live.rows("Odontología").length === 1, "volver a conectar la misma hoja no repite nada", reply.body);

console.log("La base, la actividad y desconectar");
const trace = sql("select coalesce(string_agg(summary || coalesce(changes::text, ''), ' '), '') from audit_logs where action like 'platform.prospects%'");
ok(!trace.includes("Ejemplo") && trace.includes("Conectó los prospectos con una hoja de Google"), "la actividad dice que se conectó, sin nombres", trace);
ok(count(`select count(*) from information_schema.columns where table_name = 'prospects_sheet'`) === 6 && !api.output().includes(SECRET) && !api.output().includes(key), "ni la base ni el registro llevan contactos ni la clave");
reply = await admin("DELETE", `${P}/sheet`);
ok(reply.status < 300 && sql("select count(*) from prospects_sheet") === "0" && live.rows("Odontología").length === 1, "desconectar olvida la clave y no toca la hoja", reply.status);
reply = await admin("GET", P);
ok(reply.status === 200 && (reply.body === null || reply.body.source === "excel"), "y vuelve el Excel del sistema", reply.body);
ok((await admin("POST", `${P}/changes`, { ops: [add("Odontología", "x")] })).status === 409, "un cambio después de desconectar: 409");

api.stop();
await google.close();
done("de los prospectos en una hoja de Google");
