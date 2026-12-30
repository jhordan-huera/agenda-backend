import { Router } from "express";
import { requireSuperAdminTwoFactor } from "./core/http/session.ts";
import { appointmentRoutes, changeAppointmentStatus } from "./modules/appointments/index.ts";
import { clientRoutes } from "./modules/clients/index.ts";
import { firstStepsAdminRoutes, firstStepsRoutes } from "./modules/first-steps/index.ts";
import { prospectsAdminRoutes } from "./modules/prospects/index.ts";
import { scheduleRoutes } from "./modules/schedules/index.ts";
import { serviceRoutes } from "./modules/services/index.ts";
import { publicCalendarRoutes, telegramRoutes, telegramWebhookRoutes as webhookRoutesWith } from "./modules/telegram/index.ts";
import { whatsappAdminRoutes, whatsappRoutes } from "./modules/whatsapp/index.ts";
import { whatsappTeamAdminRoutes } from "./modules/whatsapp-team/index.ts";
import { businessRoutes as pendingBusinessRoutes } from "./routes/business-routes.ts";
import { adminRoutes as pendingAdminRoutes, publicRoutes as pendingPublicRoutes } from "./routes/platform-routes.ts";

/**
 * Los routers de la API, en un solo lugar (spec 059). app.ts los monta en sus caminos con sus middleware; los caminos
 * y el orden no cambiaron (los vigila tests/api-routes.test.ts).
 *
 * /api/businesses y /api/admin juntan las rutas de cada módulo con las de las áreas que todavía no tienen módulo
 * (routes/business-routes.ts y routes/platform-routes.ts). Antes que todas, la verificación en dos pasos: el super
 * admin entra a los negocios en modo soporte («Gestionar negocio») y sin ella responde `two_factor_required`.
 */
export const businessRoutes = Router();
businessRoutes.use(requireSuperAdminTwoFactor);
businessRoutes.use(pendingBusinessRoutes, clientRoutes, serviceRoutes, appointmentRoutes, scheduleRoutes, whatsappRoutes, telegramRoutes, firstStepsRoutes);

export const adminRoutes = Router();
adminRoutes.use(requireSuperAdminTwoFactor);
adminRoutes.use(pendingAdminRoutes, whatsappAdminRoutes, whatsappTeamAdminRoutes, prospectsAdminRoutes, firstStepsAdminRoutes);

export { authRoutes } from "./routes/auth-routes.ts";
export { imageRoutes, userRoutes } from "./routes/business-routes.ts";
export { fileRoutes } from "./routes/file-routes.ts";
export { patientRoutes } from "./routes/patient-routes.ts";
export const publicRoutes = Router();
publicRoutes.use(pendingPublicRoutes, publicCalendarRoutes);

/**
 * La entrada del bot de Telegram (spec 062). «✅ Confirmar» usa el cambio de estado de las citas, que se le pasa aquí:
 * citas avisa por Telegram y Telegram confirma citas, así los dos módulos no se necesitan entre sí.
 */
export const telegramWebhookRoutes = webhookRoutesWith({ changeAppointmentStatus });

export { calendarFeedRoutes } from "./modules/telegram/index.ts";
export { prospectsCronRoutes } from "./modules/prospects/index.ts";
export { whatsappWebhookRoutes } from "./modules/whatsapp/index.ts";
export { pushRoutes } from "./routes/push-routes.ts";
