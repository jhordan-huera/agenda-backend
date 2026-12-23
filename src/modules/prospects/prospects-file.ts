import { randomBytes } from "node:crypto";
import { z } from "zod";
import { logAudit } from "../../core/audit.ts";
import { authorizeSuperAdmin, parseInput, type RequestContext } from "../../core/context.ts";
import { pool } from "../../core/db/pool.ts";
import { prospectsStorage, PROSPECTS_MAX_BYTES, XLSX_TYPE, type FileStorage } from "../../core/file-storage.ts";
import { AppError } from "../../core/http/errors.ts";
import type { ProspectsFile, ProspectsSheet } from "../../shared/types/index.ts";
import { callSheet } from "./google-sheet.ts";
import { sheetConnection } from "./sheet-connection.ts";

/**
 * El archivo de los prospectos (spec 075). Cada guardado es un archivo nuevo, `excel/<fecha>-<azar>.xlsx`: el actual es el
 * último por nombre y los anteriores quedan por si hace falta volver. Así no hace falta la base de datos para saber cuál es.
 */

const FOLDER = "excel/";
/** Versiones que se conservan, con la actual. */
const KEEP_VERSIONS = 20;

const saveSchema = z.strictObject({
  /** La versión que se leyó; null si no había archivo. */
  base: z.string().max(100).nullable(),
  content: z.base64({ error: "El archivo no llegó bien. Inténtalo de nuevo." }).max(Math.ceil((PROSPECTS_MAX_BYTES * 4) / 3) + 4, "El Excel pesa más de 1 MB."),
});

const CONFLICT = "Hay cambios más nuevos en los prospectos. Se recargó la lista: vuelve a hacer el tuyo.";

function storage(): FileStorage {
  if (!prospectsStorage) throw new AppError("validation", "El almacenamiento de archivos no está configurado.");
  return prospectsStorage;
}

/** Las versiones, de la más vieja a la más nueva (el nombre empieza por la fecha). */
const versions = async (files: FileStorage) => (await files.list(FOLDER)).filter((name) => name.endsWith(".xlsx")).sort();

/** Un .xlsx de verdad: un zip con el libro adentro (los nombres van sin comprimir). */
const isWorkbook = (data: Buffer) => data.subarray(0, 4).equals(Buffer.from("PK\x03\x04", "latin1")) && data.includes("xl/workbook.xml");

/** La hoja de Google si está conectada (spec 076); si no, el Excel actual, o null si todavía no se subió ninguno. */
export async function readProspects(ctx: RequestContext): Promise<ProspectsSheet | ProspectsFile | null> {
  authorizeSuperAdmin(ctx);
  const connection = await sheetConnection();
  if (connection) return callSheet(connection, null);
  const files = storage();
  const version = (await versions(files)).at(-1);
  if (!version) return null;
  const data = await files.readHead(version, PROSPECTS_MAX_BYTES);
  if (!data) throw new AppError("conflict", CONFLICT);
  return { source: "excel", version, content: data.toString("base64") };
}

/** Guarda una versión nueva si nadie guardó otra después de `base`. En la actividad, sólo que se actualizó. */
export async function saveProspects(ctx: RequestContext, input: unknown): Promise<{ version: string }> {
  const actor = authorizeSuperAdmin(ctx);
  const { base, content } = parseInput(saveSchema, input);
  const data = Buffer.from(content, "base64");
  if (data.length > PROSPECTS_MAX_BYTES) throw new AppError("validation", "El Excel pesa más de 1 MB.");
  if (!isWorkbook(data)) throw new AppError("validation", "Ese archivo no es un Excel (.xlsx).");
  if (await sheetConnection()) throw new AppError("conflict", "Los prospectos están en la hoja de Google. Recarga la página.");
  const files = storage();
  const before = await versions(files);
  if ((before.at(-1) ?? null) !== base) throw new AppError("conflict", CONFLICT);
  const version = `${FOLDER}${new Date().toISOString().replace(/[:.]/g, "-")}-${randomBytes(4).toString("hex")}.xlsx`;
  await files.write(version, data, XLSX_TYPE);
  // Si otro guardó a la vez sobre la misma versión, se queda el primero.
  const after = await versions(files);
  const first = after.find((name) => base === null || name > base);
  if (first !== version) {
    await files.remove([version]);
    throw new AppError("conflict", CONFLICT);
  }
  await logAudit(pool, {
    businessId: null,
    actor,
    action: "platform.prospects_updated",
    entityType: "platform",
    entityId: null,
    summary: base === null ? "Subió el Excel de los prospectos" : "Actualizó los prospectos",
  });
  const old = after.slice(0, -KEEP_VERSIONS);
  if (old.length) await files.remove(old).catch(() => console.error("[prospectos] No se pudieron borrar las versiones viejas."));
  return { version };
}
