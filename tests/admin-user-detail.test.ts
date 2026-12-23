// La ficha de cada cuenta en /admin → Usuarios (spec 072): sólo el super admin, sus negocios, cómo entra y sus 5
// acciones más recientes, sin los inicios de sesión ni la historia clínica. Verla no va a la actividad.
import { randomBytes } from "node:crypto";
import { checks, count, login, sql } from "./helpers/harness.ts";
import type { AdminUserDetail } from "../src/shared/types/index.ts";

const { ok, done } = checks();
let ipSeq = 0;
const nextIp = () => `198.51.100.${(ipSeq++ % 250) + 1}`;
const as = (email: string) => login(email, { ip: nextIp() });
const idOf = (email: string) => sql(`select id from users where email = '${email}'`);

const admin = await as("admin@demo.com");
const ricardo = await as("ricardo@demo.com");
const RICARDO = idOf("ricardo@demo.com");
const ADMIN = idOf("admin@demo.com");
const businessId: string = ricardo.session.businessId;
const fetchDetail = async (id: string) => {
  const r = await admin("GET", `/admin/users/${id}`);
  return { status: r.status, body: r.body as AdminUserDetail };
};

console.log("Quién la ve");
{
  const r = await ricardo("GET", `/admin/users/${RICARDO}`);
  ok(r.status === 403, "el propietario no puede ver fichas (403)", r.status);
  ok((await fetchDetail("00000000-0000-4000-8000-000000000000")).status === 404, "una cuenta que no existe: 404");
  ok((await fetchDetail("no-es-un-id")).status === 404, "un id que no es uuid: 404");
}

console.log("La ficha de un propietario");
{
  sql(`update users set phone = '0991234567' where id = '${RICARDO}'`);
  const { status, body } = await fetchDetail(RICARDO);
  ok(status === 200, "responde 200", status);
  ok(body.user.email === "ricardo@demo.com" && body.user.phone === "0991234567", "trae el email y el teléfono completos");
  ok(
    body.memberships.some((m) => m.businessId === businessId && m.role === "owner" && m.businessName),
    "trae su negocio con el rol de propietario",
    body.memberships,
  );
  ok(body.lastSignInAt !== null, "trae su último acceso (acaba de entrar)");
  ok(body.openSessions >= 1, "cuenta sus sesiones abiertas", body.openSessions);
  ok(body.twoFactorEnabled === false && body.passwordChangeRequired === false, "sin verificación en dos pasos ni temporal");
  ok(!("passwordHash" in body.user) && !JSON.stringify(body).includes("password_hash"), "no trae la contraseña");
}

console.log("La actividad reciente");
{
  // 8 acciones en el futuro para que sean las más recientes: 2 de ellas no se muestran (sesión e historia clínica).
  const kinds = ["appointment", "session", "client", "clinical_record", "service", "appointment", "client", "service"];
  kinds.forEach((kind, i) =>
    sql(
      `insert into audit_logs (business_id, actor_id, actor_name, action, entity_type, summary, created_at)
       values ('${businessId}', '${RICARDO}', 'Ricardo', '${kind}.updated', '${kind}', 'Acción ${i}',
               now() + interval '${i + 1} minutes')`,
    ),
  );
  const { body } = await fetchDetail(RICARDO);
  const summaries = body.recentActivity.map((entry) => entry.summary);
  ok(body.recentActivity.length === 5, "trae 5 acciones", summaries);
  ok(
    JSON.stringify(summaries) === JSON.stringify(["Acción 7", "Acción 6", "Acción 5", "Acción 4", "Acción 2"]),
    "las más recientes primero, sin los inicios de sesión ni la historia clínica",
    summaries,
  );
  ok(body.recentActivity.every((entry) => entry.businessName), "cada una con su negocio");
}

console.log("Una cuenta que nunca entró y con una contraseña temporal");
let NUEVA = "";
{
  const memberPassword = randomBytes(12).toString("base64url");
  const email = `nueva.${Date.now().toString(36)}@example.com`;
  const r = await admin("POST", `/admin/businesses/${businessId}/members`, {
    firstName: "Nueva",
    lastName: "Recepción",
    email,
    phone: "0990000000",
    role: "staff",
    password: memberPassword,
  });
  ok(r.status === 201 || r.status === 200, "el super admin crea una cuenta del equipo", r.body);
  NUEVA = idOf(email);
  sql(`update users set password_change_required = true where id = '${NUEVA}'`);
  const { body } = await fetchDetail(NUEVA);
  ok(body.lastSignInAt === null && body.openSessions === 0, "último acceso: nunca, sin sesiones abiertas", body);
  ok(body.passwordChangeRequired === true, "avisa la contraseña temporal pendiente");
  ok(body.recentActivity.length === 0, "sin actividad");
  ok(body.memberships.some((m) => m.role === "staff"), "trae su rol en el equipo");
}

console.log("La ficha de un super admin");
{
  const { body } = await fetchDetail(ADMIN);
  ok(body.user.platformRole === "super_admin" && body.memberships.length === 0, "es super admin y sin negocio");
  sql(`update users set two_factor_enabled_at = now() where id = '${RICARDO}'`);
  ok((await fetchDetail(RICARDO)).body.twoFactorEnabled === true, "dice si activó la verificación en dos pasos");
  sql(`update users set two_factor_enabled_at = null where id = '${RICARDO}'`);
}

console.log("Verla no va a la actividad");
{
  const before = count("select count(*) from audit_logs");
  await fetchDetail(RICARDO);
  await fetchDetail(NUEVA);
  ok(count("select count(*) from audit_logs") === before, "la actividad queda igual");
}

done("de la ficha de la cuenta");
