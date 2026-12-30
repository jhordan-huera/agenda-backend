import { randomUUID } from "node:crypto";
import { z } from "zod";
import { appointmentColumns, paymentReceiptColumns } from "../core/db/columns.ts";
import { isUuid, many, one, pool, transaction, type Db } from "../core/db/pool.ts";
import { AppError } from "../core/http/errors.ts";
import { APPOINTMENT_PAGE_DAYS } from "../shared/lib/constants/business.ts";
import { isPaymentConfirmed } from "../shared/lib/constants/payment.ts";
import { isPriceVisible } from "../shared/lib/format.ts";
import { addDaysISO, getZonedNow } from "../shared/lib/time.ts";
import {
  RECEIPT_MAX_BYTES,
  RECEIPT_RETENTION_MONTHS,
  RECEIPT_UPLOAD_ATTEMPTS,
  receiptInputSchema,
} from "../shared/lib/validations/payment.ts";
import type {
  Appointment,
  BankAccount,
  PaymentReceipt,
  PaymentReceiptUpload,
  PublicPayment,
} from "../shared/types/index.ts";
import { agendaScope, assertAppointmentInScope } from "../core/agenda-scope.ts";
import { describeAppointment, logAudit } from "../core/audit.ts";
import { withLegacyBankAccount } from "./bank-accounts.ts";
import { authorize, parseInput, type RequestContext } from "../core/context.ts";
import { receiptStorage, type FileStorage } from "../core/file-storage.ts";
import { matchesDeclaredType, SIGNATURE_BYTES } from "../core/file-signature.ts";
import { notifyReceiptReceived } from "./notifications.ts";
import { greetingName } from "../core/people.ts";
import { notifyReceipt } from "./push-notices.ts";
import { queueTeamNotice } from "../modules/whatsapp-team/index.ts";
import { minutesUntilStart } from "./reminder-rules.ts";

/**
 * Pago por transferencia. Cada cita tiene un enlace privado (/pago/:token) donde el paciente ve
 * las cuentas de la agenda (todas: transfiere a cualquiera) y sube la foto o el PDF del comprobante
 * (uno por cita), sin sesión: el token es la autorización. El archivo va directo del navegador al
 * bucket privado de comprobantes; el negocio lo abre con una URL firmada de unos minutos y marca la
 * cita como pagada.
 *
 * El enlace deja de abrirse APPOINTMENT_PAGE_DAYS días después de la cita, como «Tu cita» (2026-11-10).
 * Al terminar la subida se comprueba por sus primeros bytes que el archivo sea de verdad una foto o un
 * PDF: el tipo que declara el navegador no basta.
 */

const EXTENSIONS: Record<string, string> = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
  "image/heic": "heic",
  "application/pdf": "pdf",
};

const ALREADY_SENT = "Ya enviaste el comprobante de esta cita. Si te equivocaste de archivo, escríbele al negocio por WhatsApp.";
const NOT_UPLOADED = "El comprobante no terminó de subirse. Vuelve a intentarlo.";
const NOT_A_RECEIPT = "Ese archivo no es una foto ni un PDF. Sube la foto o el PDF del comprobante.";

/** A una cita cancelada o en la que el paciente no se presentó ya no se le envían comprobantes. */
const CLOSED_STATUSES = ["cancelled", "no_show"];

/**
 * Subir el comprobante es confirmar que va (pedido del dueño del producto, 2026-11-10): la cita del
 * paciente principal queda con «Confirmó que va», como si pulsara «Confirmo que voy», si está pendiente o
 * confirmada, aún no empieza y no lo había confirmado. Sin el aviso de la confirmación: ya sale el del
 * comprobante. Un comprobante de una cita que ya pasó no confirma nada.
 */
const confirmsAttendance = (appointment: Appointment, timezone: string) =>
  (appointment.status === "pending" || appointment.status === "confirmed") &&
  !appointment.clientConfirmations.some((confirmation) => confirmation.clientId === appointment.clientId) &&
  minutesUntilStart(appointment.date, appointment.startTime, getZonedNow(timezone)) > 0;

/** Puede elegir «Pagaré en la consulta»: con precio, abierta, sin comprobante ni pago, y antes de que empiece. */
const canPayAtVisit = ({ appointment, allowsAtVisit, timezone }: PaymentContext) =>
  allowsAtVisit &&
  appointment.price > 0 &&
  (appointment.status === "pending" || appointment.status === "confirmed") &&
  !appointment.receiptAt &&
  !appointment.paidAt &&
  minutesUntilStart(appointment.date, appointment.startTime, getZonedNow(timezone)) > 0;

interface PaymentContext {
  appointment: Appointment;
  businessStatus: string;
  businessName: string;
  businessSlug: string;
  logoUrl: string | null;
  phone: string;
  timezone: string;
  /** El negocio pide el comprobante y deja pagar en la consulta (spec 082). */
  allowsAtVisit: boolean;
  currency: string;
  brandColors: PublicPayment["business"]["brandColors"];
  clientName: string;
  serviceName: string;
  showPrice: boolean;
  professionalName: string;
  /** Cuentas de la agenda, la principal primero (vacía: ya no cobra por transferencia). */
  bankAccounts: BankAccount[];
}

/**
 * La cita de un enlace de pago (con su negocio, servicio y agenda). Un enlace inválido, de un negocio
 * suspendido o de una cita de hace más de APPOINTMENT_PAGE_DAYS días no existe.
 */
async function findByToken(db: Db, token: string, lock = false): Promise<PaymentContext> {
  const appointment = /^[0-9a-f]{32}$/.test(token)
    ? await one<Appointment>(
        db,
        `select ${appointmentColumns()} from appointments where payment_token = $1${lock ? " for update" : ""}`,
        [token],
      )
    : null;
  const details = appointment
    ? await one<Omit<PaymentContext, "appointment">>(
        db,
        `select b.status as "businessStatus", b.name as "businessName", b.slug as "businessSlug", b.logo_url as "logoUrl",
                b.phone, b.timezone, b.payment_reminders and b.payment_at_visit as "allowsAtVisit", b.currency, b.brand_colors as "brandColors", c.name as "clientName",
                s.name as "serviceName", s.show_price as "showPrice", p.display_name as "professionalName",
                p.bank_accounts as "bankAccounts"
           from businesses b, clients c, services s, professionals p
          where b.id = $1 and c.id = $2 and s.id = $3 and p.id = $4`,
        [appointment.businessId, appointment.clientId, appointment.serviceId, appointment.professionalId],
      )
    : null;
  // Un negocio suspendido no se distingue de un enlace inexistente.
  if (
    !appointment ||
    !details ||
    details.businessStatus !== "active" ||
    appointment.date < addDaysISO(getZonedNow(details.timezone).date, -APPOINTMENT_PAGE_DAYS)
  ) {
    throw new AppError("not_found", "Este enlace de pago no existe o ya no está disponible.");
  }
  return { appointment, ...details };
}

function requireReceiptStorage(): FileStorage {
  if (!receiptStorage) {
    throw new AppError("unavailable", "Por ahora no se pueden subir comprobantes aquí: envíalo por WhatsApp al negocio.");
  }
  return receiptStorage;
}

const readyReceipts = (db: Db, appointmentId: string) =>
  many<PaymentReceipt>(
    db,
    `select ${paymentReceiptColumns()} from payment_receipts where appointment_id = $1 and status = 'ready' order by created_at`,
    [appointmentId],
  );

export const paymentService = {
  /* ---------------------------------------------- Página de pago (sin sesión) -- */

  async getPublic(token: string): Promise<PublicPayment> {
    const found = await findByToken(pool, token);
    const { appointment } = found;
    return {
      business: {
        name: found.businessName,
        slug: found.businessSlug,
        logoUrl: found.logoUrl,
        phone: found.phone,
        timezone: found.timezone,
        currency: found.currency,
        brandColors: found.brandColors,
      },
      clientName: greetingName(found.clientName),
      serviceName: found.serviceName,
      professionalName: found.professionalName,
      date: appointment.date,
      startTime: appointment.startTime,
      endTime: appointment.endTime,
      status: appointment.status,
      amount: isPriceVisible(found) && appointment.price > 0 ? appointment.price : null,
      // Todas las cuentas: el paciente transfiere a cualquiera.
      ...withLegacyBankAccount(found.bankAccounts),
      receipts: (await readyReceipts(pool, appointment.id)).map(({ id, fileName, createdAt }) => ({ id, fileName, createdAt })),
      // Un pago puesto al completar no está confirmado para el paciente: sigue viendo las cuentas (spec 065).
      paid: isPaymentConfirmed(appointment),
      receiptsEnabled: Boolean(receiptStorage),
      canPayAtVisit: canPayAtVisit(found),
      payAtVisit: appointment.payAtVisitAt !== null,
    };
  },

  /**
   * «Pagaré en la consulta» (spec 082), o volver a la transferencia: detiene los recordatorios del comprobante de esta cita. No confirma que
   * va ni cambia su estado. Volver se puede siempre, aunque el negocio ya no lo ofrezca. Repetirlo no cambia nada ni se vuelve a registrar.
   */
  async setAtVisit(token: string, input: unknown): Promise<PublicPayment> {
    const { atVisit } = parseInput(z.object({ atVisit: z.boolean({ error: "Indica cómo vas a pagar" }) }), input ?? {});
    await transaction(async (db) => {
      const found = await findByToken(db, token, true);
      const { appointment } = found;
      if (atVisit === (appointment.payAtVisitAt !== null)) return;
      if (atVisit && !canPayAtVisit(found)) {
        throw new AppError("conflict", "Ya no se puede elegir pagar en la consulta para esta cita. Si tienes dudas, escríbele al negocio.");
      }
      await db.query(`update appointments set pay_at_visit_at = ${atVisit ? "now()" : "null"} where id = $1`, [appointment.id]);
      await logAudit(db, {
        businessId: appointment.businessId,
        actor: null,
        actorName: "Paciente",
        action: atVisit ? "appointment.pay_at_visit" : "appointment.pay_by_transfer",
        entityType: "appointment",
        entityId: appointment.id,
        summary: `${atVisit ? "Avisó que pagará en la consulta" : "Avisó que pagará por transferencia"}: ${await describeAppointment(db, appointment)}`,
      });
    });
    return paymentService.getPublic(token);
  },

  /** Registra el comprobante (pendiente) y devuelve la URL firmada para subirlo. */
  async requestUpload(token: string, input: unknown): Promise<PaymentReceiptUpload> {
    const data = parseInput(receiptInputSchema, input);
    const storage = requireReceiptStorage();
    return transaction(async (db) => {
      const { appointment } = await findByToken(db, token, true);
      const { businessId } = appointment;
      if (CLOSED_STATUSES.includes(appointment.status)) {
        throw new AppError("conflict", "Esta cita ya no está activa. Si pagaste, escríbele al negocio.");
      }
      const sent = await one<{ ready: number; total: number }>(
        db,
        `select count(*) filter (where status = 'ready')::int as ready, count(*)::int as total
           from payment_receipts where appointment_id = $1`,
        [appointment.id],
      );
      // Un comprobante por cita, y un tope de intentos que no terminaron de subirse.
      if ((sent?.ready ?? 0) > 0) throw new AppError("conflict", ALREADY_SENT);
      if ((sent?.total ?? 0) >= RECEIPT_UPLOAD_ATTEMPTS) {
        throw new AppError("conflict", "Demasiados intentos de subida para esta cita. Envía el comprobante por WhatsApp al negocio.");
      }
      const id = randomUUID();
      const storagePath = `${businessId}/${appointment.id}/${id}.${EXTENSIONS[data.contentType]}`;
      const receipt = (await one<PaymentReceipt>(
        db,
        `insert into payment_receipts (id, business_id, appointment_id, file_name, content_type, size_bytes, storage_path)
         values ($1, $2, $3, $4, $5, $6, $7)
         returning ${paymentReceiptColumns()}`,
        [id, businessId, appointment.id, data.fileName, data.contentType, data.sizeBytes, storagePath],
      ))!;
      const upload = await storage.createUploadUrl(storagePath, data.contentType);
      return { receipt, upload: { url: upload.url, method: "PUT", headers: upload.headers } };
    });
  },

  /**
   * El navegador terminó de subir: se comprueba que el archivo llegó, que no pasa de 10 MB y que es de
   * verdad una foto o un PDF, y se avisa al negocio. Si no lo es, se borran el archivo y su registro.
   *
   * El archivo se mira antes de la transacción (spec 082): el almacenamiento puede tardar, y esperarlo dentro ocupaba una conexión con la
   * cita bloqueada.
   */
  async completeUpload(token: string, receiptId: string): Promise<PaymentReceipt> {
    const storage = requireReceiptStorage();
    const { appointment: found } = await findByToken(pool, token);
    const uploaded = isUuid(receiptId)
      ? await one<{ storagePath: string; contentType: string }>(
          pool,
          `select r.storage_path as "storagePath", r.content_type as "contentType" from payment_receipts r
            where r.id = $1 and r.appointment_id = $2 and r.status = 'pending'
              and not exists (select 1 from payment_receipts sent where sent.appointment_id = r.appointment_id and sent.status = 'ready')`,
          [receiptId, found.id],
        )
      : null;
    // null: ya se completó, ya había otro o no existe; lo decide la transacción.
    const checked = uploaded && (await checkReceiptFile(storage, uploaded));
    const result = await transaction(async (db) => {
      const { appointment, timezone } = await findByToken(db, token, true);
      const receipt = isUuid(receiptId)
        ? await one<{ storagePath: string; status: string; fileName: string; contentType: string }>(
            db,
            `select storage_path as "storagePath", status, file_name as "fileName", content_type as "contentType" from payment_receipts
              where id = $1 and appointment_id = $2 for update`,
            [receiptId, appointment.id],
          )
        : null;
      if (!receipt) throw new AppError("not_found", "Comprobante no encontrado.");
      if (receipt.status === "pending") {
        // Dos pestañas a la vez: la cita está bloqueada, así que sólo la primera queda.
        const alreadySent = await one(db, "select 1 from payment_receipts where appointment_id = $1 and status = 'ready'", [appointment.id]);
        if (alreadySent) {
          await db.query("delete from payment_receipts where id = $1", [receiptId]);
          return { receipt: null, rejected: { path: receipt.storagePath, error: new AppError("conflict", ALREADY_SENT) } };
        }
        if (!checked) throw new AppError("conflict", NOT_UPLOADED);
        const { size, problem } = checked;
        if (problem) {
          await db.query("delete from payment_receipts where id = $1", [receiptId]);
          return { receipt: null, rejected: { path: receipt.storagePath, error: new AppError("validation", problem) } };
        }
        await db.query("update payment_receipts set status = 'ready', size_bytes = $2 where id = $1", [receiptId, size]);
        const confirms = confirmsAttendance(appointment, timezone);
        const updated = (await one<Appointment>(
          db,
          `update appointments
              set receipt_at = now(), pay_at_visit_at = null,
                  client_confirmed_at = case when $2 then coalesce(client_confirmed_at, now()) else client_confirmed_at end
            where id = $1 returning ${appointmentColumns()}`,
          [appointment.id, confirms],
        ))!;
        await notifyReceiptReceived(db, updated);
        await logAudit(db, {
          businessId: appointment.businessId,
          actor: null,
          action: "appointment.receipt_received",
          entityType: "appointment",
          entityId: appointment.id,
          summary: `Comprobante de pago recibido de ${await describeAppointment(db, updated)}${confirms ? ". Con eso, confirmó que va" : ""}`,
        });
        // Aviso en el celular del propietario (spec 013).
        await notifyReceipt(db, updated);
        // Y por Telegram al profesional, con el archivo y «✅ Confirmar» si está pendiente (spec 062).
        await queueTeamNotice(db, { kind: "receipt", appointmentId: appointment.id, actorUserId: null });
      }
      const ready = await one<PaymentReceipt>(db, `select ${paymentReceiptColumns()} from payment_receipts where id = $1`, [receiptId]);
      return { receipt: ready!, rejected: null };
    });
    // Después de confirmar el borrado del registro: el archivo rechazado tampoco se queda.
    if (result.rejected) {
      await removeReceiptFiles([result.rejected.path]);
      throw result.rejected.error;
    }
    return result.receipt!;
  },

  /* ------------------------------------------------------------- Panel -- */

  /** Comprobantes de una cita (los ve quien ve la cita). */
  async listReceipts(ctx: RequestContext, businessId: string, appointmentId: string): Promise<PaymentReceipt[]> {
    const actor = await authorize(pool, ctx, businessId);
    const appointment = await findAppointment(pool, businessId, appointmentId);
    assertAppointmentInScope(await agendaScope(pool, actor, businessId), appointment);
    return readyReceipts(pool, appointmentId);
  },

  /** URL de unos minutos para ver o descargar el comprobante. */
  async receiptUrl(ctx: RequestContext, businessId: string, receiptId: string): Promise<{ url: string }> {
    const storage = requireReceiptStorage();
    const actor = await authorize(pool, ctx, businessId);
    const receipt = isUuid(receiptId)
      ? await one<{ appointmentId: string; storagePath: string; fileName: string }>(
          pool,
          `select appointment_id as "appointmentId", storage_path as "storagePath", file_name as "fileName"
             from payment_receipts where id = $1 and business_id = $2 and status = 'ready'`,
          [receiptId, businessId],
        )
      : null;
    if (!receipt) throw new AppError("not_found", "Comprobante no encontrado.");
    const appointment = await findAppointment(pool, businessId, receipt.appointmentId);
    assertAppointmentInScope(await agendaScope(pool, actor, businessId), appointment);
    return { url: await storage.createDownloadUrl(receipt.storagePath, receipt.fileName) };
  },

  /**
   * Marca la cita como pagada (o lo deshace). Es el pago puesto a mano: deja el origen vacío (spec 065), y con él el
   * paciente ve «Pago confirmado». Marcar una cita que quedó pagada al completarla confirma su pago y queda en la
   * actividad aunque ya estuviera pagada.
   */
  async setPaid(ctx: RequestContext, businessId: string, appointmentId: string, paid: unknown): Promise<Appointment> {
    const value = parseInput(z.boolean({ error: "Indica si la cita está pagada" }), paid);
    return transaction(async (db) => {
      const actor = await authorize(db, ctx, businessId, "appointments.manage", { lock: true });
      const before = await findAppointment(db, businessId, appointmentId);
      assertAppointmentInScope(await agendaScope(db, actor, businessId), before);
      const appointment = (await one<Appointment>(
        db,
        `update appointments set paid_at = ${value ? "coalesce(paid_at, now())" : "null"}, paid_origin = null, updated_at = now()
          where id = $1 returning ${appointmentColumns()}`,
        [appointmentId],
      ))!;
      if (value ? !isPaymentConfirmed(before) : before.paidAt !== null) {
        await logAudit(db, {
          businessId,
          actor,
          action: value ? "appointment.paid" : "appointment.payment_cleared",
          entityType: "appointment",
          entityId: appointmentId,
          summary: `${value ? "Marcó como pagada la cita de" : "Quitó el pago de la cita de"} ${await describeAppointment(db, appointment)}`,
        });
      }
      return appointment;
    });
  },
};

/** El archivo que subió el navegador: cuánto pesa y, si no sirve, por qué. */
async function checkReceiptFile(storage: FileStorage, receipt: { storagePath: string; contentType: string }): Promise<{ size: number; problem: string | null }> {
  const info = await storage.fileInfo(receipt.storagePath);
  if (info === null) throw new AppError("conflict", NOT_UPLOADED);
  const { size } = info;
  if (size > RECEIPT_MAX_BYTES) return { size, problem: "El archivo supera los 10 MB." };
  // El tipo con que se guardó lo eligió el navegador al subirlo: tiene que ser el que se indicó (2026-11-15).
  if (info.contentType !== null && info.contentType !== receipt.contentType) return { size, problem: NOT_A_RECEIPT };
  const head = await storage.readHead(receipt.storagePath, SIGNATURE_BYTES);
  if (head === null) throw new AppError("conflict", NOT_UPLOADED);
  return { size, problem: matchesDeclaredType(head, receipt.contentType) ? null : NOT_A_RECEIPT };
}

async function findAppointment(db: Db, businessId: string, appointmentId: string): Promise<Appointment> {
  const appointment = isUuid(appointmentId)
    ? await one<Appointment>(db, `select ${appointmentColumns()} from appointments where id = $1 and business_id = $2`, [
        appointmentId,
        businessId,
      ])
    : null;
  if (!appointment) throw new AppError("not_found", "Cita no encontrada.");
  return appointment;
}

/** Archivos de los comprobantes de unas citas (para borrarlos del almacenamiento con ellas). */
export async function receiptPaths(db: Db, where: { businessId?: string; clientId?: string }): Promise<string[]> {
  const rows = await many<{ storagePath: string }>(
    db,
    `select r.storage_path as "storagePath" from payment_receipts r join appointments a on a.id = r.appointment_id
      where ($1::uuid is null or r.business_id = $1::uuid) and ($2::uuid is null or a.client_id = $2::uuid)`,
    [where.businessId ?? null, where.clientId ?? null],
  );
  return rows.map((row) => row.storagePath);
}

/** Borra archivos de comprobantes ya sin registro. Después de confirmar el borrado; nunca falla. */
export async function removeReceiptFiles(paths: string[]): Promise<void> {
  if (!paths.length || !receiptStorage) return;
  await receiptStorage
    .remove(paths)
    .catch((error: unknown) => console.error("No se pudieron borrar los comprobantes:", error));
}

/** Comprobantes que se borran en cada ejecución del cron, como máximo. */
const PURGE_BATCH = 500;

/**
 * Comprobantes de citas de hace más de RECEIPT_RETENTION_MONTHS meses: se borran sus archivos y
 * sus registros (la cita conserva si está pagada y cuándo llegó el comprobante). Primero los
 * archivos: si Supabase falla, los registros quedan y se reintenta en la próxima ejecución. Lo
 * llama el cron; devuelve cuántos borró, o null si no hay almacenamiento configurado.
 */
export async function purgeOldReceipts(): Promise<number | null> {
  if (!receiptStorage) return null;
  const old = await many<{ id: string; storagePath: string }>(
    pool,
    `select r.id, r.storage_path as "storagePath" from payment_receipts r join appointments a on a.id = r.appointment_id
      where a.date < (now() - make_interval(months => $1))::date
      order by a.date limit $2`,
    [RECEIPT_RETENTION_MONTHS, PURGE_BATCH],
  );
  if (old.length === 0) return 0;
  await receiptStorage.remove(old.map((receipt) => receipt.storagePath));
  await pool.query("delete from payment_receipts where id = any($1::uuid[])", [old.map((receipt) => receipt.id)]);
  return old.length;
}

/**
 * Subidas que nunca se completaron (más de un día): primero su archivo (el navegador pudo llegar a
 * subirlo) y después su registro. Si el almacenamiento falla, el registro queda y se reintenta en
 * la próxima ejecución. Lo llama el cron.
 */
export async function deleteStalePendingReceipts(): Promise<void> {
  const stale = await many<{ id: string; storagePath: string }>(
    pool,
    `select id, storage_path as "storagePath" from payment_receipts
      where status = 'pending' and created_at < now() - interval '1 day'
      order by created_at limit $1`,
    [PURGE_BATCH],
  );
  if (stale.length === 0) return;
  try {
    await receiptStorage?.remove(stale.map((receipt) => receipt.storagePath));
  } catch (error) {
    console.error("No se pudieron borrar los comprobantes sin terminar de subir:", error instanceof Error ? error.message : error);
    return;
  }
  await pool.query("delete from payment_receipts where id = any($1::uuid[]) and status = 'pending'", [
    stale.map((receipt) => receipt.id),
  ]);
}
