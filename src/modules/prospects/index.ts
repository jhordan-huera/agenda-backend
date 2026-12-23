/**
 * Prospectos (spec 075): los negocios a quienes el dueño ofrece Agenda360. Los contactos, los estados y el historial están
 * sólo en un Excel del almacenamiento privado; aquí se guarda y se entrega el archivo, sin leer lo que dice (lo lee y lo
 * cambia el panel). Ninguna tabla ni dato de ellos en la actividad.
 *
 * Ofrece:
 * - a src/routes.ts: `prospectsAdminRoutes`.
 *
 * Depende de: la base común.
 */
export { prospectsAdminRoutes } from "./routes.ts";
