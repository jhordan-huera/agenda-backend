import express, { Router, type RequestHandler } from "express";
import { clientIp } from "../core/http/client-ip.ts";
import { handle, limitRequests, queryParam } from "../core/http/handlers.ts";
import { requireSuperAdminTwoFactor } from "../core/http/session.ts";
import { businessService, subscriptionService, teamService, userService } from "../services/account-service.ts";
import { auditLogService, notificationService } from "../services/activity-service.ts";
import { billingService } from "../services/billing-service.ts";
import { appointmentSeriesService } from "../modules/appointments/appointment-series-service.ts";
import { appointmentsToCloseService } from "../modules/appointments/appointments-to-close.ts";
import { clinicalAttachmentService } from "../services/clinical-attachment-service.ts";
import { clinicalService } from "../services/clinical-service.ts";
import { clinicalTemplateService } from "../services/clinical-template-service.ts";
import { clientImportService } from "../modules/clients/client-import-service.ts";
import { requireUser } from "../core/context.ts";
import { controlReminderService } from "../services/control-reminders.ts";
import { loyaltyScanService } from "../services/loyalty-scan.ts";
import { loyaltyService } from "../services/loyalty.ts";
import { patientAccountService } from "../services/patient-accounts.ts";
import { dataExportService } from "../services/data-export-service.ts";
import {
  appointmentService,
  blockedTimeService,
  clientService,
  scheduleService,
  serviceService,
  setAppointmentArrival,
} from "../modules/appointments/appointment-service.ts";
import { imageService } from "../services/image-service.ts";
import { panelNoticeService } from "../services/panel-notices.ts";
import { paymentService } from "../services/payment-service.ts";
import { pendingPaymentsService } from "../services/pending-payments.ts";
import { surveyService } from "../services/surveys.ts";
import { waitlistService } from "../services/waitlist-service.ts";
import { professionalService } from "../services/professional-service.ts";
import { referralService } from "../services/referral-service.ts";

/* ------------------------------------------------------------ /api/users ---- */

export const userRoutes = Router();

userRoutes.get(
  "/:userId",
  // El perfil de otro usuario: al super admin le pide antes la verificación en dos pasos, como el
  // resto del panel (spec 009). El propio, no: lo necesita para activarla.
  (req, res, next) => (req.params.userId === req.ctx.user?.id ? next() : requireSuperAdminTwoFactor(req, res, next)),
  handle((req) => userService.getById(req.ctx, req.params.userId)),
);
// Cambiar el email pide la contraseña actual y queda en los eventos de sesión (con IP y navegador).
userRoutes.put(
  "/:userId",
  handle((req) =>
    userService.update(req.ctx, req.params.userId, req.body, { ip: clientIp(req), userAgent: req.get("user-agent") ?? null }),
  ),
);

/* ------------------------------------------------------------ /api/images --- */

/** Logo o foto de perfil: URL firmada para subirla al almacenamiento y su dirección pública. */
export const imageRoutes = Router();

// Modo soporte del super admin: sin la verificación en dos pasos (obligatoria), `two_factor_required`.
imageRoutes.use(requireSuperAdminTwoFactor);

imageRoutes.post(
  "/",
  limitRequests({ windowMinutes: 15, max: 40, message: "Demasiadas imágenes seguidas. Espera unos minutos." }),
  handle((req) => imageService.requestUpload(req.ctx, req.body)),
);

/* ------------------------------------------------------- /api/businesses ---- */

/**
 * Todo lo que cuelga de /api/businesses/:businessId pertenece a un negocio: cada
 * servicio comprueba que la sesión es miembro y que su rol tiene permiso.
 */
export const businessRoutes = Router();

// El super admin entra a los negocios en modo soporte ("Gestionar negocio"): con la verificación en dos pasos.
businessRoutes.use(requireSuperAdminTwoFactor);

businessRoutes.post(
  "/",
  handle((req) => businessService.create(req.ctx, req.body)),
);
businessRoutes.get(
  "/slug-availability",
  handle(async (req) => ({
    available: await businessService.isSlugAvailable(req.ctx, queryParam(req, "slug") ?? "", queryParam(req, "exclude")),
  })),
);

businessRoutes.get(
  "/:businessId",
  handle((req) => businessService.getById(req.ctx, req.params.businessId)),
);
businessRoutes.patch(
  "/:businessId",
  handle((req) => businessService.update(req.ctx, req.params.businessId, req.body)),
);

// Profesionales (agendas): los ve todo el equipo; los gestionan el propietario y los administradores.
businessRoutes.get(
  "/:businessId/professionals",
  handle((req) => professionalService.list(req.ctx, req.params.businessId)),
);
businessRoutes.post(
  "/:businessId/professionals",
  handle((req) => professionalService.create(req.ctx, req.params.businessId, req.body)),
);
businessRoutes.put(
  "/:businessId/professionals/:professionalId",
  handle((req) => professionalService.update(req.ctx, req.params.businessId, req.params.professionalId, req.body)),
);
businessRoutes.delete(
  "/:businessId/professionals/:professionalId",
  handle((req) => professionalService.remove(req.ctx, req.params.businessId, req.params.professionalId)),
);
// Las invitaciones de calendario de una agenda (spec 027): el profesional, la suya; quien gestiona los profesionales, cualquiera.
businessRoutes.patch(
  "/:businessId/professionals/:professionalId/calendar-invites",
  handle((req) => professionalService.setCalendarInvites(req.ctx, req.params.businessId, req.params.professionalId, req.body)),
);
businessRoutes.put(
  "/:businessId/professionals/:professionalId/schedule",
  handle((req) => scheduleService.saveWeek(req.ctx, req.params.businessId, req.body, req.params.professionalId)),
);

// Equipo
businessRoutes.get(
  "/:businessId/team",
  handle((req) => teamService.list(req.ctx, req.params.businessId)),
);
businessRoutes.patch(
  "/:businessId/team/:userId",
  handle((req) => teamService.updateRole(req.ctx, req.params.businessId, req.params.userId, req.body?.role)),
);
businessRoutes.patch(
  "/:businessId/team/:userId/clinical-access",
  handle((req) => teamService.setClinicalAccess(req.ctx, req.params.businessId, req.params.userId, req.body?.access)),
);
businessRoutes.delete(
  "/:businessId/team/:userId",
  handle((req) => teamService.remove(req.ctx, req.params.businessId, req.params.userId)),
);

// El programa de referidos (spec 023): la tarjeta «Recomienda Agenda360», sólo del propietario.
businessRoutes.get(
  "/:businessId/referrals",
  handle((req) => referralService.getForBusiness(req.ctx, req.params.businessId)),
);

// La mensualidad del propietario (spec 029): sólo el propietario (`billing.manage`); el super admin en modo
// soporte la ve, pero no sube el comprobante. Leerla crea el cobro del mes si ya llegó su día de pago (así la
// pantalla de pago no espera al cron). Sin caché, como toda la API (core/http/no-store.ts).
const billingReceiptLimit = limitRequests({
  name: "comprobantes-mensualidad",
  windowMinutes: 15,
  max: 20,
  message: "Demasiados comprobantes seguidos. Espera unos minutos o envíalo por WhatsApp al soporte.",
});
businessRoutes.get(
  "/:businessId/billing",
  handle((req) => billingService.get(req.ctx, req.params.businessId)),
);
businessRoutes.post(
  "/:businessId/billing/charges/:chargeId/receipt",
  billingReceiptLimit,
  handle((req) => billingService.requestUpload(req.ctx, req.params.businessId, req.params.chargeId, req.body)),
);
businessRoutes.post(
  "/:businessId/billing/charges/:chargeId/receipt/:receiptId/complete",
  billingReceiptLimit,
  handle((req) => billingService.completeUpload(req.ctx, req.params.businessId, req.params.chargeId, req.params.receiptId)),
);
businessRoutes.get(
  "/:businessId/billing/charges/:chargeId/receipt",
  handle((req) => billingService.receiptUrl(req.ctx, req.params.businessId, req.params.chargeId)),
);

// Suscripción
businessRoutes.get(
  "/:businessId/subscription",
  handle((req) => subscriptionService.get(req.ctx, req.params.businessId)),
);
businessRoutes.get(
  "/:businessId/subscription/usage",
  handle((req) => subscriptionService.getUsage(req.ctx, req.params.businessId)),
);
businessRoutes.get(
  "/:businessId/subscription/request",
  handle((req) => subscriptionService.getPendingRequest(req.ctx, req.params.businessId)),
);
businessRoutes.post(
  "/:businessId/subscription/request",
  handle((req) => subscriptionService.requestPlanChange(req.ctx, req.params.businessId, req.body?.plan)),
);
businessRoutes.delete(
  "/:businessId/subscription/request",
  handle((req) => subscriptionService.cancelPlanRequest(req.ctx, req.params.businessId)),
);

// Clientes
businessRoutes.get(
  "/:businessId/clients",
  handle((req) => clientService.list(req.ctx, req.params.businessId)),
);
businessRoutes.get(
  "/:businessId/clients/activity",
  handle((req) => clientService.activity(req.ctx, req.params.businessId)),
);
businessRoutes.post(
  "/:businessId/clients",
  handle((req) => clientService.create(req.ctx, req.params.businessId, req.body)),
);
// Importar pacientes desde un Excel o un CSV (spec 012): primero la sesión (un anónimo no hace leer
// 4 MB), después el límite por conexión y por último el cuerpo, de hasta 4 MB (el resto de la API, 2 MB:
// ver app.ts). El rol y el negocio los comprueba el servicio.
businessRoutes.post(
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
businessRoutes.get(
  "/:businessId/clients/:clientId",
  handle((req) => clientService.getById(req.ctx, req.params.businessId, req.params.clientId)),
);
businessRoutes.put(
  "/:businessId/clients/:clientId",
  handle((req) => clientService.update(req.ctx, req.params.businessId, req.params.clientId, req.body)),
);
businessRoutes.delete(
  "/:businessId/clients/:clientId",
  handle((req) => clientService.remove(req.ctx, req.params.businessId, req.params.clientId)),
);
// «Es el mismo paciente»: une un paciente «Por verificar» a la ficha cuya cédula escribió (spec 009).
businessRoutes.post(
  "/:businessId/clients/:clientId/confirm-claim",
  handle((req) => clientService.confirmClaim(req.ctx, req.params.businessId, req.params.clientId, req.body)),
);

// Descargar los datos del negocio (spec 028): el propietario, todo; el rol Profesional, lo de su agenda (y
// las historias sólo con acceso clínico). Nadie más, ni el super admin en modo soporte: lo comprueba el
// servicio. El resumen deja la descarga en la actividad; las partes son cortas (lejos del tope de 6 MB de
// Lambda), sin caché y con un límite por conexión que comparten todas estas rutas.
const exportNoStore: RequestHandler = (_req, res, next) => {
  res.setHeader("Cache-Control", "no-store");
  next();
};
const exportLimit = limitRequests({
  name: "descarga-datos",
  windowMinutes: 15,
  max: 600,
  message: "Demasiadas descargas seguidas. Espera unos minutos y vuelve a intentarlo.",
});
businessRoutes.get(
  "/:businessId/export",
  exportNoStore,
  exportLimit,
  handle((req) => dataExportService.summary(req.ctx, req.params.businessId)),
);
businessRoutes.get(
  "/:businessId/export/clients",
  exportNoStore,
  exportLimit,
  handle((req) => dataExportService.clients(req.ctx, req.params.businessId, queryParam(req, "cursor"))),
);
businessRoutes.get(
  "/:businessId/export/appointments",
  exportNoStore,
  exportLimit,
  handle((req) => dataExportService.appointments(req.ctx, req.params.businessId, queryParam(req, "cursor"))),
);
businessRoutes.get(
  "/:businessId/export/surveys",
  exportNoStore,
  exportLimit,
  handle((req) => dataExportService.surveys(req.ctx, req.params.businessId, queryParam(req, "cursor"))),
);
businessRoutes.get(
  "/:businessId/export/waitlist",
  exportNoStore,
  exportLimit,
  handle((req) => dataExportService.waitlist(req.ctx, req.params.businessId, queryParam(req, "cursor"))),
);
businessRoutes.get(
  "/:businessId/export/clinical",
  exportNoStore,
  exportLimit,
  handle((req) => dataExportService.clinical(req.ctx, req.params.businessId, queryParam(req, "cursor"))),
);
businessRoutes.post(
  "/:businessId/export/attachments/:attachmentId",
  exportNoStore,
  exportLimit,
  handle((req) => dataExportService.attachmentUrl(req.ctx, req.params.businessId, req.params.attachmentId)),
);

// Historia clínica (propietario y miembros autorizados; el super admin en modo soporte, sólo los formatos)
businessRoutes.get(
  "/:businessId/clinical-templates",
  handle((req) => clinicalService.listTemplates(req.ctx, req.params.businessId, req.query.all === "1")),
);
businessRoutes.post(
  "/:businessId/clinical-templates",
  handle((req) => clinicalTemplateService.create(req.ctx, req.params.businessId, req.body)),
);
businessRoutes.get(
  "/:businessId/clinical-templates/:templateId",
  handle((req) => clinicalTemplateService.get(req.ctx, req.params.businessId, req.params.templateId)),
);
businessRoutes.put(
  "/:businessId/clinical-templates/:templateId",
  handle((req) => clinicalTemplateService.update(req.ctx, req.params.businessId, req.params.templateId, req.body)),
);
businessRoutes.patch(
  "/:businessId/clinical-templates/:templateId/active",
  handle((req) => clinicalTemplateService.setActive(req.ctx, req.params.businessId, req.params.templateId, req.body?.active)),
);
businessRoutes.put(
  "/:businessId/clinical-default-template",
  handle((req) => clinicalTemplateService.setDefault(req.ctx, req.params.businessId, req.body?.templateId)),
);
businessRoutes.post(
  "/:businessId/clients/:clientId/clinical-record/attachments",
  handle((req) => clinicalAttachmentService.requestUpload(req.ctx, req.params.businessId, req.params.clientId, req.body)),
);
businessRoutes.post(
  "/:businessId/clinical-attachments/:attachmentId/complete",
  handle((req) => clinicalAttachmentService.completeUpload(req.ctx, req.params.businessId, req.params.attachmentId)),
);
businessRoutes.get(
  "/:businessId/clinical-attachments/:attachmentId/url",
  handle((req) => clinicalAttachmentService.downloadUrl(req.ctx, req.params.businessId, req.params.attachmentId)),
);
businessRoutes.get(
  "/:businessId/clients/:clientId/clinical-record",
  handle((req) => clinicalService.get(req.ctx, req.params.businessId, req.params.clientId)),
);
businessRoutes.put(
  "/:businessId/clients/:clientId/clinical-record/profile",
  handle((req) => clinicalService.saveProfile(req.ctx, req.params.businessId, req.params.clientId, req.body)),
);
businessRoutes.post(
  "/:businessId/clients/:clientId/clinical-record/notes",
  handle((req) => clinicalService.addNote(req.ctx, req.params.businessId, req.params.clientId, req.body)),
);
businessRoutes.post(
  "/:businessId/clinical-notes/:noteId/addenda",
  handle((req) => clinicalService.addAddendum(req.ctx, req.params.businessId, req.params.noteId, req.body)),
);
businessRoutes.patch(
  "/:businessId/clinical-notes/:noteId/date",
  handle((req) => clinicalService.changeNoteDate(req.ctx, req.params.businessId, req.params.noteId, req.body)),
);

// Servicios
businessRoutes.get(
  "/:businessId/services",
  handle((req) => serviceService.list(req.ctx, req.params.businessId)),
);
businessRoutes.post(
  "/:businessId/services",
  handle((req) => serviceService.create(req.ctx, req.params.businessId, req.body)),
);
businessRoutes.put(
  "/:businessId/services/:serviceId",
  handle((req) => serviceService.update(req.ctx, req.params.businessId, req.params.serviceId, req.body)),
);
businessRoutes.delete(
  "/:businessId/services/:serviceId",
  handle((req) => serviceService.remove(req.ctx, req.params.businessId, req.params.serviceId)),
);

// Citas
businessRoutes.get(
  "/:businessId/appointments",
  handle((req) =>
    appointmentService.list(req.ctx, req.params.businessId, {
      from: queryParam(req, "from"),
      to: queryParam(req, "to"),
      clientId: queryParam(req, "clientId"),
    }),
  ),
);
businessRoutes.post(
  "/:businessId/appointments",
  handle((req) => appointmentService.create(req.ctx, req.params.businessId, req.body)),
);
// Citas por cerrar (spec 018): la lista, el contador del panel y «Marcar todas como completadas». Antes
// de /appointments/:appointmentId, que si no tomaría «to-close» por el id de una cita.
businessRoutes.get(
  "/:businessId/appointments/to-close",
  handle((req) => appointmentsToCloseService.list(req.ctx, req.params.businessId, req.query)),
);
businessRoutes.get(
  "/:businessId/appointments/to-close/count",
  handle((req) => appointmentsToCloseService.count(req.ctx, req.params.businessId)),
);
businessRoutes.post(
  "/:businessId/appointments/close-all",
  handle((req) => appointmentsToCloseService.closeAll(req.ctx, req.params.businessId, req.body)),
);
businessRoutes.get(
  "/:businessId/appointments/:appointmentId",
  handle((req) => appointmentService.getById(req.ctx, req.params.businessId, req.params.appointmentId)),
);
businessRoutes.put(
  "/:businessId/appointments/:appointmentId",
  handle((req) => appointmentService.update(req.ctx, req.params.businessId, req.params.appointmentId, req.body)),
);
businessRoutes.patch(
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
businessRoutes.post(
  "/:businessId/appointments/:appointmentId/correct-status",
  handle((req) => appointmentService.correctStatus(req.ctx, req.params.businessId, req.params.appointmentId, req.body)),
);
businessRoutes.patch(
  "/:businessId/appointments/:appointmentId/arrival",
  handle((req) => setAppointmentArrival(req.ctx, req.params.businessId, req.params.appointmentId, req.body?.arrived)),
);
businessRoutes.patch(
  "/:businessId/appointments/:appointmentId/payment",
  handle((req) => paymentService.setPaid(req.ctx, req.params.businessId, req.params.appointmentId, req.body?.paid)),
);
businessRoutes.get(
  "/:businessId/appointments/:appointmentId/receipts",
  handle((req) => paymentService.listReceipts(req.ctx, req.params.businessId, req.params.appointmentId)),
);
businessRoutes.get(
  "/:businessId/payment-receipts/:receiptId/url",
  handle((req) => paymentService.receiptUrl(req.ctx, req.params.businessId, req.params.receiptId)),
);
// Encuesta después de la cita (spec 048): las opiniones de Reportes y de la ficha del paciente.
businessRoutes.get(
  "/:businessId/surveys",
  handle((req) =>
    surveyService.summary(req.ctx, req.params.businessId, {
      from: queryParam(req, "from"),
      to: queryParam(req, "to"),
      professionalId: queryParam(req, "professionalId"),
      clientId: queryParam(req, "clientId"),
    }),
  ),
);
// Lista de espera (spec 047): la lista de la Agenda, «Anotar» y «Quitar» o «Agendar».
businessRoutes.get(
  "/:businessId/waitlist",
  handle((req) => waitlistService.list(req.ctx, req.params.businessId)),
);
businessRoutes.post(
  "/:businessId/waitlist",
  handle((req) => waitlistService.add(req.ctx, req.params.businessId, req.body)),
);
businessRoutes.post(
  "/:businessId/waitlist/:entryId/close",
  handle((req) => waitlistService.close(req.ctx, req.params.businessId, req.params.entryId, req.body)),
);
// Recordatorio de control (spec 051): la hoja «Controles» de la Agenda (o, con ?clientId, la ficha) y «Quitar».
businessRoutes.get(
  "/:businessId/control-reminders",
  handle((req) => controlReminderService.list(req.ctx, req.params.businessId, { clientId: queryParam(req, "clientId") })),
);
businessRoutes.post(
  "/:businessId/control-reminders/:appointmentId/remove",
  handle((req) => controlReminderService.remove(req.ctx, req.params.businessId, req.params.appointmentId)),
);
// Tarjeta de fidelización (spec 052): el programa, los beneficios, «Pacientes», «Recompensas», las cifras, la tarjeta
// de la ficha y el canje.
businessRoutes.get(
  "/:businessId/loyalty",
  handle((req) => loyaltyService.program(req.ctx, req.params.businessId)),
);
businessRoutes.put(
  "/:businessId/loyalty",
  handle((req) => loyaltyService.saveProgram(req.ctx, req.params.businessId, req.body)),
);
businessRoutes.get(
  "/:businessId/loyalty/benefits",
  handle((req) => loyaltyService.benefits(req.ctx, req.params.businessId)),
);
businessRoutes.post(
  "/:businessId/loyalty/benefits",
  handle((req) => loyaltyService.createBenefit(req.ctx, req.params.businessId, req.body)),
);
businessRoutes.put(
  "/:businessId/loyalty/benefits/:benefitId",
  handle((req) => loyaltyService.updateBenefit(req.ctx, req.params.businessId, req.params.benefitId, req.body)),
);
businessRoutes.delete(
  "/:businessId/loyalty/benefits/:benefitId",
  handle((req) => loyaltyService.deleteBenefit(req.ctx, req.params.businessId, req.params.benefitId)),
);
businessRoutes.get(
  "/:businessId/loyalty/members",
  handle((req) => loyaltyService.members(req.ctx, req.params.businessId)),
);
businessRoutes.get(
  "/:businessId/loyalty/rewards",
  handle((req) =>
    loyaltyService.rewards(req.ctx, req.params.businessId, {
      clientId: queryParam(req, "clientId"),
      benefitId: queryParam(req, "benefitId"),
      status: queryParam(req, "status"),
      code: queryParam(req, "code"),
    }),
  ),
);
businessRoutes.get(
  "/:businessId/loyalty/summary",
  handle((req) => loyaltyService.summary(req.ctx, req.params.businessId)),
);
businessRoutes.post(
  "/:businessId/loyalty/rewards/:rewardId/redeem",
  handle((req) => loyaltyService.redeem(req.ctx, req.params.businessId, req.params.rewardId, req.body)),
);
// «Escanear» el QR de la cuenta del paciente (spec 052): identificarlo, unir la cuenta a su ficha y marcar la cita.
businessRoutes.post(
  "/:businessId/scan",
  handle((req) => loyaltyScanService.scan(req.ctx, req.params.businessId, req.body)),
);
businessRoutes.post(
  "/:businessId/scan/link",
  handle((req) => loyaltyScanService.link(req.ctx, req.params.businessId, req.body)),
);
businessRoutes.post(
  "/:businessId/scan/new-client",
  handle((req) => loyaltyScanService.newClient(req.ctx, req.params.businessId, req.body)),
);
businessRoutes.post(
  "/:businessId/scan/complete",
  handle((req) => loyaltyScanService.complete(req.ctx, req.params.businessId, req.body)),
);
businessRoutes.post(
  "/:businessId/clients/:clientId/patient-unlink",
  handle((req) => loyaltyScanService.unlink(req.ctx, req.params.businessId, req.params.clientId)),
);
businessRoutes.post(
  "/:businessId/clients/:clientId/patient-reset-link",
  handle((req) => patientAccountService.resetLink(req.ctx, req.params.businessId, req.params.clientId)),
);
businessRoutes.get(
  "/:businessId/clients/:clientId/loyalty",
  handle((req) => loyaltyService.clientLoyalty(req.ctx, req.params.businessId, req.params.clientId)),
);
// «Por cobrar» (spec 046): el total de Inicio y «Marcar todas como pagadas» desde la ficha del paciente.
businessRoutes.get(
  "/:businessId/pending-payments/summary",
  handle((req) => pendingPaymentsService.summary(req.ctx, req.params.businessId)),
);
businessRoutes.post(
  "/:businessId/clients/:clientId/pending-payments/pay",
  handle((req) => pendingPaymentsService.pay(req.ctx, req.params.businessId, req.params.clientId, req.body)),
);
// Citas que se repiten (spec 011): la lista de fechas (no cambia nada), crear la serie y «Cancelar ésta
// y las siguientes».
businessRoutes.post(
  "/:businessId/appointment-series/preview",
  handle((req) => appointmentSeriesService.preview(req.ctx, req.params.businessId, req.body)),
);
businessRoutes.post(
  "/:businessId/appointment-series",
  handle(async (req, res) => {
    const created = await appointmentSeriesService.create(req.ctx, req.params.businessId, req.body);
    res.status(201);
    return created;
  }),
);
businessRoutes.post(
  "/:businessId/appointments/:appointmentId/cancel-following",
  handle((req) => appointmentSeriesService.cancelFollowing(req.ctx, req.params.businessId, req.params.appointmentId, req.body)),
);
businessRoutes.post(
  "/:businessId/appointments/:appointmentId/whatsapp-notice",
  handle((req) =>
    appointmentService.logWhatsAppNotice(req.ctx, req.params.businessId, req.params.appointmentId, req.body?.kind, req.body?.clientId),
  ),
);

// Horario semanal y bloqueos
businessRoutes.get(
  "/:businessId/schedules",
  handle((req) => scheduleService.list(req.ctx, req.params.businessId)),
);
businessRoutes.put(
  "/:businessId/schedules",
  handle((req) => scheduleService.saveWeek(req.ctx, req.params.businessId, req.body)),
);
businessRoutes.get(
  "/:businessId/blocked-times",
  handle((req) => blockedTimeService.list(req.ctx, req.params.businessId)),
);
businessRoutes.post(
  "/:businessId/blocked-times",
  handle((req) => blockedTimeService.create(req.ctx, req.params.businessId, req.body)),
);
businessRoutes.delete(
  "/:businessId/blocked-times/:blockedTimeId",
  handle((req) => blockedTimeService.remove(req.ctx, req.params.businessId, req.params.blockedTimeId)),
);

// Emails y auditoría
businessRoutes.get(
  "/:businessId/notifications",
  handle((req) => notificationService.list(req.ctx, req.params.businessId)),
);
businessRoutes.get(
  "/:businessId/audit-logs",
  handle((req) => auditLogService.list(req.ctx, req.params.businessId, req.query)),
);

// Centro de avisos del panel (spec 014): la campana de cada persona del equipo (cada una ve lo suyo y
// lleva su propio leído). El super admin en modo soporte recibe 403. Leer no va a la actividad.
businessRoutes.get(
  "/:businessId/notices/unread",
  handle((req) => panelNoticeService.unread(req.ctx, req.params.businessId)),
);
businessRoutes.get(
  "/:businessId/notices",
  handle((req) => panelNoticeService.list(req.ctx, req.params.businessId, req.query)),
);
businessRoutes.post(
  "/:businessId/notices/read-all",
  handle((req) => panelNoticeService.markAllRead(req.ctx, req.params.businessId)),
);
businessRoutes.post(
  "/:businessId/notices/:noticeId/read",
  handle((req) => panelNoticeService.markRead(req.ctx, req.params.businessId, req.params.noticeId)),
);
