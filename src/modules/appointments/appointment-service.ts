import { appointmentColumns } from "../../core/db/columns.ts";
import { isUuid, many, one, pool, transaction, type Db } from "../../core/db/pool.ts";
import { findOwned } from "../../core/db/find-owned.ts";
import { AppError } from "../../core/http/errors.ts";
import {
  APPOINTMENT_STATUS_CONFIG,
  correctionTargets,
  ENDED_CORRECTION_MESSAGE,
  LOCKED_FIELDS_MESSAGE,
  LOCKED_STATUS,
  OPEN_STATUSES,
  PANEL_PENDING_MESSAGE,
} from "../../shared/lib/constants/appointment-status.ts";
import { formatNumericDate } from "../../shared/lib/format.ts";
import {
  appointmentCorrectionSchema,
  appointmentStatusSchema,
  whatsAppNoticeSchema,
} from "../../shared/lib/validations/appointment.ts";
import { dateField } from "../../shared/lib/validations/fields.ts";
import { z } from "zod";
import type { Appointment, HomeVisitAddress, ISODate, WhatsAppNoticeKind } from "../../shared/types/index.ts";
import { resolveExtraClients, saveExtraClients } from "./appointment-clients.ts";
import { describeAppointment, logAudit } from "../../core/audit.ts";
import { APPOINTMENT_FIELDS, diffChanges } from "../../core/audit-changes.ts";
import {
  agendaScope,
  assertAppointmentInScope,
  assertClientInScope,
  releaseClientAccess,
} from "../../core/agenda-scope.ts";
import { syncCalendarInvites } from "../../services/calendar-invites.ts";
import { authorize, parseInput, type Actor, type RequestContext } from "../../core/context.ts";
import { onAppointmentStatus } from "../../services/loyalty.ts";
import { notifyAppointmentChange, notifyLoyaltyRewards } from "../../services/notifications.ts";
import { assertAppointmentLimit } from "../../core/plan-limits.ts";
import { notifyNewAppointment } from "../../services/push-notices.ts";
import { resolveAppointmentProfessional } from "../../services/professional-service.ts";
import { queueTeamNotice } from "../whatsapp-team/index.ts";
import {
  appointmentForAudit,
  assertLimitOnChange,
  assertNoConflict,
  assertOffersService,
  buildAppointmentFields,
  cancelDetailsFor,
  homeVisitJson,
  resetsSchedule,
  saveAppointment,
} from "./appointment-fields.ts";
import { assertStatusChange, changeAppointmentStatus, saveStatusChange, WITHOUT_NOTICE } from "./appointment-status.ts";
import { syncCompletionPayment } from "./completion-payment.ts";

/**
 * Los avisos por Telegram de «Editar» (spec 062), salvo a quien hizo el cambio: cancelada (a su agenda de antes),
 * pasada a otra agenda (a las dos) o movida de día u hora.
 */
async function queueUpdateNotices(db: Db, before: Appointment, after: Appointment, actor: Actor): Promise<void> {
  const base = { appointmentId: after.id, actorUserId: actor.userId };
  const data = { actorName: actor.name };
  if (after.status === "cancelled") {
    if (before.status !== "cancelled") await queueTeamNotice(db, { ...base, kind: "cancelled", professionalId: before.professionalId, data });
    return;
  }
  if (after.professionalId !== before.professionalId) {
    await queueTeamNotice(db, { ...base, kind: "moved_away", professionalId: before.professionalId, data });
    await queueTeamNotice(db, { ...base, kind: "new_appointment", data: { ...data, movedIn: true } });
    return;
  }
  if (before.date !== after.date || before.startTime !== after.startTime) {
    await queueTeamNotice(db, { ...base, kind: "rescheduled", data: { ...data, before: { date: before.date, startTime: before.startTime } } });
  }
}

/**
 * Las citas del panel: la agenda, el detalle, crear, editar, cambiar el estado, corregir el de una completada y el
 * aviso por WhatsApp. Las reglas de cada paso están en appointment-fields.ts y appointment-status.ts.
 */

export interface AppointmentFilters {
  from?: ISODate;
  to?: ISODate;
  clientId?: string;
}

/** El motivo de una cita que se crea ya cancelada, como lo deja una cancelación en la actividad (spec 058). */
async function createdCancelChanges(db: Db, appointment: Appointment) {
  const created = await appointmentForAudit(db, appointment);
  return diffChanges({ ...created, cancelReason: "—", cancelNote: null }, created, APPOINTMENT_FIELDS);
}

/** El mismo lugar de una visita a domicilio (o los dos en el local). */
const sameHomeVisit = (a: HomeVisitAddress | null, b: HomeVisitAddress | null) =>
  a === null || b === null
    ? a === b
    : a.address === b.address && (a.reference ?? "") === (b.reference ?? "") && a.lat === b.lat && a.lng === b.lng;

/**
 * El formulario «Editar» trae algo distinto de las notas (spec 020): otro paciente, otros pacientes de la
 * sesión, otro servicio, otra fecha u hora, otro precio, otro lugar u otro profesional. Sin `extraClientIds`
 * (un front anterior) se conservan los que tenía; sin profesional, el mismo.
 */
function changesMoreThanNotes(
  before: Appointment,
  fields: Omit<Awaited<ReturnType<typeof buildAppointmentFields>>, "requestedProfessionalId" | "requestedExtraClientIds" | "requestedCancel">,
  requested: { professionalId: string; extraClientIds: string[] | undefined },
): boolean {
  const sameExtra =
    requested.extraClientIds === undefined ||
    [...requested.extraClientIds].sort().join() === [...before.extraClientIds].sort().join();
  return (
    fields.clientId !== before.clientId ||
    !sameExtra ||
    fields.serviceId !== before.serviceId ||
    fields.date !== before.date ||
    fields.startTime !== before.startTime ||
    fields.endTime !== before.endTime ||
    Number(fields.price) !== Number(before.price) ||
    fields.isVirtual !== before.isVirtual ||
    !sameHomeVisit(fields.homeVisit, before.homeVisit) ||
    (requested.professionalId !== "" && requested.professionalId !== before.professionalId)
  );
}

export const appointmentService = {
  /** El rol Profesional sólo recibe las citas de su agenda (y así también sus reportes). */
  async list(ctx: RequestContext, businessId: string, filters: AppointmentFilters = {}): Promise<Appointment[]> {
    const actor = await authorize(pool, ctx, businessId);
    const { professionalId } = await agendaScope(pool, actor, businessId);
    const from = filters.from ? parseInput(dateField, filters.from) : null;
    const to = filters.to ? parseInput(dateField, filters.to) : null;
    if (filters.clientId && !isUuid(filters.clientId)) return [];
    return many<Appointment>(
      pool,
      `select ${appointmentColumns()} from appointments
        where business_id = $1
          and ($2::date is null or date >= $2::date)
          and ($3::date is null or date <= $3::date)
          and ($4::uuid is null or client_id = $4::uuid
               or exists (select 1 from appointment_clients ac where ac.appointment_id = appointments.id and ac.client_id = $4::uuid))
          and ($5::uuid is null or professional_id = $5::uuid)
        order by date, start_time`,
      [businessId, from, to, filters.clientId ?? null, professionalId],
    );
  },

  /** Una cita (el detalle se abre sin descargar la agenda entera). */
  async getById(ctx: RequestContext, businessId: string, appointmentId: string): Promise<Appointment | null> {
    const actor = await authorize(pool, ctx, businessId);
    if (!isUuid(appointmentId)) return null;
    const { professionalId } = await agendaScope(pool, actor, businessId);
    return one<Appointment>(
      pool,
      `select ${appointmentColumns()} from appointments
        where id = $1 and business_id = $2 and ($3::uuid is null or professional_id = $3::uuid)`,
      [appointmentId, businessId, professionalId],
    );
  },

  /** Falla con `conflict` si se solapa con otra cita activa y con `plan_limit` si se superó el plan. */
  async create(ctx: RequestContext, businessId: string, input: unknown): Promise<Appointment> {
    return transaction(async (db) => {
      const actor = await authorize(db, ctx, businessId, "appointments.manage", { lock: true });
      const scope = await agendaScope(db, actor, businessId);
      const { requestedProfessionalId, requestedExtraClientIds, requestedCancel, ...fields } = await buildAppointmentFields(db, businessId, input);
      // Las citas del panel nacen confirmadas: «Pendiente» es sólo para las reservas online (2026-10-17).
      if (fields.status === "pending") throw new AppError("validation", PANEL_PENDING_MESSAGE);
      // Una cita que se registra ya «Cancelada» lleva su motivo, como toda cancelación del panel (spec 058).
      const cancelDetails = cancelDetailsFor(null, fields.status, requestedCancel, actor.name);
      await assertClientInScope(db, scope, fields.clientId);
      const extraClientIds = await resolveExtraClients(db, {
        businessId,
        scope,
        clientId: fields.clientId,
        requested: requestedExtraClientIds,
        current: [],
      });
      const professionalId = await resolveAppointmentProfessional(db, businessId, actor, scope, requestedProfessionalId);
      await assertOffersService(db, businessId, professionalId, fields.serviceId);

      const draft: Appointment = {
        id: "00000000-0000-0000-0000-000000000000",
        businessId,
        professionalId,
        ...fields,
        extraClientIds,
        source: "dashboard",
        arrivedAt: null,
        paymentToken: "",
        receiptAt: null,
        paidAt: null,
        paidOrigin: null,
        payAtVisitAt: null,
        clientConfirmations: [],
        series: null,
        cancelDetails,
        createdAt: "",
        updatedAt: "",
      };
      await assertNoConflict(db, draft);
      if (draft.status !== "cancelled") await assertAppointmentLimit(db, businessId, draft.date);

      const inserted = (await one<Appointment>(
        db,
        `insert into appointments
           (business_id, client_id, service_id, professional_id, date, start_time, end_time, status, notes, price,
            home_visit, is_virtual, source, cancel_source, cancel_reason, cancel_note, cancelled_by_name, cancelled_at)
         values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, 'dashboard', $13, $14, $15, $16,
                 case when $13::text is null then null else now() end)
         returning ${appointmentColumns()}`,
        [
          businessId,
          fields.clientId,
          fields.serviceId,
          professionalId,
          fields.date,
          fields.startTime,
          fields.endTime,
          fields.status,
          fields.notes,
          fields.price,
          homeVisitJson(fields.homeVisit),
          fields.isVirtual,
          cancelDetails?.source ?? null,
          cancelDetails?.reason ?? null,
          cancelDetails?.note ?? null,
          cancelDetails?.byName ?? null,
        ],
      ))!;
      const appointment = await saveExtraClients(db, inserted, extraClientIds, []);
      // Una cita que se registra ya Atendida suma su sello (spec 052).
      const unlocked = await onAppointmentStatus(db, null, appointment, actor);
      await notifyAppointmentChange(db, null, appointment, "dashboard", actor.userId);
      await notifyLoyaltyRewards(db, appointment, unlocked);
      await syncCalendarInvites(db, [appointment.id]);
      await logAudit(db, {
        businessId,
        actor,
        action: "appointment.created",
        entityType: "appointment",
        entityId: appointment.id,
        summary: `Creó la cita de ${await describeAppointment(db, appointment)}`,
        // Registrada ya «Cancelada»: su motivo, como en toda cancelación (spec 058).
        changes: appointment.cancelDetails ? await createdCancelChanges(db, appointment) : null,
      });
      // «Cita nueva en tu agenda» en el celular del propietario, si es de su agenda y no la agendó él (spec 013).
      await notifyNewAppointment(db, appointment, actor.userId);
      // Y por Telegram al profesional de la agenda, si no la agendó él (spec 062).
      if (OPEN_STATUSES.has(appointment.status)) {
        await queueTeamNotice(db, { kind: "new_appointment", appointmentId: appointment.id, actorUserId: actor.userId, data: { actorName: actor.name } });
      }
      // Registrada ya Completada: queda pagada (spec 065).
      return syncCompletionPayment(db, actor, null, appointment);
    });
  },

  async update(ctx: RequestContext, businessId: string, appointmentId: string, input: unknown): Promise<Appointment> {
    return transaction(async (db) => {
      const actor = await authorize(db, ctx, businessId, "appointments.manage", { lock: true });
      const before = await findOwned<Appointment>(
        db,
        "appointments",
        appointmentColumns(),
        businessId,
        appointmentId,
        "Cita no encontrada.",
      );
      const scope = await agendaScope(db, actor, businessId);
      assertAppointmentInScope(scope, before);
      const { requestedProfessionalId, requestedExtraClientIds, requestedCancel, ...fields } = await buildAppointmentFields(db, businessId, input);
      // Una cita completada queda fija: de «Editar» sólo cambian sus notas (el pago y los comprobantes van por
      // sus rutas). Y ninguna cita vuelve a Pendiente (spec 020).
      if (fields.status !== before.status) assertStatusChange(before.status, fields.status);
      if (
        before.status === LOCKED_STATUS &&
        changesMoreThanNotes(before, fields, { professionalId: requestedProfessionalId, extraClientIds: requestedExtraClientIds })
      ) {
        throw new AppError("conflict", LOCKED_FIELDS_MESSAGE);
      }
      if (fields.clientId !== before.clientId) await assertClientInScope(db, scope, fields.clientId);
      const extraClientIds = await resolveExtraClients(db, {
        businessId,
        scope,
        clientId: fields.clientId,
        requested: requestedExtraClientIds,
        current: before.extraClientIds,
      });
      // Cambiar de agenda (reasignar a otro profesional): sólo a una activa y no para el rol Profesional.
      const professionalId =
        requestedProfessionalId && requestedProfessionalId !== before.professionalId
          ? await resolveAppointmentProfessional(db, businessId, actor, scope, requestedProfessionalId)
          : before.professionalId;
      const updated: Appointment = {
        ...before,
        ...fields,
        extraClientIds,
        professionalId,
        // Pasar a «Cancelada» lleva su motivo; una que ya lo estaba conserva el suyo (spec 058).
        cancelDetails: cancelDetailsFor(before, fields.status, requestedCancel, actor.name),
      };
      // Otro profesional u otro servicio: tiene que atenderlo (una cita que ya estaba así se puede seguir editando).
      if (professionalId !== before.professionalId || updated.serviceId !== before.serviceId) {
        await assertOffersService(db, businessId, professionalId, updated.serviceId);
      }
      await assertNoConflict(db, updated);
      await assertLimitOnChange(db, before, updated);
      const saved = await saveAppointment(db, updated, resetsSchedule(before, updated));
      const appointment = await saveExtraClients(db, saved, extraClientIds, before.extraClientIds);
      await releaseClientAccess(db, actor, appointment.id);
      const unlocked = await onAppointmentStatus(db, before, appointment, actor);
      await notifyAppointmentChange(db, before, appointment, "dashboard", actor.userId);
      await notifyLoyaltyRewards(db, appointment, unlocked);
      // Sólo sale algo si cambió lo que se ve en el calendario (la huella): no por el precio ni las notas.
      await syncCalendarInvites(db, [appointment.id]);

      const rescheduled = before.date !== appointment.date || before.startTime !== appointment.startTime;
      await logAudit(db, {
        businessId,
        actor,
        action: rescheduled ? "appointment.rescheduled" : "appointment.updated",
        entityType: "appointment",
        entityId: appointment.id,
        summary: rescheduled
          ? `Reprogramó la cita de ${await describeAppointment(db, before)} al ${formatNumericDate(appointment.date)} ${appointment.startTime}`
          : `Editó la cita de ${await describeAppointment(db, appointment)}`,
        changes: diffChanges(await appointmentForAudit(db, before), await appointmentForAudit(db, appointment), APPOINTMENT_FIELDS),
      });
      await queueUpdateNotices(db, before, appointment, actor);
      // Pasar a Completada desde «Editar» la deja pagada (spec 065).
      return syncCompletionPayment(db, actor, before, appointment);
    });
  },

  /**
   * Cambio de estado desde el panel. `notify: false` corrige un error sin avisar al paciente: no sale
   * ningún email ni copia, y la actividad lo dice (spec 008). Sin `notify`, se avisa.
   * `onlyIfOpen` (la lista «Por cerrar», spec 018): sólo si la cita sigue Pendiente o Confirmada. Si otra
   * persona ya la cerró, se respeta su estado y responde `conflict` (el panel recarga la lista).
   * `cancel`: el motivo, obligatorio para cancelar (spec 058, ver cancelDetailsFor).
   */
  async updateStatus(
    ctx: RequestContext,
    businessId: string,
    appointmentId: string,
    status: unknown,
    notify: unknown = true,
    onlyIfOpen: unknown = false,
    cancel: unknown = undefined,
  ): Promise<Appointment> {
    const nextStatus = parseInput(appointmentStatusSchema, status);
    const notifyPatient = parseInput(z.boolean({ error: "Indica si se avisa al paciente" }), notify ?? true);
    const whenOpen = parseInput(z.boolean({ error: "Indica si sólo se cambia una cita por cerrar" }), onlyIfOpen ?? false);
    return transaction(async (db) => {
      const actor = await authorize(db, ctx, businessId, "appointments.manage", { lock: true });
      const before = await findOwned<Appointment>(
        db,
        "appointments",
        appointmentColumns(),
        businessId,
        appointmentId,
        "Cita no encontrada.",
      );
      assertAppointmentInScope(await agendaScope(db, actor, businessId), before);
      if (whenOpen && !OPEN_STATUSES.has(before.status)) {
        throw new AppError(
          "conflict",
          `Alguien ya cerró esta cita: está «${APPOINTMENT_STATUS_CONFIG[before.status].label}». La lista se actualizó.`,
        );
      }
      return changeAppointmentStatus(db, actor, before, nextStatus, notifyPatient, cancel);
    });
  },

  /**
   * «Corregir estado» de una cita completada (spec 020): sólo el propietario, también el super admin en modo
   * soporte (que entra con sus permisos, ver authorize). Pasa a Confirmada, No asistió o Cancelada con un
   * motivo de 10 a 300 caracteres, que queda en la actividad con el estado anterior y el nuevo. Sin `notify`
   * no se avisa al paciente: es un arreglo interno. Después, la cita sigue las reglas de su nuevo estado.
   * A «Cancelada» lleva también el motivo de la cancelación (spec 058), y el texto de la corrección es su nota.
   */
  async correctStatus(ctx: RequestContext, businessId: string, appointmentId: string, input: unknown): Promise<Appointment> {
    const data = parseInput(appointmentCorrectionSchema, input ?? {});
    return transaction(async (db) => {
      const actor = await authorize(db, ctx, businessId, "appointments.manage", { lock: true });
      if (actor.role !== "owner") {
        throw new AppError("forbidden", "Sólo el propietario puede corregir el estado de una cita completada.");
      }
      const before = await findOwned<Appointment>(
        db,
        "appointments",
        appointmentColumns(),
        businessId,
        appointmentId,
        "Cita no encontrada.",
      );
      assertAppointmentInScope(await agendaScope(db, actor, businessId), before);
      if (before.status !== LOCKED_STATUS) {
        throw new AppError(
          "conflict",
          `Sólo se corrige una cita completada, y ésta está «${APPOINTMENT_STATUS_CONFIG[before.status].label}»: cambia su estado desde la ficha.`,
        );
      }
      // «Confirmada» sólo si la cita aún no terminó (en la zona del negocio): si ya pasó, volvería a quedar
      // por cerrar y bloquearía el panel (spec 018).
      const { ended } = (await one<{ ended: boolean }>(
        db,
        `select ((a.date + a.end_time) at time zone b.timezone) <= now() as ended
           from appointments a join businesses b on b.id = a.business_id
          where a.id = $1`,
        [before.id],
      ))!;
      if (!correctionTargets(ended).includes(data.status)) throw new AppError("conflict", ENDED_CORRECTION_MESSAGE);
      const from = APPOINTMENT_STATUS_CONFIG[before.status].label;
      const to = APPOINTMENT_STATUS_CONFIG[data.status].label;
      // «Sin avisar al paciente» va al final, como en todo cambio de estado: es lo que lee el aviso de ntfy.
      // A «Cancelada», el motivo de la lista y el texto de la corrección como su nota (spec 058).
      return saveStatusChange(
        db,
        actor,
        before,
        data.status,
        data.notify,
        async (appointment) => ({
          action: "appointment.status_corrected",
          summary:
            `Corrigió el estado de la cita de ${await describeAppointment(db, appointment)} de «${from}» a «${to}». ` +
            `Motivo: ${data.reason}${data.notify ? "" : WITHOUT_NOTICE}`,
        }),
        data.status === "cancelled" ? { reason: data.cancelReason, note: data.reason } : undefined,
      );
    });
  },

  /**
   * El profesional abrió WhatsApp con el aviso ya escrito de un cambio de la cita (enlace wa.me).
   * Sólo se sabe que lo abrió, no si lo envió: así lo dice la actividad. `clientId`: a cuál de los
   * pacientes de la cita (con varios pacientes, uno por cada botón); sin él, a la cita entera.
   */
  async logWhatsAppNotice(
    ctx: RequestContext,
    businessId: string,
    appointmentId: string,
    kind: unknown,
    clientId: unknown = null,
  ): Promise<void> {
    const notice = parseInput(whatsAppNoticeSchema, kind);
    await transaction(async (db) => {
      const actor = await authorize(db, ctx, businessId, "appointments.manage");
      const appointment = await findOwned<Appointment>(
        db,
        "appointments",
        appointmentColumns(),
        businessId,
        appointmentId,
        "Cita no encontrada.",
      );
      assertAppointmentInScope(await agendaScope(db, actor, businessId), appointment);
      await logAudit(db, {
        businessId,
        actor,
        action: "appointment.whatsapp_notice",
        entityType: "appointment",
        entityId: appointment.id,
        summary: `Abrió WhatsApp para avisar ${WHATSAPP_NOTICE_LABELS[notice]} a ${await describeAppointment(
          db,
          typeof clientId === "string" && [appointment.clientId, ...appointment.extraClientIds].includes(clientId)
            ? { ...appointment, clientId, extraClientIds: [] }
            : appointment,
        )}`,
      });
    });
  },
};

/** "Abrió WhatsApp para avisar que la cita está confirmada a María (06/10/2026 10:00)". */
const WHATSAPP_NOTICE_LABELS: Record<WhatsAppNoticeKind, string> = {
  confirmed: "que la cita está confirmada",
  cancelled: "que la cita se canceló",
  rescheduled: "el cambio de la cita",
  completed: "con un gracias por la visita",
  no_show: "para reagendar (No asistió)",
  pending: "que la cita vuelve a estar agendada",
  unconfirmed: "que la cita quedó pendiente de confirmar",
  series_cancelled: "la cancelación de las citas de la serie",
};
