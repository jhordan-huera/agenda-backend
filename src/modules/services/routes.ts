import { Router } from "express";
import { handle } from "../../core/http/handlers.ts";
import { serviceService } from "./service-catalog.ts";

/**
 * Las rutas del catálogo de servicios. Van montadas en /api/businesses (ver src/routes.ts), con el negocio en el
 * camino: cada servicio comprueba que la sesión es miembro y que su rol tiene permiso.
 */
export const serviceRoutes = Router();

// Servicios
serviceRoutes.get(
  "/:businessId/services",
  handle((req) => serviceService.list(req.ctx, req.params.businessId)),
);
serviceRoutes.post(
  "/:businessId/services",
  handle((req) => serviceService.create(req.ctx, req.params.businessId, req.body)),
);
serviceRoutes.put(
  "/:businessId/services/:serviceId",
  handle((req) => serviceService.update(req.ctx, req.params.businessId, req.params.serviceId, req.body)),
);
serviceRoutes.delete(
  "/:businessId/services/:serviceId",
  handle((req) => serviceService.remove(req.ctx, req.params.businessId, req.params.serviceId)),
);
