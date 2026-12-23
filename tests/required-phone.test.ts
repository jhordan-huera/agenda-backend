// El teléfono obligatorio (spec 073): la sesión dice qué teléfono falta, «Agrega tu teléfono» guarda sólo los que faltan
// (y los audita), y cada alta o edición de cuentas y negocios lo exige.
import { randomBytes } from "node:crypto";
import { agent, checks, count, login, sql } from "./helpers/harness.ts";
import { acceptSupportPassword, businessInput } from "./helpers/business.mjs";

const { ok, done } = checks();
let ipSeq = 0;
const nextIp = () => `198.51.100.${(ipSeq++ % 250) + 1}`;
const as = (email: string) => login(email, { ip: nextIp() });
const idOf = (email: string) => sql(`select id from users where email = '${email}'`);
const tag = Date.now().toString(36);

const admin = await as("admin@demo.com");
const ricardo = await as("ricardo@demo.com"); // propietario de la Clínica Dental
const elena = await as("elena@demo.com"); // recepción del mismo negocio
const businessId: string = ricardo.session.businessId;
const RICARDO = idOf("ricardo@demo.com");
const ELENA = idOf("elena@demo.com");
const ADMIN = idOf("admin@demo.com");
const businessPhone = () => sql(`select phone from businesses where id = '${businessId}'`);
const userPhone = (id: string) => sql(`select phone from users where id = '${id}'`);
const audits = (action: string, entityId: string) =>
  count(`select count(*) from audit_logs where action = '${action}' and entity_id = '${entityId}'`);

console.log("El propietario sin sus dos teléfonos");
{
  sql(`update users set phone = '' where id = '${RICARDO}'`);
  sql(`update businesses set phone = '' where id = '${businessId}'`);
  const session = (await ricardo("GET", "/auth/session")).body;
  ok(session.phoneRequired === true && session.businessPhoneRequired === true, "la sesión pide los dos", session);
  let r = await ricardo("PUT", "/auth/required-phones", {});
  ok(r.status === 400 && /obligatorio/.test(r.body.error.message), "sin nada: 400 «El teléfono es obligatorio»", r.body);
  r = await ricardo("PUT", "/auth/required-phones", { phone: "099 111 2233" });
  ok(r.status === 400, "sólo con el suyo: 400 (falta el del negocio)", r.status);
  ok(userPhone(RICARDO) === "", "y no guardó nada a medias");
  r = await ricardo("PUT", "/auth/required-phones", { phone: "abc", businessPhone: "02 234 5678" });
  ok(r.status === 400 && /válido/.test(r.body.error.message), "un teléfono no válido: 400", r.body);
  r = await ricardo("PUT", "/auth/required-phones", { phone: "099 111 2233", businessPhone: "02 234 5678" });
  ok(r.status === 200, "con los dos: 200", r.body);
  ok(r.body.phoneRequired === false && r.body.businessPhoneRequired === false, "devuelve la sesión sin las marcas");
  ok(userPhone(RICARDO) === "099 111 2233" && businessPhone() === "02 234 5678", "guardó los dos");
  ok(audits("user.phone_added", RICARDO) === 1, "«Agregó su teléfono» en la actividad");
  ok(
    count(`select count(*) from audit_logs where action = 'business.updated' and entity_id = '${businessId}'
             and summary = 'Agregó el teléfono del negocio' and business_id = '${businessId}'`) === 1,
    "«Agregó el teléfono del negocio» en la actividad del negocio",
  );
  r = await ricardo("PUT", "/auth/required-phones", { phone: "098 000 0000", businessPhone: "098 000 0000" });
  ok(r.status === 200 && userPhone(RICARDO) === "099 111 2233" && businessPhone() === "02 234 5678", "otra vez: no pisa nada");
  ok(audits("user.phone_added", RICARDO) === 1, "ni lo vuelve a auditar");
  const after = (await ricardo("GET", "/auth/session")).body;
  ok(after.phoneRequired === false && after.businessPhoneRequired === false, "la sesión siguiente ya no lo pide");
}

console.log("La recepción: sólo el suyo");
{
  sql(`update users set phone = '' where id = '${ELENA}'`);
  sql(`update businesses set phone = '' where id = '${businessId}'`);
  const session = (await elena("GET", "/auth/session")).body;
  ok(session.phoneRequired === true && session.businessPhoneRequired === false, "no le pide el del negocio", session);
  const r = await elena("PUT", "/auth/required-phones", { phone: "0997776655", businessPhone: "0997776655" });
  ok(r.status === 200 && userPhone(ELENA) === "0997776655", "guarda el suyo");
  ok(businessPhone() === "", "y no toca el del negocio");
  ok((await ricardo("GET", "/auth/session")).body.businessPhoneRequired === true, "al propietario sí se le pide");
  sql(`update businesses set phone = '02 234 5678' where id = '${businessId}'`);
}

console.log("El super admin");
{
  sql(`update users set phone = '' where id = '${ADMIN}'`);
  const session = (await admin("GET", "/auth/session")).body;
  ok(session.phoneRequired === true && session.businessPhoneRequired === false, "le pide sólo el suyo", session);
  const r = await admin("PUT", "/auth/required-phones", { phone: "+593 99 000 1111" });
  ok(r.status === 200 && userPhone(ADMIN) === "+593 99 000 1111", "lo guarda");
  ok(
    count(`select count(*) from audit_logs where action = 'user.phone_added' and entity_id = '${ADMIN}' and business_id is null`) === 1,
    "su actividad va sin negocio",
  );
}

console.log("Con una contraseña temporal, primero la contraseña");
{
  const memberPassword = randomBytes(12).toString("base64url");
  const email = `temporal.${tag}@example.com`;
  const created = await admin("POST", `/admin/businesses/${businessId}/members`, {
    firstName: "Temporal",
    lastName: "Prueba",
    email,
    phone: "0991239876",
    role: "staff",
    password: memberPassword,
  });
  ok(created.status === 200 || created.status === 201, "el super admin la crea con teléfono", created.body);
  ok(userPhone(idOf(email)) === "0991239876", "y queda guardado");
  sql(`update users set phone = '' where email = '${email}'`);
  const browser = agent({ ip: nextIp() });
  const r0 = await browser("POST", "/auth/login", { email, password: memberPassword, remember: false });
  ok(r0.status === 200 && r0.body.passwordChangeRequired && r0.body.phoneRequired, "entra con las dos marcas", r0.body);
  const r = await browser("PUT", "/auth/required-phones", { phone: "0991239876" });
  ok(r.status === 403 && r.body.error.code === "password_change_required", "el teléfono espera a la contraseña", r.body);
}

console.log("Las altas exigen el teléfono");
{
  const missing = (r: { status: number; body: any }) => r.status === 400 && r.body?.error?.message === "El teléfono es obligatorio";
  const base = { firstName: "Sin", lastName: "Teléfono", password: randomBytes(12).toString("base64url") };
  let r = await admin("POST", `/admin/businesses/${businessId}/members`, { ...base, email: `m.${tag}@example.com`, role: "staff" });
  ok(missing(r), "miembro del equipo sin teléfono: 400", r.body);
  r = await admin("POST", "/admin/platform-admins", { ...base, email: `sa.${tag}@example.com` });
  ok(missing(r), "super admin sin teléfono: 400", r.body);
  r = await admin("POST", "/admin/businesses", businessInput({ name: `Sin teléfono ${tag}`, slug: `sin-tel-${tag}`, phone: "" }));
  ok(missing(r), "negocio sin teléfono: 400", r.body);
  const visitor = agent({ ip: nextIp() });
  const registerPassword = randomBytes(12).toString("base64url");
  r = await visitor("POST", "/auth/register", {
    firstName: "Rita",
    lastName: "Registro",
    email: `rita.${tag}@example.com`,
    password: registerPassword,
    confirmPassword: registerPassword,
  });
  ok(missing(r), "registro sin teléfono: 400", r.body);
  r = await visitor("POST", "/auth/register", {
    firstName: "Rita",
    lastName: "Registro",
    email: `rita.${tag}@example.com`,
    phone: "0985554433",
    password: registerPassword,
    confirmPassword: registerPassword,
  });
  ok(r.status === 201 && r.body.phoneRequired === false, "registro con teléfono: entra sin la pantalla", r.body);
  ok(userPhone(idOf(`rita.${tag}@example.com`)) === "0985554433", "y lo guarda");
}

console.log("El propietario que se asigna");
{
  const make = async (suffix: string) => {
    const r = await admin("POST", "/admin/businesses", businessInput({ name: `Negocio ${suffix} ${tag}`, slug: `neg-${suffix}-${tag}` }));
    return r.body.business.id as string;
  };
  const register = async (email: string, phone: string) => {
    const registerPassword = randomBytes(12).toString("base64url");
    await agent({ ip: nextIp() })("POST", "/auth/register", {
      firstName: "Dueña",
      lastName: "Nueva",
      email,
      phone,
      password: registerPassword,
      confirmPassword: registerPassword,
    });
  };
  const ownerPassword = randomBytes(12).toString("base64url");
  const sinTel = `sintel.${tag}@example.com`;
  const conTel = `contel.${tag}@example.com`;
  await register(sinTel, "0981111111");
  await register(conTel, "0982222222");
  sql(`update users set phone = '' where email = '${sinTel}'`);
  let r = await admin("POST", `/admin/businesses/${await make("a")}/owner`, { firstName: "Dueña", lastName: "Nueva", email: sinTel, password: ownerPassword });
  ok(r.status === 400 && r.body.error.message === "El teléfono es obligatorio", "sin teléfono: 400", r.body);
  r = await admin("POST", `/admin/businesses/${await make("b")}/owner`, {
    firstName: "Dueña",
    lastName: "Nueva",
    email: sinTel,
    phone: "0993334444",
    password: ownerPassword,
  });
  ok(r.status === 200 && userPhone(idOf(sinTel)) === "0993334444", "a la cuenta sin teléfono se le pone el escrito", r.body);
  r = await admin("POST", `/admin/businesses/${await make("c")}/owner`, {
    firstName: "Dueña",
    lastName: "Nueva",
    email: conTel,
    phone: "0995556666",
    password: ownerPassword,
  });
  ok(r.status === 200 && userPhone(idOf(conTel)) === "0982222222", "a la que ya tenía, se le conserva el suyo", r.body);
  acceptSupportPassword(sinTel);
  acceptSupportPassword(conTel);
}

console.log("No se pueden borrar");
{
  let r = await ricardo("PUT", `/users/${RICARDO}`, {
    firstName: "Ricardo",
    lastName: "Paredes",
    email: "ricardo@demo.com",
    phone: "",
    avatarUrl: null,
  });
  ok(r.status === 400 && /obligatorio/.test(r.body.error.message), "el perfil sin teléfono: 400", r.body);
  r = await ricardo("PATCH", `/businesses/${businessId}`, { phone: "" });
  ok(r.status === 400 && /obligatorio/.test(r.body.error.message), "el negocio sin teléfono: 400", r.body);
  r = await ricardo("PATCH", `/businesses/${businessId}`, { description: "Sonrisas desde 2010" });
  ok(r.status === 200, "cambiar otro dato del negocio sin mandar el teléfono sigue igual", r.body);
}

done("del teléfono obligatorio");
