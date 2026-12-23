import { Router } from "express";
import { handle } from "../../core/http/handlers.ts";
import { requestWhatsAppTeamLink, requestWhatsAppTeamUnlink, setBusinessWhatsAppTeam, whatsappTeamStatus } from "./team-admin.ts";

/** Las rutas del WhatsApp del equipo (spec 071), en /api/admin: sólo el super admin. */
export const whatsappTeamAdminRoutes = Router();

whatsappTeamAdminRoutes.get(
  "/whatsapp-team",
  handle((req) => whatsappTeamStatus(req.ctx)),
);
// { phone: string }
whatsappTeamAdminRoutes.post(
  "/whatsapp-team/link",
  handle((req) => requestWhatsAppTeamLink(req.ctx, req.body)),
);
whatsappTeamAdminRoutes.post(
  "/whatsapp-team/unlink",
  handle((req) => requestWhatsAppTeamUnlink(req.ctx)),
);
// { enabled: boolean }
whatsappTeamAdminRoutes.put(
  "/businesses/:businessId/whatsapp-team",
  handle((req) => setBusinessWhatsAppTeam(req.ctx, req.params.businessId, req.body?.enabled)),
);
