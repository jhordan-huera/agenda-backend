import { randomBytes } from "node:crypto";
import { z } from "zod";
import { authorizeSuperAdmin, parseInput, type RequestContext } from "../../core/context.ts";
import { one, pool } from "../../core/db/pool.ts";
import { AppError } from "../../core/http/errors.ts";
import { openSecret, sealSecret } from "../../core/secret-box.ts";
import type { ProspectOp, ProspectsSheet } from "../../shared/types/index.ts";
import { googleScript } from "./google-script.ts";
import { callSheet, scriptUrl } from "./google-sheet.ts";
import { prospectOptions } from "./options.ts";

/**
 * La conexión con la hoja de Google (spec 076): entregar el código con su clave, conectar, cambiar y desconectar. En la base,
 * sólo la clave y el enlace, cifrados; los contactos pasan por aquí sin guardarse ni salir en los registros.
 */

const line = (max: number) => z.string().trim().max(max);
const day = z.iso.date();
const valuesSchema = z.strictObject({
  name: line(200).min(1, "Falta el nombre del negocio."),
  zone: line(300),
  phone: line(60),
  website: line(500),
  status: line(60),
  nextStep: line(300),
  nextDate: day.nullable(),
  notes: line(2_000),
});
/** Los nombres de pestaña que Google admite, y que no sean la del historial. */
const typeSchema = line(60)
  .min(1, "Falta la especialidad.")
  .refine((type) => !/[[\]*?:/\\]/.test(type), "La especialidad no puede llevar [ ] * ? : / \\")
  .refine((type) => type.toLowerCase() !== "historial", "«Historial» es la pestaña del historial: escribe otra especialidad.");
const opSchema: z.ZodType<ProspectOp> = z.discriminatedUnion("op", [
  z.strictObject({ op: z.literal("add"), type: typeSchema, values: valuesSchema }),
  z.strictObject({ op: z.literal("set"), type: line(100), name: line(200).min(1), values: valuesSchema.pick({ status: true, nextStep: true, nextDate: true, notes: true }).partial() }),
  z.strictObject({ op: z.literal("log"), date: day, name: line(200).min(1), what: line(60), detail: line(2_000) }),
]);
const opsSchema = z.array(opSchema).max(5_000, "Son demasiados cambios de una vez.");

/** La conexión en uso, o null. */
export async function sheetConnection(): Promise<{ url: string; key: string } | null> {
  const row = await one<{ url: string; key: string }>(pool, "select url, key from prospects_sheet where key is not null");
  return row ? { url: openSecret(row.url), key: openSecret(row.key) } : null;
}

const statusList = async () => (await prospectOptions()).statuses.map(({ name, color }): [string, string | null] => [name, color]);

const NOT_CONNECTED = "Los prospectos ya no están conectados a una hoja de Google. Recarga la página.";
async function connected(): Promise<{ url: string; key: string }> {
  const connection = await sheetConnection();
  if (!connection) throw new AppError("conflict", NOT_CONNECTED);
  return connection;
}

/**
 * El código para pegar. Mientras no se conecte es siempre el mismo: se puede cerrar la ventana a mitad de los pasos y volver. La
 * conexión que hubiera sigue hasta que se conecte la nueva. Con `update`, el de la conexión de ahora: se pega encima del
 * anterior y el enlace no cambia (spec 078).
 */
export async function sheetCode(ctx: RequestContext, input: unknown): Promise<{ code: string }> {
  authorizeSuperAdmin(ctx);
  const { update } = parseInput(z.strictObject({ update: z.boolean().optional() }), input ?? {});
  if (update) return { code: googleScript((await connected()).key) };
  const row = await one<{ key: string }>(
    pool,
    `insert into prospects_sheet (id, pending_key) values (true, $1)
     on conflict (id) do update set pending_key = coalesce(prospects_sheet.pending_key, excluded.pending_key), updated_at = now()
     returning pending_key as key`,
    [sealSecret(randomBytes(32).toString("base64url"))],
  );
  return { code: googleScript(openSecret(row!.key)) };
}

/** Conecta la hoja y le suma lo que se tenía (`ops`): la hoja se salta los negocios que ya están. */
export async function connectSheet(ctx: RequestContext, input: unknown): Promise<ProspectsSheet> {
  authorizeSuperAdmin(ctx);
  const { url: raw, ops } = parseInput(z.strictObject({ url: z.string().max(500), ops: opsSchema }), input);
  const url = scriptUrl(raw);
  if (!url) throw new AppError("validation", "Ese no es el enlace de la aplicación web: empieza con https://script.google.com/macros/s/ y termina en /exec.");
  const row = await one<{ key: string | null }>(pool, "select pending_key as key from prospects_sheet");
  if (!row?.key) throw new AppError("conflict", "Primero copia el código y pégalo en la hoja.");
  const connection = { url, key: openSecret(row.key) };
  let sheet = await callSheet(connection, { accion: "leer" });
  const estados = await statusList();
  // Las pestañas que ya tenía toman los estados de ahora; las que se abran abajo nacen con ellos.
  if (sheet.tabs.length && !sheet.outdated) sheet = await callSheet(connection, { accion: "estados", estados });
  // El historial, sólo si la hoja no traía: al volver a conectar la misma no se repite.
  const missing = sheet.history.length ? ops.filter((op) => op.op !== "log") : ops;
  if (missing.length) sheet = await callSheet(connection, { accion: "cambiar", cambios: missing, estados });
  await pool.query("update prospects_sheet set key = pending_key, pending_key = null, url = $1, connected_at = now(), updated_at = now()", [sealSecret(url)]);
  return sheet;
}

/** Los cambios del panel en la hoja; devuelve cómo quedó. */
export async function changeSheet(ctx: RequestContext, input: unknown): Promise<ProspectsSheet> {
  authorizeSuperAdmin(ctx);
  const { ops } = parseInput(z.strictObject({ ops: opsSchema.min(1) }), input);
  return callSheet(await connected(), { accion: "cambiar", cambios: ops, estados: await statusList() });
}

/** Pone en la hoja la lista de estados de ahora, con sus colores (spec 078). Con el código anterior dice que falta pegar el nuevo. */
export async function updateSheetStatuses(ctx: RequestContext): Promise<ProspectsSheet> {
  authorizeSuperAdmin(ctx);
  return callSheet(await connected(), { accion: "estados", estados: await statusList() });
}

/** Olvida la clave y el enlace. La hoja queda como está, en la cuenta del dueño. */
export async function disconnectSheet(ctx: RequestContext): Promise<void> {
  authorizeSuperAdmin(ctx);
  await pool.query("delete from prospects_sheet where key is not null");
}
