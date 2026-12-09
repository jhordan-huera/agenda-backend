/**
 * Servicios: el catálogo del negocio (nombre, precio, duración, formato de historia clínica y personas por sesión).
 *
 * Ofrece: sus rutas (`serviceRoutes`) y `peopleFor`, las personas que cuentan en una sesión del servicio, que usa la
 * reserva online.
 * Depende de: la base común.
 */
export { peopleFor } from "./service-catalog.ts";
export { serviceRoutes } from "./routes.ts";
