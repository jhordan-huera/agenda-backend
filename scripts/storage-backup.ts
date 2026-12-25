import { createHash } from "node:crypto";
import { mkdir, mkdtemp, readFile, writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import { join } from "node:path";
import pg from "pg";
import { databaseTls } from "../src/core/db/tls.ts";
import { decryptStorage, encryptStorage } from "./backup-crypto.ts";

interface Bucket {
  id: string;
  public: boolean;
  file_size_limit: string | null;
  allowed_mime_types: string[] | null;
}
interface Entry {
  bucket: string;
  name: string;
  size: number;
  mime: string;
  version: string;
}
interface Inventory { buckets: Bucket[]; entries: Entry[] }
const hash = (data: Buffer) => createHash("sha256").update(data).digest("hex");
const safeSegment = (s: string) => s && s !== "." && s !== ".." && !/[\\/\0]/.test(s);

function validate({ buckets, entries }: Inventory) {
  const ids = new Set(buckets.map(b => b.id));
  if (!buckets.length || ids.size !== buckets.length || buckets.some(b => !safeSegment(b.id))) throw Error("Buckets inválidos.");
  for (const e of entries) {
    if (!ids.has(e.bucket) || !e.name.split("/").every(safeSegment) || !Number.isSafeInteger(e.size) || e.size < 0) {
      throw Error("Inventario de Storage inválido.");
    }
  }
}

// Cabecera JSON de una línea seguida por los bytes originales, sin convertir binarios a texto.
export function packStorage(inventory: Inventory, files: Buffer[], passphrase: string) {
  validate(inventory);
  if (files.length !== inventory.entries.length) throw Error("Faltan archivos.");
  const entries = inventory.entries.map((e, i) => {
    if (files[i].length !== e.size) throw Error("Tamaño de objeto incorrecto.");
    return { ...e, sha256: hash(files[i]) };
  });
  const header = Buffer.from(JSON.stringify({ buckets: inventory.buckets, entries }) + "\n");
  return encryptStorage(Buffer.concat([header, ...files]), passphrase);
}

export function unpackStorage(file: Buffer, passphrase: string) {
  const data = decryptStorage(file, passphrase);
  const end = data.indexOf(10);
  if (end < 0) throw Error("Falta el inventario.");
  const inventory: Inventory & { entries: (Entry & { sha256: string })[] } = JSON.parse(data.subarray(0, end).toString());
  validate(inventory);
  let offset = end + 1;
  const files = inventory.entries.map((e: Entry & { sha256: string }) => {
    const bytes = data.subarray(offset, offset += e.size);
    if (bytes.length !== e.size || hash(bytes) !== e.sha256) throw Error("Archivo incompleto.");
    return bytes;
  });
  if (offset !== data.length) throw Error("Contenido inesperado.");
  return { inventory, files };
}

async function inventoryOf(url: string): Promise<Inventory> {
  const db = new pg.Client({ connectionString: url, ssl: databaseTls(url, true), connectionTimeoutMillis: 10000, query_timeout: 20000 });
  try {
    await db.connect();
    const buckets = (await db.query<Bucket>("select id, public, file_size_limit, allowed_mime_types from storage.buckets order by id")).rows;
    const entries = (await db.query<Entry>(`select bucket_id as bucket, name, (metadata->>'size')::int as size,
      metadata->>'mimetype' as mime, version from storage.objects order by bucket_id, name`)).rows;
    return { buckets, entries };
  } finally {
    await db.end();
  }
}

export async function backupStorage(databaseUrl: string, passphrase: string) {
  const base = process.env.SUPABASE_URL?.trim().replace(/\/+$/, "");
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY?.trim();
  if (!base || !key || !/^https:\/\/[a-z0-9]+\.supabase\.co$/.test(base)) throw Error("Configuración de Storage incompleta.");
  const ref = new URL(base).hostname.split(".")[0];
  const db = new URL(databaseUrl);
  if (db.hostname !== `db.${ref}.supabase.co` && !(db.hostname.endsWith(".pooler.supabase.com") && db.username === `postgres.${ref}`)) {
    throw Error("La base y Storage deben pertenecer al mismo proyecto.");
  }
  const headers: Record<string, string> = { apikey: key };
  if (!key.startsWith("sb_")) headers.Authorization = "Bearer " + key;
  const inventory = await inventoryOf(databaseUrl);
  validate(inventory);
  const files: Buffer[] = [];
  const deadline = Date.now() + 8 * 60_000;
  async function download(e: Entry) {
    const path = [e.bucket, ...e.name.split("/")].map(encodeURIComponent).join("/");
    for (let attempt = 0; attempt < 3; attempt++) {
      if (Date.now() > deadline) break;
      try {
        const res = await fetch(`${base}/storage/v1/object/authenticated/${path}`, {
          headers, signal: AbortSignal.timeout(45_000), redirect: "error",
        });
        if (res.ok) {
          const bytes = Buffer.from(await res.arrayBuffer());
          if (bytes.length === e.size) return bytes;
        } else {
          await res.body?.cancel();
        }
      } catch { /* Reintentar sin imprimir rutas privadas. */ }
    }
    throw Error("No se pudo descargar un archivo completo.");
  }
  for (let i = 0; i < inventory.entries.length; i += 4) {
    files.push(...await Promise.all(inventory.entries.slice(i, i + 4).map(download)));
  }
  if (JSON.stringify(inventory) !== JSON.stringify(await inventoryOf(databaseUrl))) throw Error("Storage cambió durante la copia.");
  const file = packStorage(inventory, files, passphrase);
  const check = unpackStorage(file, passphrase);
  if (check.files.length !== files.length || check.files.some((b, i) => !b.equals(files[i]))) throw Error("Copia incompleta.");
  return { file, count: files.length, buckets: inventory.buckets.length };
}

if (import.meta.main) {
  try {
    const passphrase = process.env.BACKUP_PASSPHRASE?.trim();
    const args = process.argv.slice(2);
    const extract = args[0] === "--extraer";
    if (extract) args.shift();
    if (!passphrase || !args.length) throw Error("Falta BACKUP_PASSPHRASE o el archivo.");
    const data = Buffer.concat(await Promise.all(args.map(name => readFile(name))));
    const { inventory, files } = unpackStorage(data, passphrase);
    console.log(`Storage verificado: ${inventory.buckets.length} buckets, ${files.length} archivos.`);
    if (extract) {
      const root = join(homedir(), "Agenda360-copias");
      await mkdir(root, { recursive: true, mode: 0o700 });
      const dir = await mkdtemp(join(root, "storage-"));
      await writeFile(join(dir, "inventario.json"), JSON.stringify(inventory, null, 2), { mode: 0o600, flag: "wx" });
      for (const [i, e] of inventory.entries.entries()) {
        const parts = e.name.split("/");
        const name = parts.pop()!;
        const folder = join(dir, e.bucket, ...parts);
        await mkdir(folder, { recursive: true, mode: 0o700 });
        await writeFile(join(folder, name), files[i], { mode: 0o600, flag: "wx" });
      }
      console.log(`Datos privados en ${dir}. Elimina esa carpeta al terminar.`);
    }
  } catch {
    console.error("No se pudo recuperar Storage. Revisa la clave, las partes en orden y el espacio disponible.");
    process.exitCode = 1;
  }
}
