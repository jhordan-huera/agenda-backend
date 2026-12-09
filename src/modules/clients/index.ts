/**
 * Pacientes: las fichas del negocio (crear, editar, borrar, unir una reserva online a su ficha y la actividad de cada
 * paciente) e importar pacientes desde un Excel o un CSV (spec 012).
 *
 * Ofrece: sus rutas (`clientRoutes`) e `insertClient`, que «Escanear» usa para crear un paciente nuevo (spec 052).
 * Depende de: la base común y, por ahora sin módulo, los pagos pendientes, los comprobantes, la fidelización y las
 * invitaciones de calendario (al unir dos fichas).
 */
export { insertClient } from "./client-service.ts";
export { clientRoutes } from "./routes.ts";
