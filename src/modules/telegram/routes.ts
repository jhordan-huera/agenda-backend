import { createHash, timingSafeEqual } from "node:crypto";
import { Router, type RequestHandler } from "express";
import { config } from "../../core/config.ts";
import { AppError } from "../../core/http/errors.ts";
import { handle, limitRequests } from "../../core/http/handlers.ts";
import { calendarFeed, publicFeedInfo } from "./calendar-feed.ts";
import { handleTelegramUpdate, type TelegramInboxDeps } from "./telegram-inbox.ts";
import { createLinkCode, disconnectFromPanel, resetCalendarFeed, telegramStatus } from "./telegram-links.ts";

/**
 * Las rutas de Telegram y del calendario (spec 062), en routers que src/routes.ts monta en su lugar:
 * - `telegramRoutes`, en /api/businesses: el estado, el código del QR, desconectar y cambiar el enlace del calendario
 *   (el propio profesional o quien gestiona las agendas);
 * - `telegramWebhookRoutes(deps)`, en /api/telegram: lo que llega al bot. Va antes de la cabecera anti-CSRF y de la
 *   sesión (Telegram no las manda); entra sólo con la cabecera `X-Telegram-Bot-Api-Secret-Token`;
 * - `calendarFeedRoutes`, en /api/calendar: el `.ics` de la suscripción (GET y HEAD), también antes de la cabecera
 *   anti-CSRF (los calendarios no la mandan) y fuera de /api/public;
 * - `publicCalendarRoutes`, en /api/public: el nombre y las direcciones para la página «Agregar al calendario».
 */

const AGENDA = "/:businessId/professionals/:professionalId";

export const telegramRoutes = Router();

telegramRoutes.get(
  `${AGENDA}/telegram`,
  handle((req) => telegramStatus(req.ctx, req.params.businessId, req.params.professionalId)),
);
telegramRoutes.post(
  `${AGENDA}/telegram/code`,
  handle((req) => createLinkCode(req.ctx, req.params.businessId, req.params.professionalId)),
);
telegramRoutes.post(
  `${AGENDA}/telegram/disconnect`,
  handle((req) => disconnectFromPanel(req.ctx, req.params.businessId, req.params.professionalId)),
);
telegramRoutes.post(
  `${AGENDA}/calendar-feed/reset`,
  handle((req) => resetCalendarFeed(req.ctx, req.params.businessId, req.params.professionalId)),
);

const sha256 = (value: string) => createHash("sha256").update(value).digest();

/** La clave del webhook, comparada en tiempo constante por su huella: ni la longitud se nota (spec 070). */
function hasWebhookSecret(header: unknown): boolean {
  const secret = config.telegram?.webhookSecret;
  if (!secret || typeof header !== "string") return false;
  return timingSafeEqual(sha256(header), sha256(secret));
}

/** Los intentos con una clave equivocada, por IP: 20 cada 15 minutos (spec 070). Los mensajes de verdad no cuentan. */
const wrongSecretLimit = limitRequests({
  name: "telegram-webhook",
  windowMinutes: 15,
  max: 20,
  message: "Demasiados intentos con una clave equivocada. Espera unos minutos.",
});

const requireWebhookSecret: RequestHandler = (req, res, next) => {
  if (!config.telegram) throw new AppError("not_found", "Telegram no está configurado.");
  if (hasWebhookSecret(req.headers["x-telegram-bot-api-secret-token"])) return next();
  // Cuenta el intento: pasado el tope responde 429 el límite; si no, 401 como siempre.
  return wrongSecretLimit(req, res, (error?: unknown) => next(error ?? new AppError("unauthorized", "Clave del webhook inválida.")));
};

/** La entrada del bot, con el cambio de estado de las citas que recibe de src/routes.ts (ver telegram-inbox.ts). */
export function telegramWebhookRoutes(deps: TelegramInboxDeps): Router {
  const router = Router();
  // Responde { ok: true } también cuando ignora el mensaje o falla al atenderlo: así Telegram no lo reintenta.
  router.post(
    "/webhook",
    requireWebhookSecret,
    handle(async (req) => {
      const outcome = await handleTelegramUpdate(req.body ?? {}, deps);
      console.log(`[telegram] mensaje recibido: ${outcome}`);
      return { ok: true };
    }),
  );
  return router;
}

// Los calendarios vuelven a leer cada 15 minutos o menos; un tope generoso por IP frena a quien pruebe enlaces.
const calendarLimit = limitRequests({
  name: "calendario",
  windowMinutes: 15,
  max: 120,
  message: "Demasiadas lecturas del calendario desde esta conexión. Espera unos minutos.",
});

export const calendarFeedRoutes = Router();

calendarFeedRoutes.get("/:token.ics", calendarLimit, async (req, res) => {
  const body = await calendarFeed(String(req.params.token));
  if (body === null) throw new AppError("not_found", "Calendario no encontrado.");
  res.set({
    "Content-Type": "text/calendar; charset=utf-8",
    "Content-Disposition": 'inline; filename="agenda360.ics"',
    // Corto: los cambios de la agenda llegan al calendario en la siguiente lectura.
    "Cache-Control": "private, max-age=300",
  });
  res.send(body);
});

export const publicCalendarRoutes = Router();

publicCalendarRoutes.get(
  "/calendar/:token",
  calendarLimit,
  handle(async (req) => {
    const info = await publicFeedInfo(req.params.token);
    if (!info) throw new AppError("not_found", "Este enlace del calendario ya no existe: pide el nuevo desde tu agenda en el panel.");
    return info;
  }),
);
