import { timingSafeEqual } from "node:crypto";
import { Router, type RequestHandler } from "express";
import { config } from "../../core/config.ts";
import { AppError } from "../../core/http/errors.ts";
import { handle } from "../../core/http/handlers.ts";
import { consentSummary, setBusinessWhatsApp, whatsappStatus } from "./whatsapp-admin.ts";
import { setClientConsent } from "./whatsapp-consent.ts";
import { handleIncoming } from "./whatsapp-inbox.ts";
import { listBusinessMessages } from "./whatsapp-messages.ts";

/**
 * Las rutas de WhatsApp (spec 060), en tres routers que src/routes.ts monta en su lugar:
 * - `whatsappRoutes`, en /api/businesses: la marca de la ficha, el resumen del propietario y la lista de mensajes;
 * - `whatsappAdminRoutes`, en /api/admin: el estado del número y el interruptor de cada negocio;
 * - `whatsappWebhookRoutes`, en /api/whatsapp: los mensajes que llegan al número, desde Evolution. Va antes de la
 *   cabecera anti-CSRF y de la sesión (Evolution no las manda); entra sólo con la cabecera `x-webhook-secret`.
 */

export const whatsappRoutes = Router();

whatsappRoutes.put(
  "/:businessId/clients/:clientId/whatsapp-reminders",
  handle((req) => setClientConsent(req.ctx, req.params.businessId, req.params.clientId, req.body)),
);
whatsappRoutes.get(
  "/:businessId/whatsapp",
  handle((req) => consentSummary(req.ctx, req.params.businessId)),
);
whatsappRoutes.get(
  "/:businessId/whatsapp/messages",
  handle((req) => listBusinessMessages(req.ctx, req.params.businessId)),
);

export const whatsappAdminRoutes = Router();

whatsappAdminRoutes.get(
  "/whatsapp",
  handle((req) => whatsappStatus(req.ctx)),
);
// { enabled: boolean }
whatsappAdminRoutes.put(
  "/businesses/:businessId/whatsapp-reminders",
  handle((req) => setBusinessWhatsApp(req.ctx, req.params.businessId, req.body?.enabled)),
);

/** La clave del webhook, comparada en tiempo constante. Sin la clave configurada, nadie entra. */
function hasWebhookSecret(header: unknown): boolean {
  const secret = config.whatsappWebhookSecret;
  if (!secret || typeof header !== "string") return false;
  const given = Buffer.from(header);
  const expected = Buffer.from(secret);
  return given.length === expected.length && timingSafeEqual(given, expected);
}

const requireWebhookSecret: RequestHandler = (req, _res, next) => {
  if (!hasWebhookSecret(req.headers["x-webhook-secret"])) throw new AppError("unauthorized", "Clave del webhook inválida.");
  next();
};

export const whatsappWebhookRoutes = Router();

// Responde { ok: true } también cuando ignora el mensaje (grupos, los propios, sin texto…): así Evolution no lo reintenta.
whatsappWebhookRoutes.post(
  "/webhook",
  requireWebhookSecret,
  handle(async (req) => {
    const outcome = await handleIncoming(req.body);
    console.log(`[whatsapp] mensaje recibido: ${outcome}`);
    return { ok: true };
  }),
);
