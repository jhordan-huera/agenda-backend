/**
 * Prospectos: los negocios a quienes el dueño ofrece Agenda360. Los contactos, los estados y el historial están sólo en un
 * Excel del almacenamiento privado (spec 075: aquí se guarda y se entrega el archivo, lo lee y lo cambia el panel) o, si la
 * conecta, en su hoja de Google con una pestaña por especialidad (spec 076). En la base, sólo la conexión, cifrada, y lo que el
 * dueño configura: estados, anotaciones, prioridades y mensajes (spec 078). Nada de ellos en la actividad.
 *
 * Ofrece:
 * - a src/routes.ts: `prospectsAdminRoutes`.
 *
 * Depende de: la base común.
 */
export { prospectsAdminRoutes } from "./routes.ts";
