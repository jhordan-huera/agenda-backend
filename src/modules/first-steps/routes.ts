import { Router } from "express";
import { handle } from "../../core/http/handlers.ts";
import { firstStepsService, stalledNoticeService } from "./first-steps.ts";

/** «Primeros pasos» de un negocio (spec 082), en /api/businesses: sólo quien gestiona el negocio. */
export const firstStepsRoutes = Router();

firstStepsRoutes.get(
  "/:businessId/first-steps",
  handle((req) => firstStepsService.get(req.ctx, req.params.businessId)),
);
firstStepsRoutes.post(
  "/:businessId/first-steps/link",
  handle((req) => firstStepsService.linkShared(req.ctx, req.params.businessId)),
);
firstStepsRoutes.post(
  "/:businessId/first-steps/close",
  handle((req) => firstStepsService.close(req.ctx, req.params.businessId)),
);

/** Los negocios sin empezar y a los cuántos días se avisa, en /api/admin: sólo el super admin. */
export const firstStepsAdminRoutes = Router();

firstStepsAdminRoutes.get(
  "/stalled-notice",
  handle((req) => stalledNoticeService.get(req.ctx)),
);
// { days: 0 a 30 }; 0 no avisa.
firstStepsAdminRoutes.put(
  "/stalled-notice",
  handle((req) => stalledNoticeService.set(req.ctx, req.body)),
);
