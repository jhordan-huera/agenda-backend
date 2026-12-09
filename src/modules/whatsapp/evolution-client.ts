import { config, type WhatsAppTarget } from "../../core/config.ts";

/**
 * Las llamadas al servidor de WhatsApp (Evolution API 2.3.8, ver specs/060-recordatorios-whatsapp/research.md):
 * el estado de la conexión, el número conectado y el envío de un texto. Sin librerías: `fetch` de Node, con la
 * cabecera `apikey` (el token de la instancia) y 15 s de tope. Nunca escribe en el registro el teléfono ni el texto.
 */

const TIMEOUT_MS = 15_000;
/** «escribiendo…» antes de cada mensaje, como una persona. */
const TYPING_MS = 1_200;

/** Por qué no salió un mensaje. */
export type SendFailure =
  /** El número no tiene WhatsApp: no se reintenta. */
  | "no_whatsapp"
  /** La clave no vale: lo arregla el dueño. */
  | "unauthorized"
  /** El servidor no respondió o respondió con un error: se reintenta en la pasada siguiente. */
  | "unreachable";

export type SendResult = { ok: true } | { ok: false; error: SendFailure };

async function call(target: WhatsAppTarget, method: "GET" | "POST", path: string, body?: unknown): Promise<Response> {
  return fetch(`${target.url}${path}`, {
    method,
    headers: { apikey: target.apiKey, ...(body === undefined ? {} : { "Content-Type": "application/json" }) },
    body: body === undefined ? undefined : JSON.stringify(body),
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
}

const instancePath = (target: WhatsAppTarget) => encodeURIComponent(target.instance);

/**
 * ¿Puede enviar el número? `connected` sólo con el estado `open` de Evolution; `connecting` (reconectando) y
 * `close` cuentan como desconectado, igual que un servidor que no responde.
 */
export async function connectionState(target: WhatsAppTarget | null = config.whatsapp): Promise<"connected" | "disconnected" | "unconfigured"> {
  if (!target) return "unconfigured";
  try {
    const response = await call(target, "GET", `/instance/connectionState/${instancePath(target)}`);
    if (!response.ok) return "disconnected";
    const body = (await response.json()) as { instance?: { state?: unknown } };
    return body.instance?.state === "open" ? "connected" : "disconnected";
  } catch {
    return "disconnected";
  }
}

/** Los dígitos del número conectado («593…»), de `ownerJid`; "" si no se pudo saber. */
export async function connectedNumber(target: WhatsAppTarget | null = config.whatsapp): Promise<string> {
  if (!target) return "";
  try {
    const response = await call(target, "GET", `/instance/fetchInstances?instanceName=${instancePath(target)}`);
    if (!response.ok) return "";
    const rows = (await response.json()) as unknown;
    const list = Array.isArray(rows) ? rows : [rows];
    // Evolution 2.x devuelve las filas de la tabla instance (name, ownerJid…); las 1.x, { instance: { … } }.
    for (const row of list as Array<Record<string, unknown> | null>) {
      const instance = (row?.instance as Record<string, unknown> | undefined) ?? row;
      const name = instance?.name ?? instance?.instanceName;
      const owner = instance?.ownerJid ?? instance?.owner;
      if (name === target.instance && typeof owner === "string") return owner.split("@")[0].replace(/\D/g, "");
    }
    return "";
  } catch {
    return "";
  }
}

/**
 * Envía un texto a `phone` (sólo dígitos, con el código del país). Fuera de producción va a `redirectTo` (ver
 * config.whatsapp). Un 400 que dice `exists: false` es un número sin WhatsApp.
 */
export async function sendText(phone: string, text: string, target: WhatsAppTarget | null = config.whatsapp): Promise<SendResult> {
  if (!target) return { ok: false, error: "unreachable" };
  try {
    const response = await call(target, "POST", `/message/sendText/${instancePath(target)}`, {
      number: target.redirectTo ?? phone,
      text,
      delay: TYPING_MS,
      linkPreview: false,
    });
    if (response.ok) return { ok: true };
    if (response.status === 401 || response.status === 403) return { ok: false, error: "unauthorized" };
    const body = await response.text().catch(() => "");
    if (response.status === 400 && /"exists"\s*:\s*false/.test(body)) return { ok: false, error: "no_whatsapp" };
    return { ok: false, error: "unreachable" };
  } catch {
    return { ok: false, error: "unreachable" };
  }
}
