/**
 * WhatsApp: los recordatorios de cita por WhatsApp desde el número aparte de Agenda360 (spec 060), con Evolution API
 * en un servidor del dueño (infra/whatsapp). Sólo a los pacientes que aceptaron, en los negocios que habilitó el super
 * admin; el email sale igual. El cron los pone en cola y los envía espaciados; «BAJA» los quita.
 *
 * Ofrece:
 * - al cron: `queueWhatsAppReminders`, `runWhatsAppPass` y `purgeOldMessages`;
 * - a la reserva online: `acceptFromBooking` (la casilla) y `bookingWhatsApp` (el número para mostrarla);
 * - a src/routes.ts: `whatsappRoutes`, `whatsappAdminRoutes` y `whatsappWebhookRoutes`.
 *
 * Depende de: la base común y, por ahora sin módulo, las reglas de los recordatorios (`reminder-rules`) y el enlace a
 * «Tu cita» (`notifications`). Ningún módulo depende de éste.
 */
export { bookingWhatsApp } from "./whatsapp-admin.ts";
export { acceptFromBooking } from "./whatsapp-consent.ts";
export { purgeOldMessages } from "./whatsapp-messages.ts";
export { queueWhatsAppReminders } from "./whatsapp-reminders.ts";
export { runWhatsAppPass, type WhatsAppPassReport } from "./whatsapp-sender.ts";
export { whatsappAdminRoutes, whatsappRoutes, whatsappWebhookRoutes } from "./routes.ts";
