import { Router } from "express";
import { handle } from "../../core/http/handlers.ts";
import { blockedTimeService, scheduleService } from "./schedule-service.ts";

/**
 * Las rutas del horario semanal de cada agenda y de los bloqueos. Van montadas en /api/businesses (ver
 * src/routes.ts), con el negocio en el camino: cada servicio comprueba que la sesión es miembro y que su rol tiene
 * permiso.
 */
export const scheduleRoutes = Router();

// Horario semanal y bloqueos
scheduleRoutes.get(
  "/:businessId/schedules",
  handle((req) => scheduleService.list(req.ctx, req.params.businessId)),
);
scheduleRoutes.put(
  "/:businessId/schedules",
  handle((req) => scheduleService.saveWeek(req.ctx, req.params.businessId, req.body)),
);
// El horario de una agenda en particular, desde la pantalla de profesionales.
scheduleRoutes.put(
  "/:businessId/professionals/:professionalId/schedule",
  handle((req) => scheduleService.saveWeek(req.ctx, req.params.businessId, req.body, req.params.professionalId)),
);
scheduleRoutes.get(
  "/:businessId/blocked-times",
  handle((req) => blockedTimeService.list(req.ctx, req.params.businessId)),
);
scheduleRoutes.post(
  "/:businessId/blocked-times",
  handle((req) => blockedTimeService.create(req.ctx, req.params.businessId, req.body)),
);
scheduleRoutes.delete(
  "/:businessId/blocked-times/:blockedTimeId",
  handle((req) => blockedTimeService.remove(req.ctx, req.params.businessId, req.params.blockedTimeId)),
);
