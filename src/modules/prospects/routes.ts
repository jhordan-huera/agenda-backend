import { Router } from "express";
import { handle } from "../../core/http/handlers.ts";
import { readProspects, saveProspects } from "./prospects-file.ts";

/** El Excel de los prospectos (spec 075), en /api/admin: sólo el super admin. */
export const prospectsAdminRoutes = Router();

prospectsAdminRoutes.get(
  "/prospects",
  handle((req) => readProspects(req.ctx)),
);
// { base: string | null, content: string (base64) }
prospectsAdminRoutes.put(
  "/prospects",
  handle((req) => saveProspects(req.ctx, req.body)),
);
