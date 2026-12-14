/**
 * Pruebas de integración: levantan la API contra una base de datos PostgreSQL DESECHABLE,
 * cargan los datos demo antes de cada suite (tests/*.test.*) y arrancan un servidor nuevo
 * para cada una (así los límites por IP empiezan de cero).
 *
 *   npm test                  # todas las suites
 *   npm test -- cedula cron   # sólo las que contienen esos nombres
 *
 * Base de datos: TEST_DATABASE_URL o, si no está, un PostgreSQL temporal creado con initdb
 * (en macOS: brew install postgresql@16). Nunca lee .env ni usa DATABASE_URL: la carga de
 * datos demo BORRA todas las tablas.
 */
import { execFileSync, spawn, type ChildProcess } from "node:child_process";
import { randomBytes } from "node:crypto";
import { mkdtempSync, readdirSync, rmSync } from "node:fs";
import { createServer as createHttpServer, type ServerResponse } from "node:http";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { delimiter, join } from "node:path";
import { generateVapidKeys } from "../src/core/web-push.ts";
import { findPostgresBin } from "./postgres-bin.ts";

const ROOT = new URL("..", import.meta.url).pathname;
const filters = process.argv.slice(2);

function freePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const server = createServer();
    server.once("error", reject);
    server.listen(0, "127.0.0.1", () => {
      const { port } = server.address() as { port: number };
      server.close(() => resolve(port));
    });
  });
}

const run = (command: string, args: string[], env: NodeJS.ProcessEnv) =>
  execFileSync(command, args, { cwd: ROOT, env, stdio: ["ignore", "pipe", "pipe"], encoding: "utf8" });

const pgBin = findPostgresBin();
let tempCluster: { dir: string } | null = null;
let databaseUrl = process.env.TEST_DATABASE_URL;

if (databaseUrl) {
  if (/supabase/i.test(databaseUrl) || databaseUrl === process.env.DATABASE_URL) {
    console.error("TEST_DATABASE_URL apunta a una base real: las pruebas borran todas las tablas. Usa una desechable.");
    process.exit(1);
  }
} else {
  if (!pgBin) {
    console.error("No encontré PostgreSQL (initdb). Instálalo (brew install postgresql@16) o define TEST_DATABASE_URL.");
    process.exit(1);
  }
  const dir = mkdtempSync(join(tmpdir(), "agendo-test-"));
  const port = await freePort();
  run(join(pgBin, "initdb"), ["-D", join(dir, "data"), "-U", "postgres", "--auth=trust", "-E", "UTF8", "--locale=C"], process.env);
  // Sin socket Unix: la ruta de la carpeta temporal puede superar el límite de longitud.
  run(join(pgBin, "pg_ctl"), ["-D", join(dir, "data"), "-o", `-p ${port} -c unix_socket_directories=''`, "-l", join(dir, "log"), "-w", "start"], process.env);
  run(join(pgBin, "createdb"), ["-h", "127.0.0.1", "-p", String(port), "-U", "postgres", "agenda_test"], process.env);
  tempCluster = { dir };
  databaseUrl = `postgresql://postgres@127.0.0.1:${port}/agenda_test`;
}

/**
 * Un Sentry de prueba (spec 044): guarda los sobres que envía la API. Las pruebas los leen con GET
 * /recibidos, los borran con DELETE /recibidos y con POST /modo («colgado» o «normal») hacen que deje de
 * responder, para comprobar que la API no lo espera.
 */
const sentryInbox: { auth: string; body: string }[] = [];
let sentryHangs = false;
const hanging = new Set<ServerResponse>();
const fakeSentry = createHttpServer((req, res) => {
  let body = "";
  req.on("data", (chunk) => (body += String(chunk)));
  req.on("end", () => {
    if (req.method === "POST" && req.url?.endsWith("/envelope/")) {
      sentryInbox.push({ auth: String(req.headers["x-sentry-auth"] ?? ""), body });
      if (sentryHangs) {
        hanging.add(res);
        return;
      }
      res.writeHead(200, { "Content-Type": "application/json" }).end("{}");
    } else if (req.url === "/recibidos" && req.method === "GET") {
      res.writeHead(200, { "Content-Type": "application/json" }).end(JSON.stringify(sentryInbox));
    } else if (req.url === "/recibidos" && req.method === "DELETE") {
      sentryInbox.length = 0;
      res.writeHead(204).end();
    } else if (req.url === "/modo" && req.method === "POST") {
      sentryHangs = body.trim() === "colgado";
      if (!sentryHangs) for (const waiting of hanging) waiting.writeHead(200).end("{}");
      if (!sentryHangs) hanging.clear();
      res.writeHead(204).end();
    } else {
      res.writeHead(404).end();
    }
  });
});
const sentryPort = await freePort();
await new Promise<void>((resolve) => fakeSentry.listen(sentryPort, "127.0.0.1", resolve));
fakeSentry.unref();

/**
 * Un Evolution API falso (spec 060), para los recordatorios por WhatsApp: responde el estado, el número y los envíos
 * con la clave de prueba, y guarda cada mensaje. Las pruebas lo leen con GET /recibidos, lo vacían con DELETE
 * /recibidos, con POST /modo («normal», «cerrado», «caido» o «sin-envio»: conectado, pero los envíos fallan) cambian el
 * estado de la conexión y con POST /sin-whatsapp (un número) hacen que ese número no tenga WhatsApp.
 */
const evolutionKey = randomBytes(24).toString("hex");
const evolutionInstance = "agenda360-pruebas";
const evolutionInbox: { apikey: string; number: string; text: string }[] = [];
const withoutWhatsApp = new Set<string>();
let evolutionMode = "normal";
const fakeEvolution = createHttpServer((req, res) => {
  let body = "";
  req.on("data", (chunk) => (body += String(chunk)));
  req.on("end", () => {
    const url = req.url ?? "";
    const json = (status: number, value: unknown) => res.writeHead(status, { "Content-Type": "application/json" }).end(JSON.stringify(value));
    if (url === "/recibidos") {
      if (req.method === "DELETE") evolutionInbox.length = 0;
      return req.method === "DELETE" ? res.writeHead(204).end() : json(200, evolutionInbox);
    }
    if (url === "/modo" && req.method === "POST") {
      evolutionMode = body.trim();
      return res.writeHead(204).end();
    }
    if (url === "/sin-whatsapp" && req.method === "POST") {
      withoutWhatsApp.add(body.trim());
      return res.writeHead(204).end();
    }
    if (evolutionMode === "caido") return json(502, { error: "Bad Gateway" });
    if (req.headers.apikey !== evolutionKey) return json(401, { status: 401, error: "Unauthorized" });
    if (req.method === "GET" && url === `/instance/connectionState/${evolutionInstance}`) {
      return json(200, { instance: { instanceName: evolutionInstance, state: evolutionMode === "cerrado" ? "close" : "open" } });
    }
    if (req.method === "GET" && url === `/instance/fetchInstances?instanceName=${evolutionInstance}`) {
      return json(200, [{ name: evolutionInstance, ownerJid: "593990000000@s.whatsapp.net", connectionStatus: "open" }]);
    }
    if (req.method === "POST" && url === `/message/sendText/${evolutionInstance}`) {
      if (evolutionMode === "sin-envio") return json(500, { status: 500, error: "Internal Server Error" });
      const message = JSON.parse(body) as { number: string; text: string };
      if (withoutWhatsApp.has(message.number)) {
        return json(400, { status: 400, error: "Bad Request", response: { message: [{ jid: `${message.number}@s.whatsapp.net`, exists: false, number: message.number }] } });
      }
      evolutionInbox.push({ apikey: String(req.headers.apikey), number: message.number, text: message.text });
      return json(201, { key: { id: randomBytes(8).toString("hex"), fromMe: true } });
    }
    json(404, { status: 404, error: "Not Found" });
  });
});
const evolutionPort = await freePort();
await new Promise<void>((resolve) => fakeEvolution.listen(evolutionPort, "127.0.0.1", resolve));
fakeEvolution.unref();

/**
 * Un Telegram falso (spec 062), para los avisos al profesional: atiende la Bot API con el token de prueba y guarda cada
 * llamada (las de archivos, en multipart, con el nombre, el tipo y el tamaño del archivo, no su contenido) y el id de cada
 * mensaje enviado. Las pruebas lo leen con GET /recibidos, lo vacían con DELETE /recibidos, con POST /modo («normal»,
 * «429», «caido» o «sin-archivos»: rechaza las fotos y los documentos) cambian cómo responde y con POST /bloquear o
 * /sin-chat (un chat) hacen que ese chat responda 403 o «chat not found».
 */
const telegramToken = `${100_000 + Math.floor(Math.random() * 900_000)}:${randomBytes(24).toString("base64url")}`;
const telegramInbox: { method: string; params: Record<string, unknown>; messageId?: number }[] = [];
const telegramBlocked = new Set<string>();
const telegramGone = new Set<string>();
let telegramMode = "normal";
let telegramMessageId = 1000;
const telegramWebhook: { url: string; allowed_updates?: unknown } = { url: "" };
let telegramCommands: unknown[] = [];
const fakeTelegram = createHttpServer((req, res) => {
  const chunks: Buffer[] = [];
  req.on("data", (chunk: Buffer) => chunks.push(chunk));
  req.on("end", async () => {
    const url = req.url ?? "";
    const raw = Buffer.concat(chunks);
    const json = (status: number, value: unknown) => res.writeHead(status, { "Content-Type": "application/json" }).end(JSON.stringify(value));
    if (url === "/recibidos") {
      if (req.method === "DELETE") telegramInbox.length = 0;
      return req.method === "DELETE" ? res.writeHead(204).end() : json(200, telegramInbox);
    }
    if (req.method === "POST" && ["/modo", "/bloquear", "/sin-chat"].includes(url)) {
      const value = raw.toString().trim();
      if (url === "/modo") telegramMode = value;
      else (url === "/bloquear" ? telegramBlocked : telegramGone).add(value);
      return res.writeHead(204).end();
    }
    const match = /^\/bot([^/]+)\/(\w+)$/.exec(url);
    if (!match || match[1] !== telegramToken) return json(404, { ok: false, error_code: 404, description: "Not Found" });
    if (telegramMode === "caido") return json(502, { ok: false, error_code: 502, description: "Bad Gateway" });
    const method = match[2]!;
    let params: Record<string, unknown> = {};
    const type = String(req.headers["content-type"] ?? "");
    if (type.startsWith("multipart/form-data")) {
      const form = await new Response(raw, { headers: { "Content-Type": type } }).formData();
      for (const [name, value] of form.entries()) {
        params[name] = typeof value === "string" ? value : { fileName: value.name, type: value.type, size: value.size };
      }
    } else if (raw.length) {
      params = JSON.parse(raw.toString()) as Record<string, unknown>;
    }
    if (method === "getUpdates") return json(200, { ok: true, result: [] });
    const call: (typeof telegramInbox)[number] = { method, params };
    telegramInbox.push(call);
    if (telegramMode === "429") return json(429, { ok: false, error_code: 429, description: "Too Many Requests: retry after 7", parameters: { retry_after: 7 } });
    const chat = params.chat_id === undefined ? "" : String(params.chat_id);
    if (telegramBlocked.has(chat)) return json(403, { ok: false, error_code: 403, description: "Forbidden: bot was blocked by the user" });
    if (telegramGone.has(chat)) return json(400, { ok: false, error_code: 400, description: "Bad Request: chat not found" });
    if (telegramMode === "sin-archivos" && (method === "sendPhoto" || method === "sendDocument")) {
      return json(400, { ok: false, error_code: 400, description: "Bad Request: IMAGE_PROCESS_FAILED" });
    }
    switch (method) {
      case "getMe":
        return json(200, { ok: true, result: { id: 1, is_bot: true, username: "agenda360_pruebas_bot" } });
      case "getWebhookInfo":
        return json(200, { ok: true, result: { ...telegramWebhook, pending_update_count: 0 } });
      case "setWebhook":
        Object.assign(telegramWebhook, { url: params.url, allowed_updates: params.allowed_updates });
        return json(200, { ok: true, result: true });
      case "deleteWebhook":
        telegramWebhook.url = "";
        return json(200, { ok: true, result: true });
      case "getMyCommands":
        return json(200, { ok: true, result: telegramCommands });
      case "setMyCommands":
        telegramCommands = (params.commands as unknown[]) ?? [];
        return json(200, { ok: true, result: true });
      case "sendMessage":
      case "sendPhoto":
      case "sendDocument":
      case "copyMessage":
        call.messageId = ++telegramMessageId;
        return json(200, { ok: true, result: { message_id: call.messageId, chat: { id: Number(chat), type: "private" } } });
      default:
        return json(200, { ok: true, result: true });
    }
  });
});
const telegramPort = await freePort();
await new Promise<void>((resolve) => fakeTelegram.listen(telegramPort, "127.0.0.1", resolve));
fakeTelegram.unref();

const apiPort = await freePort();
// Avisos en el celular (spec 013): un par de claves VAPID sólo para estas pruebas.
const vapid = generateVapidKeys();
const env: NodeJS.ProcessEnv = {
  // Entorno limpio: nada de .env (Supabase, Gmail…).
  PATH: [pgBin, process.env.PATH].filter(Boolean).join(delimiter),
  HOME: process.env.HOME,
  NODE_ENV: "test",
  DATABASE_URL: databaseUrl,
  DATABASE_SSL: "false",
  PORT: String(apiPort),
  FRONTEND_URL: "http://localhost:5173",
  REMINDER_JOB_INTERVAL_MINUTES: "0",
  // Sin el paso local de las invitaciones de calendario: las pruebas lo hacen con el cron (runCron).
  CALENDAR_INVITE_JOB_INTERVAL_MINUTES: "0",
  PROXY_SECRET: randomBytes(24).toString("hex"),
  TEST_DATABASE_URL: databaseUrl,
  // Archivos de la historia clínica en una carpeta temporal (almacenamiento local).
  LOCAL_STORAGE_DIR: mkdtempSync(join(tmpdir(), "agendo-files-")),
  TEST_API_URL: `http://127.0.0.1:${apiPort}/api`,
  VAPID_PUBLIC_KEY: vapid.publicKey,
  VAPID_PRIVATE_KEY: vapid.privateKey,
  // Avisos de errores (spec 044): al Sentry de prueba de arriba.
  SENTRY_DSN: `http://prueba@127.0.0.1:${sentryPort}/1`,
  TEST_SENTRY_URL: `http://127.0.0.1:${sentryPort}`,
  // La versión que llevan los avisos (en Vercel, el commit publicado).
  VERCEL_GIT_COMMIT_SHA: "commit-de-prueba",
  // Recordatorios por WhatsApp (spec 060): al Evolution falso de arriba.
  EVOLUTION_API_URL: `http://127.0.0.1:${evolutionPort}`,
  EVOLUTION_API_KEY: evolutionKey,
  EVOLUTION_INSTANCE: evolutionInstance,
  WHATSAPP_WEBHOOK_SECRET: randomBytes(24).toString("hex"),
  TEST_EVOLUTION_URL: `http://127.0.0.1:${evolutionPort}`,
  // Avisos por Telegram (spec 062): al Telegram falso de arriba.
  TELEGRAM_BOT_TOKEN: telegramToken,
  TELEGRAM_BOT_USERNAME: "agenda360_pruebas_bot",
  TELEGRAM_WEBHOOK_SECRET: randomBytes(24).toString("hex"),
  TELEGRAM_API_URL: `http://127.0.0.1:${telegramPort}`,
  // El grupo de soporte (spec 063): un id de grupo inventado.
  TELEGRAM_SUPPORT_CHAT_ID: "-1009876543210",
  TEST_TELEGRAM_URL: `http://127.0.0.1:${telegramPort}`,
  // Para rehacer a propósito la foto de las rutas (tests/api-routes.test.ts).
  UPDATE_ROUTES: process.env.UPDATE_ROUTES,
};

let api: ChildProcess | null = null;

async function startApi(): Promise<void> {
  const output: string[] = [];
  api = spawn(process.execPath, ["src/server.ts"], { cwd: ROOT, env, stdio: ["ignore", "pipe", "pipe"] });
  api.stdout!.on("data", (chunk) => output.push(String(chunk)));
  api.stderr!.on("data", (chunk) => output.push(String(chunk)));
  for (let i = 0; i < 100; i++) {
    const healthy = await fetch(`${env.TEST_API_URL}/health`).then((res) => res.ok, () => false);
    if (healthy) return;
    if (api.exitCode !== null) break;
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  throw new Error(`La API de pruebas no arrancó:\n${output.join("")}`);
}

async function stopApi(): Promise<void> {
  const child = api;
  api = null;
  if (!child || child.exitCode !== null) return;
  await new Promise<void>((resolve) => {
    child.once("exit", () => resolve());
    child.kill("SIGTERM");
    setTimeout(() => child.kill("SIGKILL"), 5_000).unref();
  });
}

function cleanup(): void {
  api?.kill("SIGKILL");
  for (const waiting of hanging) waiting.destroy();
  fakeSentry.close();
  rmSync(env.LOCAL_STORAGE_DIR!, { recursive: true, force: true });
  if (tempCluster && pgBin) {
    try {
      run(join(pgBin, "pg_ctl"), ["-D", join(tempCluster.dir, "data"), "-m", "immediate", "stop"], process.env);
    } catch {
      // Ya estaba detenido.
    }
    rmSync(tempCluster.dir, { recursive: true, force: true });
    tempCluster = null;
  }
}

process.on("SIGINT", () => {
  cleanup();
  process.exit(130);
});

const suites = readdirSync(join(ROOT, "tests"))
  .filter((file) => /\.test\.(mjs|ts)$/.test(file))
  .filter((file) => filters.length === 0 || filters.some((filter) => file.includes(filter)))
  .sort();

const results: { suite: string; passed: boolean }[] = [];
try {
  run(process.execPath, ["src/db/migrate.ts"], env);
  for (const suite of suites) {
    console.log(`\n━━ ${suite}`);
    run(process.execPath, ["src/db/seed.ts", "--reset"], env);
    await startApi();
    const code = await new Promise<number | null>((resolve) => {
      const child = spawn(process.execPath, [join("tests", suite)], { cwd: ROOT, env, stdio: "inherit" });
      child.on("exit", resolve);
    });
    await stopApi();
    results.push({ suite, passed: code === 0 });
  }
} catch (error) {
  console.error(error instanceof Error ? error.message : error);
  results.push({ suite: "(preparación)", passed: false });
} finally {
  cleanup();
}

const failed = results.filter((result) => !result.passed);
console.log(`\n${results.length - failed.length} de ${results.length} suites pasaron.`);
for (const { suite } of failed) console.log(`  ✗ ${suite}`);
process.exitCode = failed.length || results.length === 0 ? 1 : 0;
