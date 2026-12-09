import { appointmentColumns, clientColumns } from "../../core/db/columns.ts";
import { isUuid, many, one, pool, transaction, type Db } from "../../core/db/pool.ts";
import { findOwned } from "../../core/db/find-owned.ts";
import { AppError } from "../../core/http/errors.ts";
import { DEFAULT_TIMEZONE } from "../../shared/lib/constants/app.ts";
import { clientRequiredFieldsOf, PENDING_PAYMENTS_SINCE } from "../../shared/lib/constants/business.ts";
import { getZonedNow, minutesToTime } from "../../shared/lib/time.ts";
import { clientSchemaFor, confirmClaimSchema } from "../../shared/lib/validations/client.ts";
import type { Appointment, Client, ClientActivity, ClientRequiredFields } from "../../shared/types/index.ts";
import { logAudit } from "../../core/audit.ts";
import { CLIENT_FIELDS, diffChanges } from "../../core/audit-changes.ts";
import {
  agendaScope,
  assertClientInScope,
  ownClientCondition,
  pendingClientCondition,
  type AgendaScope,
} from "../../core/agenda-scope.ts";
import { syncCalendarInvites } from "../../services/calendar-invites.ts";
import { authorize, parseInput, type Actor, type RequestContext } from "../../core/context.ts";
import { mergeLoyalty } from "../../services/loyalty.ts";
import { receiptPaths, removeReceiptFiles } from "../../services/payment-service.ts";
import { pendingPaymentSql } from "../../services/pending-payments.ts";
import { assertClientLimit } from "../../core/plan-limits.ts";

/**
 * Las fichas de los pacientes del negocio: la lista, crear, editar, borrar, unir una reserva online a su ficha y la
 * actividad de cada paciente. Con «sólo sus pacientes», el rol Profesional ve únicamente los suyos (ver agenda-scope).
 */

const byName = (a: { name: string }, b: { name: string }) => a.name.localeCompare(b.name, "es");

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
          : {
              ...client,
              documentId: "",
              email: "",
              phone: "",
              address: "",
              notes: "",
              whatsappReminders: false,
              whatsappRemindersAt: null,
              whatsappRemindersSource: null,
              restricted: true,
            },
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
