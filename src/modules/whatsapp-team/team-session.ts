import { createCipheriv, createDecipheriv, createHash, randomBytes } from "node:crypto";
import { gunzipSync, gzipSync } from "node:zlib";
import { one, pool, type Db } from "../../core/db/pool.ts";

/**
 * La sesión del chip en la base (spec 071, RF-001): comprimida y cifrada con AES-256-GCM con WHATSAPP_SESSION_KEY,
 * que sólo tiene el cron. Con una copia de la base no basta para usar el número. Y el cerrojo: una sola pasada usa la
 * sesión a la vez (una columna con su vencimiento; el pooler de Supabase no deja usar los bloqueos de sesión).
 *
 * Formato guardado: "v1." + base64url(IV de 12 bytes | etiqueta de 16 | gzip cifrado).
 */

const PREFIX = "v1.";
const IV_BYTES = 12;
const TAG_BYTES = 16;

const keyOf = (secret: string) => createHash("sha256").update(secret).digest();

export function sealSession(session: string, secret: string): string {
  const iv = randomBytes(IV_BYTES);
  const cipher = createCipheriv("aes-256-gcm", keyOf(secret), iv);
  const encrypted = Buffer.concat([cipher.update(gzipSync(session)), cipher.final()]);
  return PREFIX + Buffer.concat([iv, cipher.getAuthTag(), encrypted]).toString("base64url");
}

/** La sesión en claro; null si no se puede leer (otra clave o dañada): hay que volver a vincular. */
export function openSession(stored: string, secret: string): string | null {
  if (!stored.startsWith(PREFIX)) return null;
  try {
    const raw = Buffer.from(stored.slice(PREFIX.length), "base64url");
    const decipher = createDecipheriv("aes-256-gcm", keyOf(secret), raw.subarray(0, IV_BYTES));
    decipher.setAuthTag(raw.subarray(IV_BYTES, IV_BYTES + TAG_BYTES));
    return gunzipSync(Buffer.concat([decipher.update(raw.subarray(IV_BYTES + TAG_BYTES)), decipher.final()])).toString("utf8");
  } catch {
    return null;
  }
}

/** Lo que la pasada lee del chip. */
export type DeviceStatus = "unlinked" | "link_requested" | "pairing" | "linked" | "unlink_requested" | "logged_out";

export interface DeviceRow {
  status: DeviceStatus;
  phone: string;
  session: string | null;
  requestedBy: string | null;
  lastPassAt: string | null;
  lastError: string | null;
}

/**
 * Toma el cerrojo por `minutes` minutos: null si otra pasada lo tiene. Si una pasada muere sin soltarlo, vence solo.
 */
export async function takeLease(minutes: number): Promise<DeviceRow | null> {
  await ensureDevice(pool);
  return one<DeviceRow>(
    pool,
    `update whatsapp_device set lease_until = now() + make_interval(mins => $1)
      where id = 1 and (lease_until is null or lease_until < now())
      returning status, phone, session, requested_by as "requestedBy", last_pass_at as "lastPassAt",
                last_error as "lastError"`,
    [minutes],
  );
}

/** La fila del chip (la crea la migración 068; una base vaciada, como la de las pruebas, puede no tenerla). */
export async function ensureDevice(db: Db): Promise<void> {
  await db.query("insert into whatsapp_device (id) values (1) on conflict (id) do nothing");
}

export async function releaseLease(): Promise<void> {
  await pool.query("update whatsapp_device set lease_until = null where id = 1");
}

/** Cambia el chip (sólo las columnas dadas) y anota la hora del cambio. */
export async function updateDevice(changes: Record<string, unknown>): Promise<void> {
  const columns = Object.keys(changes);
  const sets = columns.map((column, index) => `${column} = $${index + 1}`);
  await pool.query(`update whatsapp_device set ${[...sets, "updated_at = now()"].join(", ")} where id = 1`, Object.values(changes));
}
