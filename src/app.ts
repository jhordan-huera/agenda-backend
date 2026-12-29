import cookieParser from "cookie-parser";
import cors from "cors";
import express, { Router, type RequestHandler, type Response } from "express";
import * as helmetModule from "helmet";
import { config } from "./core/config.ts";
import { pool } from "./core/db/pool.ts";
import { errorHandler, notFoundHandler } from "./core/http/errors.ts";
import { fromFrontendProxy } from "./core/http/client-ip.ts";
import { loadSession, requireAjaxHeader, requireSignedIn } from "./core/http/session.ts";
import { noStore } from "./core/http/no-store.ts";
import { sharedHealthCheck } from "./core/http/health-check.ts";
import {
  adminRoutes,
  authRoutes,
  businessRoutes,
  calendarFeedRoutes,
  fileRoutes,
  imageRoutes,
  patientRoutes,
  publicRoutes,
  pushRoutes,
  prospectsCronRoutes,
  telegramWebhookRoutes,
  userRoutes,
  whatsappWebhookRoutes,
} from "./routes.ts";
import { flushAlerts } from "./core/alerts.ts";
import { flushErrorReports, reportUnhandledRejection } from "./core/error-reports.ts";
import { catchUnhandledRejections } from "./core/process-guards.ts";
import { flushEmailDelivery } from "./services/mailer.ts";
import { flushPushDelivery } from "./services/push-delivery.ts";
import { flushTelegramDelivery } from "./modules/telegram/index.ts";

// helmet trae tipos ESM y CommonJS: según cómo los resuelva TypeScript (en local o al compilar
// en Vercel), `default` es la función o el módulo entero. Se toma la función en ambos casos.
const helmetExport: unknown = helmetModule.default;
const helmet = (typeof helmetExport === "function" ? helmetExport : (helmetExport as { default: unknown }).default) as () => RequestHandler;

/**
 * La API. En local la arranca src/server.ts (con los trabajos programados); en Vercel este
 * archivo es la entrada y cada petición llega a `app` como una función (ver README).
 */
export const app = express();

// Una promesa rechazada sin manejar se registra y se avisa a Sentry, sin tumbar la API (spec 070).
catchUnhandledRejections(reportUnhandledRejection);

// Avisos en el celular (spec 013): sin claves la API funciona igual. El registro dice qué falta, nunca un valor.
if (config.webPushProblem) console.warn(`Avisos en el celular desactivados: ${config.webPushProblem}.`);

app.set("trust proxy", config.trustProxy);
app.disable("x-powered-by");

/**
 * En Lambda la Function URL es pública (sin autenticación de AWS): sólo se atiende lo que llega por
 * el proxy del frontend (middleware.ts), que firma cada petición con PROXY_SECRET (ver client-ip.ts). Así nadie se salta
 * la web (ni sus cabeceras de seguridad) llamando a la API directamente. Quedan abiertos
 * /api/health (comprobación tras publicar), la raíz (comprobación de arranque del adaptador) y la entrada de los
 * mensajes de WhatsApp (spec 060): la llama Evolution, no el navegador, y entra sólo con su propia clave
 * (`x-webhook-secret`, ver src/modules/whatsapp/routes.ts). Y la del bot de Telegram (spec 062), con su cabecera
 * (`x-telegram-bot-api-secret-token`, ver src/modules/telegram/routes.ts). Y el pedido del cron para el aviso de los
 * prospectos (spec 079), con la suya (`x-cron-secret`, ver src/modules/prospects/routes.ts).
 */
const PROXY_FREE_PATHS = new Set(["/", "/api/health"]);
const WEBHOOK_PATHS = new Set(["/api/whatsapp/webhook", "/api/telegram/webhook", "/api/prospects/daily-notice"]);
if (config.onLambda) {
  if (config.proxySecret) {
    app.use((req, res, next) => {
      const open =
        (req.method === "GET" && PROXY_FREE_PATHS.has(req.path)) || (req.method === "POST" && WEBHOOK_PATHS.has(req.path));
      if (open || fromFrontendProxy(req)) {
        return next();
      }
      res.status(403).json({ error: { code: "forbidden", message: "Acceso no permitido: entra desde la web de Agenda360." } });
    });
  } else {
    console.warn(
      "⚠ Lambda sin PROXY_SECRET: la Function URL atiende peticiones de cualquiera, sin pasar por el frontend. " +
        "Pon el mismo PROXY_SECRET aquí y en el frontend de Vercel.",
    );
  }
}

app.use(helmet());
app.use(cors({ origin: config.frontendUrls, credentials: true }));
// Las imágenes van al almacenamiento, pero las antiguas (data URL) aún llegan sin cambios dentro del
// JSON al guardar el perfil o el negocio, hasta pasarlas con src/db/move-images-to-storage.ts (npm run db:move-images).
// Importar pacientes (spec 012) lee su cuerpo en la ruta, de hasta 4 MB y después de comprobar la
// sesión (ver src/modules/clients/routes.ts): ninguna otra ruta necesita más de 2 MB. Las que atienden sin sesión (las
// públicas, el acceso y los avisos del celular) reciben datos pequeños: 100 kB (2026-11-15).
const jsonBody = express.json({ limit: "2mb" });
const smallJsonBody = express.json({ limit: "100kb" });
// Sin distinguir mayúsculas, como Express: con «/api/PUBLIC/…» el tope de 100 kB se saltaba (revisión 2026-11-18).
const CLIENT_IMPORT_PATH = /^\/api\/businesses\/[^/]+\/clients\/import$/i;
// Las rutas del equipo: con la cookie de sesión, su cuerpo se lee después de comprobar la sesión (ver más abajo).
const TEAM_BODY_PATH = /^\/api\/(users|images|businesses|admin)(\/|$)/i;
// La cookie se mira en la cabecera: cookie-parser va después.
const hasTeamSession = (cookie: string | undefined) => /(?:^|;\s*)agendo_session=/.test(cookie ?? "");
// Aquí, 100 kB en todas las rutas. Las del equipo con la cookie de sesión esperan a saber si la sesión es de verdad:
// antes bastaba con que la cookie existiera, aunque fuera inventada, para leer 2 MB (spec 070).
app.use((req, res, next) => {
  if (req.method === "POST" && CLIENT_IMPORT_PATH.test(req.path)) return next();
  if (TEAM_BODY_PATH.test(req.path) && hasTeamSession(req.headers.cookie)) return next();
  return smallJsonBody(req, res, next);
});
app.use(cookieParser());
// En AWS Lambda la ejecución se congela al responder: los emails que la petición puso en cola (y
// los avisos por ntfy, en el celular y por Telegram) se envían antes de que salga la respuesta (ver flushEmailDelivery).
if (config.onLambda) {
  app.use((_req, res, next) => {
    const end = res.end.bind(res) as (...args: unknown[]) => Response;
    res.end = ((...args: unknown[]) => {
      void Promise.all([flushEmailDelivery(), flushAlerts(), flushPushDelivery(), flushTelegramDelivery(), flushErrorReports()]).finally(() =>
        end(...args),
      );
      return res;
    }) as Response["end"];
    next();
  });
}

const api = Router();

/**
 * Motivo (sin datos sensibles) por el que no conecta la base de datos, para diagnosticar un
 * despliegue: red (p. ej. la dirección directa de Supabase sólo tiene IPv6), contraseña, usuario…
 */
function databaseProblem(error: unknown): string {
  const { code, message = "" } = (error ?? {}) as { code?: string; message?: string };
  if (["ENOTFOUND", "ENETUNREACH", "EHOSTUNREACH", "ECONNREFUSED", "EAI_AGAIN"].includes(code ?? "")) return "red";
  if (code === "28P01") return "contraseña";
  if (/tenant or user not found/i.test(message) || code === "28000") return "usuario";
  if (/ssl|certificate/i.test(message)) return "ssl";
  if (/timeout|timed out/i.test(message) || code === "ETIMEDOUT") return "tiempo de espera";
  if (code === "3D000") return "base de datos inexistente";
  return "otro";
}

/** Lo que se reutiliza una comprobación correcta de la base en /api/health (spec 070). */
const HEALTH_CACHE_MS = 5_000;
/** La comprobación de la base, compartida y guardada HEALTH_CACHE_MS si salió bien. */
const checkDatabase = sharedHealthCheck(
  () =>
    pool.query("select 1").then(
      () => null,
      (error: unknown) => {
        console.error("[health] Sin conexión a PostgreSQL:", (error as { code?: string })?.code, (error as Error)?.message);
        return { problem: databaseProblem(error), code: (error as { code?: string })?.code ?? null };
      },
    ),
  HEALTH_CACHE_MS,
);

/** Estado del servicio y de la conexión a la base de datos. */
api.get("/health", async (_req, res) => {
  const failure = await checkDatabase();
  res.status(failure ? 503 : 200).json({
    ok: !failure,
    database: !failure,
    // false: sin las claves de Turnstile, las reservas online y el registro no piden CAPTCHA.
    captcha: Boolean(config.turnstile),
    // false: sin claves VAPID válidas no hay avisos en el celular (la API funciona igual).
    push: Boolean(config.webPush),
    // Sólo desde un equipo propio: el frontend local muestra el aviso "Base de PRODUCCIÓN".
    ...(config.productionDbFromHere ? { productionDatabase: true } : {}),
    ...failure,
  });
});

// Antes de la cabecera anti-CSRF y la sesión. Archivos con el almacenamiento local (desarrollo):
// el token firmado de la URL es la autorización.
api.use("/files", fileRoutes);
// Los mensajes que llegan al número de WhatsApp (spec 060): los manda Evolution, sin la cabecera anti-CSRF ni
// sesión; entran sólo con su clave (x-webhook-secret).
api.use("/whatsapp", whatsappWebhookRoutes);
// Lo que llega al bot de Telegram (spec 062): sin la cabecera anti-CSRF ni sesión; entra sólo con su clave.
api.use("/telegram", telegramWebhookRoutes);
// El aviso de la mañana de los prospectos (spec 079): lo pide el cron de GitHub; entra sólo con su clave.
api.use("/prospects", prospectsCronRoutes);
// La agenda del profesional en el calendario del celular (spec 062): los calendarios no mandan la cabecera anti-CSRF.
// Fuera de /public, para no pasar por su caché: lleva la suya, corta.
api.use("/calendar", calendarFeedRoutes);

api.use(requireAjaxHeader);
// Antes de la sesión: las respuestas públicas (algunas las guarda la CDN un rato) nunca llevan la
// cookie de sesión renovada en Set-Cookie, sin depender de cómo trate la CDN esas respuestas (spec 009).
// Ninguna ruta pública usa la sesión.
api.use("/public", (req, _res, next) => {
  req.ctx = { user: null, sessionId: null };
  next();
}, publicRoutes);
// La cuenta del paciente (spec 052): su propia cookie; nunca la sesión del equipo.
api.use("/patient", (req, _res, next) => {
  req.ctx = { user: null, sessionId: null };
  next();
}, patientRoutes);
api.use(loadSession);
// El cuerpo de las rutas del equipo que llegaron con la cookie: 2 MB sólo con una sesión válida; si no, 100 kB. Con
// el cuerpo ya leído (las demás rutas) no hace nada. La importación de pacientes lee el suyo en su ruta.
api.use((req, res, next) => {
  if (req.method === "POST" && CLIENT_IMPORT_PATH.test(req.baseUrl + req.path)) return next();
  return (req.ctx?.user ? jsonBody : smallJsonBody)(req, res, next);
});
api.use("/auth", authRoutes);
// Sin sesión, 401 antes de leer o validar el cuerpo (ver requireSignedIn). /push y /auth tienen las suyas.
api.use("/users", requireSignedIn, userRoutes);
api.use("/images", requireSignedIn, imageRoutes);
api.use("/businesses", requireSignedIn, businessRoutes);
api.use("/admin", requireSignedIn, adminRoutes);
api.use("/push", pushRoutes);

// Las respuestas de /api, sin caché salvo las rutas que ponen la suya (ver core/http/no-store.ts).
app.use("/api", noStore);
app.use("/api", api);

// La raíz no es la aplicación: quien la abra en el navegador ve qué es y dónde comprobar el estado.
app.get(["/", "/api"], (_req, res) => {
  res.json({
    name: "API de Agenda360",
    message: "Esta dirección es la API. La aplicación se abre desde el frontend.",
    health: "/api/health",
  });
});
app.use(notFoundHandler);
app.use(errorHandler);

export default app;
