// El Excel de los prospectos (spec 075): sólo el super admin, cada guardado es una versión, no se pisa un cambio más nuevo,
// se quedan las 20 últimas y ni la base ni la actividad llevan sus datos. Los archivos son de mentira: la API no los lee.
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { agent, checks, count, login, sql } from "./helpers/harness.ts";
import type { AdminAuditLog, ProspectsFile } from "../src/shared/types/index.ts";

const { ok, done } = checks();
let ipSeq = 0;
const nextIp = () => `198.51.100.${(ipSeq++ % 250) + 1}`;
const admin = await login("admin@demo.com", { ip: nextIp() });
const ricardo = await login("ricardo@demo.com", { ip: nextIp() });
const PATH = "/admin/prospects";
const SECRET = "Consultorio Ejemplo Secreto";
const workbook = (text: string) => Buffer.concat([Buffer.from("PK\x03\x04", "latin1"), Buffer.from(`xl/workbook.xml ${text}`)]).toString("base64");
const read = async () => (await admin("GET", PATH)).body as ProspectsFile | null;
const save = (base: string | null, content: string) => admin("PUT", PATH, { base, content });
const folder = join(process.env.LOCAL_STORAGE_DIR!, "prospectos", "excel");
const audits = () => count("select count(*) from audit_logs where action = 'platform.prospects_updated'");

console.log("Quién entra");
ok((await ricardo("GET", PATH)).status === 403 && (await ricardo("PUT", PATH, { base: null, content: workbook("x") })).status === 403, "el propietario no (403)");
ok((await agent({ ip: nextIp() })("GET", PATH)).status === 401, "sin sesión, 401");

console.log("Guardar y leer");
let r = await admin("GET", PATH);
ok(r.status === 200 && r.body === null, "sin archivo: null", r.body);
r = await save(null, workbook(SECRET));
const first = r.body.version as string;
ok(r.status === 200 && /^excel\/2\d{3}-\d\d-\d\dT.*\.xlsx$/.test(first), "se sube el primero", r.body);
let file = await read();
ok(file?.version === first && Buffer.from(file.content, "base64").toString().includes(SECRET), "y se lee igual");
r = await save(first, workbook("dos"));
const second = r.body.version as string;
ok(r.status === 200 && second > first && (await read())?.version === second, "cada guardado es una versión nueva");
ok(readFileSync(join(folder, first.slice("excel/".length))).includes(SECRET), "y la anterior se conserva");

console.log("Sin pisar cambios más nuevos");
r = await save(first, workbook("viejo"));
ok(r.status === 409 && /más nuevos/.test(r.body.error.message), "sobre una versión vieja: 409", r.body);
ok((await save(null, workbook("otro primero"))).status === 409, "ni como si no hubiera archivo");
ok((await read())?.version === second, "y queda el que estaba");
const both = await Promise.all([save(second, workbook("a la vez 1")), save(second, workbook("a la vez 2"))]);
file = await read();
const winners = both.filter((reply) => reply.status === 200);
ok(winners.length >= 1 && winners.some((reply) => reply.body.version === file?.version), "dos a la vez: el actual es uno de los que se confirmaron", both.map((reply) => reply.status));

console.log("Lo que no es un Excel");
const base = file!.version;
ok((await save(base, Buffer.from("hola").toString("base64"))).status === 400, "un texto: 400");
ok((await save(base, Buffer.from("PK\x03\x04 otro zip", "latin1").toString("base64"))).status === 400, "un zip que no es un libro: 400");
ok((await save(base, "no es base64 ***")).status === 400, "algo que no es base64: 400");
r = await save(base, workbook("x".repeat(1024 * 1024)));
ok(r.status === 400 && /1 MB/.test(r.body.error.message), "más de 1 MB: 400", r.body);
ok((await admin("PUT", PATH, { base, content: workbook("y"), extra: 1 })).status === 400, "un campo de más: 400");
ok((await read())?.version === base, "nada de eso cambia el archivo");

console.log("Las versiones y la actividad");
let current = base;
for (let i = 0; i < 22; i++) current = (await save(current, workbook(`vuelta ${i}`))).body.version;
const kept = readdirSync(folder);
ok(kept.length === 20 && kept.includes(current.slice("excel/".length)), "quedan las 20 últimas, con la actual", kept.length);
ok(audits() >= 24, "cada guardado va a la actividad", audits());
ok(count(`select count(*) from audit_logs where action = 'platform.prospects_updated' and (summary not in ('Subió el Excel de los prospectos', 'Actualizó los prospectos') or changes is not null)`) === 0, "sin nombres ni detalles");
ok(
  sql("select string_agg(table_name || '.' || column_name, ' ' order by ordinal_position) from information_schema.columns where table_name like '%prospect%'") ===
    "prospects_sheet.id prospects_sheet.pending_key prospects_sheet.key prospects_sheet.url prospects_sheet.connected_at prospects_sheet.updated_at",
  "y en la base sólo cabe la conexión con Google (spec 076), nada de los contactos",
);

console.log("En Actividad, sólo en su pestaña");
const actionsOf = async (query: string) => ((await admin("GET", `/admin/audit-logs?limit=1000${query}`)).body.entries as AdminAuditLog[]).map((entry) => entry.action);
const isProspects = (action: string) => action.startsWith("platform.prospects_");
const own = await actionsOf("&scope=prospects");
ok(own.length === audits() && own.every(isProspects), "«Prospectos» trae todos los suyos y nada más", own.length);
for (const scope of ["&scope=admin", "&scope=all", "&scope=security", ""]) {
  ok(!(await actionsOf(scope)).some(isProspects), `no salen con «${scope || "sin alcance"}»`);
}
ok((await admin("GET", "/admin/audit-logs?scope=otra")).status === 400, "un alcance que no existe: 400");
ok((await ricardo("GET", "/admin/audit-logs?scope=prospects")).status === 403, "y el propietario no los ve (403)");
const adminId = sql("select id from users where email = 'admin@demo.com'");
r = await admin("GET", `/admin/users/${adminId}`);
ok(r.status === 200 && !JSON.stringify(r.body).includes("platform.prospects_"), "ni llenan la ficha de la cuenta", r.status);

done("del Excel de los prospectos");
