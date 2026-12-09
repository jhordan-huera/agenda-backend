import { Router } from "express";
import { handle, queryParam } from "../../core/http/handlers.ts";
import { appointmentSeriesService } from "./appointment-series-service.ts";
import { appointmentService } from "./appointment-service.ts";
import { setAppointmentArrival } from "./appointment-status.ts";
import { appointmentsToCloseService } from "./appointments-to-close.ts";

/**
 * Las rutas de las citas del panel: la agenda, la ficha, los cambios de estado, «Por cerrar» y las citas que se
 * repiten. Van montadas en /api/businesses (ver src/routes.ts), con el negocio en el camino: cada servicio comprueba
 * que la sesión es miembro y que su rol tiene permiso.
 */
export const appointmentRoutes = Router();

// Citas
appointmentRoutes.get(
  "/:businessId/appointments",
  handle((req) =>
    appointmentService.list(req.ctx, req.params.businessId, {
      from: queryParam(req, "from"),
      to: queryParam(req, "to"),
      clientId: queryParam(req, "clientId"),
    }),
  ),
);
appointmentRoutes.post(
  "/:businessId/appointments",
  handle((req) => appointmentService.create(req.ctx, req.params.businessId, req.body)),
);
// Citas por cerrar (spec 018): la lista, el contador del panel y «Marcar todas como completadas». Antes
// de /appointments/:appointmentId, que si no tomaría «to-close» por el id de una cita.
appointmentRoutes.get(
  "/:businessId/appointments/to-close",
  handle((req) => appointmentsToCloseService.list(req.ctx, req.params.businessId, req.query)),
);
appointmentRoutes.get(
  "/:businessId/appointments/to-close/count",
  handle((req) => appointmentsToCloseService.count(req.ctx, req.params.businessId)),
);
appointmentRoutes.post(
  "/:businessId/appointments/close-all",
  handle((req) => appointmentsToCloseService.closeAll(req.ctx, req.params.businessId, req.body)),
);
appointmentRoutes.get(
  "/:businessId/appointments/:appointmentId",
  handle((req) => appointmentService.getById(req.ctx, req.params.businessId, req.params.appointmentId)),
);
appointmentRoutes.put(
  "/:businessId/appointments/:appointmentId",
  handle((req) => appointmentService.update(req.ctx, req.params.businessId, req.params.appointmentId, req.body)),
);
appointmentRoutes.patch(
  "/:businessId/appointments/:appointmentId/status",
  handle((req) =>
    appointmentService.updateStatus(
      req.ctx,
      req.params.businessId,
      req.params.appointmentId,
      req.body?.status,
      req.body?.notify,
      req.body?.onlyIfOpen,
      req.body?.cancel,
    ),
  ),
);
// Corregir una cita completada (spec 020): sólo el propietario, con un motivo que queda en la actividad.
appointmentRoutes.post(
  "/:businessId/appointments/:appointmentId/correct-status",
  handle((req) => appointmentService.correctStatus(req.ctx, req.params.businessId, req.params.appointmentId, req.body)),
);
appointmentRoutes.patch(
  "/:businessId/appointments/:appointmentId/arrival",
  handle((req) => setAppointmentArrival(req.ctx, req.params.businessId, req.params.appointmentId, req.body?.arrived)),
);

// Citas que se repiten (spec 011): la lista de fechas (no cambia nada), crear la serie y «Cancelar ésta
// y las siguientes».
appointmentRoutes.post(
  "/:businessId/appointment-series/preview",
  handle((req) => appointmentSeriesService.preview(req.ctx, req.params.businessId, req.body)),
);
appointmentRoutes.post(
  "/:businessId/appointment-series",
  handle(async (req, res) => {
    const created = await appointmentSeriesService.create(req.ctx, req.params.businessId, req.body);
    res.status(201);
    return created;
  }),
);
appointmentRoutes.post(
  "/:businessId/appointments/:appointmentId/cancel-following",
  handle((req) => appointmentSeriesService.cancelFollowing(req.ctx, req.params.businessId, req.params.appointmentId, req.body)),
);
appointmentRoutes.post(
  "/:businessId/appointments/:appointmentId/whatsapp-notice",
  handle((req) =>
    appointmentService.logWhatsAppNotice(req.ctx, req.params.businessId, req.params.appointmentId, req.body?.kind, req.body?.clientId),
  ),
);
