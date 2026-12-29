import { Router } from "express";
import { handle } from "../../core/http/handlers.ts";
import { requestWhatsAppTeamLink, requestWhatsAppTeamUnlink, setBusinessWhatsAppTeam, whatsappTeamStatus } from "./team-admin.ts";
import { teamChats, teamConversation, teamMonth } from "./team-chats.ts";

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
// Los mensajes de este mes, por día (spec 081).
whatsappTeamAdminRoutes.get(
  "/whatsapp-team/days",
  handle((req) => teamMonth(req.ctx)),
);
// Los mensajes como un chat (spec 074): sólo lectura.
whatsappTeamAdminRoutes.get(
  "/whatsapp-team/chats",
  handle((req) => teamChats(req.ctx)),
);
whatsappTeamAdminRoutes.get(
  "/whatsapp-team/chats/:professionalId",
  handle((req) => teamConversation(req.ctx, req.params.professionalId)),
);
// { enabled: boolean }
whatsappTeamAdminRoutes.put(
  "/businesses/:businessId/whatsapp-team",
  handle((req) => setBusinessWhatsAppTeam(req.ctx, req.params.businessId, req.body?.enabled)),
);
