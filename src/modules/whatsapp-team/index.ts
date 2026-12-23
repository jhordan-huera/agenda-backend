/**
 * WhatsApp del equipo: los avisos de la agenda al profesional por WhatsApp (spec 071), desde un chip aparte de
 * Agenda360 vinculado como dispositivo, sin Meta ni servidor encendido. Cada pasada del cron de GitHub se conecta con
 * Baileys, lee lo recibido (BAJA, ALTA), envía lo que está en cola y se desconecta. Los mismos avisos que Telegram, la
 * agenda de la mañana, un recordatorio 1 hora antes de cada cita y el cierre del día con botones para marcar quién asistió
 * (spec 077), al celular del usuario de la agenda o, si no tiene, al teléfono del negocio. Sólo en los negocios que
 * habilita el super admin. Si WhatsApp falla, el resto del sistema sigue igual.
 *
 * Ofrece:
 * - a las citas, la reserva, «Tu cita» y los pagos: `queueTeamNotice` (el aviso al equipo por Telegram y WhatsApp);
 * - al cron: `runWhatsAppTeamPass` y, después, `listenTeamClosings` (espera conectado las respuestas del cierre del día);
 * - a src/routes.ts: `whatsappTeamAdminRoutes`.
 *
 * Depende de: la base común y Telegram (los mismos avisos: su texto, la cita como está y la agenda del día). No usa el
 * módulo de citas: marcar la asistencia recibe `changeAppointmentStatus` como parámetro, porque citas usa éste para avisar.
 */
export { whatsappTeamAdminRoutes } from "./routes.ts";
export { listenTeamClosings, runWhatsAppTeamPass, type WhatsAppTeamReport } from "./team-pass.ts";
export { queueTeamNotice } from "./team-queue.ts";
