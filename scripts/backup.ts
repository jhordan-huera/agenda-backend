/**
 * Copia de seguridad diaria de la base de datos (la ejecuta .github/workflows/backup.yml). El plan
 * gratis de Supabase no hace copias: si se pierde la base, ésta es la única forma de recuperarla.
 *
 * 1. pg_dump del esquema public (todas las tablas de la aplicación, con su estructura y datos).
 * 2. Comprobación: la restaura en una base vacía de prueba (RESTORE_CHECK_URL) y compara las filas
 *    de cada tabla. Una copia que no se puede restaurar no sirve.
 * 3. La comprime y cifra con BACKUP_PASSPHRASE (scripts/backup-crypto.ts).
 * 4. La envía como adjunto a BACKUP_EMAIL por Gmail (o, con --out <carpeta>, la guarda ahí).
 * 5. Avisa por ntfy: sin sonido si salió bien, urgente si falló.
 *
 * BACKUP_STORAGE=true añade un segundo correo cifrado con los archivos de Supabase Storage.
 * Los registros de Actions son públicos: aquí sólo se imprimen tamaños, nunca datos ni la URL.
 *
 * Variables: DATABASE_URL (o BACKUP_DATABASE_URL), DATABASE_SSL, BACKUP_PASSPHRASE, BACKUP_EMAIL,
 * GMAIL_*, RESTORE_CHECK_URL (opcional), PG_DUMP y PSQL (rutas, por defecto las del PATH), NTFY_*.
 *
 * Uso: node scripts/backup.ts [--out <carpeta>]
 * Recuperar una copia: npm run backup:decrypt -- <archivo>
 */
import { spawn } from "node:child_process";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import pg from "pg";
import { databaseTls, isSupabaseHost, SUPABASE_ROOT_CA } from "../src/core/db/tls.ts";
import { decryptBackup, encryptBackup, MIN_PASSPHRASE_LENGTH } from "./backup-crypto.ts";
import { backupStorage } from "./storage-backup.ts";
import { env, notify } from "./notify.ts";

// Margen para que el mensaje MIME completo quede por debajo de 35 MB.
const MAX_EMAIL_BYTES = 24_500_000;
const PART_BYTES = 15_000_000;
const TIMEZONE = "America/Guayaquil";

class BackupError extends Error {
  /** true: la copia se entregó igual (el fallo fue en la comprobación). */
  readonly delivered: boolean;

  constructor(message: string, delivered = false) {
    super(message);
    this.delivered = delivered;
  }
}

/** Sin URL, servidor ni usuario de la base: los mensajes pueden acabar en el registro público. */
export function scrub(text: string): string {
  return text
    .replace(/postgres(?:ql)?:\/\/\S+/gi, "[url]")
    .replace(/postgres\.[a-z0-9]+/gi, "postgres.[proyecto]")
    .replace(/[a-z0-9.-]+\.supabase\.(?:com|co)/gi, "[servidor]")
    .replace(/password=\S+/gi, "password=[oculta]");
}

const LOCAL_HOSTS = new Set(["localhost", "127.0.0.1", "[::1]", "::1", ""]);

/**
 * pg_dump no funciona con el pooler de Supabase en modo transacción (puerto 6543): se usa el
 * modo sesión (5432) del mismo servidor y usuario. Con DATABASE_SSL=true comprueba el certificado
 * como la API (src/core/db/tls.ts): el de Supabase con su CA raíz (`supabaseCaFile`, un archivo) y el
 * nombre del servidor (verify-full); otro proveedor, con los certificados del sistema.
 */
export function dumpUrl(databaseUrl: string, supabaseCaFile?: string): string {
  const url = new URL(databaseUrl);
  if (url.hostname.endsWith(".pooler.supabase.com") && url.port === "6543") url.port = "5432";
  if (env("DATABASE_SSL") === "true" && !url.searchParams.has("sslmode")) {
    if (LOCAL_HOSTS.has(url.hostname)) {
      url.searchParams.set("sslmode", "require");
    } else {
      url.searchParams.set("sslmode", "verify-full");
      url.searchParams.set("sslrootcert", isSupabaseHost(url.hostname) && supabaseCaFile ? supabaseCaFile : "system");
    }
  }
  return url.toString();
}

function run(command: string, args: string[], input?: string): Promise<{ code: number | null; stdout: Buffer; stderr: string }> {
  return new Promise((done, fail) => {
    const child = spawn(command, args, { stdio: ["pipe", "pipe", "pipe"] });
    const stdout: Buffer[] = [];
    const stderr: Buffer[] = [];
    child.stdout.on("data", (chunk: Buffer) => stdout.push(chunk));
    child.stderr.on("data", (chunk: Buffer) => stderr.push(chunk));
    child.on("error", (error) =>
      fail(new BackupError(`No se pudo ejecutar ${command}: ${error.message}. ¿Está instalado el cliente de PostgreSQL?`)),
    );
    child.on("close", (code) => done({ code, stdout: Buffer.concat(stdout), stderr: Buffer.concat(stderr).toString("utf8") }));
    child.stdin.on("error", () => undefined);
    child.stdin.end(input ?? "");
  });
}

async function dumpDatabase(databaseUrl: string): Promise<string> {
  // pg_dump lee la CA de un archivo: una copia temporal de la de src/core/db/tls.ts.
  const caDir = await mkdtemp(join(tmpdir(), "agenda-ca-"));
  const caFile = join(caDir, "supabase-ca.crt");
  await writeFile(caFile, SUPABASE_ROOT_CA);
  const { code, stdout, stderr } = await run(env("PG_DUMP") ?? "pg_dump", [
    `--dbname=${dumpUrl(databaseUrl, caFile)}`,
    "--schema=public",
    "--no-owner",
    "--no-privileges",
    "--encoding=UTF8",
  ]).finally(() => rm(caDir, { recursive: true, force: true }));
  if (code !== 0) throw new BackupError(`pg_dump falló: ${scrub(stderr.trim()).slice(0, 400) || `código ${code}`}`);
  const header = [
    `-- Copia de seguridad de Agenda360 (esquema public) · ${new Date().toISOString()}`,
    "-- Restaurar en una base de datos VACÍA: psql \"<url de la base>\" -f <este archivo>",
    "",
    // pg_dump --schema no incluye las extensiones; la restricción de citas solapadas necesita ésta.
    "CREATE EXTENSION IF NOT EXISTS btree_gist;",
    "",
  ].join("\n");
  return header + stdout.toString("utf8");
}

/** Filas de cada tabla según los bloques COPY del volcado (una línea por fila). */
export function countCopyRows(sql: string): Map<string, number> {
  const counts = new Map<string, number>();
  let table: string | null = null;
  let rows = 0;
  for (const line of sql.split("\n")) {
    if (table === null) {
      const match = /^COPY (\S+) \(.*\) FROM stdin;$/.exec(line);
      if (match) {
        table = match[1];
        rows = 0;
      }
    } else if (line === "\\.") {
      counts.set(table, rows);
      table = null;
    } else {
      rows++;
    }
  }
  return counts;
}

/** Errores de psql esperables al restaurar en una base nueva (ya trae el esquema public). */
const HARMLESS_RESTORE_ERRORS = [/^schema "public" already exists$/, /^extension "[^"]+" already exists$/];

interface RestoreCheck {
  /** Errores esperables de psql (no afectan a la copia). */
  warnings: string[];
  /** Lo que salió mal: filas que faltan o errores al crear tablas, restricciones, funciones… */
  problems: string[];
}

/**
 * Restaura el volcado en una base vacía y compara las filas de cada tabla. Cualquier error de
 * psql fuera de los esperables (p. ej. una restricción que no se pudo crear) es un problema,
 * aunque estén todas las filas.
 */
async function verifyRestore(sql: string, counts: Map<string, number>, checkUrl: string): Promise<RestoreCheck> {
  const db = new pg.Client({ connectionString: checkUrl });
  await db.connect();
  try {
    const existing = await db.query("select count(*)::int as n from information_schema.tables where table_schema = 'public'");
    if (existing.rows[0].n > 0) {
      throw new BackupError("La base de comprobación (RESTORE_CHECK_URL) no está vacía: por seguridad no se restaura en ella.");
    }
    const { stderr } = await run(env("PSQL") ?? "psql", ["-X", "-q", "-v", "ON_ERROR_STOP=0", `--dbname=${checkUrl}`, "-f", "-"], sql);
    const errors = stderr
      .split("\n")
      .filter((line) => line.includes("ERROR:"))
      .map((line) => scrub(line.replace(/^.*?ERROR:\s*/, "").trim()));
    const warnings = errors.filter((error) => HARMLESS_RESTORE_ERRORS.some((pattern) => pattern.test(error)));
    const problems = errors.filter((error) => !warnings.includes(error)).map((error) => `Error de psql: ${error}`);
    for (const [table, expected] of counts) {
      const restored = await db.query(`select count(*)::int as n from ${table}`).then(
        (result) => result.rows[0].n as number,
        () => null,
      );
      if (restored !== expected) problems.push(`${table}: ${restored ?? "no existe"} filas de ${expected}`);
    }
    return { warnings, problems };
  } finally {
    await db.end();
  }
}

const formatSize = (bytes: number) =>
  bytes < 1024 * 1024 ? `${Math.max(1, Math.round(bytes / 1024))} KB` : `${(bytes / 1024 / 1024).toFixed(1)} MB`;

const today = () => new Intl.DateTimeFormat("en-CA", { timeZone: TIMEZONE }).format(new Date());

interface Attachment { filename: string; content: Buffer }

export function emailParts(file: Attachment, split = false): Attachment[] {
  const { filename, content } = file;
  if (!split && content.length <= MAX_EMAIL_BYTES) return [file];
  const total = Math.ceil(content.length / PART_BYTES);
  if (total <= 1) return [file];
  return Array.from({ length: total }, (_, i) => ({
    filename: `${filename}.part-${String(i + 1).padStart(4, "0")}-de-${String(total).padStart(4, "0")}`,
    content: content.subarray(i * PART_BYTES, (i + 1) * PART_BYTES),
  }));
}

async function sendByEmail(file: Attachment, summary: string[], date: string): Promise<string> {
  const storage = file.filename.endsWith(".storage.gz.enc");
  const kind = storage ? (file.filename.includes("-incremental-") ? "Storage incremental" : "Storage completa") : "Base de datos";
  const to = env("BACKUP_EMAIL");
  if (!to) throw new BackupError("Falta BACKUP_EMAIL: la dirección que recibe las copias.");
  const { config } = await import("../src/core/config.ts");
  if (!config.gmail) throw new BackupError("Faltan las credenciales de Gmail (GMAIL_*): no se puede enviar la copia.");
  // Por SMTP o por la API de Gmail, como la cola de emails (GMAIL_TRANSPORT). Un adjunto grande tarda en subir.
  const { createGmailSender } = await import("../src/services/gmail-transport.ts");
  const transporter = createGmailSender(config.gmail, { timeoutMs: 120_000 });
  const recipient = config.emailRedirectTo ?? to;
  const batch = new Date().toISOString().slice(11, 19);
  async function deliver(groups: Attachment[]) {
    for (const [i, group] of groups.entries()) {
      const part = groups.length > 1 ? ` · correo ${i + 1} de ${groups.length} · ${batch} UTC` : "";
      try {
        await transporter.send({
          from: { name: config.gmail!.fromName, address: config.gmail!.user },
          to: recipient,
          subject: `Copia de seguridad de Agenda360 · ${kind} · ${date}${part}`,
          text: [
            `Copia cifrada de Agenda360${part}`,
            ...summary,
            "",
            "Guarda los adjuntos en Descargas, fuera del repositorio público.",
            ...(groups.length > 1 && !storage ? [
              "Reúne todos los correos de la misma hora en una carpeta vacía. No mezcles envíos.",
              "Para unir partes en Terminal, entra en esa carpeta y ejecuta según corresponda:",
              `cat ${file.filename}.part-* > ${file.filename}`,
              "Mueve el archivo completo a Descargas.",
            ] : []),
            "Desde agenda-backend, con el archivo completo en Descargas:",
            ...(storage ? [
              "Guarda todas las partes numeradas en Descargas sin renombrarlas. El programa las reúne automáticamente.",
              `npm run backup:storage -- --extraer ~/Downloads/${file.filename}`,
              "Los archivos quedan en una carpeta privada dentro de ~/Agenda360-copias.",
            ] : [
              `npm run backup:decrypt -- ~/Downloads/${file.filename}`,
              "Restaura el SQL únicamente en una base vacía.",
            ]),
            "Guarda BACKUP_PASSPHRASE en el gestor de contraseñas. Borra las copias descifradas cuando termines.",
          ].join("\n"),
          attachments: [{ ...group, contentType: "application/octet-stream" }],
        });
      } catch (error) {
        if (i > 0) throw new BackupError(`Envío incompleto: salieron ${i} de ${groups.length} correos. Repite la copia completa.`, true);
        throw error;
      }
    }
    console.info(`Gmail aceptó ${groups.length} correo(s) de ${kind}.`);
  }
  const groups = emailParts(file);
  try {
    try {
      await deliver(groups);
    } catch (error) {
      if (groups.length !== 1 || file.content.length <= PART_BYTES) throw error;
      console.warn("Falló el envío del adjunto grande. Se reintenta por partes.");
      await deliver(emailParts(file, true));
    }
  } finally {
    transporter.close();
  }
  return recipient;
}

/** Base de 500 MB del plan gratis de Supabase: se avisa con margen antes de llenarla. */
const DATABASE_LIMIT_MB = 500;
const DATABASE_WARN_MB = Number(env("DATABASE_WARN_MB") ?? 350);

/** Tamaño de la base en bytes (null si no se pudo leer: no impide la copia). */
async function databaseSize(databaseUrl: string): Promise<number | null> {
  // Supabase exige SSL (y se comprueba su certificado, como en la API); la base local de las pruebas, no.
  const client = new pg.Client({ connectionString: databaseUrl, ssl: databaseTls(databaseUrl, env("DATABASE_SSL") !== "false") });
  try {
    await client.connect();
    const result = await client.query<{ bytes: string }>("select pg_database_size(current_database()) as bytes");
    return Number(result.rows[0]?.bytes ?? 0);
  } catch {
    return null;
  } finally {
    await client.end().catch(() => undefined);
  }
}

/** Días que se guardan las copias registradas (las muestra el inicio del super admin, spec 006). */
const BACKUP_RUNS_DAYS = 365;

/**
 * Deja anotada la copia, buena o fallida, en backup_runs (migración 034) para el inicio del super
 * admin. Nunca falla: si no se puede anotar, la copia no se pierde por eso (queda en el registro, sin
 * la URL de la base). `error`, ya limpio (scrub).
 */
async function recordBackup(databaseUrl: string | undefined, run: { ok: boolean; sizeBytes: number | null; error: string }): Promise<void> {
  if (!databaseUrl) return;
  const client = new pg.Client({
    connectionString: databaseUrl,
    ssl: databaseTls(databaseUrl, env("DATABASE_SSL") !== "false"),
    connectionTimeoutMillis: 5_000,
  });
  try {
    await client.connect();
    await client.query("insert into backup_runs (ok, size_bytes, error) values ($1, $2, $3)", [run.ok, run.sizeBytes, run.error.slice(0, 500)]);
    await client.query("delete from backup_runs where ran_at < now() - make_interval(days => $1)", [BACKUP_RUNS_DAYS]);
  } catch (error) {
    console.warn(`No se pudo anotar la copia en la base: ${scrub(error instanceof Error ? error.message : String(error))}`);
  } finally {
    await client.end().catch(() => undefined);
  }
}

/** La base donde se anotan las copias: la de la aplicación (la del volcado puede ser otra conexión). */
const recordUrl = () => env("DATABASE_URL") ?? env("BACKUP_DATABASE_URL");

async function main(): Promise<void> {
  const outIndex = process.argv.indexOf("--out");
  const outDir = outIndex === -1 ? null : process.argv[outIndex + 1];
  if (outIndex !== -1 && !outDir) throw new BackupError("Uso: node scripts/backup.ts --out <carpeta>");
  const passphrase = env("BACKUP_PASSPHRASE");
  if (!passphrase || passphrase.length < MIN_PASSPHRASE_LENGTH) {
    throw new BackupError(`Falta BACKUP_PASSPHRASE (la clave de las copias, mínimo ${MIN_PASSPHRASE_LENGTH} caracteres).`);
  }
  const databaseUrl = env("BACKUP_DATABASE_URL") ?? env("DATABASE_URL");
  if (!databaseUrl) throw new BackupError("Falta DATABASE_URL.");

  const started = Date.now();
  const sql = await dumpDatabase(databaseUrl);
  const counts = countCopyRows(sql);
  if (counts.size === 0) throw new BackupError("El volcado no tiene ninguna tabla: algo va mal con la conexión o el esquema.");
  const totalRows = [...counts.values()].reduce((sum, rows) => sum + rows, 0);

  const checkUrl = env("RESTORE_CHECK_URL");
  const check = checkUrl ? await verifyRestore(sql, counts, checkUrl) : null;

  const file = encryptBackup(sql, passphrase);
  // Antes de enviarla: que se pueda descifrar y quede idéntica.
  if (decryptBackup(file, passphrase) !== sql) throw new BackupError("La copia cifrada no coincide con el volcado.");
  const date = today();
  const fileName = `agenda360-${date}.sql.gz.enc`;
  const withStorage = env("BACKUP_STORAGE") === "true";
  let totalBytes = file.length;

  const sizeBytes = await databaseSize(databaseUrl);
  const sizeMb = sizeBytes === null ? null : sizeBytes / 1024 / 1024;
  const databaseFull = sizeMb !== null && sizeMb >= DATABASE_WARN_MB;
  const key = (table: string) => counts.get(`public.${table}`) ?? 0;
  const summary = [
    `Tablas: ${counts.size} · filas: ${totalRows} (negocios ${key("businesses")}, clientes ${key("clients")}, citas ${key("appointments")}, evoluciones clínicas ${key("clinical_notes")}).`,
    `SQL cifrado: ${formatSize(file.length)}.`,
    sizeMb === null
      ? "No se pudo leer el tamaño de la base."
      : `Base de datos: ${Math.round(sizeMb)} MB de ${DATABASE_LIMIT_MB} MB del plan gratis de Supabase.`,
    check === null
      ? "Sin comprobación de restauración (falta RESTORE_CHECK_URL)."
      : check.problems.length === 0
        ? "Comprobada: se restauró en una base de prueba con la estructura completa y todas las filas."
        : `ATENCIÓN: al restaurarla en una base de prueba hubo problemas: ${check.problems.slice(0, 5).join(" | ")}`,
  ];

  let destination: string;
  if (outDir) {
    await mkdir(outDir, { recursive: true });
    destination = resolve(join(outDir, fileName));
    await writeFile(destination, file, { mode: 0o600 });
  } else {
    destination = `email a ${await sendByEmail({ filename: fileName, content: file }, summary, date)}`;
  }

  // La base ya está entregada aunque la lectura o el envío de Storage falle.
  if (withStorage) {
    try {
      // Solo los envíos diarios confirmados cuentan como referencia. --out es autónomo.
      const incremental = !outDir && env("STORAGE_INCREMENTAL") === "true";
      const storage = await backupStorage(databaseUrl, passphrase, incremental ? {
        date, recipient: destination, force: env("STORAGE_FORCE_FULL") === "true",
      } : undefined);
      const { filename } = storage;
      const detail = `Storage verificado (copia ${storage.kind}): ${storage.buckets} buckets, ${storage.count} archivos vigentes. Incluidos: ${storage.changed}. Eliminados: ${storage.removed}. Descarga de objetos: ${storage.downloaded} bytes.`;
      if (outDir) await writeFile(join(outDir, filename), storage.file, { mode: 0o600 });
      else {
        const instructions = storage.sources.length ? [
          "Para recuperar esta fecha guarda este adjunto y los siguientes archivos completos en la misma carpeta de Descargas:",
          ...storage.sources,
        ] : ["Este respaldo permite recuperar todos los archivos de esta fecha por sí solo."];
        await sendByEmail({ filename, content: storage.file }, [detail, ...instructions], date);
        console.info(`Storage ${storage.kind}: ${storage.downloaded} bytes descargados de objetos.`);
        try {
          await storage.commit();
        } catch {
          throw new BackupError("Ambas copias enviadas. Falló el registro del inventario. La siguiente repetirá los cambios.", true);
        }
      }
      summary.push(detail);
      totalBytes += storage.file.length;
    } catch (error) {
      if (error instanceof BackupError && error.delivered) throw error;
      throw new BackupError("SQL entregado, pero falló la copia o el envío de Storage. Revisa permisos, conexión y tamaño. Repite la copia.", true);
    }
  }

  // Registro público: sólo el tamaño, el resultado y los mensajes de psql (nombres de objetos, sin datos).
  const verdict = check === null ? "sin comprobar" : check.problems.length === 0 ? "restauración comprobada" : "restauración con PROBLEMAS";
  console.info(`Copia de seguridad: ${formatSize(totalBytes)} cifrada · ${verdict} · ${Date.now() - started} ms`);
  if (outDir) console.info(`Guardada en ${destination}`);
  for (const line of [...(check?.problems ?? []), ...(check?.warnings ?? []).map((warning) => `(esperable) ${warning}`)].slice(0, 10)) {
    console.info(`  - ${line}`);
  }
  // La copia se entrega igual (mejor una copia con un defecto que ninguna), pero el trabajo falla y avisa.
  if (check && check.problems.length > 0) {
    throw new BackupError(
      `La copia se ${outDir ? "guardó" : "envió"}, pero al restaurarla en una base de prueba hubo problemas: ${check.problems.slice(0, 5).join(" | ")}`,
      true,
    );
  }
  await recordBackup(recordUrl(), { ok: true, sizeBytes: totalBytes, error: "" });
  await notify({
    title: "Agenda360: copia de seguridad hecha",
    message: [
      ...summary,
      `Destino: ${outDir ? "archivo local" : destination}.`,
      ...(databaseFull
        ? ["", `La base pasa de ${DATABASE_WARN_MB} MB: conviene revisar qué ocupa espacio o pasar a un plan de pago de Supabase antes de llegar a ${DATABASE_LIMIT_MB} MB.`]
        : []),
    ].join("\n"),
    priority: databaseFull ? 4 : 2,
    tags: ["floppy_disk"],
  });
}

if (import.meta.main) {
  try {
    await main();
  } catch (error) {
    const reason = scrub(error instanceof Error ? error.message : String(error));
    console.error(`✗ ${reason}`);
    const delivered = error instanceof BackupError && error.delivered;
    await recordBackup(recordUrl(), { ok: false, sizeBytes: null, error: reason });
    await notify({
      title: delivered ? "Agenda360: la copia de seguridad tiene problemas" : "Agenda360: la copia de seguridad falló",
      message: `${reason}\n\n${delivered ? "" : "Hoy no hay copia nueva. "}Revisa la ejecución en GitHub → Actions → Copia de seguridad.`,
      priority: 5,
      tags: ["rotating_light"],
    }).catch((notifyError) => console.error("No se pudo avisar por ntfy:", scrub(String(notifyError))));
    process.exitCode = 1;
  }
}
