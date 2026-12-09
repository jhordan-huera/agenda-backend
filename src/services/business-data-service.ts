import { appointmentColumns, blockedTimeColumns, clientColumns, scheduleColumns, serviceColumns } from "../core/db/columns.ts";
import { isUuid, many, one, pool, transaction, type Db } from "../core/db/pool.ts";
import { AppError } from "../core/http/errors.ts";
import { offersService } from "../shared/lib/availability.ts";
import { DEFAULT_TIMEZONE } from "../shared/lib/constants/app.ts";
import {
  APPOINTMENT_STATUS_CONFIG,
  BLOCKING_STATUSES,
  cancelReasonLabel,
  correctionTargets,
  ENDED_CORRECTION_MESSAGE,
  LOCKED_FIELDS_MESSAGE,
  LOCKED_STATUS,
  LOCKED_STATUS_MESSAGE,
  OPEN_STATUSES,
  PANEL_PENDING_MESSAGE,
  statusChangeError,
} from "../shared/lib/constants/appointment-status.ts";
import { clientRequiredFieldsOf, PENDING_PAYMENTS_SINCE } from "../shared/lib/constants/business.ts";
import { formatNumericDate, formatTimeRange, joinNames } from "../shared/lib/format.ts";
import { addMinutesToTime, getZonedNow, minutesToTime } from "../shared/lib/time.ts";
import {
  appointmentCorrectionSchema,
  appointmentSchema,
  appointmentStatusSchema,
  teamCancelSchema,
  whatsAppNoticeSchema,
  type PatientCancelInput,
} from "../shared/lib/validations/appointment.ts";
import { clientSchemaFor, confirmClaimSchema } from "../shared/lib/validations/client.ts";
import { dateField } from "../shared/lib/validations/fields.ts";
import { blockedTimeSchema, weeklyScheduleSchema } from "../shared/lib/validations/schedule.ts";
import { serviceSchema } from "../shared/lib/validations/service.ts";
import { z } from "zod";
import type {
  Appointment,
  AppointmentCancelDetails,
  AppointmentStatus,
  BlockedTime,
  Business,
  Client,
  ClientActivity,
  ClientRequiredFields,
  HomeVisitAddress,
  ISODate,
  Schedule,
  Service,
  WhatsAppNoticeKind,
} from "../shared/types/index.ts";
import { clientNamesOf, resolveExtraClients, saveExtraClients } from "./appointment-clients.ts";
import { describeAppointment, logAudit } from "../core/audit.ts";
import {
  APPOINTMENT_FIELDS,
  CLIENT_FIELDS,
  SERVICE_FIELDS,
  diffChanges,
  scheduleChanges,
  type AppointmentForAudit,
} from "../core/audit-changes.ts";
import {
  agendaScope,
  assertAppointmentInScope,
  assertClientInScope,
  ownClientCondition,
  pendingClientCondition,
  releaseClientAccess,
  type AgendaScope,
} from "../core/agenda-scope.ts";
import { WITHOUT_NOTICE } from "./booking-alerts.ts";
import { syncCalendarInvites } from "./calendar-invites.ts";
import { authorize, parseInput, type Actor, type RequestContext } from "../core/context.ts";
import { mergeLoyalty, onAppointmentStatus } from "./loyalty.ts";
import { isRescheduled, notifyAppointmentChange, notifyLoyaltyRewards } from "./notifications.ts";
import { receiptPaths, removeReceiptFiles } from "./payment-service.ts";
import { pendingPaymentSql } from "./pending-payments.ts";
import { assertAppointmentLimit, assertClientLimit } from "../core/plan-limits.ts";
import { notifyNewAppointment, notifyPatientCancel } from "./push-notices.ts";
import { findProfessional, listProfessionals } from "./professional-service.ts";

const byName = (a: { name: string }, b: { name: string }) => a.name.localeCompare(b.name, "es");

/** Busca un registro garantizando que pertenece al negocio (aislamiento multi-tenant). */
export async function findOwned<T>(db: Db, table: string, columns: string, businessId: string, id: string, notFound: string) {
  const row = isUuid(id)
    ? await one<T>(db, `select ${columns} from ${table} where id = $1 and business_id = $2`, [id, businessId])
    : null;
  if (!row) throw new AppError("not_found", notFound);
  return row;
}

/* ---------------------------------- Clientes --------------------------------- */

/**
 * La cédula (o el pasaporte o documento de cualquier país, spec 038; su forma la comprueba el esquema)
 * identifica al cliente en el negocio: no puede repetirse. Con «sólo sus pacientes» el aviso no dice de
 * quién es: el profesional no ve a los demás pacientes.
 */
async function assertValidClientDocument(
  db: Db,
  scope: AgendaScope,
  businessId: string,
  documentId: string,
  excludeId?: string,
) {
  if (!documentId) return;
  const duplicate = await one<{ name: string }>(
    db,
    "select name from clients where business_id = $1 and document_id = $2 and ($3::uuid is null or id <> $3::uuid)",
    [businessId, documentId, excludeId ?? null],
  );
  if (!duplicate) return;
  if (scope.ownClients) {
    throw new AppError(
      "conflict",
      "Ya existe un cliente con esa cédula en el negocio. Si va a atenderse contigo, pide a recepción que le agende la cita en tu agenda.",
    );
  }
  throw new AppError("conflict", `Ya existe un cliente con esa cédula: ${duplicate.name}.`);
}

/**
 * Ficha del paciente desde el panel, con los datos obligatorios que el super admin eligió para el
 * negocio (por defecto, cédula y email). La reserva online no pasa por aquí: tiene su propio esquema.
 */
async function clientInputSchema(db: Db, businessId: string) {
  const business = await one<{ clientRequiredFields: ClientRequiredFields }>(
    db,
    `select client_required_fields as "clientRequiredFields" from businesses where id = $1`,
    [businessId],
  );
  return clientSchemaFor(clientRequiredFieldsOf(business));
}

/**
 * Crear una ficha desde el panel, con los datos obligatorios del negocio, la cédula sin repetir, el límite del plan y
 * la actividad. La usan «Nuevo cliente» y «Paciente nuevo» de Escanear (spec 052, con el teléfono de la cuenta).
 */
export async function insertClient(db: Db, actor: Actor, businessId: string, input: unknown): Promise<Client> {
  const data = parseInput(await clientInputSchema(db, businessId), input);
  await assertValidClientDocument(db, await agendaScope(db, actor, businessId), businessId, data.documentId);
  await assertClientLimit(db, businessId);
  const client = (await one<Client>(
    db,
    `insert into clients (business_id, name, document_id, email, phone, address, notes, is_active, created_by)
     values ($1, $2, $3, $4, $5, $6, $7, $8, $9)
     returning ${clientColumns()}`,
    [businessId, data.name, data.documentId, data.email, data.phone, data.address, data.notes, data.isActive, actor.userId],
  ))!;
  await logAudit(db, {
    businessId,
    actor,
    action: "client.created",
    entityType: "client",
    entityId: client.id,
    summary: `Creó el cliente ${client.name}`,
  });
  return client;
}

export const clientService = {
  /**
   * Con el rol Profesional y "sólo sus pacientes", únicamente los suyos y, sólo con el nombre
   * (`restricted`), los de reservas online en su agenda que el negocio aún no gestionó: así ve la cita,
   * pero no su ficha ni su historia (ver ownClientCondition).
   */
  async list(ctx: RequestContext, businessId: string): Promise<Client[]> {
    const actor = await authorize(pool, ctx, businessId);
    const own = (await agendaScope(pool, actor, businessId)).ownClients;
    if (!own) {
      const clients = await many<Client>(pool, `select ${clientColumns("c")} from clients c where c.business_id = $1`, [
        businessId,
      ]);
      return clients.sort(byName);
    }
    const rows = await many<Client & { visible: boolean }>(
      pool,
      `select ${clientColumns("c")}, ${ownClientCondition("c", 2, 3)} as visible from clients c
        where c.business_id = $1 and (${ownClientCondition("c", 2, 3)} or ${pendingClientCondition("c", 2)})`,
      [businessId, own.professionalId, own.userId],
    );
    return rows
      .map(({ visible, ...client }): Client =>
        visible
          ? client
          : { ...client, documentId: "", email: "", phone: "", address: "", notes: "", restricted: true },
      )
      .sort(byName);
  },

  /**
   * Resumen de las citas de cada cliente (totales, primera visita, última y próxima cita),
   * calculado en la base: la lista de clientes y los reportes no descargan todo el historial. Cuenta
   * también las citas en las que es uno de los otros pacientes (citas con varios pacientes); lo cobrado
   * (`totalSpent`), sólo las que tiene como paciente principal, que es quien paga.
   */
  async activity(ctx: RequestContext, businessId: string): Promise<ClientActivity[]> {
    const actor = await authorize(pool, ctx, businessId);
    // El rol Profesional ve el resumen de las citas de su agenda.
    const { professionalId } = await agendaScope(pool, actor, businessId);
    const business = await one<{ timezone: string }>(pool, "select timezone from businesses where id = $1", [businessId]);
    const now = getZonedNow(business?.timezone ?? DEFAULT_TIMEZONE);
    const nowTime = minutesToTime(now.minutes);
    const past = "(a.date < $2::date or (a.date = $2::date and a.start_time <= $3::time))";
    // Cada cita una vez por cada uno de sus pacientes (`participant`); `main`: es el paciente principal.
    const participations = `(select a.*, a.client_id as participant, true as main from appointments a
                             union all
                             select a.*, ac.client_id, false from appointment_clients ac
                               join appointments a on a.id = ac.appointment_id) a`;
    const rows = await many<Omit<ClientActivity, "lastAppointment" | "nextAppointment">>(
      pool,
      `select a.participant as "clientId",
              count(*) filter (where a.status <> 'cancelled')::int as "totalAppointments",
              count(*) filter (where a.status = 'completed')::int as completed,
              count(*) filter (where a.status = 'cancelled')::int as cancelled,
              count(*) filter (where a.status = 'no_show')::int as "noShow",
              coalesce(sum(a.price) filter (where a.status = 'completed' and a.main), 0) as "totalSpent",
              to_char(min(a.date) filter (where a.status <> 'cancelled'), 'YYYY-MM-DD') as "firstVisit",
              coalesce(sum(a.price) filter (where a.main and ${pendingPaymentSql("a", "$3")}), 0) as "pendingAmount",
              count(*) filter (where a.main and ${pendingPaymentSql("a", "$3")})::int as "pendingCount"
         from ${participations}
        where a.business_id = $1 and ($2::uuid is null or a.professional_id = $2::uuid)
        group by a.participant`,
      [businessId, professionalId, PENDING_PAYMENTS_SINCE],
    );
    const last = await many<Appointment & { participant: string }>(
      pool,
      `select distinct on (a.participant) a.participant, ${appointmentColumns("a")}
         from ${participations}
        where a.business_id = $1 and a.status <> 'cancelled' and ${past}
          and ($4::uuid is null or a.professional_id = $4::uuid)
        order by a.participant, a.date desc, a.start_time desc`,
      [businessId, now.date, nowTime, professionalId],
    );
    const next = await many<Appointment & { participant: string }>(
      pool,
      `select distinct on (a.participant) a.participant, ${appointmentColumns("a")}
         from ${participations}
        where a.business_id = $1 and a.status in ('pending', 'confirmed', 'completed') and not ${past}
          and ($4::uuid is null or a.professional_id = $4::uuid)
        order by a.participant, a.date, a.start_time`,
      [businessId, now.date, nowTime, professionalId],
    );
    const lastByClient = new Map(last.map(({ participant, ...appointment }) => [participant, appointment]));
    const nextByClient = new Map(next.map(({ participant, ...appointment }) => [participant, appointment]));
    return rows.map((row) => ({
      ...row,
      lastAppointment: lastByClient.get(row.clientId) ?? null,
      nextAppointment: nextByClient.get(row.clientId) ?? null,
    }));
  },

  async getById(ctx: RequestContext, businessId: string, clientId: string): Promise<Client | null> {
    const actor = await authorize(pool, ctx, businessId);
    if (!isUuid(clientId)) return null;
    const own = (await agendaScope(pool, actor, businessId)).ownClients;
    return one<Client>(
      pool,
      `select ${clientColumns("c")} from clients c
        where c.id = $1 and c.business_id = $2 ${own ? `and ${ownClientCondition("c", 3, 4)}` : ""}`,
      own ? [clientId, businessId, own.professionalId, own.userId] : [clientId, businessId],
    );
  },

  async create(ctx: RequestContext, businessId: string, input: unknown): Promise<Client> {
    return transaction(async (db) => {
      const actor = await authorize(db, ctx, businessId, "clients.manage", { lock: true });
      return insertClient(db, actor, businessId, input);
    });
  },

  async update(ctx: RequestContext, businessId: string, clientId: string, input: unknown): Promise<Client> {
    return transaction(async (db) => {
      const actor = await authorize(db, ctx, businessId, "clients.manage", { lock: true });
      // Con los datos obligatorios de hoy: a un paciente antiguo al que le falta uno (p. ej. la cédula,
      // si el negocio pasó a exigirla) hay que completárselo para guardar cualquier cambio.
      const data = parseInput(await clientInputSchema(db, businessId), input);
      const current = await findOwned<Client>(db, "clients", clientColumns(), businessId, clientId, "Cliente no encontrado.");
      const scope = await agendaScope(db, actor, businessId);
      await assertClientInScope(db, scope, clientId);
      await assertValidClientDocument(db, scope, businessId, data.documentId, clientId);
      // Un paciente «Por verificar» al que el negocio le escribe su propia cédula es otra persona: deja
      // de estar por verificar (spec 009).
      const client = (await one<Client>(
        db,
        `update clients set name = $2, document_id = $3, email = $4, phone = $5, address = $6, notes = $7, is_active = $8,
                claimed_client_id = case when $3 <> '' then null else claimed_client_id end
          where id = $1
          returning ${clientColumns()}`,
        [clientId, data.name, data.documentId, data.email, data.phone, data.address, data.notes, data.isActive],
      ))!;
      await logAudit(db, {
        businessId,
        actor,
        action: "client.updated",
        entityType: "client",
        entityId: clientId,
        summary: `Actualizó el cliente ${client.name}`,
        changes: diffChanges(current, client, CLIENT_FIELDS),
      });
      return client;
    });
  },

  /** Elimina el cliente y su historial de citas. */
  async remove(ctx: RequestContext, businessId: string, clientId: string): Promise<void> {
    const receipts = await transaction(async (db) => {
      const actor = await authorize(db, ctx, businessId, "clients.delete", { lock: true });
      const client = await findOwned<Client>(db, "clients", "name", businessId, clientId, "Cliente no encontrado.");
      // La historia clínica no se puede borrar: el paciente se desactiva en su lugar.
      const hasClinicalRecord = await one(
        db,
        `select 1 where exists (select 1 from clinical_notes where client_id = $1)
                     or exists (select 1 from clinical_profiles where client_id = $1)
                     or exists (select 1 from clinical_attachments where client_id = $1)`,
        [clientId],
      );
      if (hasClinicalRecord) {
        throw new AppError("conflict", "Este paciente tiene historia clínica y no se puede eliminar. Desactívalo para ocultarlo.");
      }
      const { count } = (await one<{ count: number }>(db, "select count(*) from appointments where client_id = $1", [
        clientId,
      ]))!;
      // Los comprobantes de sus citas se borran con ellas (y sus archivos, después).
      const receipts = await receiptPaths(db, { clientId });
      // Invitaciones de calendario (spec 027): sus citas desaparecen del calendario del profesional antes de
      // borrarse; en las que era otra persona de la sesión, el evento se queda sin su nombre.
      const ownAppointments = await many<{ id: string }>(db, "select id from appointments where client_id = $1", [clientId]);
      const sharedAppointments = await many<{ id: string }>(db, "select appointment_id as id from appointment_clients where client_id = $1", [
        clientId,
      ]);
      await syncCalendarInvites(db, ownAppointments.map((row) => row.id), { removing: true });
      await db.query("delete from clients where id = $1", [clientId]); // las citas se borran en cascada
      await syncCalendarInvites(db, sharedAppointments.map((row) => row.id));
      await logAudit(db, {
        businessId,
        actor,
        action: "client.deleted",
        entityType: "client",
        entityId: clientId,
        summary: `Eliminó el cliente ${client.name} y ${count} cita(s) de su historial`,
      });
      return receipts;
    });
    await removeReceiptFiles(receipts);
  },

  /**
   * «Es el mismo paciente: unir a su ficha» (spec 009). Un paciente «Por verificar» lo creó una
   * reserva online con la cédula de `claimedClientId` pero con otro email y otro teléfono. Sus citas
   * pasan a la ficha (también como otra persona de una sesión) y, si se pide, la ficha se queda con su
   * email o su teléfono; el paciente aparte desaparece. Devuelve la ficha.
   * - No lo hace el rol Profesional: la cita le daría acceso a esa ficha sin que recepción lo confirme
   *   (el acceso de las reservas online a fichas existentes lo libera recepción: ver agenda-scope.ts).
   * - Si el paciente aparte ya tiene historia clínica, no se une: no se mueven datos clínicos sin que
   *   alguien los revise.
   */
  async confirmClaim(ctx: RequestContext, businessId: string, clientId: string, input: unknown): Promise<Client> {
    const { updateEmail, updatePhone } = parseInput(confirmClaimSchema, input ?? {});
    return transaction(async (db) => {
      const actor = await authorize(db, ctx, businessId, "clients.manage", { lock: true });
      if (actor.role === "professional") {
        throw new AppError("forbidden", "Pide a recepción o al propietario que revise esta reserva y la una a la ficha.");
      }
      const provisional = await findOwned<Client>(db, "clients", clientColumns(), businessId, clientId, "Cliente no encontrado.");
      await assertClientInScope(db, await agendaScope(db, actor, businessId), clientId);
      if (!provisional.claimedClientId) throw new AppError("conflict", "Este paciente no está por verificar.");
      const claimed = await one<Client>(db, `select ${clientColumns()} from clients where id = $1 and business_id = $2`, [
        provisional.claimedClientId,
        businessId,
      ]);
      if (!claimed) throw new AppError("conflict", "La ficha de esa cédula ya no existe: edita este paciente y escribe su cédula.");
      const hasClinicalRecord = await one(
        db,
        `select 1 where exists (select 1 from clinical_notes where client_id = $1)
                     or exists (select 1 from clinical_profiles where client_id = $1)
                     or exists (select 1 from clinical_attachments where client_id = $1)`,
        [clientId],
      );
      if (hasClinicalRecord) {
        throw new AppError(
          "conflict",
          "Este paciente ya tiene historia clínica: no se puede unir a la ficha. Pasa sus notas a mano antes de unirlo.",
        );
      }
      // Como otra persona de una sesión: si la ficha ya está en esa cita, sobra; si no, la ocupa ella
      // (se borra y se vuelve a añadir: el límite de 3 personas lo comprueba el trigger al añadir).
      const merged = await many<{ id: string }>(
        db,
        `delete from appointment_clients ac using appointments a
          where ac.appointment_id = a.id and ac.client_id = $1
            and (a.client_id = $2 or exists (select 1 from appointment_clients other where other.appointment_id = a.id and other.client_id = $2))
          returning ac.appointment_id as id`,
        [clientId, claimed.id],
      );
      // Con su enlace a «Tu cita» y su «Confirmo que voy» (spec 010): es la misma persona, y el enlace de
      // los emails que ya recibió tiene que seguir funcionando. Las horas, como texto: así no pierden los
      // microsegundos al pasar por aquí.
      const extras = await many<{ appointmentId: string; createdAt: string; accessToken: string; confirmedAt: string | null }>(
        db,
        `delete from appointment_clients where client_id = $1
         returning appointment_id as "appointmentId", created_at::text as "createdAt", access_token as "accessToken",
                   confirmed_at::text as "confirmedAt"`,
        [clientId],
      );
      for (const extra of extras) {
        await db.query(
          `insert into appointment_clients (appointment_id, client_id, business_id, created_at, access_token, confirmed_at)
           values ($1, $2, $3, $4::timestamptz, $5, $6::timestamptz)`,
          [extra.appointmentId, claimed.id, businessId, extra.createdAt, extra.accessToken, extra.confirmedAt],
        );
      }
      // Como principal (si la ficha era otra persona de esa cita, el trigger de la 032 la quita de ahí).
      const moved = await db.query("update appointments set client_id = $2 where client_id = $1 returning id", [clientId, claimed.id]);
      const updated = (await one<Client>(
        db,
        `update clients set email = case when $2::boolean then $3 else email end, phone = case when $4::boolean then $5 else phone end
          where id = $1
          returning ${clientColumns()}`,
        [claimed.id, updateEmail, provisional.email, updatePhone, provisional.phone],
      ))!;
      // Su tarjeta de fidelización, sus sellos y sus recompensas pasan a la ficha (spec 052).
      await mergeLoyalty(db, businessId, clientId, claimed.id);
      await db.query("delete from clients where id = $1", [clientId]);
      // El evento de calendario de esas citas lleva ahora el nombre de la ficha (spec 027).
      await syncCalendarInvites(db, [
        ...merged.map((row) => row.id),
        ...moved.rows.map((row: { id: string }) => row.id),
        ...extras.map((extra) => extra.appointmentId),
      ]);
      const appointments = (moved.rowCount ?? 0) + extras.length;
      await logAudit(db, {
        businessId,
        actor,
        action: "client.claim_confirmed",
        entityType: "client",
        entityId: claimed.id,
        summary: `Unió a la ficha de ${claimed.name} la reserva por verificar de ${provisional.name} (${appointments} cita${appointments === 1 ? "" : "s"})`,
        changes: diffChanges(claimed, updated, CLIENT_FIELDS),
      });
      return updated;
    });
  },
};

/* --------------------------------- Servicios --------------------------------- */

export const serviceService = {
  async list(ctx: RequestContext, businessId: string): Promise<Service[]> {
    await authorize(pool, ctx, businessId);
    const services = await many<Service>(pool, `select ${serviceColumns()} from services where business_id = $1`, [
      businessId,
    ]);
    return services.sort((a, b) => Number(b.isActive) - Number(a.isActive) || byName(a, b));
  },

  async create(ctx: RequestContext, businessId: string, input: unknown): Promise<Service> {
    return transaction(async (db) => {
      const actor = await authorize(db, ctx, businessId, "services.manage", { lock: true });
      const data = parseInput(serviceSchema, input);
      const people = (await canSetPeoplePerSession(db, businessId)) ? (data.peoplePerSession ?? 1) : 1;
      const returnAfter = data.returnAfterDays ?? null;
      // «Volver en» (spec 051) y desde cuándo vale: el email nunca sale por controles que ya habían vencido antes.
      const service = (await one<Service>(
        db,
        `insert into services
           (business_id, name, description, duration_minutes, price, show_price, modes, home_visit_fee,
            is_active, people_per_session, return_after_days, return_after_since)
         values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, case when $11::smallint is null then null else now() end)
         returning ${serviceColumns()}`,
        [
          businessId,
          data.name,
          data.description,
          data.durationMinutes,
          data.price,
          data.showPrice,
          data.modes,
          data.homeVisitFee,
          data.isActive,
          people,
          returnAfter,
        ],
      ))!;
      await logAudit(db, {
        businessId,
        actor,
        action: "service.created",
        entityType: "service",
        entityId: service.id,
        summary: `Creó el servicio ${service.name}`,
      });
      return service;
    });
  },

  async update(ctx: RequestContext, businessId: string, serviceId: string, input: unknown): Promise<Service> {
    return transaction(async (db) => {
      const actor = await authorize(db, ctx, businessId, "services.manage", { lock: true });
      const data = parseInput(serviceSchema, input);
      const before = await findOwned<Service>(db, "services", serviceColumns(), businessId, serviceId, "Servicio no encontrado.");
      // Sin el campo (un panel anterior) o sin el permiso del negocio, se conserva el que tenía.
      const people =
        data.peoplePerSession !== undefined && (await canSetPeoplePerSession(db, businessId))
          ? data.peoplePerSession
          : before.peoplePerSession;
      // «Volver en» (spec 051): sin el campo (un panel anterior), el que tenía. Al ponerlo o cambiarlo, vale desde ahora.
      const returnAfter = data.returnAfterDays === undefined ? before.returnAfterDays : data.returnAfterDays;
      const service = (await one<Service>(
        db,
        `update services
            set name = $2, description = $3, duration_minutes = $4, price = $5,
                show_price = $6, modes = $7, home_visit_fee = $8, is_active = $9, people_per_session = $10,
                return_after_since = case
                  when $11::smallint is null then null
                  when return_after_days is not distinct from $11::smallint then return_after_since
                  else now() end,
                return_after_days = $11
          where id = $1
          returning ${serviceColumns()}`,
        [
          serviceId,
          data.name,
          data.description,
          data.durationMinutes,
          data.price,
          data.showPrice,
          data.modes,
          data.homeVisitFee,
          data.isActive,
          people,
          returnAfter,
        ],
      ))!;
      const summary =
        before.isActive !== data.isActive
          ? `${data.isActive ? "Activó" : "Desactivó"} el servicio ${service.name}`
          : `Actualizó el servicio ${service.name}`;
      await logAudit(db, {
        businessId,
        actor,
        action: "service.updated",
        entityType: "service",
        entityId: serviceId,
        summary,
        changes: diffChanges(before, service, SERVICE_FIELDS),
      });
      return service;
    });
  },

  /** Falla con `conflict` si el servicio tiene citas asociadas. */
  async remove(ctx: RequestContext, businessId: string, serviceId: string): Promise<void> {
    await transaction(async (db) => {
      const actor = await authorize(db, ctx, businessId, "services.manage", { lock: true });
      const service = await findOwned<Service>(db, "services", "name", businessId, serviceId, "Servicio no encontrado.");
      if (await one(db, "select 1 from appointments where service_id = $1 limit 1", [serviceId])) {
        throw new AppError("conflict", "Este servicio tiene citas asociadas. Desactívalo para que deje de ofrecerse.");
      }
      await db.query("delete from services where id = $1", [serviceId]);
      await logAudit(db, {
        businessId,
        actor,
        action: "service.deleted",
        entityType: "service",
        entityId: serviceId,
        summary: `Eliminó el servicio ${service.name}`,
      });
    });
  },
};

/* ----------------------------------- Citas ----------------------------------- */

export interface AppointmentFilters {
  from?: ISODate;
  to?: ISODate;
  clientId?: string;
}

/**
 * Otra cita activa del mismo profesional que se solapa con esta (intervalos semiabiertos: 09:00–10:00 y
 * 10:00–11:00 no chocan). Dos profesionales sí pueden atender a la misma hora.
 */
async function assertNoConflict(db: Db, appointment: Appointment) {
  if (!BLOCKING_STATUSES.has(appointment.status)) return;
  const conflict = await one<Pick<Appointment, "startTime" | "endTime">>(
    db,
    `select start_time as "startTime", end_time as "endTime" from appointments
      where business_id = $1 and professional_id = $6 and date = $2 and id <> $3
        and status in ('pending', 'confirmed', 'completed')
        and start_time < $5::time and $4::time < end_time
      order by start_time
      limit 1`,
    [
      appointment.businessId,
      appointment.date,
      appointment.id,
      appointment.startTime,
      appointment.endTime,
      appointment.professionalId,
    ],
  );
  if (conflict) {
    throw new AppError(
      "conflict",
      `Ya existe una cita de ${formatTimeRange(conflict.startTime, conflict.endTime)} ese día en esa agenda.`,
    );
  }
}

/**
 * Agenda de una cita creada desde el panel. El rol Profesional sólo agenda en la suya. Si no se eligió:
 * la de quien la crea o, si el negocio tiene una sola activa, esa.
 */
export async function resolveAppointmentProfessional(
  db: Db,
  businessId: string,
  actor: Actor,
  scope: AgendaScope,
  requested: string,
): Promise<string> {
  if (scope.professionalId) {
    if (requested && requested !== scope.professionalId) {
      throw new AppError("forbidden", "Sólo puedes agendar citas en tu propia agenda.");
    }
    return scope.professionalId;
  }
  if (requested) {
    const professional = await findProfessional(db, businessId, requested);
    if (!professional.isActive) {
      throw new AppError("validation", `${professional.displayName} está inactivo: elige otro profesional.`);
    }
    return professional.id;
  }
  const active = await listProfessionals(db, businessId, { activeOnly: true });
  const own = active.find((professional) => professional.userId === actor.userId);
  if (own) return own.id;
  if (active.length === 1) return active[0].id;
  if (active.length === 0) throw new AppError("not_found", "El negocio no tiene profesionales activos.");
  throw new AppError("validation", "Elige el profesional de la cita.");
}

/** El profesional tiene que atender el servicio de la cita (como en el formulario y en la página de reservas). */
export async function assertOffersService(db: Db, businessId: string, professionalId: string, serviceId: string) {
  const professional = await findProfessional(db, businessId, professionalId);
  if (offersService(professional, serviceId)) return;
  const service = await one<{ name: string }>(db, "select name from services where id = $1", [serviceId]);
  throw new AppError("validation", `${professional.displayName} no atiende ${service?.name ?? "ese servicio"}: elige otro profesional.`);
}

/**
 * La fecha y hora de la cita se fijan de nuevo (scheduled_at, ver runReminderJob): al moverla, al
 * cambiarle algo que se le avisa al paciente o al reactivarla. Un recordatorio que estuviera en cola
 * deja de valer (era de la versión anterior) y puede salir otro.
 */
const resetsSchedule = (before: Appointment, after: Appointment) =>
  (before.status === "cancelled" && after.status !== "cancelled") || isRescheduled(before, after);

/** Una cita pasa a ocupar cupo del plan si se reactiva o se mueve a otro mes. */
async function assertLimitOnChange(db: Db, before: Appointment, after: Appointment) {
  if (after.status === "cancelled") return;
  if (before.status === "cancelled" || before.date.slice(0, 7) !== after.date.slice(0, 7)) {
    await assertAppointmentLimit(db, after.businessId, after.date, after.id);
  }
}

/** Los datos de una cita del formulario, con el paciente y el servicio comprobados (también los de una serie, spec 011). */
export async function buildAppointmentFields(db: Db, businessId: string, input: unknown) {
  const data = parseInput(appointmentSchema, input);
  await findOwned<Client>(db, "clients", "id", businessId, data.clientId, "El cliente seleccionado no existe.");
  await findOwned<Service>(db, "services", "id", businessId, data.serviceId, "El servicio seleccionado no existe.");
  return {
    clientId: data.clientId,
    /** undefined: el formulario no la trajo (un front anterior); ver resolveExtraClients. */
    requestedExtraClientIds: data.extraClientIds,
    serviceId: data.serviceId,
    date: data.date,
    startTime: data.startTime,
    endTime: addMinutesToTime(data.startTime, data.durationMinutes),
    status: data.status,
    notes: data.notes,
    price: data.price,
    homeVisit: data.homeVisit,
    isVirtual: data.isVirtual,
    /** Vacío: sin elegir (ver resolveAppointmentProfessional). */
    requestedProfessionalId: data.professionalId,
    /** El motivo si la cita pasa a «Cancelada» (spec 058, ver cancelDetailsFor). */
    requestedCancel: data.cancel,
  };
}

/** jsonb: el lugar de una visita a domicilio (o null si es en el local). */
export const homeVisitJson = (visit: HomeVisitAddress | null) => (visit ? JSON.stringify(visit) : null);

/**
 * Guarda los campos editables de una cita y devuelve la fila actualizada. `rescheduled`: la fecha y
 * hora se fijaron de nuevo (ver resetsSchedule).
 * Otro paciente principal (spec 010): la cita recibe un enlace nuevo (`payment_token`, el del pago y
 * el de «Tu cita») y pierde su «Confirmo que voy». Así quien deja de ser el paciente no puede ver ni
 * cancelar la cita de otro con su enlace viejo. En el `set`, `client_id` es el valor anterior. Unir a
 * la ficha (confirmClaim) no pasa por aquí: es la misma persona y conserva los dos.
 * La base borra sola la confirmación si cambian la fecha, la hora o el profesional, o si se cancela
 * (migración 037). La de las otras personas la borra un trigger `after`, que corre después del
 * `returning`: por eso la cita se vuelve a leer al final.
 * El motivo de la cancelación (spec 058) sale de `cancelDetails` (ver cancelDetailsFor) y sólo queda en una
 * cita cancelada: con otro estado se borra, y la actividad conserva el motivo. `at` vacío: ahora.
 */
export async function saveAppointment(db: Db, appointment: Appointment, rescheduled: boolean): Promise<Appointment> {
  const cancel = appointment.status === "cancelled" ? (appointment.cancelDetails ?? null) : null;
  await db.query(
    `update appointments
        set client_id = $2, service_id = $3, date = $4, start_time = $5, end_time = $6,
            status = $7, notes = $8, price = $9, home_visit = $10, professional_id = $11, is_virtual = $12,
            scheduled_at = case when $13 then now() else scheduled_at end,
            cancel_source = $14, cancel_reason = $15, cancel_note = $16, cancelled_by_name = $17,
            cancelled_at = case when $14::text is null then null else coalesce($18::timestamptz, now()) end,
            payment_token = case when client_id is distinct from $2::uuid then replace(gen_random_uuid()::text, '-', '') else payment_token end,
            client_confirmed_at = case when client_id is distinct from $2::uuid then null else client_confirmed_at end,
            updated_at = now()
      where id = $1`,
    [
      appointment.id,
      appointment.clientId,
      appointment.serviceId,
      appointment.date,
      appointment.startTime,
      appointment.endTime,
      appointment.status,
      appointment.notes,
      appointment.price,
      homeVisitJson(appointment.homeVisit),
      appointment.professionalId,
      appointment.isVirtual,
      rescheduled,
      cancel?.source ?? null,
      cancel?.reason ?? null,
      cancel?.note ?? null,
      cancel?.byName ?? null,
      cancel?.at || null,
    ],
  );
  return (await one<Appointment>(db, `select ${appointmentColumns()} from appointments where id = $1`, [appointment.id]))!;
}

/**
 * El motivo de la cancelación que queda en la cita al pasar de `before` a `nextStatus` (spec 058):
 * - con otro estado, ninguno;
 * - si ya estaba cancelada, el que tenía;
 * - si se cancela, el del equipo, obligatorio (`cancel`, ver teamCancelSchema), con quien canceló y ahora.
 * Sin motivo, la API responde que se elija (un panel abierto desde antes de la spec pide actualizar la página).
 */
export function cancelDetailsFor(
  before: Pick<Appointment, "status" | "cancelDetails"> | null,
  nextStatus: AppointmentStatus,
  cancel: unknown,
  byName: string,
): AppointmentCancelDetails | null {
  if (nextStatus !== "cancelled") return null;
  if (before?.status === "cancelled") return before.cancelDetails ?? null;
  const data = parseInput(teamCancelSchema, cancel);
  return { source: "team", reason: data.reason, note: data.note, byName, at: "" };
}

/** El motivo de una cita que se crea ya cancelada, como lo deja una cancelación en la actividad (spec 058). */
async function createdCancelChanges(db: Db, appointment: Appointment) {
  const created = await appointmentForAudit(db, appointment);
  return diffChanges({ ...created, cancelReason: "—", cancelNote: null }, created, APPOINTMENT_FIELDS);
}

/** La cita con los nombres que muestra la auditoría. */
async function appointmentForAudit(db: Db, appointment: Appointment): Promise<AppointmentForAudit> {
  const names = await one<{ clientName: string | null; serviceName: string | null; professionalName: string | null }>(
    db,
    `select (select name from clients where id = $1) as "clientName",
            (select name from services where id = $2) as "serviceName",
            (select display_name from professionals where id = $3) as "professionalName"`,
    [appointment.clientId, appointment.serviceId, appointment.professionalId],
  );
  const extraNames = await clientNamesOf(db, appointment.extraClientIds ?? []);
  const confirmedNames = await clientNamesOf(db, (appointment.clientConfirmations ?? []).map((confirmation) => confirmation.clientId));
  return {
    date: appointment.date,
    time: formatTimeRange(appointment.startTime, appointment.endTime),
    clientName: names?.clientName ?? "—",
    extraClients: extraNames.length > 0 ? joinNames(extraNames) : "Ninguno",
    serviceName: names?.serviceName ?? "—",
    professionalName: names?.professionalName ?? "—",
    status: appointment.status,
    price: appointment.price,
    notes: appointment.notes,
    homeAddress: appointment.homeVisit?.address ?? null,
    modality: appointment.isVirtual ? "Virtual" : appointment.homeVisit ? "A domicilio" : "En el local",
    patientConfirmed: confirmedNames.length > 0 ? joinNames(confirmedNames) : "Nadie",
    cancelReason: cancelReasonLabel(appointment.cancelDetails ?? null) ?? "—",
    cancelNote: appointment.cancelDetails?.note ?? null,
  };
}

/** El servicio con el nombre de su formato de historia clínica. */
/**
 * Personas por sesión de un servicio, tal como cuentan (spec 005): las que tiene guardadas si el negocio
 * tiene las citas con varios pacientes (el interruptor del super admin); si no, 1. Al apagar el
 * interruptor el dato se conserva, para cuando se vuelva a encender.
 */
export const peopleFor = (business: Pick<Business, "multiClientAppointments">, service: Pick<Service, "peoplePerSession">) =>
  business.multiClientAppointments ? service.peoplePerSession : 1;

/** El negocio puede marcar servicios para varias personas (lo habilita el super admin). */
async function canSetPeoplePerSession(db: Db, businessId: string): Promise<boolean> {
  const row = await one<{ enabled: boolean }>(db, "select multi_client_appointments as enabled from businesses where id = $1", [
    businessId,
  ]);
  return row?.enabled ?? false;
}

const STATUS_VERBS: Record<AppointmentStatus, string> = {
  pending: "Marcó como pendiente",
  confirmed: "Confirmó",
  completed: "Marcó como completada",
  cancelled: "Canceló",
  no_show: "Marcó como “No asistió”",
};

/**
 * Un cambio de estado que no se puede hacer responde `conflict` (spec 020, ver canChangeStatus): una cita
 * completada queda fija y ninguna vuelve a Pendiente. Lo comprueban la ficha, «Por cerrar» y «Editar».
 */
export function assertStatusChange(from: AppointmentStatus, to: AppointmentStatus): void {
  const error = statusChangeError(from, to);
  if (error) throw new AppError("conflict", error);
}

/**
 * Guarda un cambio de estado ya comprobado: que no choque con otra cita ni pase del plan, el acceso del
 * profesional al paciente, el aviso al paciente si `notifyPatient` (spec 008: sus emails entran en el cupo de
 * Gmail al enviarse, spec 015) y la entrada en la actividad que da `entry`, con «Estado» en los cambios (lo
 * que leen ntfy y la actividad). Lo usan el cambio de estado del panel y la corrección del propietario.
 * `cancel`: el motivo si la cita se cancela (spec 058, ver cancelDetailsFor).
 */
async function saveStatusChange(
  db: Db,
  actor: Actor,
  before: Appointment,
  nextStatus: AppointmentStatus,
  notifyPatient: boolean,
  entry: (appointment: Appointment) => Promise<{ action: string; summary: string }>,
  cancel?: unknown,
): Promise<Appointment> {
  const updated: Appointment = {
    ...before,
    status: nextStatus,
    cancelDetails: cancelDetailsFor(before, nextStatus, cancel, actor.name),
  };
  await assertNoConflict(db, updated);
  await assertLimitOnChange(db, before, updated);
  const appointment = await saveAppointment(db, updated, resetsSchedule(before, updated));
  // Confirmada (o atendida) por recepción, un administrador o el propietario: el paciente pasa a ser del profesional.
  await releaseClientAccess(db, actor, appointment.id);
  // Tarjeta de fidelización (spec 052): el sello (o su anulación) antes del email, que dice cuántos lleva.
  const unlocked = await onAppointmentStatus(db, before, appointment, actor);
  if (notifyPatient) await notifyAppointmentChange(db, before, appointment, "dashboard", actor.userId);
  await notifyLoyaltyRewards(db, appointment, unlocked);
  // El calendario del profesional se pone al día también sin avisar al paciente (spec 027).
  await syncCalendarInvites(db, [appointment.id]);
  await logAudit(db, {
    businessId: before.businessId,
    actor,
    ...(await entry(appointment)),
    entityType: "appointment",
    entityId: appointment.id,
    changes: diffChanges(await appointmentForAudit(db, before), await appointmentForAudit(db, appointment), APPOINTMENT_FIELDS),
  });
  return appointment;
}

/**
 * El cambio de estado de una cita del panel, ya autorizado y dentro del alcance de quien lo hace (con la
 * fila del negocio bloqueada): la ficha y la lista «Por cerrar» (una por una y «Marcar todas», spec 018)
 * pasan por aquí. Antes, la regla de la spec 020 (assertStatusChange). Guarda la cita, libera el acceso del
 * profesional al paciente si toca, avisa al paciente si `notifyPatient` y deja su entrada en la actividad,
 * con «Estado» en los cambios (ver saveStatusChange). Para cancelar, `cancel` es el motivo (spec 058).
 */
export async function changeAppointmentStatus(
  db: Db,
  actor: Actor,
  before: Appointment,
  nextStatus: AppointmentStatus,
  notifyPatient: boolean,
  cancel?: unknown,
): Promise<Appointment> {
  assertStatusChange(before.status, nextStatus);
  return saveStatusChange(
    db,
    actor,
    before,
    nextStatus,
    notifyPatient,
    async (appointment) => ({
      action: `appointment.${nextStatus}`,
      summary: `${STATUS_VERBS[nextStatus]} la cita de ${await describeAppointment(db, appointment)}${notifyPatient ? "" : WITHOUT_NOTICE}`,
    }),
    cancel,
  );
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
      return appointment;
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
      return appointment;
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

/** Autor de lo que hace el paciente desde «Tu cita», el enlace de sus emails (spec 010). */
export const PATIENT_LINK_ACTOR = "Paciente (desde su email)";

/**
 * El paciente principal cancela su cita desde «Tu cita» (spec 010). La regla (el negocio lo permite y
 * aún está en plazo) la comprueba appointment-page-service.ts con la cita bloqueada. Es el mismo
 * camino que un cambio de estado del panel (spec 008): el email de cancelación a cada persona con la
 * copia al profesional, el aviso al negocio y la actividad con «Estado», que es lo que lee el aviso
 * de ntfy. La hora queda libre. El acceso del rol Profesional a la ficha no se libera: eso lo decide
 * el negocio, nunca el paciente.
 * `cancel`: el motivo y la nota que eligió el paciente, los dos opcionales (spec 058); quedan como suyos.
 */
export async function cancelFromPatientLink(db: Db, before: Appointment, cancel: PatientCancelInput): Promise<Appointment> {
  const cancelDetails: AppointmentCancelDetails = {
    source: "patient",
    reason: cancel.reason,
    note: cancel.note,
    byName: PATIENT_LINK_ACTOR,
    at: "",
  };
  const appointment = await saveAppointment(db, { ...before, status: "cancelled", cancelDetails }, false);
  await notifyAppointmentChange(db, before, appointment, "patient_link", null);
  await syncCalendarInvites(db, [appointment.id]);
  await logAudit(db, {
    businessId: before.businessId,
    actor: null,
    actorName: PATIENT_LINK_ACTOR,
    action: "appointment.client_cancelled",
    entityType: "appointment",
    entityId: appointment.id,
    summary: `Cancelada por el paciente desde su email: ${await describeAppointment(db, appointment)}`,
    changes: diffChanges(await appointmentForAudit(db, before), await appointmentForAudit(db, appointment), APPOINTMENT_FIELDS),
  });
  // Aviso en el celular del propietario (spec 013).
  await notifyPatientCancel(db, appointment);
  return appointment;
}

/**
 * Llegada del paciente (control de asistencia): recepción la marca al verlo en la sala de espera y
 * puede quitarla si se equivocó. Sólo se marca en citas pendientes o confirmadas, y en una completada
 * tampoco se quita: queda fija (spec 020).
 */
export async function setAppointmentArrival(
  ctx: RequestContext,
  businessId: string,
  appointmentId: string,
  arrived: unknown,
): Promise<Appointment> {
  const value = parseInput(z.boolean({ error: "Indica si el paciente llegó" }), arrived);
  return transaction(async (db) => {
    const actor = await authorize(db, ctx, businessId, "appointments.manage", { lock: true });
    const before = await findOwned<Appointment>(db, "appointments", appointmentColumns(), businessId, appointmentId, "Cita no encontrada.");
    assertAppointmentInScope(await agendaScope(db, actor, businessId), before);
    if (value && !["pending", "confirmed"].includes(before.status)) {
      throw new AppError("conflict", "Sólo se marca la llegada en citas pendientes o confirmadas.");
    }
    if (before.status === LOCKED_STATUS) throw new AppError("conflict", LOCKED_STATUS_MESSAGE);
    const appointment = (await one<Appointment>(
      db,
      `update appointments set arrived_at = ${value ? "now()" : "null"}, updated_at = now()
        where id = $1 returning ${appointmentColumns()}`,
      [appointmentId],
    ))!;
    await releaseClientAccess(db, actor, appointmentId);
    await logAudit(db, {
      businessId,
      actor,
      action: value ? "appointment.arrived" : "appointment.arrival_cleared",
      entityType: "appointment",
      entityId: appointmentId,
      summary: `${value ? "Marcó la llegada de" : "Quitó la llegada de"} ${await describeAppointment(db, appointment)}`,
    });
    return appointment;
  });
}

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

/* --------------------------------- Horarios ---------------------------------- */

/** Horarios de todas las agendas del negocio (o de una). */
export async function listSchedules(db: Db, businessId: string, professionalId?: string | null): Promise<Schedule[]> {
  return many<Schedule>(
    db,
    `select ${scheduleColumns()} from schedules
      where business_id = $1 and ($2::uuid is null or professional_id = $2::uuid)
      order by professional_id, day_of_week`,
    [businessId, professionalId ?? null],
  );
}

export const scheduleService = {
  /** El rol Profesional sólo ve el suyo. */
  async list(ctx: RequestContext, businessId: string): Promise<Schedule[]> {
    const actor = await authorize(pool, ctx, businessId);
    return listSchedules(pool, businessId, (await agendaScope(pool, actor, businessId)).professionalId);
  },

  /**
   * Horario semanal de un profesional. Sin `professionalId` (versiones anteriores del panel): el de quien
   * guarda o, si no atiende, el primer profesional activo.
   */
  async saveWeek(ctx: RequestContext, businessId: string, days: unknown, requestedProfessionalId?: string): Promise<Schedule[]> {
    return transaction(async (db) => {
      const actor = await authorize(db, ctx, businessId, "schedule.manage", { lock: true });
      const scope = await agendaScope(db, actor, businessId);
      const week = parseInput(weeklyScheduleSchema, days);
      if (new Set(week.map((day) => day.dayOfWeek)).size !== week.length) {
        throw new AppError("validation", "Cada día de la semana sólo puede aparecer una vez.");
      }
      const professionalId = requestedProfessionalId
        ? (await findProfessional(db, businessId, requestedProfessionalId)).id
        : await resolveAppointmentProfessional(db, businessId, actor, scope, "").catch(async () => {
            const [first] = await listProfessionals(db, businessId, { activeOnly: true });
            if (!first) throw new AppError("not_found", "El negocio no tiene profesionales activos.");
            return first.id;
          });
      if (scope.professionalId && professionalId !== scope.professionalId) {
        throw new AppError("forbidden", "Sólo puedes cambiar tu propio horario.");
      }
      const professional = await findProfessional(db, businessId, professionalId);
      const previousWeek = await listSchedules(db, businessId, professionalId);
      await db.query("delete from schedules where professional_id = $1", [professionalId]);
      for (const day of week) {
        const intervals = [...day.intervals].sort((a, b) => a.start.localeCompare(b.start));
        await db.query(
          "insert into schedules (business_id, professional_id, day_of_week, is_active, intervals) values ($1, $2, $3, $4, $5)",
          [businessId, professionalId, day.dayOfWeek, day.isActive, JSON.stringify(intervals)],
        );
      }
      const savedWeek = await listSchedules(db, businessId, professionalId);
      await logAudit(db, {
        businessId,
        actor,
        action: "schedule.updated",
        entityType: "schedule",
        entityId: professionalId,
        summary: `Actualizó el horario semanal de ${professional.displayName}`,
        changes: scheduleChanges(previousWeek, savedWeek),
      });
      return savedWeek;
    });
  },
};

/* --------------------------------- Bloqueos ---------------------------------- */

export const blockedTimeService = {
  /** Los de todo el negocio y los de cada agenda (el rol Profesional: los generales y los suyos). */
  async list(ctx: RequestContext, businessId: string): Promise<BlockedTime[]> {
    const actor = await authorize(pool, ctx, businessId);
    const { professionalId } = await agendaScope(pool, actor, businessId);
    return many<BlockedTime>(
      pool,
      `select ${blockedTimeColumns()} from blocked_times
        where business_id = $1 and ($2::uuid is null or professional_id is null or professional_id = $2::uuid)
        order by start_date, start_time nulls first`,
      [businessId, professionalId],
    );
  },

  /** El rol Profesional sólo bloquea su agenda; los bloqueos de todo el negocio son de los administradores. */
  async create(ctx: RequestContext, businessId: string, input: unknown): Promise<BlockedTime> {
    return transaction(async (db) => {
      const actor = await authorize(db, ctx, businessId, "schedule.manage", { lock: true });
      const scope = await agendaScope(db, actor, businessId);
      const data = parseInput(blockedTimeSchema, input);
      if (scope.professionalId && data.professionalId !== scope.professionalId) {
        if (data.professionalId) throw new AppError("forbidden", "Sólo puedes bloquear tu propia agenda.");
        data.professionalId = scope.professionalId;
      }
      const professional = data.professionalId ? await findProfessional(db, businessId, data.professionalId) : null;
      const blockedTime = (await one<BlockedTime>(
        db,
        `insert into blocked_times (business_id, reason, start_date, end_date, all_day, start_time, end_time, professional_id)
         values ($1, $2, $3, $4, $5, $6, $7, $8)
         returning ${blockedTimeColumns()}`,
        [
          businessId,
          data.reason,
          data.startDate,
          data.endDate,
          data.allDay,
          data.allDay ? null : data.startTime,
          data.allDay ? null : data.endTime,
          professional?.id ?? null,
        ],
      ))!;
      const range =
        data.startDate === data.endDate
          ? formatNumericDate(data.startDate)
          : `${formatNumericDate(data.startDate)} – ${formatNumericDate(data.endDate)}`;
      await logAudit(db, {
        businessId,
        actor,
        action: "blocked_time.created",
        entityType: "blocked_time",
        entityId: blockedTime.id,
        summary: `Bloqueó ${professional ? `la agenda de ${professional.displayName}` : "la agenda de todo el negocio"}: ${data.reason} (${range}${data.allDay ? "" : `, ${data.startTime}–${data.endTime}`})`,
      });
      return blockedTime;
    });
  },

  async remove(ctx: RequestContext, businessId: string, blockedTimeId: string): Promise<void> {
    await transaction(async (db) => {
      const actor = await authorize(db, ctx, businessId, "schedule.manage", { lock: true });
      const block = await findOwned<BlockedTime>(
        db,
        "blocked_times",
        blockedTimeColumns(),
        businessId,
        blockedTimeId,
        "Bloqueo no encontrado.",
      );
      const { professionalId } = await agendaScope(db, actor, businessId);
      if (professionalId && block.professionalId !== professionalId) {
        throw new AppError("forbidden", "Sólo puedes quitar los bloqueos de tu propia agenda.");
      }
      await db.query("delete from blocked_times where id = $1", [blockedTimeId]);
      await logAudit(db, {
        businessId,
        actor,
        action: "blocked_time.deleted",
        entityType: "blocked_time",
        entityId: blockedTimeId,
        summary: `Eliminó el bloqueo ${block.reason}`,
      });
    });
  },
};
