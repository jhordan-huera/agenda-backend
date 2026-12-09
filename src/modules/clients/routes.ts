import express, { Router } from "express";
import { requireUser } from "../../core/context.ts";
import { handle, limitRequests } from "../../core/http/handlers.ts";
import { clientImportService } from "./client-import-service.ts";
import { clientService } from "./client-service.ts";

/**
 * Las rutas de los pacientes: la lista, la ficha, importar desde un Excel o un CSV y «Es el mismo paciente».
 * Van montadas en /api/businesses (ver src/routes.ts), con el negocio en el camino: cada servicio comprueba que la
 * sesión es miembro y que su rol tiene permiso.
 */
export const clientRoutes = Router();

// Clientes
clientRoutes.get(
  "/:businessId/clients",
  handle((req) => clientService.list(req.ctx, req.params.businessId)),
);
clientRoutes.get(
  "/:businessId/clients/activity",
  handle((req) => clientService.activity(req.ctx, req.params.businessId)),
);
clientRoutes.post(
  "/:businessId/clients",
  handle((req) => clientService.create(req.ctx, req.params.businessId, req.body)),
);
// Importar pacientes desde un Excel o un CSV (spec 012): primero la sesión (un anónimo no hace leer
// 4 MB), después el límite por conexión y por último el cuerpo, de hasta 4 MB (el resto de la API, 2 MB:
// ver app.ts). El rol y el negocio los comprueba el servicio.
clientRoutes.post(
  "/:businessId/clients/import",
  (req, _res, next) => {
    requireUser(req.ctx);
    next();
  },
  limitRequests({
    name: "importar-pacientes",
    windowMinutes: 15,
    max: 20,
    message: "Demasiadas importaciones seguidas. Espera unos minutos.",
  }),
  express.json({ limit: "4mb" }),
  handle((req) => clientImportService.importMany(req.ctx, req.params.businessId, req.body)),
);
clientRoutes.get(
  "/:businessId/clients/:clientId",
  handle((req) => clientService.getById(req.ctx, req.params.businessId, req.params.clientId)),
);
clientRoutes.put(
  "/:businessId/clients/:clientId",
  handle((req) => clientService.update(req.ctx, req.params.businessId, req.params.clientId, req.body)),
);
clientRoutes.delete(
  "/:businessId/clients/:clientId",
  handle((req) => clientService.remove(req.ctx, req.params.businessId, req.params.clientId)),
);
// «Es el mismo paciente»: une un paciente «Por verificar» a la ficha cuya cédula escribió (spec 009).
clientRoutes.post(
  "/:businessId/clients/:clientId/confirm-claim",
  handle((req) => clientService.confirmClaim(req.ctx, req.params.businessId, req.params.clientId, req.body)),
);
