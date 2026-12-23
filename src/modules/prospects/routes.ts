import { Router } from "express";
import { handle } from "../../core/http/handlers.ts";
import { readProspects, saveProspects } from "./prospects-file.ts";
import { changeSheet, connectSheet, disconnectSheet, sheetCode } from "./sheet-connection.ts";

/** Los prospectos (specs 075 y 076), en /api/admin: sólo el super admin. */
export const prospectsAdminRoutes = Router();

// El Excel del sistema o, si está conectada, la hoja de Google.
prospectsAdminRoutes.get(
  "/prospects",
  handle((req) => readProspects(req.ctx)),
);
// { base: string | null, content: string (base64) }
prospectsAdminRoutes.put(
  "/prospects",
  handle((req) => saveProspects(req.ctx, req.body)),
);
// { ops: ProspectOp[] }: sólo con la hoja conectada.
prospectsAdminRoutes.post(
  "/prospects/changes",
  handle((req) => changeSheet(req.ctx, req.body)),
);
prospectsAdminRoutes.post(
  "/prospects/sheet/code",
  handle((req) => sheetCode(req.ctx)),
);
// { url: string, ops: ProspectOp[] }
prospectsAdminRoutes.post(
  "/prospects/sheet",
  handle((req) => connectSheet(req.ctx, req.body)),
);
prospectsAdminRoutes.delete(
  "/prospects/sheet",
  handle((req) => disconnectSheet(req.ctx)),
);
