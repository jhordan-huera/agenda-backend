import { config } from "../core/config.ts";
import { many, one, pool, transaction, type Db } from "../core/db/pool.ts";
import { deleteExpiredRateLimits } from "../core/http/rate-limit-store.ts";
import { accountChangeNotice, findAccountChanges } from "../services/account-alerts.ts";
import { saveAccountDay } from "../services/account-days.ts";
import { refreshAnalytics, type AnalyticsRefresh } from "../services/analytics-service.ts";
import { deleteExpiredSessions } from "../services/auth-service.ts";
import { deleteExpiredPatientSessions } from "../services/patient-accounts.ts";
import {
  billableBusinessIds,
  deleteStalePendingBillingReceipts,
  ensureBillingSchedule,
  ensureCharge,
  purgeOldBillingReceipts,
  queueBillingReminder,
  unscheduledBusinessIds,
  voidSuspendedCharges,
} from "../services/billing-service.ts";
import {
  billingReceiptNotice,
  clientImportNotice,
  findBillingReceipts,
  findClientImports,
  findOnlineBookings,
  findPanelAppointments,
  findPanelClients,
  findPanelSeries,
  findSeriesCancellations,
  findStatusChanges,
  newClientNotice,
  onlineBookingNotice,
  panelAppointmentNotice,
  panelSeriesNotice,
  seriesCancelledNotice,
  statusChangeNotice,
  type BookingNotice,
} from "../services/booking-alerts.ts";
import { businessesWithCalendarInvites, syncCalendarInvites, upcomingInviteIds } from "../services/calendar-invites.ts";
import { deleteStalePendingAttachments } from "../services/clinical-attachment-service.ts";
import { saveDailyDatabaseStats, type DatabaseStatsRefresh } from "../services/database-stats-service.ts";
import { deleteUnusedImageUploads } from "../services/image-service.ts";
import { deleteStalePendingReceipts, purgeOldReceipts } from "../services/payment-service.ts";
import { processEmailQueue, scrubEmails, type EmailQueueReport } from "../services/mailer.ts";
import { LOGIN_ALERT_ATTEMPTS } from "../core/login-alerts.ts";
import { maskEmail, shortName } from "../core/masking.ts";
import { runMonthlyReportJob } from "../services/monthly-report.ts";
import { runDailyAgendaJob, runPaymentReminderJob, runReminderJob } from "../services/notifications.ts";
import { runControlReminderJob } from "../services/control-reminders.ts";
import { runSurveyJob } from "../services/surveys.ts";
import { runWaitlistJob } from "../services/waitlist-offers.ts";
import { WAITLIST_KEEP_CLOSED_DAYS } from "../shared/lib/constants/business.ts";
import { cleanupPanelNotices } from "../services/panel-notices.ts";
import { runPushJobs, type PushReport } from "../services/push-notices.ts";
import { DEFAULT_TIMEZONE } from "../shared/lib/constants/app.ts";
import type { EmailType } from "../shared/types/index.ts";
import { purgeOldMessages, queueWhatsAppReminders, runWhatsAppPass, type WhatsAppPassReport } from "../modules/whatsapp/index.ts";
import { changeAppointmentStatus } from "../modules/appointments/index.ts";
import { requestDailyNotice, type DailyNoticeRequest } from "../modules/prospects/index.ts";
import { runTelegramJobs, type TelegramCronReport } from "../modules/telegram/index.ts";
import { runWhatsAppTeamPass, type WhatsAppTeamReport } from "../modules/whatsapp-team/index.ts";

/** Emails puestos en cola y negocios en los que falló el trabajo (se siguió con los demás). */
export interface QueuedReminders {
  queued: number;
  failures: number;
}

/**
 * Ejecuta `work` para cada negocio, cada uno en su propia transacción. Si falla uno (p. ej. por
 * datos rotos), se registra y se sigue con los demás: un negocio no frena el cron de todos ni el
 * envío de la cola de emails.
 */
async function forEachBusiness(ids: string[], job: string, work: (db: Db, id: string) => Promise<number>): Promise<QueuedReminders> {
  const result: QueuedReminders = { queued: 0, failures: 0 };
  for (const id of ids) {
    try {
      result.queued += await transaction((db) => work(db, id));
    } catch (error) {
      result.failures++;
      // Sólo el id del negocio y el motivo: los registros de GitHub Actions son públicos.
      const message = scrubEmails(error instanceof Error ? error.message : String(error)).slice(0, 300);
      console.error(`[${job}] Falló el negocio ${id}: ${message}`);
    }
  }
  return result;
}

/**
 * Pone en cola los recordatorios de citas de todos los negocios activos y, por la mañana, la agenda
 * del día de los profesionales que la piden. Devuelve cuántos emails y en cuántos negocios falló.
 */
export async function queueAllReminders(): Promise<QueuedReminders> {
  const businesses = await many<{ id: string }>(
    pool,
    `select id from businesses
      where status = 'active' and (notification_settings ->> 'reminders')::boolean`,
  );
  const reminders = await forEachBusiness(
    businesses.map(({ id }) => id),
    "recordatorios",
    (db, id) => runReminderJob(db, id),
  );
  const withDailyAgenda = await many<{ id: string }>(
    pool,
    `select distinct p.business_id as id
       from professionals p join businesses b on b.id = p.business_id
      where b.status = 'active' and p.is_active and p.daily_agenda and p.email <> ''`,
  );
  const agendas = await forEachBusiness(
    withDailyAgenda.map(({ id }) => id),
    "agenda del día",
    (db, id) => runDailyAgendaJob(db, id),
  );
  return { queued: reminders.queued + agendas.queued, failures: reminders.failures + agendas.failures };
}

/**
 * Los recordatorios por WhatsApp (spec 060): con el servidor configurado, los negocios activos que habilitó el super
 * admin y tienen los recordatorios encendidos, cada uno en su transacción. Se envían después de los emails
 * (runWhatsAppPass). Devuelve cuántos quedaron en cola y en cuántos negocios falló.
 */
export async function queueWhatsAppReminderJobs(now: Date = new Date()): Promise<QueuedReminders> {
  if (!config.whatsapp) return { queued: 0, failures: 0 };
  const businesses = await many<{ id: string }>(
    pool,
    `select id from businesses
      where status = 'active' and whatsapp_reminders and (notification_settings ->> 'reminders')::boolean`,
  );
  return forEachBusiness(
    businesses.map(({ id }) => id),
    "recordatorios por WhatsApp",
    (db, id) => queueWhatsAppReminders(db, id, now),
  );
}

/**
 * Las invitaciones de calendario (spec 027): en cada pasada, las citas de la ventana de las agendas con el
 * interruptor, negocio por negocio. Las que entran en la ventana reciben la suya y las que cambiaron por
 * otro lado (el nombre del servicio, la dirección del negocio, el email de la agenda) su versión nueva; con
 * la huella, lo demás no se repite. Devuelve cuántas quedaron en cola y en cuántos negocios falló.
 */
export async function queueCalendarInvites(): Promise<QueuedReminders> {
  return forEachBusiness(await businessesWithCalendarInvites(pool), "invitaciones de calendario", async (db, id) =>
    syncCalendarInvites(db, await upcomingInviteIds(db, { businessId: id })),
  );
}

/**
 * Los recordatorios del comprobante de pago (spec 039): en cada pasada, los negocios activos con «Pedir el
 * comprobante de pago», cada uno en su transacción. Cada negocio envía los suyos en el primer paso después de
 * las 9:00 de su hora; los demás pasos de ese día no repiten (runPaymentReminderJob). `now`: el momento (las
 * pruebas avanzan los días). Devuelve cuántos emails quedaron en cola y en cuántos negocios falló.
 */
export async function queuePaymentReminders(now: Date = new Date()): Promise<QueuedReminders> {
  const businesses = await many<{ id: string }>(pool, "select id from businesses where status = 'active' and payment_reminders");
  return forEachBusiness(
    businesses.map(({ id }) => id),
    "recordatorios de pago",
    (db, id) => runPaymentReminderJob(db, id, now),
  );
}

/**
 * La lista de espera (spec 047), en cada pasada: primero lo que se borra en todos los negocios (las horas
 * liberadas ya procesadas hace más de 2 días, las de negocios que apagaron la lista y las esperas cerradas hace
 * más de WAITLIST_KEEP_CLOSED_DAYS) y después, en cada negocio activo con la lista encendida y en su
 * transacción, el aviso de las horas que se liberaron (runWaitlistJob). `now`: el momento (las pruebas lo mueven).
 */
export async function queueWaitlistOffers(now: Date = new Date()): Promise<QueuedReminders> {
  await pool.query("delete from waitlist_freed_slots where processed_at < $1::timestamptz - interval '2 days'", [now.toISOString()]);
  await pool.query(
    `delete from waitlist_freed_slots f using businesses b
      where b.id = f.business_id and f.processed_at is null
        and (b.status <> 'active' or not coalesce((b.booking_settings ->> 'waitlist')::boolean, false))`,
  );
  await pool.query("delete from waitlist_entries where closed_at < $1::timestamptz - make_interval(days => $2)", [
    now.toISOString(),
    WAITLIST_KEEP_CLOSED_DAYS,
  ]);
  const businesses = await many<{ id: string }>(
    pool,
    `select distinct b.id from businesses b
      where b.status = 'active' and coalesce((b.booking_settings ->> 'waitlist')::boolean, false)
        and (exists (select 1 from waitlist_freed_slots f where f.business_id = b.id and f.processed_at is null)
             or exists (select 1 from waitlist_entries w where w.business_id = b.id and w.closed_at is null))`,
  );
  return forEachBusiness(
    businesses.map(({ id }) => id),
    "lista de espera",
    (db, id) => runWaitlistJob(db, id, now),
  );
}

/**
 * La encuesta después de la cita (spec 048), en cada pasada: en cada negocio activo con la encuesta encendida y en
 * su transacción, desde las 10:00 de su hora (runSurveyJob). `now`: el momento (las pruebas lo mueven).
 */
export async function queueSurveyRequests(now: Date = new Date()): Promise<QueuedReminders> {
  const businesses = await many<{ id: string }>(
    pool,
    "select id from businesses where status = 'active' and coalesce((notification_settings ->> 'surveys')::boolean, false)",
  );
  return forEachBusiness(
    businesses.map(({ id }) => id),
    "encuestas",
    (db, id) => runSurveyJob(db, id, now),
  );
}

/**
 * El recordatorio de control (spec 051), en cada pasada: en cada negocio activo con el email encendido y en su
 * transacción, desde las 10:00 de su hora (runControlReminderJob). `now`: el momento (las pruebas lo mueven).
 */
export async function queueControlReminders(now: Date = new Date()): Promise<QueuedReminders> {
  const businesses = await many<{ id: string }>(
    pool,
    "select id from businesses where status = 'active' and coalesce((notification_settings ->> 'controlReminders')::boolean, false)",
  );
  return forEachBusiness(
    businesses.map(({ id }) => id),
    "controles",
    (db, id) => runControlReminderJob(db, id, now),
  );
}

/**
 * El informe mensual al propietario (spec 040), en cada pasada: los negocios activos con propietario y el informe
 * encendido, cada uno en su transacción. Sale del día 1 al 7 desde las 8:00 de su hora, una sola vez por mes
 * (runMonthlyReportJob). `now`: el momento (las pruebas lo mueven). `anyDay`: el envío a mano desde Actions, que
 * manda el del mes anterior aunque ya pasó el día 7 (2026-11-10). Devuelve cuántos quedaron en cola.
 */
export async function queueMonthlyReports(now: Date = new Date(), anyDay = false): Promise<QueuedReminders> {
  const businesses = await many<{ id: string }>(
    pool,
    `select id from businesses
      where status = 'active' and owner_id is not null and coalesce((notification_settings ->> 'monthlyReport')::boolean, true)`,
  );
  return forEachBusiness(
    businesses.map(({ id }) => id),
    "informe mensual",
    (db, id) => runMonthlyReportJob(db, id, now, anyDay),
  );
}

/**
 * El cobro de las mensualidades (spec 029), en cada pasada: primero el día de pago automático de los negocios
 * de pago que todavía no lo tienen (los nuevos, los que volvieron de Free y, al publicarse los precios, los que
 * ya existían); después el cobro del mes de cada negocio que ya llegó a su día de pago y el email de los tres
 * días antes. Cada negocio en su transacción. `at`: el momento (las pruebas lo mueven). Devuelve cuántos días
 * de pago puso, cuántos cobros y recordatorios, y en cuántos negocios falló.
 */
export async function runMonthlyBilling(
  at: Date = new Date(),
): Promise<{ schedules: number; charges: number; reminders: number; voided: number; failures: number }> {
  // Los cobros sin pagar de los negocios suspendidos se anulan (2026-11-10): al suspender ya se hace, y esto
  // recoge los de los que ya estaban suspendidos.
  const { count: voided } = await voidSuspendedCharges(pool);
  const schedules = await forEachBusiness(await unscheduledBusinessIds(pool, at), "día de pago automático", (db, id) =>
    ensureBillingSchedule(db, id, at),
  );
  const ids = await billableBusinessIds(pool);
  const charges = await forEachBusiness(ids, "mensualidades", (db, id) => ensureCharge(db, id, at));
  const reminders = await forEachBusiness(ids, "recordatorio de la mensualidad", (db, id) => queueBillingReminder(db, id, at));
  return {
    schedules: schedules.queued,
    charges: charges.queued,
    reminders: reminders.queued,
    voided,
    failures: schedules.failures + charges.failures + reminders.failures,
  };
}

/** Resumen de una ejecución del cron (scripts/cron.ts). */
export interface ScheduledTasksReport {
  /** Recordatorios puestos en cola en esta ejecución. */
  reminders: number;
  /**
   * Negocios en los que falló preparar los recordatorios, la agenda del día, las invitaciones de calendario,
   * las mensualidades o los recordatorios del comprobante de pago (detalle en el registro).
   */
  reminderFailures: number;
  /**
   * Invitaciones de calendario (spec 027) puestas en cola en esta pasada: las citas que entraron en la
   * ventana o cambiaron por otro lado. Sólo la cifra (el registro es público).
   */
  calendarInvites?: number;
  /**
   * Recordatorios del comprobante de pago (spec 039) puestos en cola en esta pasada: un email por paciente y
   * día. Sólo la cifra (el registro es público).
   */
  paymentReminders?: number;
  /** Informes mensuales (spec 040) puestos en cola en esta pasada. Sólo la cifra (el registro es público). */
  monthlyReports?: number;
  /** Avisos de horas libres de la lista de espera (spec 047) puestos en cola. Sólo la cifra (el registro es público). */
  waitlistOffers?: number;
  /** Encuestas después de la cita (spec 048) puestas en cola. Sólo la cifra (el registro es público). */
  surveyRequests?: number;
  /** Recordatorios de control (spec 051) puestos en cola. Sólo la cifra (el registro es público). */
  controlReminders?: number;
  /**
   * Recordatorios por WhatsApp (spec 060): los puestos en cola, lo que hizo la pasada (enviados, sin WhatsApp, los que
   * ya no valían y los que quedan), los borrados por antigüedad y el estado del número (`changedTo` si cambió: el aviso
   * por ntfy). Sólo cifras: el registro es público. null: la pasada falló (el cron siguió con lo demás).
   */
  whatsapp?: (WhatsAppPassReport & { queued: number; purged: number }) | null;
  /** Avisos por Telegram (spec 062): el bot, las agendas de la mañana, el envío y la limpieza. null: sin configurar. */
  telegram?: TelegramCronReport | null;
  /** El aviso de la mañana de los prospectos (spec 079): sólo si salió, sin cifras. */
  prospects?: DailyNoticeRequest;
  /**
   * Avisos por WhatsApp al equipo (spec 071): el chip, vincular, lo recibido y lo enviado. null: sin
   * WHATSAPP_SESSION_KEY o falló la pasada.
   */
  whatsappTeam?: WhatsAppTeamReport | null;
  /** Lo que hizo esta ejecución con la cola de emails. */
  emails: EmailQueueReport;
  /** Emails enviados desde la ejecución anterior: también los que salieron al momento (reservas, avisos). */
  sentSinceLastRun: number;
  /** Detalle de esos emails (hasta MAX_SENT_DETAILS) para el aviso de ntfy. */
  sentEmails: SentEmail[];
  /** Reservas desde la página pública desde la ejecución anterior. */
  onlineBookings?: number;
  /** El aviso de cada una (hasta MAX_BOOKING_NOTICES), con los datos del paciente a medias. */
  bookingNotices?: BookingNotice[];
  /** Pacientes registrados desde el panel desde la ejecución anterior. */
  panelClients?: number;
  /** El aviso de cada uno (hasta MAX_CLIENT_NOTICES), con quién lo registró y sus datos a medias. */
  clientNotices?: BookingNotice[];
  /** Citas agendadas desde el panel desde la ejecución anterior. */
  panelAppointments?: number;
  /** El aviso de cada una (hasta MAX_APPOINTMENT_NOTICES), con quién la agendó y los pacientes a medias. */
  appointmentNotices?: BookingNotice[];
  /** Series de citas agendadas desde el panel desde la ejecución anterior (spec 011): un aviso por serie. */
  panelSeries?: number;
  /** El aviso de cada una (hasta MAX_SERIES_NOTICES), con sus fechas, quién la agendó y los pacientes a medias. */
  seriesNotices?: BookingNotice[];
  /** «Cancelar ésta y las siguientes» desde la ejecución anterior (spec 011). */
  seriesCancellations?: number;
  /** El aviso de cada una (hasta MAX_SERIES_NOTICES): cuántas citas, desde cuándo, quién y sus emails. */
  seriesCancelNotices?: BookingNotice[];
  /** Cambios de estado de citas desde la ejecución anterior (spec 008). */
  statusChanges?: number;
  /** El aviso de cada uno (hasta MAX_STATUS_NOTICES): de qué estado a cuál, quién y sus emails. */
  statusNotices?: BookingNotice[];
  /** Importaciones de pacientes desde un Excel o un CSV desde la ejecución anterior (spec 012). */
  clientImports?: number;
  /** El aviso de cada una (hasta MAX_IMPORT_NOTICES), con la cifra y quién la hizo, sin datos de pacientes. */
  importNotices?: BookingNotice[];
  /**
   * El cobro de las mensualidades (spec 029): los cobros creados en esta pasada, los recordatorios de los tres
   * días antes, los comprobantes que llegaron desde la ejecución anterior y los de más de 3 meses que se
   * borraron (null: sin almacenamiento). Sólo cifras: el registro es público.
   */
  /** `voided`: cobros sin pagar de negocios suspendidos que esta pasada anuló (2026-11-10). */
  billing?: { charges: number; reminders: number; receipts: number; receiptsPurged: number | null; voided?: number };
  /** El aviso de cada comprobante de mensualidad (hasta MAX_BILLING_RECEIPT_NOTICES), con el negocio y el monto. */
  billingReceiptNotices?: BookingNotice[];
  /** Cambios de seguridad en cuentas de super admin desde la ejecución anterior (spec 009). */
  accountChanges?: number;
  /** El aviso de cada uno (hasta MAX_ACCOUNT_NOTICES), con la cuenta enmascarada. */
  accountNotices?: ReturnType<typeof accountChangeNotice>[];
  /** Fecha de la ejecución anterior (null si es la primera). */
  since: string | null;
  /** Emails que siguen en cola al terminar (reintentos o lote máximo alcanzado). */
  pending: number;
  /** Cuentas con muchos intentos fallidos de inicio de sesión (ver findLoginAttacks). */
  security: LoginAlert[];
  /** Avisos en el celular (spec 013): los que puso en cola esta pasada y el envío de toda la cola. */
  push?: PushReport;
  /**
   * Centro de avisos del panel (spec 014): los que guardó esta pasada en las campanas (citas por cerrar,
   * resumen de las 8 y los del super admin) y los de más de 30 días que borró (null: no se pudo, p. ej.
   * sin la migración 041).
   */
  panelNotices?: { created: number; purged: number | null };
  /**
   * Analítica del super admin (spec 016): si esta pasada preparó la foto de hoy (después de las 06:00 de
   * Ecuador, una vez al día), si ya estaba, si era temprano o si falló (el cron siguió con lo demás).
   */
  analytics?: AnalyticsRefresh;
  /**
   * La foto del tamaño de la base (spec 024): si esta pasada la guardó (después de las 06:00 de Ecuador,
   * una vez al día), si ya estaba, si era temprano o si falló (el cron siguió con lo demás).
   */
  databaseStats?: DatabaseStatsRefresh;
  /** Cuentas de los negocios que han entrado hoy (spec 081); null si no se pudo anotar. */
  accountsToday?: number | null;
  /** Registros de auditoría borrados por antigüedad (purge_audit_logs: sesiones 90 días, acciones 3 meses, historia clínica 5 años). */
  auditPurged: number;
  /** Emails enviados (o fallidos) antes del último lunes a las 12:00 a los que se les borró el contenido. */
  emailContentPurged: number;
  /**
   * Si se le devolvió el espacio a la tabla de los emails (VACUUM FULL): en la pasada del lunes al
   * mediodía o cuando se vacían muchos de golpe. Sólo cuando se intentó.
   */
  emailSpaceReclaimed?: boolean;
  /** Comprobantes de pago borrados por antigüedad (null: sin almacenamiento configurado). */
  receiptsPurged: number | null;
  /** Logos y fotos subidos hace más de 24 h que nadie usa, borrados (null: sin almacenamiento). */
  unusedImagesDeleted: number | null;
  /** Cuentas caducadas de los límites de intentos, borradas. */
  rateLimitsPurged: number;
  /** Las limpiezas que fallaron en esta pasada (spec 070): el cron siguió con lo demás. Sólo si hubo alguna. */
  cleanupFailures?: string[];
  /**
   * El registro del cron de cada lunes: las pasadas borradas y si se devolvió su espacio (VACUUM). Sólo en la
   * primera pasada desde el lunes a las 12:00, la que borra.
   */
  cronLog?: { deleted: number; vacuumed: boolean };
  durationMs: number;
}

/**
 * Un email enviado, tal como sale en el aviso de ntfy: el destinatario con el email enmascarado y,
 * si es de una cita, el paciente con el nombre abreviado ("María L."), sin más datos personales.
 */
export interface SentEmail {
  type: EmailType;
  to: string;
  businessName: string | null;
  /** La cita del email: con ella se junta el email al paciente con su copia al profesional. */
  appointmentId: string | null;
  clientName: string | null;
  date: string | null;
  startTime: string | null;
}

/** Emails detallados en el aviso; del resto sólo se dice cuántos son. */
const MAX_SENT_DETAILS = 40;

/** Una cuenta (email enmascarado: el aviso sale por ntfy) con muchos intentos fallidos. */
export interface LoginAlert {
  account: string;
  attempts: number;
}

/** Intentos fallidos en la última hora, sumando todas las cuentas del equipo, que avisan (revisión 2026-11-18). */
const TEAM_TOTAL_ALERT_ATTEMPTS = 50;
/** Intentos fallidos en cuentas de pacientes, o cuentas puestas en espera, en la última hora que avisan. */
const PATIENT_ALERT_ATTEMPTS = 30;
const PATIENT_ALERT_LOCKS = 5;


/**
 * Cuentas (o emails sin cuenta) con LOGIN_ALERT_ATTEMPTS o más intentos fallidos en la última
 * hora y alguno nuevo desde la ejecución anterior: así la alerta no se repite cada 10 minutos.
 */
async function findLoginAttacks(since: string | null): Promise<LoginAlert[]> {
  const rows = await many<{ email: string | null; attempted: string; attempts: number }>(
    pool,
    `select u.email, max(l.actor_name) as attempted, count(*)::int as attempts
       from audit_logs l left join users u on u.id = l.actor_id
      where l.action = 'session.login_failed' and l.created_at > now() - interval '1 hour'
      group by coalesce(l.actor_id::text, lower(l.actor_name)), u.email
     having count(*) >= $1 and max(l.created_at) > coalesce($2::timestamptz, now() - interval '1 hour')
      order by attempts desc`,
    [LOGIN_ALERT_ATTEMPTS, since],
  );
  const alerts = rows.map((row) => ({ account: maskEmail(row.email ?? row.attempted), attempts: row.attempts }));
  // Ataques repartidos (revisión de seguridad 2026-11-18): pocas pruebas en muchas cuentas no pasan del tope de cada una,
  // pero suman. También las cuentas de pacientes (PIN de 4 números), que antes no dejaban rastro.
  const totals = (await one<{ team: number; patients: number; locked: number; latest: string | null }>(
    pool,
    `select count(*) filter (where action = 'session.login_failed')::int as team,
            count(*) filter (where action = 'patient_account.login_failed')::int as patients,
            count(*) filter (where action = 'patient_account.locked')::int as locked,
            max(created_at) as latest
       from audit_logs
      where action in ('session.login_failed', 'patient_account.login_failed', 'patient_account.locked')
        and created_at > now() - interval '1 hour'`,
  ))!;
  const fresh = totals.latest !== null && (since === null || new Date(totals.latest) > new Date(since));
  if (fresh && totals.team >= TEAM_TOTAL_ALERT_ATTEMPTS) alerts.push({ account: "todas las cuentas del equipo (en total)", attempts: totals.team });
  if (fresh && (totals.patients >= PATIENT_ALERT_ATTEMPTS || totals.locked >= PATIENT_ALERT_LOCKS)) {
    alerts.push({ account: `cuentas de pacientes${totals.locked ? ` (${totals.locked} en espera)` : ""}`, attempts: totals.patients });
  }
  return alerts;
}

/** Hasta 30 lotes de 10 emails por ejecución; lo que quede sale en la siguiente. */
const MAX_EMAIL_BATCHES = 30;
/**
 * Tiempo para empezar envíos en cada ejecución: el job de GitHub tiene 10 minutos y aún debe
 * limpiar y avisar. Lo que quede sale en la siguiente.
 */
const EMAIL_BUDGET_MS = 6 * 60_000;
/**
 * Hasta cuándo puede enviar WhatsApp cada pasada (desde su inicio): después de los emails, con 15 a 25 s entre
 * mensajes, y antes de los 10 minutos del job. Lo que quede sale en la siguiente si sigue en plazo.
 */
const WHATSAPP_DEADLINE_MS = 8 * 60_000;
/** Tiempo para los avisos por Telegram de cada pasada: van uno tras otro, en menos de un segundo cada uno. */
const TELEGRAM_BUDGET_MS = 60_000;
/**
 * El WhatsApp del equipo (spec 071): hasta 4,5 minutos (vincular espera el código; enviar usa 3 como mucho) y nunca
 * después de los 7,5 minutos de la pasada, para que quede tiempo para lo demás antes de los 10 del job.
 */
const WHATSAPP_TEAM_BUDGET_MS = 4.5 * 60_000;
const WHATSAPP_TEAM_DEADLINE_MS = 7.5 * 60_000;

/** Días que se guarda el contenido de cada email (para revisarlo en Actividad → Emails). */
/**
 * El último lunes a las 12:00, hora de Ecuador, en SQL ($1: la hora de la pasada o null para ahora;
 * $2: la zona). Restar 12 horas antes de truncar a la semana da el último lunes a las 12:00.
 */
const LAST_MONDAY_NOON_SQL = `((date_trunc('week', (coalesce($1::timestamptz, now()) at time zone $2) - interval '12 hours')
                       + interval '12 hours') at time zone $2)`;

/** Emails vaciados de una vez a partir de los cuales se devuelve el espacio aunque no sea lunes. */
const EMAIL_VACUUM_MIN = 50;

/**
 * El contenido de un email (texto y HTML, unos 6 KB) es lo que más ocupa en la base. Se borra cada
 * lunes al mediodía, como el registro del cron (decisión del dueño del producto, 2026-11-10; antes, a
 * los 30 días): los enviados o fallidos antes del último lunes a las 12:00 se quedan sin contenido.
 * La fila no se borra: es el registro (a quién, qué tipo, el asunto, cuándo y si se envió) y sirve
 * para no repetir los recordatorios, contar el cupo de Gmail, la analítica y el historial del negocio.
 * Los que siguen en cola no se tocan.
 */
async function purgeOldEmailContent(): Promise<number> {
  const result = await pool.query(
    `update notifications set body = '', html = null, calendar = null
      where status <> 'queued' and coalesce(sent_at, created_at) < ${LAST_MONDAY_NOON_SQL}
        and (body <> '' or html is not null or calendar is not null)`,
    [null, DEFAULT_TIMEZONE],
  );
  return result.rowCount ?? 0;
}

/**
 * Devuelve a la base el espacio de los contenidos borrados. Con un VACUUM normal quedaba reservado: los
 * emails de la semana están al final de la tabla y PostgreSQL no puede recortarla. VACUUM FULL la
 * reescribe con lo que queda (unos KB, en milisegundos). Si falla, el cron sigue y el espacio se
 * reutiliza.
 */
async function reclaimEmailSpace(): Promise<boolean> {
  return pool.query("vacuum (full) notifications").then(
    () => true,
    (error: unknown) => {
      console.error("[cron] No se pudo devolver el espacio de los emails:", error instanceof Error ? error.message : error);
      return false;
    },
  );
}

/**
 * Tareas periódicas: recordatorios, reintentos de la cola de emails y limpieza. En producción
 * las ejecuta el cron de GitHub (scripts/cron.ts) directamente contra la base y Gmail, sin
 * pasar por Vercel. En local nada ejecuta esta pasada entera: el servidor (src/jobs/reminders.ts)
 * sólo hace los recordatorios (también los del comprobante de pago), el paso de las invitaciones de
 * calendario y el envío de la cola. `monthlyReportNow`: el informe mensual del mes anterior sale aunque ya pasó
 * el día 7 (el botón «Enviar el informe mensual ahora» de Actions).
 */
export async function runScheduledTasks({ monthlyReportNow = false }: { monthlyReportNow?: boolean } = {}): Promise<ScheduledTasksReport> {
  const started = Date.now();
  const previous = await one<{ ranAt: string }>(pool, 'select ran_at as "ranAt" from cron_runs order by ran_at desc limit 1');
  const reminders = await queueAllReminders();
  // Antes del envío: así las invitaciones de la ventana salen en esta misma pasada.
  const calendarInvites = await queueCalendarInvites();
  // Las mensualidades (spec 029), también antes del envío: el recordatorio de los tres días antes sale ya.
  const billing = await runMonthlyBilling();
  // Los recordatorios del comprobante de pago (spec 039), también antes del envío: salen en esta pasada.
  const paymentReminders = await queuePaymentReminders();
  // El informe mensual (spec 040), también antes del envío.
  const monthlyReports = await queueMonthlyReports(new Date(), monthlyReportNow);
  // La lista de espera (spec 047), también antes del envío: el aviso de la hora libre sale en esta pasada.
  const waitlistOffers = await queueWaitlistOffers();
  // La encuesta después de la cita (spec 048), también antes del envío.
  const surveyRequests = await queueSurveyRequests();
  // El recordatorio de control (spec 051), también antes del envío.
  const controlReminders = await queueControlReminders();
  // Los recordatorios por WhatsApp (spec 060) también se ponen en cola antes; salen después de los emails.
  const whatsappQueued = await queueWhatsAppReminderJobs();
  const emails = await processEmailQueue({ maxBatches: MAX_EMAIL_BATCHES, deadline: started + EMAIL_BUDGET_MS });
  // Telegram (spec 062), antes de la pasada espaciada de WhatsApp: la agenda de la mañana y lo que no salió al momento.
  const telegram = await runTelegramJobs(Date.now() + TELEGRAM_BUDGET_MS);
  // El WhatsApp del equipo (spec 071), después de Telegram: si falla, el cron sigue.
  const whatsappTeam = await runWhatsAppTeamPass({
    deadline: Math.min(Date.now() + WHATSAPP_TEAM_BUDGET_MS, started + WHATSAPP_TEAM_DEADLINE_MS),
    changeAppointmentStatus,
  }).catch((error: unknown) => {
    console.error(`[whatsapp-equipo] Falló la pasada (${(error as { code?: string })?.code ?? "error"}).`);
    return null;
  });
  // Espaciados (15 a 25 s), con su tope por pasada y el diario. Si falla, el cron sigue con lo demás.
  const whatsappPass = await runWhatsAppPass({ deadline: started + WHATSAPP_DEADLINE_MS }).catch((error: unknown) => {
    console.error(`[whatsapp] Falló la pasada de WhatsApp (${(error as { code?: string })?.code ?? "error"}).`);
    return null;
  });
  const whatsappPurged = await purgeOldMessages().catch(() => 0);
  // El aviso de la mañana de los prospectos (spec 079): lo arma la API, que puede leer la hoja. No lanza.
  const prospects = await requestDailyNotice();
  // Las limpiezas no cortan la pasada (spec 070): si una falla (el almacenamiento caído, por ejemplo), se
  // registra, el informe la nombra y el cron sigue con los avisos, la analítica y su registro. Lo que no
  // borraron se reintenta en la próxima pasada.
  const cleanupFailures: string[] = [];
  const cleanup = async <T>(name: string, run: () => Promise<T>, fallback: T): Promise<T> => {
    try {
      return await run();
    } catch (error) {
      console.error(`[cron] Falló «${name}»; el cron sigue (${(error as { code?: string })?.code ?? "error"}).`);
      cleanupFailures.push(name);
      return fallback;
    }
  };
  await cleanup("sesiones vencidas", deleteExpiredSessions, undefined);
  await cleanup("sesiones vencidas de pacientes", deleteExpiredPatientSessions, undefined);
  await cleanup("adjuntos sin terminar", deleteStalePendingAttachments, undefined);
  await cleanup("comprobantes sin terminar", deleteStalePendingReceipts, undefined);
  await cleanup("comprobantes de mensualidades sin terminar", deleteStalePendingBillingReceipts, undefined);
  const security = await findLoginAttacks(previous?.ranAt ?? null);
  const purged = await cleanup("actividad vieja", () => one<{ deleted: number }>(pool, "select purge_audit_logs() as deleted"), null);
  const emailContentPurged = await cleanup("contenido de emails viejos", purgeOldEmailContent, 0);
  // Si fallan, 0 (null quiere decir «sin almacenamiento»): el fallo lo dice cleanupFailures.
  const receiptsPurged = await cleanup("comprobantes viejos", purgeOldReceipts, 0);
  const billingReceiptsPurged = await cleanup("comprobantes de mensualidades viejos", purgeOldBillingReceipts, 0);
  const unusedImagesDeleted = await cleanup("imágenes sin usar", deleteUnusedImageUploads, 0);
  const rateLimitsPurged = await cleanup("límites vencidos", deleteExpiredRateLimits, 0);
  // Corte en "ahora": lo enviado hasta aquí cuenta en esta ejecución y no en la siguiente.
  const totals = await one<{ at: string; pending: number; sent: number }>(
    pool,
    `select now() as at,
            count(*) filter (where status = 'queued')::int as pending,
            count(*) filter (where status = 'sent' and sent_at <= now())::int as sent
       from notifications
      where status = 'queued' or sent_at > coalesce($1::timestamptz, now() - interval '1 day')`,
    [previous?.ranAt ?? null],
  );
  const sent = await many<SentEmail>(
    pool,
    // El nombre del paciente al que le salió el email (en una cita con varios pacientes, el suyo); si no
    // fue a un paciente (la copia, los avisos al negocio), el del principal.
    `select n.type, n.to_email as "to", b.name as "businessName", a.id as "appointmentId",
            coalesce((select r.name from clients r
                       where lower(r.email) = lower(n.to_email)
                         and (r.id = a.client_id
                              or exists (select 1 from appointment_clients ac where ac.appointment_id = a.id and ac.client_id = r.id))
                       order by r.id = a.client_id desc limit 1), c.name) as "clientName",
            to_char(a.date, 'YYYY-MM-DD') as date, to_char(a.start_time, 'HH24:MI') as "startTime"
       from notifications n
       left join businesses b on b.id = n.business_id
       left join appointments a on a.id = n.appointment_id
       left join clients c on c.id = a.client_id
      where n.status = 'sent' and n.sent_at > coalesce($1::timestamptz, now() - interval '1 day') and n.sent_at <= $2
      order by n.sent_at, n.created_at
      limit $3`,
    [previous?.ranAt ?? null, totals?.at ?? new Date().toISOString(), MAX_SENT_DETAILS],
  );
  // Después de enviar la cola: el aviso dice si los emails de cada reserva ya salieron.
  const online = await findOnlineBookings(pool, previous?.ranAt ?? null, totals?.at ?? new Date().toISOString());
  const panel = await findPanelClients(pool, previous?.ranAt ?? null, totals?.at ?? new Date().toISOString());
  const panelAppointments = await findPanelAppointments(pool, previous?.ranAt ?? null, totals?.at ?? new Date().toISOString());
  const panelSeries = await findPanelSeries(pool, previous?.ranAt ?? null, totals?.at ?? new Date().toISOString());
  const seriesCancellations = await findSeriesCancellations(pool, previous?.ranAt ?? null, totals?.at ?? new Date().toISOString());
  const statusChanges = await findStatusChanges(pool, previous?.ranAt ?? null, totals?.at ?? new Date().toISOString());
  const accountChanges = await findAccountChanges(pool, previous?.ranAt ?? null, totals?.at ?? new Date().toISOString());
  const clientImports = await findClientImports(pool, previous?.ranAt ?? null, totals?.at ?? new Date().toISOString());
  const billingReceipts = await findBillingReceipts(pool, previous?.ranAt ?? null, totals?.at ?? new Date().toISOString());
  // Avisos en el celular (spec 013), después de los de ntfy: citas por cerrar, el resumen de las 8 y los
  // del super admin; después, el envío de la cola y su limpieza.
  const push = await runPushJobs({
    since: previous?.ranAt ?? null,
    until: totals?.at ?? new Date().toISOString(),
    accountChanges: accountChanges.changes,
    loginAttacks: security,
  });
  // Las campanas del panel (spec 014) guardan 30 días: si falla el borrado, el cron sigue.
  const panelPurged = await cleanupPanelNotices().catch((error: unknown) => {
    console.error(`[avisos] No se pudieron borrar los avisos del panel de más de 30 días (${(error as { code?: string })?.code ?? "error"}).`);
    return null;
  });
  // La foto de la analítica (spec 016), una vez al día: si falla, el cron sigue y lo intenta en la próxima pasada.
  const analytics = await refreshAnalytics().catch((error: unknown): AnalyticsRefresh => {
    console.error(`[analítica] No se pudo preparar la foto de hoy (${(error as { code?: string })?.code ?? "error"}).`);
    return { status: "failed", businesses: null, purged: 0 };
  });
  // La foto del tamaño de la base (spec 024), una vez al día: si falla, el cron sigue y lo intenta en la próxima pasada.
  const databaseStats = await saveDailyDatabaseStats().catch((error: unknown): DatabaseStatsRefresh => {
    console.error(`[base de datos] No se pudo guardar la foto de hoy (${(error as { code?: string })?.code ?? "error"}).`);
    return { status: "failed", sizeBytes: null, purged: 0 };
  });
  // Cuántas cuentas entraron hoy (spec 081): cada pasada actualiza la cifra del día. Si falla, el cron sigue.
  const accountsToday = await saveAccountDay().catch((error: unknown) => {
    console.error(`[usuarios] No se pudo anotar cuántas cuentas entraron hoy (${(error as { code?: string })?.code ?? "error"}).`);
    return null;
  });
  const cronLog = await clearCronLog(totals?.at ?? null);
  // El lunes al mediodía (la pasada que borra el registro del cron) o si se vaciaron muchos de golpe.
  const emailSpaceReclaimed =
    emailContentPurged > 0 && (cronLog !== null || emailContentPurged >= EMAIL_VACUUM_MIN) ? await reclaimEmailSpace() : undefined;
  const report: ScheduledTasksReport = {
    reminders: reminders.queued,
    reminderFailures:
      reminders.failures + calendarInvites.failures + billing.failures + paymentReminders.failures + monthlyReports.failures + waitlistOffers.failures + surveyRequests.failures +
      controlReminders.failures + whatsappQueued.failures,
    calendarInvites: calendarInvites.queued,
    paymentReminders: paymentReminders.queued,
    waitlistOffers: waitlistOffers.queued,
    surveyRequests: surveyRequests.queued,
    controlReminders: controlReminders.queued,
    whatsapp: whatsappPass && { ...whatsappPass, queued: whatsappQueued.queued, purged: whatsappPurged },
    telegram,
    prospects,
    whatsappTeam,
    monthlyReports: monthlyReports.queued,
    emails,
    sentSinceLastRun: totals?.sent ?? 0,
    sentEmails: sent.map((email) => ({
      ...email,
      to: maskEmail(email.to),
      clientName: email.clientName ? shortName(email.clientName) : null,
    })),
    onlineBookings: online.total,
    bookingNotices: online.bookings.map(onlineBookingNotice),
    panelClients: panel.total,
    clientNotices: panel.clients.map(newClientNotice),
    panelAppointments: panelAppointments.total,
    appointmentNotices: panelAppointments.appointments.map(panelAppointmentNotice),
    panelSeries: panelSeries.total,
    seriesNotices: panelSeries.series.map(panelSeriesNotice),
    seriesCancellations: seriesCancellations.total,
    seriesCancelNotices: seriesCancellations.cancellations.map(seriesCancelledNotice),
    statusChanges: statusChanges.total,
    statusNotices: statusChanges.changes.map(statusChangeNotice),
    clientImports: clientImports.total,
    importNotices: clientImports.imports.map(clientImportNotice),
    billing: {
      charges: billing.charges,
      reminders: billing.reminders,
      voided: billing.voided,
      receipts: billingReceipts.total,
      receiptsPurged: billingReceiptsPurged,
    },
    billingReceiptNotices: billingReceipts.receipts.map(billingReceiptNotice),
    accountChanges: accountChanges.total,
    accountNotices: accountChanges.changes.map(accountChangeNotice),
    since: previous?.ranAt ?? null,
    pending: totals?.pending ?? 0,
    security,
    push,
    panelNotices: { created: push.panel ?? 0, purged: panelPurged },
    analytics,
    databaseStats,
    accountsToday,
    auditPurged: purged?.deleted ?? 0,
    emailContentPurged,
    ...(emailSpaceReclaimed !== undefined && { emailSpaceReclaimed }),
    receiptsPurged,
    unusedImagesDeleted,
    rateLimitsPurged,
    ...(cleanupFailures.length > 0 && { cleanupFailures }),
    ...(cronLog && { cronLog }),
    durationMs: Date.now() - started,
  };
  await pool.query("insert into cron_runs (ran_at, report) values (coalesce($1::timestamptz, now()), $2)", [
    totals?.at ?? null,
    report,
  ]);
  return report;
}

/**
 * El registro del cron se borra cada lunes al mediodía (hora de Ecuador): la primera pasada desde las
 * 12:00 borra todas las de antes (decisión del dueño del producto, 2026-10-19). Sólo se lee la última.
 * Restar 12 horas antes de truncar a la semana da el último lunes a las 12:00.
 *
 * Va ANTES de guardar la pasada nueva, y si borró algo, VACUUM devuelve el espacio. Con la pasada nueva
 * ya guardada, quedaba al final del archivo y PostgreSQL no podía recortarlo: la tabla seguía ocupando lo
 * de toda la semana anterior (2,2 MB el 2026-10-27). Si VACUUM falla, el cron sigue: el espacio se reutiliza.
 */
async function clearCronLog(at: string | null): Promise<{ deleted: number; vacuumed: boolean } | null> {
  const result = await pool.query(`delete from cron_runs where ran_at < ${LAST_MONDAY_NOON_SQL}`, [at, DEFAULT_TIMEZONE]);
  const deleted = result.rowCount ?? 0;
  if (deleted === 0) return null;
  const vacuumed = await pool.query("vacuum cron_runs").then(
    () => true,
    (error: unknown) => {
      console.error("[cron] No se pudo devolver el espacio del registro del cron:", error instanceof Error ? error.message : error);
      return false;
    },
  );
  return { deleted, vacuumed };
}
