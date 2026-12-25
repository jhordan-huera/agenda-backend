import { createHash, randomUUID } from "node:crypto";
import { mkdir, mkdtemp, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import pg from "pg";
import { databaseTls } from "../src/core/db/tls.ts";
import { decryptDelta, decryptStorage, encryptDelta, encryptStorage, isDelta } from "./backup-crypto.ts";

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
  etag?: string;
  updated?: string;
}
interface Inventory { buckets: Bucket[]; entries: Entry[] }
type SavedEntry = Entry & { sha256: string; source: string };
interface Snapshot { filename: string; fullDate: string; buckets: Bucket[]; entries: SavedEntry[] }
const identity = (e: Entry) => JSON.stringify([e.bucket, e.name]);
const archiveName = /^agenda360-\d{4}-\d{2}-\d{2}-(completa|incremental)-[0-9a-f]{12}\.storage\.gz\.enc$/;
const hash = (data: Buffer) => createHash("sha256").update(data).digest("hex");
const safeSegment = (s: string) => s && s !== "." && s !== ".." && !/[\\/\0]/.test(s);

function validate({ buckets, entries }: Inventory) {
  const ids = new Set(buckets.map(b => b.id));
  if (!buckets.length || ids.size !== buckets.length || buckets.some(b => !safeSegment(b.id))) throw Error("Buckets inválidos.");
  if (new Set(entries.map(identity)).size !== entries.length) throw Error("Objeto repetido.");
  for (const e of entries) {
    if (!ids.has(e.bucket) || !e.name.split("/").every(safeSegment) || !Number.isSafeInteger(e.size) || e.size < 0) {
      throw Error("Inventario de Storage inválido.");
    }
  }
}

// Cabecera JSON de una línea seguida por los bytes originales, sin convertir binarios a texto.
export function packStorage(inventory: Inventory, files: Buffer[], passphrase: string, snapshot?: Snapshot) {
  validate(inventory);
  if (files.length !== inventory.entries.length) throw Error("Faltan archivos.");
  const entries = inventory.entries.map((e, i) => {
    if (files[i].length !== e.size) throw Error("Tamaño de objeto incorrecto.");
    return { ...e, sha256: hash(files[i]) };
  });
  const header = Buffer.from(JSON.stringify({ buckets: inventory.buckets, entries, snapshot }) + "\n");
  const encrypt = snapshot?.filename.includes("-incremental-") ? encryptDelta : encryptStorage;
  return encrypt(Buffer.concat([header, ...files]), passphrase);
}

export function unpackStorage(file: Buffer, passphrase: string) {
  const data = isDelta(file) ? decryptDelta(file, passphrase) : decryptStorage(file, passphrase);
  const end = data.indexOf(10);
  if (end < 0) throw Error("Falta el inventario.");
  const inventory: { buckets: Bucket[]; entries: (Entry & { sha256: string })[]; snapshot?: Snapshot } = JSON.parse(data.subarray(0, end).toString());
  validate(inventory);
  let offset = end + 1;
  const files = inventory.entries.map((e: Entry & { sha256: string }) => {
    const bytes = data.subarray(offset, offset += e.size);
    if (bytes.length !== e.size || hash(bytes) !== e.sha256) throw Error("Archivo incompleto.");
    return bytes;
  });
  if (offset !== data.length) throw Error("Contenido inesperado.");
  if (isDelta(file) && !inventory.snapshot) throw Error("Falta la referencia de la copia.");
  return { inventory, files };
}

async function inventoryOf(url: string): Promise<Inventory> {
  const db = new pg.Client({ connectionString: url, ssl: databaseTls(url, true), connectionTimeoutMillis: 10000, query_timeout: 20000 });
  try {
    await db.connect();
    const buckets = (await db.query<Bucket>("select id, public, file_size_limit, allowed_mime_types from storage.buckets order by id")).rows;
    const entries = (await db.query<Entry>(`select bucket_id as bucket, name, (metadata->>'size')::int as size,
      metadata->>'mimetype' as mime, version, metadata->>'eTag' as etag,
      extract(epoch from updated_at)::text as updated from storage.objects order by bucket_id, name`)).rows;
    return { buckets, entries };
  } finally {
    await db.end();
  }
}

export async function backupStorage(databaseUrl: string, passphrase: string, options?: {
  date: string; recipient: string; force: boolean;
}) {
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
  const state = options ? await openState(databaseUrl, passphrase, ref, options.recipient) : undefined;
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
  const result = await createSnapshot(inventory, options?.force ? undefined : state?.previous,
    options?.date ?? new Date().toISOString().slice(0, 10), passphrase, download);
  if (JSON.stringify(inventory) !== JSON.stringify(await inventoryOf(databaseUrl))) throw Error("Storage cambió durante la copia.");
  return { ...result, commit: async () => { if (state) await state.save(result.snapshot); } };
}

function validateSnapshot(snapshot: Snapshot) {
  validate(snapshot);
  if (!archiveName.test(snapshot.filename) || !Number.isFinite(Date.parse(snapshot.fullDate)) ||
      snapshot.entries.some(e => !archiveName.test(e.source) || !/^[a-f0-9]{64}$/.test(e.sha256))) {
    throw Error("Inventario de recuperación inválido.");
  }
}

// Una sola fila cifrada, sin binarios de usuarios. No se incluye en el volcado del esquema public.
// Si cambia la clave, el proyecto o el destinatario, comienza otra serie con una completa.
export async function openState(url: string, passphrase: string, ref: string, recipient: string) {
  const scope = hash(Buffer.from(JSON.stringify([ref, recipient])));
  const connect = () => new pg.Client({
    connectionString: url, ssl: databaseTls(url, !["localhost", "127.0.0.1", "[::1]"].includes(new URL(url).hostname)),
    connectionTimeoutMillis: 10000, query_timeout: 20000,
  });
  const db = connect();
  let previous: Snapshot | undefined;
  try {
    await db.connect();
    await db.query("create schema if not exists agenda_backup_private");
    await db.query("create table if not exists agenda_backup_private.storage_state (singleton boolean primary key check (singleton), payload bytea not null)");
    const row = (await db.query("select payload from agenda_backup_private.storage_state where singleton")).rows[0];
    if (row) {
      try {
        const state = JSON.parse(decryptStorage(row.payload, passphrase).toString());
        validateSnapshot(state.snapshot);
        if (state.scope === scope) previous = state.snapshot;
      } catch {
        console.warn("No se pudo validar el inventario anterior. Se hará una copia completa.");
      }
    }
  } finally { await db.end(); }
  return {
    previous,
    async save(snapshot: Snapshot) {
      validateSnapshot(snapshot);
      const payload = encryptStorage(Buffer.from(JSON.stringify({ scope, snapshot })), passphrase);
      const writer = connect();
      try {
        await writer.connect();
        await writer.query(`insert into agenda_backup_private.storage_state (singleton, payload) values (true, $1)
          on conflict (singleton) do update set payload = excluded.payload`, [payload]);
      } finally { await writer.end(); }
    },
  };
}

export async function createSnapshot(inventory: Inventory, previous: Snapshot | undefined, date: string,
  passphrase: string, download: (e: Entry) => Promise<Buffer>) {
  validate(inventory);
  const age = previous ? Date.parse(date) - Date.parse(previous.fullDate) : Infinity;
  const full = !(age >= 0 && age < 30 * 86400000);
  const kind = full ? "completa" : "incremental";
  const filename = `agenda360-${date}-${kind}-${randomUUID().slice(-12)}.storage.gz.enc`;
  const prior = new Map((previous?.entries ?? []).map(e => [identity(e), e]));
  const reuse = new Map<string, SavedEntry>();
  const changed = inventory.entries.filter(e => {
    const old = prior.get(identity(e));
    if (!full && old && (e.version || e.etag) && e.version === old.version && e.etag === old.etag &&
        e.updated === old.updated && e.size === old.size && e.mime === old.mime) {
      reuse.set(identity(e), old);
      return false;
    }
    return true;
  });
  const files: Buffer[] = [];
  for (let i = 0; i < changed.length; i += 4) {
    files.push(...await Promise.all(changed.slice(i, i + 4).map(download)));
  }
  let index = 0;
  const entries = inventory.entries.map(e => reuse.get(identity(e)) ??
    { ...e, sha256: hash(files[index++]), source: filename });
  const snapshot = { filename, fullDate: full ? date : previous!.fullDate, buckets: inventory.buckets, entries };
  validateSnapshot(snapshot);
  const file = packStorage({ buckets: inventory.buckets, entries: changed }, files, passphrase, snapshot);
  const check = unpackStorage(file, passphrase);
  if (JSON.stringify(check.inventory.snapshot) !== JSON.stringify(snapshot) || check.files.length !== files.length ||
      check.files.some((b, i) => !b.equals(files[i]))) throw Error("Copia incompleta.");
  const sources = [...new Set([...reuse.values()].map(e => e.source))].sort();
  const removed = (previous?.entries.length ?? 0) - entries.filter(e => prior.has(identity(e))).length;
  return { file, snapshot, sources, kind, filename, removed, count: entries.length, changed: changed.length,
    downloaded: files.reduce((sum, b) => sum + b.length, 0), buckets: inventory.buckets.length };
}

async function readArchive(dir: string, name: string) {
  if (!archiveName.test(name)) throw Error("Nombre inválido.");
  try {
    return await readFile(join(dir, name));
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code !== "ENOENT") throw err;
  }
  const parts = (await readdir(dir)).filter(n => n.startsWith(name + ".part-")).sort();
  const pad = (n: number) => String(n).padStart(4, "0");
  if (!parts.length || parts.some((part, i) => part !== name + ".part-" + pad(i + 1) + "-de-" + pad(parts.length))) {
    throw Error("Falta un archivo o una parte de " + name);
  }
  return Buffer.concat(await Promise.all(parts.map(p => readFile(join(dir, p)))));
}

// Solo se reconstruyen los objetos del inventario elegido. Los eliminados nunca reaparecen.
// Cada referencia apunta al adjunto que contiene los bytes, sin depender de los días sin cambios.
export async function restoreSnapshot(data: Buffer, passphrase: string, load: (name: string) => Promise<Buffer>) {
  const current = unpackStorage(data, passphrase);
  const target = current.inventory.snapshot;
  if (!target) return current;
  validateSnapshot(target);
  const files: Buffer[] = new Array(target.entries.length);
  const needed = new Map<string, number[]>();
  target.entries.forEach((e, i) => {
    if (!needed.has(e.source)) needed.set(e.source, []);
    needed.get(e.source)!.push(i);
  });
  for (const [name, indices] of needed) {
    const source = name === target.filename ? current : unpackStorage(await load(name), passphrase);
    if (source.inventory.snapshot?.filename !== name) throw Error("Adjunto equivocado.");
    const lookup = new Map(source.inventory.entries.map((e, i) => [identity(e), i]));
    for (const i of indices) {
      const e = target.entries[i];
      const j = lookup.get(identity(e));
      if (j === undefined || source.inventory.entries[j].sha256 !== e.sha256 || source.files[j].length !== e.size) {
        throw Error("El adjunto no corresponde al inventario.");
      }
      files[i] = source.files[j];
    }
  }
  return { inventory: { buckets: target.buckets, entries: target.entries }, files };
}

if (import.meta.main) {
  try {
    const passphrase = process.env.BACKUP_PASSPHRASE?.trim();
    const args = process.argv.slice(2);
    const extract = args[0] === "--extraer";
    if (extract) args.shift();
    if (!passphrase || !args.length) throw Error("Falta BACKUP_PASSPHRASE o el archivo.");
    const dirName = dirname(args[0]);
    const first = args[0].split("/").pop()!.replace(/\.part-\d{4}-de-\d{4}$/, "");
    const data = args.length === 1 && archiveName.test(first)
      ? await readArchive(dirName, first)
      : Buffer.concat(await Promise.all(args.map(name => readFile(name))));
    const { inventory, files } = await restoreSnapshot(data, passphrase, name => readArchive(dirName, name));
    console.log(`Storage verificado: ${inventory.buckets.length} buckets, ${files.length} archivos.`);
    if (extract) {
      const root = join(homedir(), "Agenda360-copias");
      await mkdir(root, { recursive: true, mode: 0o700 });
      const dir = await mkdtemp(join(root, "storage-"));
      try {
        await writeFile(join(dir, "inventario.json"), JSON.stringify(inventory, null, 2), { mode: 0o600, flag: "wx" });
        for (const [i, e] of inventory.entries.entries()) {
          const parts = e.name.split("/");
          const name = parts.pop()!;
          const folder = join(dir, e.bucket, ...parts);
          await mkdir(folder, { recursive: true, mode: 0o700 });
          await writeFile(join(folder, name), files[i], { mode: 0o600, flag: "wx" });
        }
      } catch (error) {
        await rm(dir, { recursive: true, force: true });
        throw error;
      }
      console.log(`Datos privados en ${dir}. Elimina esa carpeta al terminar.`);
    }
  } catch (error) {
    if (error instanceof Error && error.message.startsWith("Falta un archivo o una parte de ")) console.error(error.message);
    console.error("No se pudo recuperar Storage. Revisa la clave, las partes en orden y el espacio disponible.");
    process.exitCode = 1;
  }
}
