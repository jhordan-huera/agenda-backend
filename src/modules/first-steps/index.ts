/**
 * Primeros pasos: la lista de un negocio nuevo en su Inicio (logo, un servicio con precio, compartir el enlace y la primera cita) y el aviso
 * al super admin de los que siguen sin citas (spec 082).
 *
 * Ofrece:
 * - a src/routes.ts: `firstStepsRoutes` y `firstStepsAdminRoutes`.
 * - a /admin: `firstStepsOf`, los pasos que lleva cada negocio.
 * - a la pasada de los avisos: `runStalledNotices`.
 *
 * Depende de: la base común.
 */
export { firstStepsOf, runStalledNotices } from "./first-steps.ts";
export { firstStepsAdminRoutes, firstStepsRoutes } from "./routes.ts";
