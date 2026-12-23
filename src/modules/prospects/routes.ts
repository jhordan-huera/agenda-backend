import { Router } from "express";
import { handle } from "../../core/http/handlers.ts";
import { readOptions, saveOptions } from "./options.ts";
import { readProspects, saveProspects } from "./prospects-file.ts";
import { changeSheet, connectSheet, disconnectSheet, sheetCode, updateSheetStatuses } from "./sheet-connection.ts";

/** Los prospectos (specs 075, 076 y 078), en /api/admin: sólo el super admin. */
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
// Los estados, las anotaciones, las prioridades y los mensajes.
prospectsAdminRoutes.get(
  "/prospects/options",
  handle((req) => readOptions(req.ctx)),
);
// ProspectOptions
prospectsAdminRoutes.put(
  "/prospects/options",
  handle((req) => saveOptions(req.ctx, req.body)),
);
// { ops: ProspectOp[] }: sólo con la hoja conectada.
prospectsAdminRoutes.post(
  "/prospects/changes",
  handle((req) => changeSheet(req.ctx, req.body)),
);
// { update?: true }: el de la hoja ya conectada, para pegarlo encima del anterior.
prospectsAdminRoutes.post(
  "/prospects/sheet/code",
  handle((req) => sheetCode(req.ctx, req.body)),
);
prospectsAdminRoutes.post(
  "/prospects/sheet/statuses",
  handle((req) => updateSheetStatuses(req.ctx)),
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
