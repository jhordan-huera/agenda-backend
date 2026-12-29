import { Router, type RequestHandler } from "express";
import { config } from "../../core/config.ts";
import { AppError } from "../../core/http/errors.ts";
import { handle, limitRequests } from "../../core/http/handlers.ts";
import { sameSecret } from "../../core/http/secrets.ts";
import { readOptOuts, sendDailyNotice } from "./daily-notice.ts";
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
// Los teléfonos que pidieron BAJA: no salen en la lista del día (spec 079).
prospectsAdminRoutes.get(
  "/prospects/opt-outs",
  handle((req) => readOptOuts(req.ctx)),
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

/**
 * El pedido del cron para el aviso de la mañana (spec 079), en /api/prospects: antes de la cabecera anti-CSRF y de la sesión, y sólo
 * con la cabecera `x-cron-secret`. No devuelve nada de los prospectos.
 */
export const prospectsCronRoutes = Router();

/** Los intentos con una clave equivocada, por IP: 20 cada 15 minutos. Los del cron no cuentan. */
const wrongSecretLimit = limitRequests({
  name: "prospects-cron",
  windowMinutes: 15,
  max: 20,
  message: "Demasiados intentos con una clave equivocada. Espera unos minutos.",
});

const requireCronSecret: RequestHandler = (req, res, next) => {
  const received = req.headers["x-cron-secret"];
  if (config.prospectsCron && typeof received === "string" && sameSecret(received, config.prospectsCron.secret)) return next();
  return wrongSecretLimit(req, res, (error?: unknown) => next(error ?? new AppError("unauthorized", "Clave del cron inválida.")));
};
prospectsCronRoutes.post(
  "/daily-notice",
  requireCronSecret,
  handle(async () => ({ status: await sendDailyNotice() })),
);
