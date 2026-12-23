import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { mkdir, open, readdir, readFile, rm, stat, writeFile } from "node:fs/promises";
import path from "node:path";
import { config } from "./config.ts";
import { IMAGE_MAX_BYTES, IMAGE_TYPES } from "../shared/lib/validations/images.ts";
import { RECEIPT_MAX_BYTES, RECEIPT_TYPES } from "../shared/lib/validations/payment.ts";
import { CLINICAL_ATTACHMENT_MAX_BYTES, CLINICAL_ATTACHMENT_TYPES } from "../shared/lib/validations/clinical.ts";

/**
 * Almacenamiento de archivos, en cuatro buckets:
 *
 * - Historias clínicas (privado): radiografías, exámenes, PDFs.
 * - Comprobantes (privado): fotos o PDFs de las transferencias que suben los pacientes.
 * - Imágenes (público): logos y fotos de perfil, con una dirección fija que se guarda en la base.
 * - Prospectos (privado): el Excel del super admin (spec 075). Es el único que lee y escribe la API.
 *
 * El navegador sube y descarga directamente con URLs firmadas de corta duración: los archivos no
 * pasan por la función de Vercel (límite de 4,5 MB por petición) y los privados nunca son públicos.
 *
 * - Supabase Storage (producción): SUPABASE_URL y SUPABASE_SERVICE_ROLE_KEY. Los buckets se crean
 *   solos la primera vez, con su tamaño máximo y los tipos de archivo que admiten.
 * - Carpeta local (desarrollo y pruebas, nunca en Vercel): `storage/<bucket>/` en el proyecto; la
 *   API sirve la subida y la descarga en /api/files con tokens firmados (y las imágenes, en
 *   /api/files/public/<bucket>/…).
 */
export interface FileStorage {
  kind: "supabase" | "local";
  bucket: string;
  /** URL para que el navegador suba el archivo con PUT (y las cabeceras que debe enviar). */
  createUploadUrl(objectPath: string, contentType: string): Promise<{ url: string; headers: Record<string, string> }>;
  /** URL para ver o descargar el archivo durante unos minutos (buckets privados). */
  createDownloadUrl(objectPath: string, fileName: string): Promise<string>;
  /** Dirección permanente del archivo (buckets públicos). */
  publicUrl(objectPath: string): string;
  /** El archivo de una dirección pública de este bucket; null si no es de aquí. */
  pathOfPublicUrl(url: string): string | null;
  /** Tamaño del archivo subido, o null si no existe. */
  sizeOf(objectPath: string): Promise<number | null>;
  /**
   * El tamaño y el tipo con que quedó guardado (el `Content-Type` de la subida, que elige el navegador), o null si no
   * existe. En la carpeta local el tipo es null: la subida ya exige el que se indicó (file-routes.ts).
   */
  fileInfo(objectPath: string): Promise<{ size: number; contentType: string | null } | null>;
  /** Los primeros `bytes` del archivo (para ver qué es de verdad), o null si no existe. */
  readHead(objectPath: string, bytes: number): Promise<Buffer | null>;
  /** Guarda un archivo desde la API (los que cambia el propio sistema). Nunca pisa uno que ya existe. */
  write(objectPath: string, data: Buffer, contentType: string): Promise<void>;
  /** Borra los archivos (los que no existan se ignoran). */
  remove(objectPaths: string[]): Promise<void>;
  /** Todos los archivos de una carpeta ("<negocio>/"), también los de sus subcarpetas. */
  list(prefix: string): Promise<string[]>;
}

interface BucketSpec {
  name: string;
  public: boolean;
  maxBytes: number;
  types: readonly string[];
}

const UPLOAD_URL_SECONDS = 10 * 60;
const DOWNLOAD_URL_SECONDS = 5 * 60;
/** Archivos por página al listar una carpeta de Supabase. */
const LIST_PAGE = 1000;

const encodePath = (objectPath: string) => objectPath.split("/").map(encodeURIComponent).join("/");

/** Una dirección pública de `base`: el archivo, sin ".." ni partes vacías; null si no lo es. */
function pathAfter(base: string, url: string): string | null {
  if (!url.startsWith(base)) return null;
  try {
    const objectPath = url.slice(base.length).split("/").map(decodeURIComponent).join("/");
    return objectPath && !objectPath.split("/").some((part) => !part || part === "." || part === "..") ? objectPath : null;
  } catch {
    return null;
  }
}

/**
 * Lee sólo el principio de una descarga y la corta: si el servidor no respeta `Range` y manda el
 * archivo entero, igual no se baja más de lo necesario.
 */
async function readPrefix(response: Response, bytes: number): Promise<Buffer> {
  const reader = response.body?.getReader();
  if (!reader) return Buffer.alloc(0);
  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    while (total < bytes) {
      const { done, value } = await reader.read();
      if (done) break;
      chunks.push(value);
      total += value.length;
    }
  } finally {
    await reader.cancel().catch(() => undefined);
  }
  return Buffer.concat(chunks).subarray(0, bytes);
}

/* ------------------------------------------------------------- Supabase Storage -- */

function supabaseStorage(baseUrl: string, key: string, spec: BucketSpec): FileStorage {
  const api = `${baseUrl.replace(/\/+$/, "")}/storage/v1`;
  const bucket = spec.name;
  // Las claves nuevas (sb_secret_…) van sólo en `apikey`; las antiguas (JWT), también como Bearer.
  const auth: Record<string, string> = key.startsWith("sb_") ? { apikey: key } : { apikey: key, Authorization: `Bearer ${key}` };
  const publicBase = `${api}/object/public/${bucket}/`;

  async function request<T>(method: string, route: string, body?: unknown): Promise<T> {
    const response = await fetch(`${api}${route}`, {
      method,
      headers: { ...auth, ...(body === undefined ? {} : { "Content-Type": "application/json" }) },
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: AbortSignal.timeout(15_000),
    });
    const text = await response.text();
    if (!response.ok) throw new Error(`Supabase Storage ${response.status}: ${text.slice(0, 200)}`);
    return (text ? JSON.parse(text) : {}) as T;
  }

  let bucketReady: Promise<void> | null = null;
  const ensureBucket = () =>
    (bucketReady ??= request("POST", "/bucket", {
      id: bucket,
      name: bucket,
      public: spec.public,
      // Supabase rechaza lo que no cumpla, aunque la URL firmada sea válida.
      file_size_limit: spec.maxBytes,
      allowed_mime_types: spec.types,
    }).then(
      () => undefined,
      (error: Error) => {
        // Ya existe: perfecto. Otro error: se reintenta en la próxima petición.
        if (/already exists|Duplicate|409/i.test(error.message)) return;
        bucketReady = null;
        throw error;
      },
    ));

  const signDownload = async (objectPath: string) => {
    const { signedURL } = await request<{ signedURL: string }>("POST", `/object/sign/${bucket}/${encodePath(objectPath)}`, {
      expiresIn: DOWNLOAD_URL_SECONDS,
    });
    return `${api}${signedURL}`;
  };

  const fileInfo = async (objectPath: string) => {
    const folder = path.posix.dirname(objectPath);
    const name = path.posix.basename(objectPath);
    const objects = await request<{ name: string; metadata?: { size?: number; mimetype?: string } }[]>("POST", `/object/list/${bucket}`, {
      prefix: `${folder}/`,
      search: name,
      limit: 5,
    });
    const found = objects.find((object) => object.name === name);
    if (typeof found?.metadata?.size !== "number") return null;
    return { size: found.metadata.size, contentType: found.metadata.mimetype ?? null };
  };

  return {
    kind: "supabase",
    bucket,
    async createUploadUrl(objectPath, contentType) {
      await ensureBucket();
      const { url } = await request<{ url: string }>("POST", `/object/upload/sign/${bucket}/${encodePath(objectPath)}`, {
        expiresIn: UPLOAD_URL_SECONDS,
      });
      return { url: `${api}${url}`, headers: { "Content-Type": contentType, "x-upsert": "false" } };
    },
    createDownloadUrl: (objectPath) => signDownload(objectPath),
    publicUrl: (objectPath) => publicBase + encodePath(objectPath),
    pathOfPublicUrl: (url) => pathAfter(publicBase, url),
    sizeOf: async (objectPath) => (await fileInfo(objectPath))?.size ?? null,
    fileInfo,
    async readHead(objectPath, bytes) {
      // Con la misma URL firmada con que el negocio abre el archivo (la que ya se usa en producción).
      let url: string;
      try {
        url = await signDownload(objectPath);
      } catch (error) {
        if (error instanceof Error && /Supabase Storage (400|404)/.test(error.message)) return null;
        throw error;
      }
      const response = await fetch(url, { headers: { Range: `bytes=0-${bytes - 1}` }, signal: AbortSignal.timeout(15_000) });
      if (!response.ok) {
        await response.body?.cancel().catch(() => undefined);
        if (response.status === 400 || response.status === 404) return null;
        throw new Error(`Supabase Storage ${response.status} al leer el archivo`);
      }
      return readPrefix(response, bytes);
    },
    async write(objectPath, data, contentType) {
      await ensureBucket();
      const response = await fetch(`${api}/object/${bucket}/${encodePath(objectPath)}`, {
        method: "POST",
        headers: { ...auth, "Content-Type": contentType, "x-upsert": "false" },
        body: new Uint8Array(data),
        signal: AbortSignal.timeout(15_000),
      });
      const text = await response.text();
      if (!response.ok) throw new Error(`Supabase Storage ${response.status}: ${text.slice(0, 200)}`);
    },
    async remove(objectPaths) {
      // Hasta 1.000 archivos por petición.
      for (let i = 0; i < objectPaths.length; i += 1000) {
        await request("DELETE", `/object/${bucket}`, { prefixes: objectPaths.slice(i, i + 1000) });
      }
    },
    async list(prefix) {
      // Supabase lista un nivel cada vez: las subcarpetas llegan sin id y se recorren después.
      const found: string[] = [];
      const folders = [prefix.replace(/\/+$/, "")];
      while (folders.length > 0) {
        const folder = folders.pop()!;
        for (let offset = 0; ; offset += LIST_PAGE) {
          const objects = await request<{ name: string; id: string | null }[]>("POST", `/object/list/${bucket}`, {
            prefix: `${folder}/`,
            limit: LIST_PAGE,
            offset,
            sortBy: { column: "name", order: "asc" },
          });
          for (const object of objects) {
            if (object.id === null) folders.push(`${folder}/${object.name}`);
            else found.push(`${folder}/${object.name}`);
          }
          if (objects.length < LIST_PAGE) break;
        }
      }
      return found;
    },
  };
}

/* ------------------------------------------------------------- Carpeta local -- */

/** Carpeta del almacenamiento local (las pruebas usan una temporal con LOCAL_STORAGE_DIR). */
export const LOCAL_STORAGE_DIR = path.resolve(process.env.LOCAL_STORAGE_DIR ?? path.join(import.meta.dirname, "../../storage"));
/** Secreto de los tokens locales: nuevo en cada arranque (los tokens duran minutos). */
const localSecret = randomBytes(32);

interface LocalToken {
  /** u: subida · d: descarga */
  op: "u" | "d";
  bucket: string;
  path: string;
  /** Subida: tipo que debe declarar el navegador. Descarga: nombre con que se muestra. */
  label: string;
  exp: number;
}

const isSafePath = (objectPath: string) => !objectPath.split("/").some((part) => !part || part === "." || part === "..");

export function signLocalToken(token: LocalToken): string {
  const payload = Buffer.from(JSON.stringify(token)).toString("base64url");
  const signature = createHmac("sha256", localSecret).update(payload).digest("base64url");
  return `${payload}.${signature}`;
}

/** Comprueba firma, operación y caducidad de un token local. */
export function verifyLocalToken(raw: string, op: LocalToken["op"]): LocalToken | null {
  const [payload, signature] = raw.split(".");
  if (!payload || !signature) return null;
  const expected = createHmac("sha256", localSecret).update(payload).digest();
  const received = Buffer.from(signature, "base64url");
  if (received.length !== expected.length || !timingSafeEqual(received, expected)) return null;
  try {
    const token = JSON.parse(Buffer.from(payload, "base64url").toString()) as LocalToken;
    return token.op === op && token.exp > Date.now() && isSafePath(token.bucket) && isSafePath(token.path) ? token : null;
  } catch {
    return null;
  }
}

/**
 * Ruta en disco de un archivo local. Error si saldría de la carpeta de su bucket: con "..", con una
 * ruta absoluta o con un bucket que no es una carpeta de LOCAL_STORAGE_DIR (fuera está el .env).
 */
export function localFilePath(bucket: string, objectPath: string): string {
  const root = path.resolve(LOCAL_STORAGE_DIR, bucket);
  const file = path.resolve(root, objectPath);
  if (path.dirname(root) !== LOCAL_STORAGE_DIR || !file.startsWith(root + path.sep)) {
    throw new Error("Ruta de archivo fuera de su carpeta.");
  }
  return file;
}

export async function writeLocalFile(bucket: string, objectPath: string, data: Buffer): Promise<void> {
  const file = localFilePath(bucket, objectPath);
  await mkdir(path.dirname(file), { recursive: true });
  await writeFile(file, data, { flag: "wx" }); // Nunca sobrescribe.
}

/** Con una ruta que se sale de su carpeta, la promesa falla (como si no existiera). */
export const readLocalFile = async (bucket: string, objectPath: string) => readFile(localFilePath(bucket, objectPath));

/** Prefijo de las imágenes públicas locales: el frontend de desarrollo pasa /api a la API. */
const LOCAL_PUBLIC_PREFIX = "/api/files/public/";

function localStorage(spec: BucketSpec): FileStorage {
  const bucket = spec.name;
  const publicBase = `${LOCAL_PUBLIC_PREFIX}${bucket}/`;
  const sizeOf = async (objectPath: string) =>
    stat(localFilePath(bucket, objectPath)).then(
      (info) => info.size,
      () => null,
    );
  return {
    kind: "local",
    bucket,
    async createUploadUrl(objectPath, contentType) {
      const token = signLocalToken({ op: "u", bucket, path: objectPath, label: contentType, exp: Date.now() + UPLOAD_URL_SECONDS * 1000 });
      return { url: `/api/files/${token}`, headers: { "Content-Type": contentType } };
    },
    async createDownloadUrl(objectPath, fileName) {
      const token = signLocalToken({ op: "d", bucket, path: objectPath, label: fileName, exp: Date.now() + DOWNLOAD_URL_SECONDS * 1000 });
      return `/api/files/${token}`;
    },
    publicUrl: (objectPath) => publicBase + encodePath(objectPath),
    pathOfPublicUrl: (url) => pathAfter(publicBase, url),
    sizeOf,
    async fileInfo(objectPath) {
      const size = await sizeOf(objectPath);
      return size === null ? null : { size, contentType: null };
    },
    async readHead(objectPath, bytes) {
      const handle = await open(localFilePath(bucket, objectPath), "r").catch(() => null);
      if (!handle) return null;
      try {
        const buffer = Buffer.alloc(bytes);
        const { bytesRead } = await handle.read(buffer, 0, bytes, 0);
        return buffer.subarray(0, bytesRead);
      } finally {
        await handle.close();
      }
    },
    write: (objectPath, data) => writeLocalFile(bucket, objectPath, data),
    async remove(objectPaths) {
      await Promise.all(objectPaths.map((objectPath) => rm(localFilePath(bucket, objectPath), { force: true })));
    },
    async list(prefix) {
      const folder = prefix.replace(/\/+$/, "");
      if (!isSafePath(folder)) return [];
      const root = path.join(LOCAL_STORAGE_DIR, bucket);
      const entries = await readdir(localFilePath(bucket, folder), { recursive: true, withFileTypes: true }).catch(() => []);
      return entries
        .filter((entry) => entry.isFile())
        .map((entry) => path.relative(root, path.join(entry.parentPath, entry.name)).split(path.sep).join("/"));
    },
  };
}

/**
 * Borra todo lo que haya en una carpeta (p. ej. "<negocio>/" al eliminar un negocio: también las
 * subidas a medias y los restos sin registro). Devuelve cuántos archivos.
 */
export async function removeFolder(storage: FileStorage, prefix: string): Promise<number> {
  const objectPaths = await storage.list(prefix);
  if (objectPaths.length > 0) await storage.remove(objectPaths);
  return objectPaths.length;
}

/** Tamaño máximo que acepta la subida local de cada bucket. */
export const localMaxBytes = (bucket: string) => BUCKETS.find((spec) => spec.name === bucket)?.maxBytes ?? 0;
/** ¿Se sirve sin token? (sólo el de imágenes). */
export const isPublicBucket = (bucket: string) => BUCKETS.some((spec) => spec.name === bucket && spec.public);

/* --------------------------------------------------------------- Los buckets -- */

const CLINICAL: BucketSpec = { name: config.storageBucket, public: false, maxBytes: CLINICAL_ATTACHMENT_MAX_BYTES, types: CLINICAL_ATTACHMENT_TYPES };
const RECEIPTS: BucketSpec = { name: "comprobantes", public: false, maxBytes: RECEIPT_MAX_BYTES, types: RECEIPT_TYPES };
const IMAGES: BucketSpec = { name: "imagenes", public: true, maxBytes: IMAGE_MAX_BYTES, types: IMAGE_TYPES };
/** El Excel de los prospectos (spec 075). */
export const PROSPECTS_MAX_BYTES = 1024 * 1024;
export const XLSX_TYPE = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";
const PROSPECTS: BucketSpec = { name: "prospectos", public: false, maxBytes: PROSPECTS_MAX_BYTES, types: [XLSX_TYPE] };
const BUCKETS = [CLINICAL, RECEIPTS, IMAGES, PROSPECTS];
/** Lo más grande que admite algún bucket (límite de la subida local). */
export const MAX_UPLOAD_BYTES = Math.max(...BUCKETS.map((spec) => spec.maxBytes));

/** Sin Supabase: la carpeta local, salvo con la base de producción (dejaría enlaces rotos). */
const localAllowed = !(config.hosted || config.isProduction || config.productionDbFromHere);

function storageFor(spec: BucketSpec): FileStorage | null {
  const { supabaseUrl, supabaseServiceRoleKey } = config;
  if (supabaseUrl && supabaseServiceRoleKey) return supabaseStorage(supabaseUrl, supabaseServiceRoleKey, spec);
  return localAllowed ? localStorage(spec) : null;
}

/** Archivos de la historia clínica, o null si no hay almacenamiento (quedan desactivados). */
export const fileStorage = storageFor(CLINICAL);
/** Comprobantes de pago de los pacientes (null: sólo se pueden enviar por WhatsApp). */
export const receiptStorage = storageFor(RECEIPTS);
/** Logos y fotos de perfil (null: no se pueden subir imágenes). */
export const imageStorage = storageFor(IMAGES);
/** El Excel de los prospectos (null: la página lo dice). */
export const prospectsStorage = storageFor(PROSPECTS);
