import { randomUUID } from "node:crypto";
import { readFileSync, rmSync } from "node:fs";
import { appendFile, mkdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import type { WhatsAppTeamTarget } from "../../core/config.ts";

/**
 * Cómo habla el WhatsApp del equipo con WhatsApp (spec 071): Baileys «a ratos», como el prototipo del 2026-12-22. Cada
 * pasada abre la sesión guardada, se conecta, recibe lo que llegó mientras estaba desconectado, envía y se desconecta
 * (nunca cierra la sesión, salvo al desvincular). Baileys se carga sólo aquí, al conectar: la API no lo usa.
 *
 * En las pruebas, un WhatsApp falso en una carpeta (WHATSAPP_TEAM_FAKE_DIR): lo enviado queda en `enviados.jsonl`, lo
 * recibido se lee de `entrantes.json` (y `al-cerrar.json`, lo que llega al cerrar), `modo` simula fallos («vence», «desvinculado», «bloqueado», «caido», «falla-envio»,
 * «restringido», «se-cae») y `emparejar` es el código escrito en el celular.
 */

/** Un mensaje que llegó al chip: el número que lo mandó (null si no se pudo saber) y su texto ("" si no es texto). */
export interface IncomingMessage {
  /** El de WhatsApp: si lo reenvía, llega con el mismo. */
  id: string;
  phone: string | null;
  text: string;
  /** Cuándo se escribió (epoch en segundos). */
  at: number;
  /** El botón que tocó (spec 077). */
  buttonId?: string;
  /** El mensaje que citó al responder. */
  quotedId?: string;
}

/** Un botón de respuesta de un mensaje. */
export interface ReplyButton {
  id: string;
  text: string;
}

export interface TeamConnection {
  /** Lo que llegó desde la última llamada (lo de mientras estaba desconectado entra al conectar). */
  takeReceived(): IncomingMessage[];
  /** La dirección de WhatsApp de un número, o null si ese número no tiene WhatsApp. */
  addressOf(phone: string): Promise<string | null>;
  /** Envía el texto, con sus botones si lleva. Devuelve el id que le dio WhatsApp. */
  send(address: string, text: string, buttons?: ReplyButton[]): Promise<string | null>;
  /** Se cortó: ya no llega ni sale nada. */
  isClosed(): boolean;
  /** La sesión como está ahora, para guardarla. */
  session(): string;
  close(): Promise<void>;
  /** Cierra el dispositivo en WhatsApp («Desvincular»). */
  logout(): Promise<void>;
}

/** `code`: el motivo que da WhatsApp al rechazar la conexión (null si no respondió). */
export type OpenResult =
  | { ok: true; connection: TeamConnection }
  | { ok: false; reason: "logged_out" | "blocked" | "unreachable"; code: number | null };

/**
 * WhatsApp no deja entrar a la cuenta: suspendida por un tiempo (402), bloqueada en el celular (403) o dada de baja (406).
 * Un bloqueo también puede llegar como sesión cerrada (401).
 */
const BLOCKED_CODES = new Set([402, 403, 406]);
/** El rechazo de un mensaje porque la cuenta está restringida: no puede empezar chats nuevos. */
const RESTRICTED_CODE = "463";

/** WhatsApp recibió el mensaje y lo rechazó. `restricted`: por una restricción de la cuenta (no se reintenta). */
export class SendRejected extends Error {
  readonly restricted: boolean;
  constructor(code: string) {
    super("send_rejected");
    this.name = `SendRejected ${code}`;
    this.restricted = code === RESTRICTED_CODE;
  }
}

/** La vinculación no terminó: «codigo_vencido», «sin_conexion»… (sin datos). */
export class LinkFailed extends Error {
  readonly reason: string;
  constructor(reason: string) {
    super(reason);
    this.reason = reason;
  }
}

/** La conexión se cerró a mitad de la pasada: lo que queda sale en la próxima, sin gastar intentos. */
export class ConnectionClosed extends Error {
  constructor() {
    super("conexión cerrada");
  }
}

export interface TeamTransport {
  /** Vincula el chip: `onCode` recibe el código de 8 letras; devuelve la sesión nueva. Lanza LinkFailed. */
  link(phone: string, options: { onCode: (code: string) => Promise<void>; deadline: number }): Promise<string>;
  open(session: string, options: { deadline: number }): Promise<OpenResult>;
  /** La pausa antes de cada mensaje, para no parecer un envío masivo. */
  gapMs(): number;
}

export function teamTransport(target: WhatsAppTeamTarget): TeamTransport {
  return target.fakeDir ? fakeTransport(target.fakeDir) : baileysTransport();
}

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/* ------------------------------------------------------------------------------ WhatsApp falso -- */

function fakeTransport(dir: string): TeamTransport {
  const file = (name: string) => join(dir, name);
  const read = (name: string) => readFile(file(name), "utf8").catch(() => "");
  const mode = async () => (await read("modo")).trim();
  return {
    gapMs: () => 0,
    async link(phone, { onCode, deadline }) {
      await mkdir(dir, { recursive: true });
      await onCode("PRUEBA12");
      if ((await mode()) === "vence") throw new LinkFailed("codigo_vencido");
      while (Date.now() < deadline) {
        if (await read("emparejar")) {
          await rm(file("emparejar"), { force: true });
          return JSON.stringify({ falso: true, phone, passes: 0 });
        }
        await sleep(100);
      }
      throw new LinkFailed("codigo_vencido");
    },
    async open(session) {
      const current = await mode();
      if (current === "desvinculado") return { ok: false, reason: "logged_out", code: 401 };
      if (current === "bloqueado") return { ok: false, reason: "blocked", code: 403 };
      if (current === "caido") return { ok: false, reason: "unreachable", code: null };
      const state = JSON.parse(session) as { passes: number };
      state.passes++;
      // Se lee cada vez: con la conexión abierta también llegan mensajes (spec 077).
      const arrived = (): IncomingMessage[] => {
        let written: (Partial<IncomingMessage> & { text: string })[];
        try {
          written = JSON.parse(readFileSync(file("entrantes.json"), "utf8")) as typeof written;
        } catch {
          return [];
        }
        rmSync(file("entrantes.json"), { force: true });
        return written.map((message) => ({ id: randomUUID(), phone: null, at: Math.floor(Date.now() / 1000), ...message }));
      };
      const without = (await read("sin-whatsapp")).split(/\s+/).filter(Boolean);
      return {
        ok: true,
        connection: {
          takeReceived: arrived,
          isClosed: () => false,
          addressOf: async (phone) => (without.includes(phone) ? null : phone),
          send: async (address, text, buttons) => {
            if ((await mode()) === "falla-envio") throw new Error("envío falso fallido");
            if ((await mode()) === "se-cae") throw new ConnectionClosed();
            if ((await mode()) === "restringido") throw new SendRejected(RESTRICTED_CODE);
            const id = randomUUID();
            await appendFile(file("enviados.jsonl"), `${JSON.stringify({ phone: address, text, ...(buttons && { id, buttons }) })}\n`);
            return id;
          },
          session: () => JSON.stringify(state),
          // Lo de `al-cerrar.json` llega justo mientras se cierra.
          close: () => rename(file("al-cerrar.json"), file("entrantes.json")).catch(() => undefined),
          logout: () => writeFile(file("cerrada"), "1"),
        },
      };
    },
  };
}

/* ----------------------------------------------------------------------------- Baileys de verdad -- */

type Baileys = typeof import("baileys");
type WASocket = ReturnType<Baileys["default"]>;
type WAMessage = import("baileys").WAMessage;

/** Sin registros de Baileys: llevan números y el registro del cron es público. */
const silent = {
  level: "silent",
  child: () => silent,
  trace: () => undefined,
  debug: () => undefined,
  info: () => undefined,
  warn: () => undefined,
  error: () => undefined,
};

/** Lo que se guarda: las credenciales, las claves de Signal y los últimos enviados (WhatsApp puede pedir reenviarlos). */
interface SessionData {
  creds: import("baileys").AuthenticationCreds;
  keys: Record<string, Record<string, unknown>>;
  sent: Record<string, unknown>;
}

const SENT_KEPT = 50;

function sessionStore(baileys: Baileys, serialized: string | null) {
  const { BufferJSON, initAuthCreds, proto } = baileys;
  const data: SessionData = serialized
    ? (JSON.parse(serialized, BufferJSON.reviver) as SessionData)
    : { creds: initAuthCreds(), keys: {}, sent: {} };
  data.sent ??= {};
  const keys = {
    async get(type: string, ids: string[]) {
      const out: Record<string, unknown> = {};
      for (const id of ids) {
        let value = data.keys[type]?.[id];
        if (type === "app-state-sync-key" && value) value = proto.Message.AppStateSyncKeyData.fromObject(value as object);
        if (value !== undefined) out[id] = value;
      }
      return out;
    },
    async set(changes: Record<string, Record<string, unknown>>) {
      for (const type of Object.keys(changes)) {
        data.keys[type] ??= {};
        for (const [id, value] of Object.entries(changes[type]!)) {
          if (value) data.keys[type]![id] = value;
          else delete data.keys[type]![id];
        }
      }
    },
  };
  return {
    data,
    auth: { creds: data.creds, keys } as unknown as import("baileys").AuthenticationState,
    serialize: () => JSON.stringify(data, BufferJSON.replacer),
    remember(message: WAMessage | undefined) {
      if (!message?.key.id) return;
      data.sent[message.key.id] = message.message;
      const ids = Object.keys(data.sent);
      for (const id of ids.slice(0, Math.max(0, ids.length - SENT_KEPT))) delete data.sent[id];
    },
  };
}

type Store = ReturnType<typeof sessionStore>;

/** Lo que se contesta: texto, fotos, audios… No las reacciones, los avisos del sistema ni lo de grupos o estados. */
const ANSWERED_TYPES = new Set([
  "conversation",
  "extendedTextMessage",
  "imageMessage",
  "videoMessage",
  "audioMessage",
  "documentMessage",
  "stickerMessage",
  "contactMessage",
  "locationMessage",
  "buttonsResponseMessage",
]);
/** Lo recibido hace más de 2 días no se contesta. */
const RECEIVED_MAX_AGE_S = 2 * 24 * 3600;

const userOf = (jid: string | null | undefined) => jid?.split("@")[0]?.split(":")[0] ?? "";

async function incomingOf(baileys: Baileys, sock: WASocket, message: WAMessage): Promise<IncomingMessage | null> {
  const jid = message.key.remoteJid ?? "";
  if (message.key.fromMe || !(jid.endsWith("@s.whatsapp.net") || jid.endsWith("@lid")) || !message.message) return null;
  // Lo que llega dentro de otro (mensajes que desaparecen, «ver una vez») se lee igual.
  const content = baileys.normalizeMessageContent(message.message) ?? message.message;
  const type = baileys.getContentType(content);
  if (!type || !ANSWERED_TYPES.has(type)) return null;
  if (Number(message.messageTimestamp ?? 0) < Date.now() / 1000 - RECEIVED_MAX_AGE_S) return null;
  const pressed = content.buttonsResponseMessage;
  const text = content.conversation ?? content.extendedTextMessage?.text ?? pressed?.selectedDisplayText ?? "";
  const quotedId = (pressed ?? content.extendedTextMessage)?.contextInfo?.stanzaId;
  let phone: string | null = null;
  if (jid.endsWith("@s.whatsapp.net")) phone = userOf(jid);
  else if (message.key.remoteJidAlt?.endsWith("@s.whatsapp.net")) phone = userOf(message.key.remoteJidAlt);
  else phone = userOf(await sock.signalRepository.lidMapping.getPNForLID(jid).catch(() => null)) || null;
  return {
    id: message.key.id ?? "",
    phone,
    text,
    at: Number(message.messageTimestamp ?? 0),
    ...(pressed?.selectedButtonId && { buttonId: pressed.selectedButtonId }),
    ...(quotedId && { quotedId }),
  };
}

/** Abre el socket y espera «open» (o el cierre, o `deadline`). */
async function connect(
  baileys: Baileys,
  store: Store,
  options: { deadline: number; onQr?: (sock: WASocket) => Promise<void> },
): Promise<{ sock: WASocket; received: IncomingMessage[]; open: boolean; code: number | null }> {
  const sock = baileys.default({
    auth: store.auth,
    logger: silent as never,
    browser: baileys.Browsers.macOS("Agenda360"),
    // Como una pasada: sin aparecer «en línea» ni pedir todo el historial. La sincronización inicial sí (trae las
    // equivalencias de número y LID; sin ella Baileys avisa de sesiones inestables: prueba del 2026-12-22).
    markOnlineOnConnect: false,
    syncFullHistory: false,
    getMessage: async (key) => store.data.sent[key.id ?? ""] as never,
  });
  const received: IncomingMessage[] = [];
  // Desde antes de «open»: lo que llegó mientras estaba desconectado puede entrar al conectar.
  sock.ev.process(async (events) => {
    for (const message of events["messages.upsert"]?.messages ?? []) {
      const incoming = await incomingOf(baileys, sock, message).catch(() => null);
      if (incoming) received.push(incoming);
    }
  });
  const outcome = await new Promise<{ open: boolean; code: number | null }>((resolve) => {
    const timer = setTimeout(() => resolve({ open: false, code: null }), Math.max(0, options.deadline - Date.now()));
    let asked = false;
    sock.ev.on("connection.update", (update) => {
      if (update.qr && options.onQr && !asked) {
        asked = true;
        options.onQr(sock).catch(() => {
          clearTimeout(timer);
          resolve({ open: false, code: null });
        });
      }
      if (update.connection === "open") {
        clearTimeout(timer);
        resolve({ open: true, code: null });
      }
      if (update.connection === "close") {
        clearTimeout(timer);
        const error = update.lastDisconnect?.error as { output?: { statusCode?: number } } | undefined;
        resolve({ open: false, code: error?.output?.statusCode ?? null });
      }
    });
  });
  if (!outcome.open) sock.end(undefined);
  return { sock, received, ...outcome };
}

/** Tras conectar, lo que llegó mientras estaba desconectado entra en los primeros segundos. */
const SETTLE_MS = 4_000;
/** Tras vincular, la sincronización inicial (sin ella, cada conexión espera 20 s y se pierden los mensajes recibidos). */
const FIRST_SYNC_MS = 25_000;
/** Lo que espera la confirmación del servidor de cada mensaje enviado. */
const ACK_MS = 8_000;

function baileysTransport(): TeamTransport {
  return {
    // De 2 a 4 s, como una persona.
    gapMs: () => 2_000 + Math.floor(Math.random() * 2_000),
    async link(phone, { onCode, deadline }) {
      const baileys = await import("baileys");
      const store = sessionStore(baileys, null);
      let codeGiven = false;
      // Tras vincular, WhatsApp pide reiniciar la conexión (515): se reconecta.
      for (let attempt = 0; attempt < 3; attempt++) {
        const { sock, open, code } = await connect(baileys, store, {
          deadline,
          onQr: async (socket) => {
            const pairing = await socket.requestPairingCode(phone);
            codeGiven = true;
            await onCode(pairing);
          },
        });
        if (open) {
          await sleep(FIRST_SYNC_MS);
          sock.end(undefined);
          await sleep(500);
          return store.serialize();
        }
        if (code !== baileys.DisconnectReason.restartRequired) throw new LinkFailed(codeGiven ? "codigo_vencido" : "sin_conexion");
      }
      throw new LinkFailed("no_termino");
    },
    async open(session, { deadline }) {
      const baileys = await import("baileys");
      const store = sessionStore(baileys, session);
      if (!store.data.creds.registered) return { ok: false, reason: "logged_out", code: null };
      const { sock, received, open, code } = await connect(baileys, store, { deadline: Math.min(deadline, Date.now() + 30_000) });
      if (!open) {
        if (code === baileys.DisconnectReason.loggedOut) return { ok: false, reason: "logged_out", code };
        return { ok: false, reason: code !== null && BLOCKED_CODES.has(code) ? "blocked" : "unreachable", code };
      }
      let closed = false;
      sock.ev.on("connection.update", (update) => {
        if (update.connection === "close") closed = true;
      });
      await sleep(SETTLE_MS);
      return {
        ok: true,
        connection: {
          takeReceived: () => received.splice(0, received.length),
          isClosed: () => closed,
          async addressOf(phone) {
            const [result] = (await sock.onWhatsApp(phone)) ?? [];
            return result?.exists ? result.jid : null;
          },
          async send(address, text, buttons) {
            if (closed) throw new ConnectionClosed();
            const message = await sock.sendMessage(address, buttons ? { replyButtons: { body: text, buttons } } : { text });
            store.remember(message);
            // Se espera la confirmación del servidor (como mucho unos segundos): así el siguiente no se adelanta. Si lo
            // rechaza, no salió.
            const { ERROR, SERVER_ACK } = baileys.proto.WebMessageInfo.Status;
            await new Promise<void>((resolve, reject) => {
              const done = (rejectedWith?: string) => {
                clearTimeout(timer);
                sock.ev.off("messages.update", onUpdate);
                if (rejectedWith === undefined) resolve();
                else reject(new SendRejected(rejectedWith));
              };
              const onUpdate = (
                updates: { key: { id?: string | null }; update: { status?: number | null; messageStubParameters?: string[] | null } }[],
              ) => {
                for (const { key, update } of updates) {
                  if (key.id !== message?.key.id || update.status == null) continue;
                  if (update.status === ERROR) return done(update.messageStubParameters?.[0] ?? "");
                  if (update.status >= SERVER_ACK) return done();
                }
              };
              const timer = setTimeout(() => done(), ACK_MS);
              sock.ev.on("messages.update", onUpdate);
            });
            return message?.key.id ?? null;
          },
          session: () => store.serialize(),
          async close() {
            await sleep(1_500);
            sock.end(undefined);
            await sleep(500);
          },
          async logout() {
            await sock.logout().catch(() => undefined);
          },
        },
      };
    },
  };
}
