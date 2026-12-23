import { z } from "zod";
import { config } from "../../core/config.ts";
import { AppError } from "../../core/http/errors.ts";
import type { ProspectOp, ProspectsSheet } from "../../shared/types/index.ts";
import { OLDEST_SCRIPT_VERSION, SCRIPT_VERSION } from "./google-script.ts";

/**
 * La llamada al código de la hoja de Google (spec 076). Sólo a direcciones de Google Apps Script: el enlace lo escribe una
 * persona y no debe servir para que la API llame a otro sitio. Google responde con una redirección a su otro dominio, que
 * también se comprueba.
 */

const TIMEOUT_MS = 25_000;
/** Lo más grande que se acepta de respuesta (unos 5.000 negocios con su historial). */
const MAX_RESPONSE_CHARS = 8_000_000;

const PATH = /^\/(?:a\/macros\/[\w.-]+|macros)\/s\/[\w-]{20,200}\/exec$/;
const ANSWER_HOST = "script.googleusercontent.com";

/** El enlace de la aplicación web, limpio; null si no lo es. En las pruebas, el Google falso de GOOGLE_SCRIPT_TEST_URL. */
export function scriptUrl(raw: string): string | null {
  let url: URL;
  try {
    url = new URL(raw.trim());
  } catch {
    return null;
  }
  const trusted = config.googleScriptTestUrl ? url.origin === config.googleScriptTestUrl : url.origin === "https://script.google.com";
  return trusted && PATH.test(url.pathname) ? url.origin + url.pathname : null;
}

const text = z.string().max(5_000).catch("");
const answerSchema = z.object({
  ok: z.literal(true),
  version: z.number(),
  url: z.string().max(500),
  tabs: z.array(
    z.object({
      type: text,
      prospects: z.array(z.object({ name: text, zone: text, phone: text, website: text, status: text, nextStep: text, nextDate: text, notes: text })),
    }),
  ),
  history: z.array(z.object({ date: text, name: text, what: text, detail: text })),
});

const REVIEW = "Revisa que en la implementación diga «Ejecutar como: Yo» y «Quién tiene acceso: Cualquier persona».";
const ERRORS: Record<string, string> = {
  clave: "La hoja tiene el código de otra conexión. Pega el código nuevo en Apps Script y publícalo otra vez.",
  ocupada: "La hoja está ocupada con otro cambio. Inténtalo de nuevo en unos segundos.",
  pedido: "El enlace de tu hoja sigue con el código anterior. Pega el nuevo y publícalo con el lápiz, eligiendo «Nueva versión»: con «Nueva implementación» sale otro enlace.",
  falla: "La hoja no pudo hacer el cambio. Inténtalo de nuevo; si sigue igual, revisa que no esté protegida.",
};

const unavailable = (message: string) => new AppError("unavailable", message);

async function request(url: string, body: string): Promise<string> {
  const signal = AbortSignal.timeout(TIMEOUT_MS);
  try {
    let response = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body, redirect: "manual", signal });
    if (response.status >= 300 && response.status < 400) {
      const next = new URL(response.headers.get("location") ?? "", url);
      await response.body?.cancel().catch(() => undefined);
      // A la página de entrar: la aplicación no quedó para «Cualquier persona».
      if (next.hostname !== ANSWER_HOST && next.origin !== config.googleScriptTestUrl) throw unavailable(`Google pide iniciar sesión para usar la hoja. ${REVIEW}`);
      response = await fetch(next, { redirect: "error", signal });
    }
    if (response.status === 404) throw unavailable("Google no encuentra ese enlace. Cópialo otra vez de Implementar → Administrar las implementaciones.");
    if (response.status === 401 || response.status === 403) throw unavailable(`Google no deja usar la hoja. ${REVIEW}`);
    const answer = await response.text();
    if (!response.ok || answer.length > MAX_RESPONSE_CHARS) throw unavailable("Google no respondió bien. Inténtalo de nuevo en un momento.");
    return answer;
  } catch (error) {
    if (error instanceof AppError) throw error;
    throw unavailable("No se pudo conectar con la hoja de Google. Inténtalo de nuevo en un momento.");
  }
}

/** Los estados con su color, para la lista de la celda. */
type SheetStatuses = [name: string, color: string | null][];
export type SheetRequest = { accion: "leer" } | { accion: "cambiar"; cambios: ProspectOp[]; estados: SheetStatuses } | { accion: "estados"; estados: SheetStatuses };

/** Hace lo que se pide en la hoja y la lee después. */
export async function callSheet(connection: { url: string; key: string }, what: SheetRequest): Promise<ProspectsSheet> {
  const answer = await request(connection.url, JSON.stringify({ clave: connection.key, ...what }));
  let data: unknown;
  try {
    data = JSON.parse(answer);
  } catch {
    // Una página de Google (permiso sin dar, código que no se guardó…) en vez de la respuesta.
    throw unavailable(`La hoja no respondió como se esperaba. Abre el enlace en tu navegador para ver qué dice. ${REVIEW}`);
  }
  const failure = z.object({ ok: z.literal(false), error: z.string(), detalle: z.string().max(500).optional() }).safeParse(data);
  if (failure.success) {
    const { error, detalle } = failure.data;
    if (error === "columnas" && detalle) throw new AppError("validation", `${detalle} Vuelve a ponerla en la primera fila.`);
    if (error === "negocio" && detalle) throw new AppError("conflict", `${detalle} Se recargó la lista.`);
    throw unavailable(ERRORS[error] ?? ERRORS.falla);
  }
  const parsed = answerSchema.safeParse(data);
  if (!parsed.success || parsed.data.version < OLDEST_SCRIPT_VERSION || parsed.data.version > SCRIPT_VERSION) throw unavailable(ERRORS.pedido);
  const { url, version, tabs, history } = parsed.data;
  return {
    source: "sheet",
    url: /^https:\/\/docs\.google\.com\//.test(url) ? url : "https://docs.google.com/spreadsheets/",
    outdated: version < SCRIPT_VERSION,
    tabs,
    history,
  };
}
