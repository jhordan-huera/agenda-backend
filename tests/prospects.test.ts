// El Excel de los prospectos (spec 075): sólo el super admin, cada guardado es una versión, no se pisa un cambio más nuevo,
// se quedan las 20 últimas y la base no lleva sus datos y la actividad no anota nada. Los archivos son de mentira: la API no los lee.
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
const audits = () => count("select count(*) from audit_logs where action like 'platform.prospects%'");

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
ok(winners.length <= 1 && file?.version === (winners[0]?.body.version ?? second), "dos a la vez: como mucho uno se confirma, y es el que queda", both.map((reply) => reply.status));
ok(both.every((reply) => reply.status === 200 || reply.status === 409), "al otro se le dice que hay cambios más nuevos", both.map((reply) => reply.status));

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
ok(audits() === 0, "guardar no deja nada en la actividad", audits());
ok(
  sql("select string_agg(table_name || '.' || column_name, ' ' order by ordinal_position) from information_schema.columns where table_name like '%prospect%' and table_name <> 'prospects_options'") ===
    "prospects_sheet.id prospects_sheet.pending_key prospects_sheet.key prospects_sheet.url prospects_sheet.connected_at prospects_sheet.updated_at",
  "y en la base sólo cabe la conexión con Google (spec 076) y lo configurado (spec 078), nada de los contactos",
);

console.log("Nada en Actividad, tampoco lo de antes");
sql("select purge_audit_logs()"); // la demo trae registros viejos: que no cuenten abajo
sql(
  `insert into audit_logs (actor_name, action, entity_type, summary, created_at) values
     ('Admin', 'platform.prospects_updated', 'platform', 'Actualizó los prospectos', now()),
     ('Admin', 'platform.prospects_sheet_connected', 'platform', 'Conectó los prospectos con una hoja de Google', now() - interval '1 day'),
     ('Admin', 'platform.settings_updated', 'platform', 'Otra acción de hoy', now()),
     ('Admin', 'platform.settings_updated', 'platform', 'Otra acción vieja', now() - interval '4 months')`,
);
const others = count("select count(*) from audit_logs where action not like 'platform.prospects%'");
sql("select purge_audit_logs()");
ok(audits() === 0, "la limpieza borra lo que se había anotado de los prospectos", audits());
ok(
  count("select count(*) from audit_logs where summary = 'Otra acción de hoy'") === 1 &&
    count("select count(*) from audit_logs where summary = 'Otra acción vieja'") === 0 &&
    count("select count(*) from audit_logs") === others - 1,
  "lo demás sigue igual: 3 meses",
);
ok((await admin("GET", "/admin/audit-logs?scope=prospects")).status === 400, "Actividad ya no tiene ese alcance: 400");
ok((await admin("GET", "/admin/audit-logs?scope=all")).status === 200 && (await admin("GET", "/admin/audit-logs?scope=otra")).status === 400, "los demás siguen");

done("del Excel de los prospectos");
