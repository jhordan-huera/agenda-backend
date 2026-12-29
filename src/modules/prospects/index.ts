/**
 * Prospectos: los negocios a quienes el dueño ofrece Agenda360. Los contactos, los estados y el historial están sólo en un
 * Excel del almacenamiento privado (spec 075: aquí se guarda y se entrega el archivo, lo lee y lo cambia el panel) o, si la
 * conecta, en su hoja de Google con una pestaña por especialidad (spec 076). En la base, sólo la conexión, cifrada, y lo que el
 * dueño configura: estados, anotaciones, prioridades y mensajes (spec 078). Nada de ellos en la actividad.
 *
 * Ofrece:
 * - a src/routes.ts: `prospectsAdminRoutes` y `prospectsCronRoutes`.
 * - al cron: `requestDailyNotice`, el aviso de la mañana con la lista del día (spec 079).
 *
 * Depende de: la base común y los avisos del super admin (src/services/push-notices.ts).
 */
export { requestDailyNotice, type DailyNoticeRequest } from "./daily-notice.ts";
export { prospectsAdminRoutes, prospectsCronRoutes } from "./routes.ts";
