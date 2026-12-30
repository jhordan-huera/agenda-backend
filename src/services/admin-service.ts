import { z } from "zod";
import { config } from "../core/config.ts";
import {
  auditLogColumns,
  businessColumns,
  notificationColumns,
  planRequestColumns,
  subscriptionColumns,
  userColumns,
} from "../core/db/columns.ts";
import { isUuid, many, one, pool, transaction, type Db } from "../core/db/pool.ts";
import { AppError } from "../core/http/errors.ts";
import { DEFAULT_TIMEZONE } from "../shared/lib/constants/app.ts";
import {
  CLIENT_REQUIRED_FIELD_OPTIONS,
  clientRequiredFieldsOf,
  paymentReminderDaysLabel,
} from "../shared/lib/constants/business.ts";
import { PLANS, getEffectiveLimits, getPlan } from "../shared/lib/constants/plans.ts";
import { emailTemplates } from "../shared/lib/email/templates.ts";
import { formatUsdAmount } from "../shared/lib/constants/business.ts";
import { formatSupportContact, getFullName, plural } from "../shared/lib/format.ts";
import { ROLE_LABELS } from "../shared/lib/permissions.ts";
import { getZonedNow } from "../shared/lib/time.ts";
import {
  adminBusinessSchema,
  adminMemberSchema,
  businessDeletionSchema,
  businessOwnerSchema,
  businessStatusSchema,
  isSameBusinessName,
  planIdSchema,
  planRejectionSchema,
  panelColorsSchema,
  paymentRemindersSchema,
  platformAdminSchema,
  platformSettingsSchema,
  userPasswordSchema,
} from "../shared/lib/validations/admin.ts";
import { clientRequiredFieldsSchema } from "../shared/lib/validations/client.ts";
import type {
  AdminAuditLog,
  AdminBusinessDetail,
  AdminBusinessSummary,
  AdminGrowthBusiness,
  AdminGrowthDetail,
  AdminPending,
  AdminPlanRequest,
  AdminUserDetail,
  AdminUserSummary,
  AuditChange,
  AuditLog,
  AuditLogPage,
  BrandColors,
  Business,
  BusinessRole,
  BusinessStatus,
  EmailNotification,
  PlanChangeRequest,
  PlanId,
  PlatformAdmin,
  PlatformSettings,
  PlatformStats,
  Subscription,
  TeamMember,
  User,
} from "../shared/types/index.ts";
import { createUserAccount, hashPassword, isEmailRegistered } from "./accounts.ts";
import { discardTemporaryPasswords } from "./password-recovery.ts";
import { discardedEmailSql, emailQuotaStatus } from "./email-limits.ts";
import { ADMIN_AUDIT_QUERY, parseAuditFilters, queryAuditLogs } from "./activity-service.ts";
import { businessAnalytics } from "./analytics-service.ts";
import { firstStepsOf } from "../modules/first-steps/index.ts";
import { adminBusinessBilling, billingCounts, billingOverview, ensureBillingSchedule, monthlyFees, voidSuspendedCharges } from "./billing-service.ts";
import { findTeamMember, listTeamMembers } from "./account-service.ts";
import { logAudit } from "../core/audit.ts";
import { insertBusiness, isSlugTaken } from "./business-factory.ts";
import { authorizeSuperAdmin, parseInput, requireUser, type RequestContext } from "../core/context.ts";
import { fileStorage, imageStorage, receiptStorage, removeFolder } from "../core/file-storage.ts";
import { releaseImages } from "./image-service.ts";
import { receiptPaths, removeReceiptFiles } from "./payment-service.ts";
import { adminReferralsOf, pendingRewardsCount, setReferredByOnCreate } from "./referral-service.ts";
import { appOrigin, PASSWORD_MASK, queueEmail } from "./notifications.ts";
import { LOGIN_ALERT_ATTEMPTS } from "../core/login-alerts.ts";
import { getPlatformSettings } from "../core/platform-settings.ts";
import { assertRoleAllowed, assertUserLimit, countsForPlanSql } from "../core/plan-limits.ts";
import { applyPlanChange } from "./subscriptions.ts";

/**
 * Panel del super admin. Cada operación empieza con authorizeSuperAdmin: aunque
 * alguien llegue a /admin desde el navegador, la API rechaza a quien no lo sea.
 */

/** "nombre", "nombre y cédula", "nombre, cédula y email". */
function listLabels(labels: string[]): string {
  const words = labels.map((label) => label.toLowerCase());
  return words.length <= 1 ? (words[0] ?? "") : `${words.slice(0, -1).join(", ")} y ${words.at(-1)}`;
}

/** Los últimos `count` meses terminando en `current` ("YYYY-MM"). */
function lastMonths(current: string, count: number): string[] {
  const [year, month] = current.split("-").map(Number);
  return Array.from({ length: count }, (_, i) =>
    new Date(Date.UTC(year, month - 1 - (count - 1 - i), 1)).toISOString().slice(0, 7),
  );
}

async function findBusiness(db: Db, businessId: string, lock = false): Promise<Business> {
  const business = isUuid(businessId)
    ? await one<Business>(
        db,
        `select ${businessColumns()} from businesses where id = $1 ${lock ? "for no key update" : ""}`,
        [businessId],
      )
    : null;
  if (!business) throw new AppError("not_found", "Negocio no encontrado.");
  return business;
}

async function findUser(db: Db, userId: string, lock = false): Promise<User> {
  const user = isUuid(userId)
    ? await one<User>(db, `select ${userColumns()} from users where id = $1 ${lock ? "for update" : ""}`, [userId])
    : null;
  if (!user) throw new AppError("not_found", "Usuario no encontrado.");
  return user;
}

/** El último acceso de la cuenta `u`: el inicio de sesión más reciente o el último uso de una sesión abierta. */
const LAST_SIGN_IN_SQL = `greatest((select max(a.created_at) from audit_logs a
                                     where a.entity_type = 'session' and a.action = 'session.login' and a.actor_id = u.id),
                                   (select max(se.last_seen_at) from sessions se where se.user_id = u.id))`;

/**
 * Los dos periodos que compara el inicio del super admin (spec 006), en la zona del panel de
 * plataforma (`$tz`): desde el inicio del mes hasta ahora (`month_start`) y el mismo tiempo desde el
 * inicio del mes pasado (`prev_start` a `prev_end`, sin pasar del inicio de este mes: el 31 de marzo
 * se compara con febrero entero). Una CTE `periods` para un `with`.
 */
const growthPeriodsSql = (tz: string) => `periods as (
    select m.month_start, m.prev_start, least(m.prev_start + (now() - m.month_start), m.month_start) as prev_end
      from (select date_trunc('month', now() at time zone ${tz}) at time zone ${tz} as month_start,
                   (date_trunc('month', now() at time zone ${tz}) - interval '1 month') at time zone ${tz} as prev_start) m
  )`;

/** Los tramos de `recent` (spec 081): los últimos 30 días, hoy incluido, de 3 en 3. */
const RECENT = { days: 30, step: 3 } as const;

/**
 * Resumen de negocios (con propietario, suscripción, uso del plan, última actividad y crecimiento:
 * citas agendadas en lo que va del mes frente a los mismos días del mes pasado, ver growthPeriodsSql).
 * El mes en curso del uso del plan se calcula en la zona horaria de cada negocio, y los pacientes se
 * cuentan como el tope del plan (countsForPlanSql): «Cerca del límite» no da falsos positivos.
 */
async function summarizeBusinesses(db: Db, businessId?: string): Promise<AdminBusinessSummary[]> {
  const rows = await many<
    Business & {
      appointmentsThisMonth: number;
      clients: number;
      users: number;
      professionals: number;
      lastActivityAt: string | null;
      growthCurrent: number;
      growthPrevious: number;
      referralCode: string;
      referredBy: string | null;
    }
  >(
    db,
    `with ${growthPeriodsSql("$2")}
     select ${businessColumns("b")},
            b.referral_code as "referralCode", b.referred_by as "referredBy",
            (select count(*) from appointments a
              where a.business_id = b.id and a.status <> 'cancelled'
                and a.date >= date_trunc('month', now() at time zone b.timezone)::date
                and a.date < (date_trunc('month', now() at time zone b.timezone) + interval '1 month')::date
            ) as "appointmentsThisMonth",
            (select count(*) from clients c where c.business_id = b.id and ${countsForPlanSql("c")}) as clients,
            (select count(*) from business_users bu where bu.business_id = b.id) as users,
            (select count(*) from professionals p where p.business_id = b.id and p.is_active) as professionals,
            (select max(l.created_at) from audit_logs l where l.business_id = b.id) as "lastActivityAt",
            (select count(*) from appointments a
              where a.business_id = b.id and a.status <> 'cancelled' and a.created_at >= p.month_start and a.created_at <= now())::int as "growthCurrent",
            (select count(*) from appointments a
              where a.business_id = b.id and a.status <> 'cancelled'
                and a.created_at >= p.prev_start and a.created_at < p.prev_end)::int as "growthPrevious"
       from businesses b cross join periods p
      where ($1::uuid is null or b.id = $1::uuid)
      order by b.created_at desc`,
    [businessId ?? null, DEFAULT_TIMEZONE],
  );
  const ids = rows.map((row) => row.id);
  const [owners, subscriptions, fees, steps, recent] = await Promise.all([
    many<User>(db, `select ${userColumns()} from users where id = any($1::uuid[])`, [rows.map((row) => row.ownerId)]),
    many<Subscription>(db, `select ${subscriptionColumns()} from subscriptions where business_id = any($1::uuid[])`, [ids]),
    monthlyFees(db),
    firstStepsOf(db, ids),
    many<{ businessId: string; slot: number; appointments: number }>(
      db,
      `select a.business_id as "businessId", (a.date - t.today + ${RECENT.days - 1}) / ${RECENT.step} as slot, count(*)::int as appointments
         from appointments a join businesses b on b.id = a.business_id
        cross join lateral (select (now() at time zone b.timezone)::date as today) t
        where a.business_id = any($1::uuid[]) and a.status <> 'cancelled' and a.date > t.today - ${RECENT.days} and a.date <= t.today
        group by 1, 2`,
      [ids],
    ),
  ]);

  return rows.map((row) => {
    const { appointmentsThisMonth, clients, users, professionals, lastActivityAt, growthCurrent, growthPrevious, referralCode, referredBy, ...business } =
      row;
    const owner = owners.find((user) => user.id === business.ownerId);
    const subscription = subscriptions.find((s) => s.businessId === business.id) ?? null;
    const plan = getPlan(subscription?.plan ?? "free");
    return {
      business,
      owner: owner ? { id: owner.id, name: getFullName(owner), email: owner.email } : null,
      subscription,
      usage: {
        plan: plan.id,
        limits: getEffectiveLimits(plan, subscription?.maxProfessionals ?? null),
        appointmentsThisMonth,
        clients,
        users,
        professionals,
      },
      lastActivityAt,
      growth: { current: growthCurrent, previous: growthPrevious },
      // El programa de referidos (spec 023): el buscador de «Recomendado por» también encuentra el código.
      referralCode,
      referredBy,
      monthlyFee: fees.get(business.id) ?? 0,
      firstSteps: steps.get(business.id),
      recent: Array.from(
        { length: RECENT.days / RECENT.step },
        (_, slot) => recent.find((row) => row.businessId === business.id && row.slot === slot)?.appointments ?? 0,
      ),
    };
  });
}

/**
 * Crecimiento de la plataforma (spec 006): citas agendadas (creadas, sin las canceladas), reservas
 * online, pacientes y negocios nuevos, en los dos periodos de growthPeriodsSql. Los pacientes importados
 * desde un archivo (spec 012) no cuentan como nuevos: son la lista que el negocio ya tenía.
 */
async function platformGrowth(): Promise<PlatformStats["growth"]> {
  const row = (await one<Record<string, string | number>>(
    pool,
    `with ${growthPeriodsSql("$1")}
     select to_char(p.month_start at time zone $1, 'YYYY-MM-DD') as "from",
            to_char(now() at time zone $1, 'YYYY-MM-DD') as "to",
            to_char(p.prev_start at time zone $1, 'YYYY-MM-DD') as "previousFrom",
            to_char(p.prev_end at time zone $1, 'YYYY-MM-DD') as "previousTo",
            (select count(*) from appointments a where a.status <> 'cancelled' and a.created_at >= p.month_start and a.created_at <= now())::int as "appointmentsCurrent",
            (select count(*) from appointments a where a.status <> 'cancelled'
               and a.created_at >= p.prev_start and a.created_at < p.prev_end)::int as "appointmentsPrevious",
            (select count(*) from appointments a where a.status <> 'cancelled' and a.source = 'booking_page'
               and a.created_at >= p.month_start and a.created_at <= now())::int as "onlineCurrent",
            (select count(*) from appointments a where a.status <> 'cancelled' and a.source = 'booking_page'
               and a.created_at >= p.prev_start and a.created_at < p.prev_end)::int as "onlinePrevious",
            (select count(*) from clients c where c.source <> 'import'
               and c.created_at >= p.month_start and c.created_at <= now())::int as "clientsCurrent",
            (select count(*) from clients c where c.source <> 'import'
               and c.created_at >= p.prev_start and c.created_at < p.prev_end)::int as "clientsPrevious",
            (select count(*) from businesses b where b.created_at >= p.month_start and b.created_at <= now())::int as "businessesCurrent",
            (select count(*) from businesses b where b.created_at >= p.prev_start and b.created_at < p.prev_end)::int as "businessesPrevious"
       from periods p`,
    [DEFAULT_TIMEZONE],
  ))!;
  const pair = (name: string) => ({ current: Number(row[`${name}Current`]), previous: Number(row[`${name}Previous`]) });
  // Día a día desde el inicio del mes pasado (para el gráfico), por la fecha en Ecuador.
  const days = await many<{ date: string; appointments: number; online: number; clients: number }>(
    pool,
    `with start as (select (date_trunc('month', now() at time zone $1) - interval '1 month') at time zone $1 as at),
          a as (select to_char(created_at at time zone $1, 'YYYY-MM-DD') as date, count(*)::int as appointments,
                       count(*) filter (where source = 'booking_page')::int as online
                  from appointments, start where status <> 'cancelled' and created_at >= start.at and created_at <= now() group by 1),
          c as (select to_char(created_at at time zone $1, 'YYYY-MM-DD') as date, count(*)::int as clients
                  from clients, start where source <> 'import' and created_at >= start.at and created_at <= now() group by 1)
     select coalesce(a.date, c.date) as date, coalesce(a.appointments, 0) as appointments, coalesce(a.online, 0) as online,
            coalesce(c.clients, 0) as clients
       from a full join c on c.date = a.date`,
    [DEFAULT_TIMEZONE],
  );
  const byDate = new Map(days.map((day) => [day.date, day]));
  const countsOn = (date: string) => {
    const day = byDate.get(date);
    return { appointments: day?.appointments ?? 0, onlineBookings: day?.online ?? 0, newClients: day?.clients ?? 0 };
  };
  const today = Number(String(row.to).slice(8));
  const previousMonth = String(row.previousFrom).slice(0, 7);
  const [year, month] = previousMonth.split("-").map(Number);
  const previousDays = new Date(Date.UTC(year, month, 0)).getUTCDate();
  const currentMonth = String(row.from).slice(0, 7);
  const dayOf = (yearMonth: string, day: number) => `${yearMonth}-${String(day).padStart(2, "0")}`;
  const daily = Array.from({ length: Math.max(today, previousDays) }, (_, index) => {
    const day = index + 1;
    return {
      day,
      current: day <= today ? countsOn(dayOf(currentMonth, day)) : null,
      previous: day <= previousDays ? countsOn(dayOf(previousMonth, day)) : null,
    };
  });
  return {
    from: String(row.from),
    to: String(row.to),
    previousFrom: String(row.previousFrom),
    previousTo: String(row.previousTo),
    appointments: pair("appointments"),
    onlineBookings: pair("online"),
    newClients: pair("clients"),
    newBusinesses: pair("businesses"),
    daily,
  };
}

/** De más a menos este mes, luego por el mes pasado y luego por nombre; sin los negocios en 0 en los dos periodos. */
const byGrowth = <T extends AdminGrowthBusiness>(rows: T[]): T[] =>
  rows
    .filter((row) => row.current > 0 || row.previous > 0)
    .sort((a, b) => b.current - a.current || b.previous - a.previous || a.name.localeCompare(b.name, "es"));

/**
 * El detalle de las tarjetas de «Crecimiento del mes» (spec 042): las cifras de platformGrowth repartidas por
 * negocio, con los mismos periodos y condiciones, así que cada lista suma la cifra de su tarjeta. Sólo cifras: ni
 * pacientes ni citas sueltas (respuestas 1 y 2). Se calcula al abrir un panel del Resumen, no al cargarlo.
 */
async function platformGrowthDetail(): Promise<AdminGrowthDetail> {
  const timezone = [DEFAULT_TIMEZONE];
  // En los dos periodos (el del mes pasado termina antes de que empiece éste): `>= month_start` es este mes y
  // `< prev_end`, el pasado.
  const [periods, appointments, clients, businesses] = await Promise.all([
    one<Pick<AdminGrowthDetail, "from" | "to" | "previousFrom" | "previousTo">>(
      pool,
      `with ${growthPeriodsSql("$1")}
       select to_char(p.month_start at time zone $1, 'YYYY-MM-DD') as "from",
              to_char(now() at time zone $1, 'YYYY-MM-DD') as "to",
              to_char(p.prev_start at time zone $1, 'YYYY-MM-DD') as "previousFrom",
              to_char(p.prev_end at time zone $1, 'YYYY-MM-DD') as "previousTo"
         from periods p`,
      timezone,
    ),
    many<AdminGrowthBusiness & { onlineCurrent: number; onlinePrevious: number }>(
      pool,
      `with ${growthPeriodsSql("$1")},
            counted as (
              select a.business_id,
                     count(*) filter (where a.created_at >= p.month_start)::int as current,
                     count(*) filter (where a.created_at < p.prev_end)::int as previous,
                     count(*) filter (where a.source = 'booking_page' and a.created_at >= p.month_start)::int as "onlineCurrent",
                     count(*) filter (where a.source = 'booking_page' and a.created_at < p.prev_end)::int as "onlinePrevious"
                from appointments a, periods p
               where a.status <> 'cancelled' and a.created_at >= p.prev_start and a.created_at <= now()
               group by a.business_id
            )
       select b.id, b.name, b.status, c.current, c.previous, c."onlineCurrent", c."onlinePrevious"
         from counted c join businesses b on b.id = c.business_id`,
      timezone,
    ),
    // Los pacientes importados desde un archivo (spec 012) no cuentan como nuevos, como en la tarjeta.
    many<AdminGrowthDetail["newClients"][number]>(
      pool,
      `with ${growthPeriodsSql("$1")},
            counted as (
              select c.business_id,
                     count(*) filter (where c.created_at >= p.month_start)::int as current,
                     count(*) filter (where c.created_at < p.prev_end)::int as previous,
                     count(*) filter (where c.source = 'booking_page' and c.created_at >= p.month_start)::int as online,
                     count(*) filter (where c.source = 'dashboard' and c.created_at >= p.month_start)::int as dashboard
                from clients c, periods p
               where c.source <> 'import' and c.created_at >= p.prev_start and c.created_at <= now()
               group by c.business_id
            )
       select b.id, b.name, b.status, c.current, c.previous, c.online, c.dashboard
         from counted c join businesses b on b.id = c.business_id`,
      timezone,
    ),
    many<AdminGrowthDetail["newBusinesses"][number]>(
      pool,
      `with ${growthPeriodsSql("$1")}
       select b.id, b.name, b.status, s.plan, b.created_at as "createdAt"
         from businesses b
         left join subscriptions s on s.business_id = b.id, periods p
        where b.created_at >= p.month_start and b.created_at <= now()
        order by b.created_at desc, b.name`,
      timezone,
    ),
  ]);
  const only = ({ id, name, status }: AdminGrowthBusiness) => ({ id, name, status });
  return {
    ...periods!,
    appointments: byGrowth(appointments.map((row) => ({ ...only(row), current: row.current, previous: row.previous }))),
    onlineBookings: byGrowth(appointments.map((row) => ({ ...only(row), current: row.onlineCurrent, previous: row.onlinePrevious }))),
    newClients: byGrowth(clients),
    newBusinesses: businesses,
  };
}

/** Días del gráfico de emails del inicio del super admin. */
const EMAIL_CHART_DAYS = 14;

/** Emails enviados y fallidos (sin los descartados a propósito) de los últimos 14 días, en Ecuador. */
async function emailsByDay(): Promise<PlatformStats["health"]["emailsByDay"]> {
  const rows = await many<{ date: string; sent: number; failed: number }>(
    pool,
    `with days as (select generate_series((now() at time zone $1)::date - ($2::int - 1), (now() at time zone $1)::date, interval '1 day')::date as day),
          since as (select ((now() at time zone $1)::date - ($2::int - 1))::timestamp at time zone $1 as at)
     select to_char(d.day, 'YYYY-MM-DD') as date,
            (select count(*) from notifications n, since
              where n.status = 'sent' and n.sent_at >= since.at and (n.sent_at at time zone $1)::date = d.day)::int as sent,
            (select count(*) from notifications n, since
              where n.status = 'failed' and n.created_at >= since.at and (n.created_at at time zone $1)::date = d.day
                and not ${discardedEmailSql("n")})::int as failed
       from days d order by d.day`,
    [DEFAULT_TIMEZONE, EMAIL_CHART_DAYS],
  );
  return rows;
}

/**
 * Salud del sistema (spec 006), sólo con cifras: emails de hoy (enviados, fallidos sin los descartados
 * a propósito y los que siguen en cola), el cupo de Gmail (spec 015: los envíos de 24 h y los que
 * esperan), la última pasada del cron y sus errores, la última copia de seguridad registrada, lo que
 * ocupa la base de datos frente al tope del plan de Supabase y los intentos fallidos de inicio de sesión.
 */
async function systemHealth(): Promise<PlatformStats["health"]> {
  const [row, backup, emailDays, emailQuota, database] = await Promise.all([
    one<{
      sent: number;
      failed: number;
      queued: number;
      cronAt: string | null;
      cronFailures: number | null;
      failedLogins: number;
      accountsOnAlert: number;
    }>(
      pool,
      `with today as (select date_trunc('day', now() at time zone $1) at time zone $1 as start)
       select (select count(*) from notifications n, today t where n.status = 'sent' and n.sent_at >= t.start)::int as sent,
              (select count(*) from notifications n, today t
                where n.status = 'failed' and n.created_at >= t.start and not ${discardedEmailSql("n")})::int as failed,
              (select count(*) from notifications where status = 'queued')::int as queued,
              (select ran_at from cron_runs order by ran_at desc limit 1) as "cronAt",
              (select coalesce((report->>'reminderFailures')::int, 0) + coalesce((report->'emails'->>'failed')::int, 0)
                      + coalesce(jsonb_array_length(report->'cleanupFailures'), 0)
                 from cron_runs order by ran_at desc limit 1) as "cronFailures",
              (select count(*) from audit_logs
                where action = 'session.login_failed' and created_at > now() - interval '24 hours')::int as "failedLogins",
              (select count(*) from (select 1 from audit_logs l
                                      where l.action = 'session.login_failed' and l.created_at > now() - interval '1 hour'
                                      group by coalesce(l.actor_id::text, lower(l.actor_name))
                                     having count(*) >= $2) alerts)::int as "accountsOnAlert"`,
      [DEFAULT_TIMEZONE, LOGIN_ALERT_ATTEMPTS],
    ),
    one<{ ranAt: string; ok: boolean; sizeBytes: number | null; error: string }>(
      pool,
      `select ran_at as "ranAt", ok, size_bytes as "sizeBytes", error from backup_runs order by ran_at desc limit 1`,
    ),
    emailsByDay(),
    emailQuotaStatus(pool),
    // Si no se puede medir (permisos), la tarjeta dice «No se pudo medir» y lo demás sigue.
    one<{ sizeBytes: number }>(pool, `select pg_database_size(current_database())::float8 as "sizeBytes"`).catch(() => null),
  ]);
  return {
    emailsToday: { sent: row!.sent, failed: row!.failed, queued: row!.queued },
    emailQuota,
    cron: { lastRunAt: row!.cronAt, failures: row!.cronFailures ?? 0 },
    backup: backup ?? null,
    database: database ? { sizeBytes: Math.round(database.sizeBytes), limitBytes: config.databaseLimitBytes } : null,
    security: { failedLogins24h: row!.failedLogins, accountsOnAlert: row!.accountsOnAlert },
    prospectsKey: config.prospectsCron !== null,
    emailsByDay: emailDays,
  };
}

async function findPendingRequest(db: Db, requestId: string): Promise<PlanChangeRequest> {
  const request = isUuid(requestId)
    ? await one<PlanChangeRequest>(
        db,
        `select ${planRequestColumns()} from plan_change_requests where id = $1 for update`,
        [requestId],
      )
    : null;
  if (!request) throw new AppError("not_found", "Solicitud no encontrada.");
  if (request.status !== "pending") throw new AppError("conflict", "Esta solicitud ya fue resuelta.");
  return request;
}

async function findOwner(db: Db, businessId: string) {
  return one<{ email: string; firstName: string; businessName: string }>(
    db,
    `select u.email, u.first_name as "firstName", b.name as "businessName"
       from businesses b join users u on u.id = b.owner_id
      where b.id = $1`,
    [businessId],
  );
}

/** Configuración pública: la página de registro necesita saber si está abierto. */
export const platformService = {
  getSettings: (): Promise<PlatformSettings> => getPlatformSettings(pool),
};

/**
 * Cuentas de super admin: sólo el principal desactiva o cambia la contraseña de los demás; nadie
 * toca la del principal ni la suya propia desde aquí (la propia se cambia en su configuración).
 */
function assertCanManageAccount(ctx: RequestContext, target: User, action: string): void {
  if (!target.platformRole) return;
  const me = requireUser(ctx);
  if (target.id === me.id) {
    throw new AppError("forbidden", "Tu propia cuenta se gestiona desde tu configuración.");
  }
  if (target.platformOwner) throw new AppError("forbidden", "No se puede " + action + " el super admin principal.");
  if (!me.platformOwner) {
    throw new AppError("forbidden", "Sólo el super admin principal puede " + action + " otro super admin.");
  }
}

export const adminService = {
  /**
   * Lo que espera una respuesta del super admin, para los números del menú (spec 067): se pide cada 3 minutos con
   * el panel abierto, así que sólo cuenta, sin las listas ni las cifras del Resumen.
   */
  async getPending(ctx: RequestContext): Promise<AdminPending> {
    authorizeSuperAdmin(ctx);
    const [billing, requests, referralRewards] = await Promise.all([
      billingCounts(pool),
      one<{ count: number }>(pool, "select count(*)::int as count from plan_change_requests where status = 'pending'"),
      pendingRewardsCount(pool),
    ]);
    return { billing, planRequests: requests?.count ?? 0, referralRewards };
  },

  async getStats(ctx: RequestContext): Promise<PlatformStats> {
    authorizeSuperAdmin(ctx);
    const month = getZonedNow(DEFAULT_TIMEZONE).date.slice(0, 7);
    // Las consultas a la vez: cada ida y vuelta a la base cuenta (sobre todo desde dev:prod).
    const [businesses, counts, growth, health, billing] = await Promise.all([
      many<{ status: BusinessStatus; createdAt: string; plan: PlanId | null; subscriptionStatus: string | null }>(
        pool,
        `select b.status, b.created_at as "createdAt", s.plan, s.status as "subscriptionStatus"
           from businesses b left join subscriptions s on s.business_id = b.id`,
      ),
      one<{ users: number; appointments: number; online: number }>(
        pool,
        `select (select count(*) from users where platform_role is null) as users,
                count(*) as appointments,
                count(*) filter (where source = 'booking_page') as online
           from appointments
          where status <> 'cancelled' and date >= $1::date and date < ($1::date + interval '1 month')`,
        [`${month}-01`],
      ).then((row) => row!),
      platformGrowth(),
      systemHealth(),
      // Los cobros (specs 029 y 080): lo que falta por resolver, lo cobrado y el próximo cobro.
      billingOverview(pool),
    ]);
    // El reparto por plan, sólo con los activos: va junto a «N negocios activos» (spec 015).
    const businessesByPlan = Object.fromEntries(PLANS.map((plan) => [plan.id, 0])) as Record<PlanId, number>;
    for (const business of businesses) if (business.status === "active") businessesByPlan[getPlan(business.plan ?? "free").id]++;
    const active = businesses.filter((b) => b.status === "active").length;
    return {
      businesses: {
        total: businesses.length,
        active,
        suspended: businesses.length - active,
        newThisMonth: businesses.filter((b) => b.createdAt.startsWith(month)).length,
      },
      businessesByPlan,
      users: counts.users,
      appointmentsThisMonth: counts.appointments,
      onlineBookingsThisMonth: counts.online,
      signupsByMonth: lastMonths(month, 6).map((m) => ({
        month: m,
        count: businesses.filter((b) => b.createdAt.startsWith(m)).length,
      })),
      growth,
      health,
      billing,
    };
  },

  /** El detalle de las tarjetas de «Crecimiento del mes» (spec 042): sólo cifras por negocio. */
  async getGrowthDetail(ctx: RequestContext): Promise<AdminGrowthDetail> {
    authorizeSuperAdmin(ctx);
    return platformGrowthDetail();
  },

  async listBusinesses(ctx: RequestContext): Promise<AdminBusinessSummary[]> {
    authorizeSuperAdmin(ctx);
    return summarizeBusinesses(pool);
  },

  async getBusiness(ctx: RequestContext, businessId: string): Promise<AdminBusinessDetail | null> {
    authorizeSuperAdmin(ctx);
    if (!isUuid(businessId)) return null;
    // Puede cambiar de Free a Pro: leer el resumen y la mensualidad después de la transición.
    await transaction((db) => ensureBillingSchedule(db, businessId));
    // El resumen, el equipo, la actividad, su parte de la analítica, sus referidos, su última descarga y su
    // mensualidad a la vez (no dependen entre sí).
    const [[summary], members, recentActivity, analytics, referrals, lastExport, billing] = await Promise.all([
      summarizeBusinesses(pool, businessId),
      listTeamMembers(pool, businessId),
      // Sin los eventos de la historia clínica (spec 025): llevan pacientes, formatos y nombres de archivos.
      many<AuditLog>(
        pool,
        `select ${auditLogColumns()} from audit_logs
          where business_id = $1 and entity_type not in ('session', 'clinical_record')
          order by created_at desc, id desc
          limit 15`,
        [businessId],
      ),
      // «Frente a su tipo» (spec 016): de la última foto de 30 días, sin calcular nada.
      businessAnalytics(businessId),
      // Quién lo recomendó y a quién recomendó (spec 023).
      adminReferralsOf(pool, businessId),
      // «Eliminar negocio» recuerda la descarga de los datos (spec 028): la última, según la actividad. Sólo
      // la fecha: nada de lo que se llevó.
      one<{ at: string | null }>(
        pool,
        "select max(created_at) as at from audit_logs where business_id = $1 and action = 'business.data_exported'",
        [businessId],
      ),
      adminBusinessBilling(pool, businessId),
    ]);
    if (!summary) return null;
    return {
      ...summary,
      members,
      recentActivity,
      analytics,
      referrals,
      lastDataExportAt: lastExport?.at ?? null,
      ...(billing ? { billing } : {}),
    };
  },

  /**
   * Crea el negocio con sus datos, servicios, horario y plan, todavía sin propietario: su cuenta se
   * agrega después (assignBusinessOwner). Su página de reservas funciona desde el primer día. Con
   * «Recomendado por» (spec 023), lo anota con su propia entrada en la actividad.
   */
  async createBusiness(ctx: RequestContext, input: unknown) {
    const actor = authorizeSuperAdmin(ctx);
    const data = parseInput(adminBusinessSchema, input);
    return transaction(async (db) => {
      if (await isSlugTaken(db, data.slug)) {
        throw new AppError("conflict", "Ese enlace de reservas ya está en uso. Prueba con otro.");
      }
      const business = await insertBusiness(db, {
        owner: null,
        profile: {
          name: data.name,
          category: data.category,
          timezone: data.timezone,
          phone: data.phone,
          email: data.email,
          address: data.address,
          description: data.description,
        },
        slug: data.slug,
        plan: data.plan,
        schedules: data.schedules,
        services: data.services.map((service) => ({
          ...service,
          description: "",
          showPrice: true,
          modes: ["business"],
          homeVisitFee: 0,
          isActive: true,
        })),
      });
      await logAudit(db, {
        businessId: business.id,
        actor,
        action: "platform.business_created",
        entityType: "business",
        entityId: business.id,
        summary: `Creó el negocio ${business.name} con el plan ${getPlan(data.plan).name} y ${plural(
          data.services.length,
          "servicio",
          "servicios",
        )}`,
      });
      await setReferredByOnCreate(db, actor, business, data.referredBy);
      return { business };
    });
  },

  /**
   * Propietario de un negocio creado sin él: cuenta nueva (o una existente sin negocio) con la
   * contraseña que elige el super admin; se le envía por email junto con su página de reservas.
   * Si el negocio tiene una sola agenda sin usuario (la del alta), pasa a ser la suya.
   */
  async assignBusinessOwner(ctx: RequestContext, businessId: string, input: unknown): Promise<TeamMember> {
    const actor = authorizeSuperAdmin(ctx);
    const data = parseInput(businessOwnerSchema, input);
    return transaction(async (db) => {
      const business = await findBusiness(db, businessId, true);
      if (business.ownerId) throw new AppError("conflict", "Este negocio ya tiene propietario.");
      const existing = await one<User>(db, `select ${userColumns()} from users where email = $1 for update`, [data.email]);
      if (existing?.platformRole) throw new AppError("conflict", "Ese email pertenece a una cuenta de super admin.");
      if (existing && (await one(db, "select 1 from business_users where user_id = $1", [existing.id]))) {
        throw new AppError("conflict", "Ese email ya pertenece a otro negocio. Usa otro email para el propietario.");
      }
      if (existing && !existing.isActive) {
        throw new AppError(
          "conflict",
          "La cuenta con ese email está desactivada. Reactívala en Usuarios antes de asignarle un negocio.",
        );
      }
      await assertUserLimit(db, businessId);
      if (existing) {
        // También a una cuenta existente se le pone la contraseña elegida (el super admin la conoce)
        // y se cierran sus sesiones abiertas, como al cambiarla desde Usuarios.
        // Temporal (spec 054): al entrar con ella, crea la suya; las temporales del email dejan de servir.
        await db.query("update users set password_hash = $2, password_change_required = true where id = $1", [
          existing.id,
          await hashPassword(data.password),
        ]);
        await db.query("delete from sessions where user_id = $1", [existing.id]);
        await discardTemporaryPasswords(db, existing.id);
        // El teléfono (spec 073): se le pone el escrito sólo si no tenía; el suyo no se pisa.
        await db.query("update users set phone = $2 where id = $1 and trim(phone) = ''", [existing.id, data.phone]);
      }
      const owner = existing ?? (await createUserAccount(db, data));

      await db.query("insert into business_users (business_id, user_id, role, clinical_access) values ($1, $2, 'owner', true)", [
        businessId,
        owner.id,
      ]);
      // Sin email del negocio, los avisos de reservas le llegan al propietario.
      await db.query("update businesses set owner_id = $2, email = case when email = '' then $3 else email end where id = $1", [
        businessId,
        owner.id,
        owner.email,
      ]);
      const agendas = await many<{ id: string; userId: string | null }>(
        db,
        `select id, user_id as "userId" from professionals where business_id = $1`,
        [businessId],
      );
      if (agendas.length === 1 && !agendas[0].userId) {
        await db.query(
          `update professionals
              set user_id = $2,
                  display_name = case when display_name = $3 then $4 else display_name end,
                  avatar_url = coalesce(avatar_url, $5)
            where id = $1`,
          [agendas[0].id, owner.id, business.name, getFullName(owner), owner.avatarUrl],
        );
      }

      await queueEmail(db, {
        businessId,
        type: "business_created",
        to: owner.email,
        secret: data.password,
        ...emailTemplates.businessCreated({
          firstName: owner.firstName,
          businessName: business.name,
          email: owner.email,
          password: PASSWORD_MASK,
          loginUrl: `${appOrigin()}/login`,
          bookingUrl: `${appOrigin()}/book/${business.slug}`,
        }),
      });
      await logAudit(db, {
        businessId,
        actor,
        action: "platform.owner_assigned",
        entityType: "team",
        entityId: owner.id,
        summary: `Agregó a ${getFullName(owner)} como propietario${existing ? " (cuenta que ya existía)" : ""}`,
      });
      return (await findTeamMember(db, businessId, owner.id))!;
    });
  },

  /**
   * Suspender bloquea el panel y la página pública del negocio y anula sus cobros sin pagar (2026-11-10: a un
   * suspendido no se le cobra); reactivar lo devuelve a la normalidad y los cobros siguen desde el próximo mes.
   */
  async setBusinessStatus(ctx: RequestContext, businessId: string, status: unknown): Promise<Business> {
    const actor = authorizeSuperAdmin(ctx);
    const next = parseInput(businessStatusSchema, status);
    return transaction(async (db) => {
      const current = await findBusiness(db, businessId, true);
      if (current.status === next) return current;
      const business = (await one<Business>(
        db,
        `update businesses set status = $2 where id = $1 returning ${businessColumns()}`,
        [businessId, next],
      ))!;

      const suspended = next === "suspended";
      const voided = suspended ? await voidSuspendedCharges(db, { businessId, actorId: actor.userId }) : { count: 0, total: 0 };
      const owner = await one<User>(db, `select ${userColumns()} from users where id = $1`, [business.ownerId]);
      if (owner) {
        const supportContact = formatSupportContact(await getPlatformSettings(db));
        await queueEmail(db, {
          businessId,
          type: suspended ? "business_suspended" : "business_reactivated",
          to: owner.email,
          ...(suspended
            ? emailTemplates.businessSuspended(owner.firstName, business.name, supportContact)
            : emailTemplates.businessReactivated(owner.firstName, business.name, `${appOrigin()}/login`)),
        });
      }
      await logAudit(db, {
        businessId,
        actor,
        action: suspended ? "platform.business_suspended" : "platform.business_reactivated",
        entityType: "business",
        entityId: businessId,
        summary:
          `${suspended ? "Suspendió" : "Reactivó"} el negocio ${business.name}` +
          (voided.count > 0
            ? ` y anuló ${voided.count === 1 ? "su cobro" : `sus ${voided.count} cobros`} sin pagar (${formatUsdAmount(voided.total)})`
            : ""),
      });
      return business;
    });
  },

  /**
   * Elimina el negocio para siempre con todos sus datos (citas, clientes, historias clínicas y
   * archivos) y las cuentas de su equipo, que sólo pertenecían a él. Hay que escribir su nombre.
   */
  async deleteBusiness(ctx: RequestContext, businessId: string, input: unknown): Promise<void> {
    const actor = authorizeSuperAdmin(ctx);
    const { confirmName } = parseInput(businessDeletionSchema, input);
    const { files, receipts, images } = await transaction(async (db) => {
      const business = await findBusiness(db, businessId);
      if (!isSameBusinessName(confirmName, business.name)) {
        throw new AppError("validation", `El nombre no coincide. Escribe «${business.name}» para confirmar.`);
      }
      // Mientras se borra, nadie puede reservar ni crear nada en el negocio.
      await db.query("select 1 from businesses where id = $1 for update", [businessId]);
      const files = await many<{ storagePath: string }>(
        db,
        `select storage_path as "storagePath" from clinical_attachments where business_id = $1`,
        [businessId],
      );
      const members = await many<{ id: string }>(db, "select user_id as id from business_users where business_id = $1", [businessId]);
      const receipts = await receiptPaths(db, { businessId });
      const images = await many<{ url: string | null }>(
        db,
        "select logo_url as url from businesses where id = $1 union select avatar_url from professionals where business_id = $1",
        [businessId],
      );

      // Antes que el negocio, lo que frenaría la cascada: la historia clínica (sus triggers impiden
      // modificarla, y borrar una cita le pondría appointment_id a null) y las citas (sus
      // servicios y profesionales no se pueden borrar mientras existan).
      for (const table of ["clinical_notes", "clinical_attachments", "clinical_profiles", "appointments"]) {
        await db.query(`delete from ${table} where business_id = $1`, [businessId]);
      }
      await db.query("delete from businesses where id = $1", [businessId]); // El resto cae en cascada.
      const accounts = await many<{ id: string; avatarUrl: string | null }>(
        db,
        `delete from users u
          where u.id = any($1::uuid[]) and u.platform_role is null
            and not exists (select 1 from business_users bu where bu.user_id = u.id)
            and not exists (select 1 from businesses b where b.owner_id = u.id)
          returning u.id, u.avatar_url as "avatarUrl"`,
        [members.map((member) => member.id)],
      );

      await logAudit(db, {
        businessId: null,
        actor,
        action: "platform.business_deleted",
        entityType: "business",
        entityId: businessId,
        summary: `Eliminó el negocio ${business.name} (/book/${business.slug})${
          accounts.length ? ` y ${plural(accounts.length, "cuenta", "cuentas")} de su equipo` : ""
        }`,
      });
      return { files, receipts, images: [...images.map((image) => image.url), ...accounts.map((account) => account.avatarUrl)] };
    });

    // Los archivos, una vez confirmado el borrado. Si falla, quedan sin ningún registro que los enlace.
    if (files.length && fileStorage) {
      await fileStorage
        .remove(files.map((file) => file.storagePath))
        .catch((error: unknown) => console.error("No se pudieron borrar los archivos del negocio eliminado:", error));
    }
    await removeReceiptFiles(receipts);
    // Y todo lo que quede en sus carpetas, aunque no tenga registro (subidas a medias, restos).
    for (const storage of [fileStorage, receiptStorage]) {
      if (!storage) continue;
      await removeFolder(storage, `${businessId}/`).catch((error: unknown) =>
        console.error(`No se pudo vaciar la carpeta del negocio eliminado en ${storage.bucket}:`, error),
      );
    }
    // Sus logos y fotos de agendas anteriores: releaseImages sólo borra los que nadie más usa.
    const leftoverImages: string[] = [];
    const storage = imageStorage;
    if (storage) {
      for (const folder of [`logos/${businessId}/`, `profesionales/${businessId}/`]) {
        const found = await storage.list(folder).catch((error: unknown) => {
          console.error("No se pudieron listar las imágenes del negocio eliminado:", error);
          return [];
        });
        leftoverImages.push(...found.map((objectPath) => storage.publicUrl(objectPath)));
      }
    }
    await releaseImages([...images, ...leftoverImages]);
  },

  /** Cambio de plan desde el panel de plataforma: se aplica y se avisa al propietario por email. */
  async changeBusinessPlan(ctx: RequestContext, businessId: string, planId: unknown): Promise<Subscription> {
    const actor = authorizeSuperAdmin(ctx);
    const plan = parseInput(planIdSchema, planId);
    return transaction(async (db) => {
      await findBusiness(db, businessId, true);
      const previous = await one<{ plan: PlanId }>(db, "select plan from subscriptions where business_id = $1", [businessId]);
      const subscription = await applyPlanChange(db, businessId, plan, actor, "platform.plan_changed");
      const owner = await findOwner(db, businessId);
      if (owner && previous?.plan !== plan) {
        await queueEmail(db, {
          businessId,
          type: "plan_changed",
          to: owner.email,
          ...emailTemplates.planChanged(
            owner.firstName,
            owner.businessName,
            getPlan(plan).name,
            `${appOrigin()}/dashboard`,
          ),
        });
      }
      return subscription;
    });
  },

  /**
   * Agendas contratadas por un negocio Business (se cobran por profesional): cuántos profesionales puede
   * tener activos. null: sin tope. No desactiva a nadie: si ya hay más activos, no deja sumar ni reactivar.
   */
  async setMaxProfessionals(ctx: RequestContext, businessId: string, value: unknown): Promise<Subscription> {
    const actor = authorizeSuperAdmin(ctx);
    const max = parseInput(
      z.number({ error: "Indica cuántas agendas contrató" }).int().min(1, "Mínimo una agenda").max(200).nullable(),
      value,
    );
    return transaction(async (db) => {
      const business = await findBusiness(db, businessId, true);
      const before = await one<Subscription>(db, `select ${subscriptionColumns()} from subscriptions where business_id = $1`, [businessId]);
      if (!before) throw new AppError("not_found", "Suscripción no encontrada.");
      const subscription = (await one<Subscription>(
        db,
        `update subscriptions set max_professionals = $2 where business_id = $1 returning ${subscriptionColumns()}`,
        [businessId, max],
      ))!;
      const label = (value: number | null) => (value === null ? "Sin tope" : String(value));
      await logAudit(db, {
        businessId,
        actor,
        action: "platform.max_professionals_changed",
        entityType: "subscription",
        entityId: subscription.id,
        summary: `Cambió las agendas contratadas de ${business.name} a ${label(max)}`,
        changes: [{ label: "Agendas contratadas", before: label(before.maxProfessionals), after: label(max) }],
      });
      return subscription;
    });
  },

  /**
   * Datos del paciente obligatorios al crearlo o editarlo desde el panel de un negocio (el nombre lo es
   * siempre). Sólo el super admin; queda en la actividad del negocio con lo que cambió.
   */
  async setClientRequiredFields(ctx: RequestContext, businessId: string, input: unknown): Promise<Business> {
    const actor = authorizeSuperAdmin(ctx);
    const next = parseInput(clientRequiredFieldsSchema, input);
    return transaction(async (db) => {
      const current = await findBusiness(db, businessId, true);
      const previous = clientRequiredFieldsOf(current);
      const changes = CLIENT_REQUIRED_FIELD_OPTIONS.filter((field) => previous[field.key] !== next[field.key]).map(
        (field) => ({
          label: field.label,
          before: previous[field.key] ? "Obligatorio" : "Opcional",
          after: next[field.key] ? "Obligatorio" : "Opcional",
        }),
      );
      if (changes.length === 0) return current;
      const business = (await one<Business>(
        db,
        `update businesses set client_required_fields = $2::jsonb where id = $1 returning ${businessColumns()}`,
        [businessId, JSON.stringify(next)],
      ))!;
      const required = ["Nombre", ...CLIENT_REQUIRED_FIELD_OPTIONS.filter((field) => next[field.key]).map((field) => field.label)];
      await logAudit(db, {
        businessId,
        actor,
        action: "platform.client_required_fields_changed",
        entityType: "business",
        entityId: businessId,
        summary: `Cambió los datos obligatorios del paciente en ${business.name}: ${listLabels(required)}`,
        changes,
      });
      return business;
    });
  },

  /**
   * Citas con varios pacientes (sesiones de pareja, hasta 3 por cita) en un negocio. Sólo el super admin;
   * queda en la actividad del negocio. Al apagarlo, las citas que ya tienen varios pacientes los conservan
   * (sólo se pueden quitar).
   */
  async setMultiClientAppointments(ctx: RequestContext, businessId: string, value: unknown): Promise<Business> {
    const actor = authorizeSuperAdmin(ctx);
    const enabled = parseInput(z.boolean({ error: "Indica si el negocio puede tener citas con varios pacientes" }), value);
    return transaction(async (db) => {
      const current = await findBusiness(db, businessId, true);
      if (current.multiClientAppointments === enabled) return current;
      const business = (await one<Business>(
        db,
        `update businesses set multi_client_appointments = $2 where id = $1 returning ${businessColumns()}`,
        [businessId, enabled],
      ))!;
      const label = (on: boolean) => (on ? "Sí" : "No");
      await logAudit(db, {
        businessId,
        actor,
        action: "platform.multi_client_appointments_changed",
        entityType: "business",
        entityId: businessId,
        summary: `${enabled ? "Activó" : "Desactivó"} las citas con varios pacientes en ${business.name}`,
        changes: [{ label: "Citas con varios pacientes", before: label(current.multiClientAppointments), after: label(enabled) }],
      });
      return business;
    });
  },

  /**
   * La tarjeta de fidelización de un negocio (spec 052, pedido del dueño 2026-11-18): sólo el super admin la habilita;
   * queda en la actividad del negocio. Al quitarla también se apaga el programa: deja de sumar sellos y sus pacientes
   * dejan de ver la tarjeta. Los sellos, los premios y las cuentas unidas se guardan; lo ya ganado se canjea desde la
   * ficha. Volver a habilitarla no la enciende: lo hace el propietario.
   */
  async setLoyaltyAllowed(ctx: RequestContext, businessId: string, value: unknown): Promise<Business> {
    const actor = authorizeSuperAdmin(ctx);
    const enabled = parseInput(z.boolean({ error: "Indica si el negocio puede tener la tarjeta de fidelización" }), value);
    return transaction(async (db) => {
      const current = await findBusiness(db, businessId, true);
      if (current.loyaltyAllowed === enabled) return current;
      const business = (await one<Business>(
        db,
        `update businesses set loyalty_allowed = $2 where id = $1 returning ${businessColumns()}`,
        [businessId, enabled],
      ))!;
      const turnedOff = enabled
        ? 0
        : ((await db.query("update loyalty_programs set enabled_at = null, updated_at = now() where business_id = $1 and enabled_at is not null", [businessId]))
            .rowCount ?? 0);
      const label = (on: boolean) => (on ? "Sí" : "No");
      await logAudit(db, {
        businessId,
        actor,
        action: "platform.loyalty_allowed_changed",
        entityType: "business",
        entityId: businessId,
        summary: enabled
          ? `Habilitó la tarjeta de fidelización en ${business.name}`
          : `Quitó la tarjeta de fidelización de ${business.name}${turnedOff ? " (estaba encendida: se apagó)" : ""}`,
        changes: [{ label: "Tarjeta de fidelización", before: label(current.loyaltyAllowed), after: label(enabled) }],
      });
      return business;
    });
  },

  /**
   * «Pedir el comprobante de pago» de un negocio (spec 039): `{ enabled, days }`. Sólo el super admin, desde la
   * ficha del negocio en /admin; el negocio no lo cambia (ni el super admin en modo soporte desde su panel: lo
   * ignora account-service). Los recordatorios salen siempre antes de la cita, en los días que elige aquí, que
   * se pueden cambiar con el interruptor encendido. Al apagarlo no sale ningún recordatorio más y los días se
   * conservan. Va a la actividad del negocio y a la de la plataforma (`platform.…`), con el antes y el después.
   */
  async setPaymentReminders(ctx: RequestContext, businessId: string, input: unknown): Promise<Business> {
    const actor = authorizeSuperAdmin(ctx);
    const next = parseInput(paymentRemindersSchema, input ?? {});
    return transaction(async (db) => {
      const current = await findBusiness(db, businessId, true);
      const before = current.paymentReminders;
      const turningOn = next.enabled && !before.enabled;
      // Los días sólo cambian con el interruptor encendido; al apagarlo se conservan.
      const days = next.enabled ? (next.days ?? before.days) : before.days;
      // «Pagaré en la consulta» (spec 082), igual que los días.
      const atVisit = next.enabled ? (next.atVisit ?? before.atVisit ?? true) : (before.atVisit ?? true);
      if (next.enabled === before.enabled && days === before.days && atVisit === before.atVisit) return current;
      const business = (await one<Business>(
        db,
        `update businesses set payment_reminders = $2, payment_reminder_days = $3, payment_at_visit = $4 where id = $1 returning ${businessColumns()}`,
        [businessId, next.enabled, days, atVisit],
      ))!;
      const label = (on: boolean) => (on ? "Sí" : "No");
      const changes: AuditChange[] = [];
      if (next.enabled !== before.enabled) {
        changes.push({ label: "Pedir el comprobante de pago", before: label(before.enabled), after: label(next.enabled) });
      }
      if (days !== before.days) {
        changes.push({ label: "Días de los recordatorios", before: paymentReminderDaysLabel(before.days), after: paymentReminderDaysLabel(days) });
      }
      if (atVisit !== before.atVisit) changes.push({ label: "Dejar pagar en la consulta", before: label(before.atVisit ?? true), after: label(atVisit) });
      await logAudit(db, {
        businessId,
        actor,
        action: "platform.payment_reminders_changed",
        entityType: "business",
        entityId: businessId,
        summary: turningOn
          ? `Activó «Pedir el comprobante de pago» en ${business.name}: ${paymentReminderDaysLabel(days).toLowerCase()}`
          : !next.enabled
            ? `Desactivó «Pedir el comprobante de pago» en ${business.name}`
            : days === before.days
              ? `${atVisit ? "Dejó" : "Ya no deja"} elegir «Pagaré en la consulta» en ${business.name}`
              : `Cambió los días de los recordatorios del comprobante en ${business.name}: ${paymentReminderDaysLabel(days).toLowerCase()}`,
        changes,
      });
      return business;
    });
  },

  /** Solicitudes de cambio de plan: las pendientes primero y después las resueltas en los últimos 30 días. */
  async listPlanRequests(ctx: RequestContext): Promise<AdminPlanRequest[]> {
    authorizeSuperAdmin(ctx);
    return many<AdminPlanRequest>(
      pool,
      `select ${planRequestColumns("r")}, b.name as "businessName", o.email as "ownerEmail"
         from plan_change_requests r
         join businesses b on b.id = r.business_id
         left join users o on o.id = b.owner_id
        where r.status = 'pending' or r.resolved_at > now() - interval '30 days'
        order by (r.status = 'pending') desc, coalesce(r.resolved_at, r.created_at) desc
        limit 100`,
    );
  },

  /** Aplica el plan solicitado y avisa al propietario. */
  async approvePlanRequest(ctx: RequestContext, requestId: string): Promise<void> {
    const actor = authorizeSuperAdmin(ctx);
    await transaction(async (db) => {
      const request = await findPendingRequest(db, requestId);
      await findBusiness(db, request.businessId, true);
      await applyPlanChange(db, request.businessId, request.requestedPlan, actor, "platform.plan_change_approved");
      await db.query(
        "update plan_change_requests set status = 'approved', resolved_at = now(), resolved_by_name = $2 where id = $1",
        [requestId, actor.name],
      );
      const owner = await findOwner(db, request.businessId);
      if (owner) {
        await queueEmail(db, {
          businessId: request.businessId,
          type: "plan_change_approved",
          to: owner.email,
          ...emailTemplates.planChangeApproved(
            owner.firstName,
            owner.businessName,
            getPlan(request.requestedPlan).name,
            `${appOrigin()}/dashboard`,
          ),
        });
      }
    });
  },

  /** Rechaza la solicitud (con un motivo opcional) y avisa al propietario. */
  async rejectPlanRequest(ctx: RequestContext, requestId: string, input: unknown): Promise<void> {
    const actor = authorizeSuperAdmin(ctx);
    const { reason } = parseInput(planRejectionSchema, input ?? {});
    await transaction(async (db) => {
      const request = await findPendingRequest(db, requestId);
      await db.query(
        `update plan_change_requests
            set status = 'rejected', resolved_at = now(), resolved_by_name = $2, rejection_reason = $3
          where id = $1`,
        [requestId, actor.name, reason],
      );
      const planName = getPlan(request.requestedPlan).name;
      const owner = await findOwner(db, request.businessId);
      if (owner) {
        const supportContact = formatSupportContact(await getPlatformSettings(db));
        await queueEmail(db, {
          businessId: request.businessId,
          type: "plan_change_rejected",
          to: owner.email,
          ...emailTemplates.planChangeRejected(owner.firstName, owner.businessName, planName, reason, supportContact),
        });
      }
      await logAudit(db, {
        businessId: request.businessId,
        actor,
        action: "platform.plan_change_rejected",
        entityType: "subscription",
        entityId: requestId,
        summary: `Rechazó la solicitud del plan ${planName}${reason ? `: ${reason}` : ""}`,
      });
    });
  },

  async listUsers(ctx: RequestContext): Promise<AdminUserSummary[]> {
    authorizeSuperAdmin(ctx);
    const [users, memberships] = await Promise.all([
      many<User & { lastSignInAt: string | null }>(pool, `select ${userColumns("u")}, ${LAST_SIGN_IN_SQL} as "lastSignInAt" from users u order by u.created_at desc`),
      many<{ userId: string; businessId: string; businessName: string; role: BusinessRole }>(
        pool,
        `select bu.user_id as "userId", bu.business_id as "businessId", b.name as "businessName", bu.role
           from business_users bu join businesses b on b.id = bu.business_id`,
      ),
    ]);
    return users.map(({ lastSignInAt, ...user }) => ({
      user,
      lastSignInAt,
      memberships: memberships
        .filter((m) => m.userId === user.id)
        .map(({ businessId, businessName, role }) => ({ businessId, businessName, role })),
    }));
  },

  /**
   * La ficha de una cuenta (spec 072): sus negocios, cómo entra y sus 5 acciones más recientes, sin los inicios de
   * sesión ni la historia clínica. Es una consulta: no va a la actividad.
   */
  async getUser(ctx: RequestContext, userId: string): Promise<AdminUserDetail> {
    authorizeSuperAdmin(ctx);
    if (!isUuid(userId)) throw new AppError("not_found", "No se encontró la cuenta.");
    type Row = User & Pick<AdminUserDetail, "lastSignInAt" | "openSessions" | "twoFactorEnabled" | "passwordChangeRequired">;
    const [row, memberships, activity] = await Promise.all([
      one<Row>(
        pool,
        `select ${userColumns("u")}, ${LAST_SIGN_IN_SQL} as "lastSignInAt",
                (select count(*)::int from sessions se where se.user_id = u.id and se.expires_at > now()) as "openSessions",
                u.two_factor_enabled_at is not null as "twoFactorEnabled",
                u.password_change_required as "passwordChangeRequired"
           from users u
          where u.id = $1`,
        [userId],
      ),
      many<AdminUserSummary["memberships"][number]>(
        pool,
        `select bu.business_id as "businessId", b.name as "businessName", bu.role
           from business_users bu join businesses b on b.id = bu.business_id
          where bu.user_id = $1
          order by b.name`,
        [userId],
      ),
      queryAuditLogs<AdminAuditLog>(
        pool,
        {
          ...ADMIN_AUDIT_QUERY,
          where: ["l.actor_id = $1", "l.entity_type not in ('session', 'clinical_record')"],
          values: [userId],
        },
        parseAuditFilters({ limit: "5" }),
      ),
    ]);
    if (!row) throw new AppError("not_found", "No se encontró la cuenta.");
    const { lastSignInAt, openSessions, twoFactorEnabled, passwordChangeRequired, ...user } = row;
    return {
      user,
      memberships,
      lastSignInAt,
      openSessions,
      twoFactorEnabled,
      passwordChangeRequired,
      recentActivity: activity.entries,
    };
  },

  async setUserActive(ctx: RequestContext, userId: string, isActive: unknown): Promise<User> {
    const actor = authorizeSuperAdmin(ctx);
    const active = parseInput(z.boolean(), isActive);
    return transaction(async (db) => {
      const current = await findUser(db, userId, true);
      assertCanManageAccount(ctx, current, "desactivar");
      if (current.isActive === active) return current;
      const user = (await one<User>(db, `update users set is_active = $2 where id = $1 returning ${userColumns()}`, [
        userId,
        active,
      ]))!;
      if (!active) await db.query("delete from sessions where user_id = $1", [userId]);
      await logAudit(db, {
        businessId: null,
        actor,
        action: active ? "platform.user_enabled" : "platform.user_disabled",
        entityType: "user",
        entityId: userId,
        summary: `${active ? "Reactivó" : "Desactivó"} el acceso de ${getFullName(user)} (${user.email})`,
      });
      return user;
    });
  },

  /**
   * Pone la contraseña que elige el super admin, se la envía por email y cierra sus sesiones abiertas. Es temporal (spec
   * 054): al entrar con ella, la persona crea la suya. El diálogo puede además mandarla por WhatsApp desde el navegador
   * del super admin; la API no la devuelve.
   */
  async setUserPassword(ctx: RequestContext, userId: string, input: unknown): Promise<void> {
    const actor = authorizeSuperAdmin(ctx);
    const { password } = parseInput(userPasswordSchema, input);
    await transaction(async (db) => {
      const user = await findUser(db, userId, true);
      assertCanManageAccount(ctx, user, "cambiar la contraseña de");
      await db.query("update users set password_hash = $2, password_change_required = true where id = $1", [userId, await hashPassword(password)]);
      await db.query("delete from sessions where user_id = $1", [userId]);
      await discardTemporaryPasswords(db, userId);
      await queueEmail(db, {
        businessId: null,
        type: "password_reset",
        to: user.email,
        secret: password,
        ...emailTemplates.passwordChanged(user.firstName, user.email, PASSWORD_MASK, `${appOrigin()}/login`),
      });
      await logAudit(db, {
        businessId: null,
        actor,
        action: "platform.user_password_changed",
        entityType: "user",
        entityId: userId,
        summary: `Le puso una contraseña temporal a ${getFullName(user)} (${user.email})`,
      });
    });
  },

  /** El equipo de la plataforma: los super admins, con su verificación en dos pasos y su último acceso. */
  async listPlatformAdmins(ctx: RequestContext): Promise<PlatformAdmin[]> {
    authorizeSuperAdmin(ctx);
    const rows = await many<User & { twoFactorEnabled: boolean; lastSignInAt: string | null }>(
      pool,
      `select ${userColumns("u")}, u.two_factor_enabled_at is not null as "twoFactorEnabled",
              ${LAST_SIGN_IN_SQL} as "lastSignInAt"
         from users u
        where u.platform_role = 'super_admin'
        order by u.platform_owner desc, u.created_at`,
    );
    return rows.map(({ twoFactorEnabled, lastSignInAt, ...user }) => ({ user, twoFactorEnabled, lastSignInAt }));
  },

  /**
   * Agrega otro super admin para ayudar con el soporte (sólo el principal). Tiene los mismos
   * permisos de plataforma salvo gestionar a otros super admins; sus acciones quedan con su nombre.
   */
  async addPlatformAdmin(ctx: RequestContext, input: unknown): Promise<PlatformAdmin> {
    const actor = authorizeSuperAdmin(ctx);
    if (!requireUser(ctx).platformOwner) {
      throw new AppError("forbidden", "Sólo el super admin principal puede agregar a otros super admins.");
    }
    const data = parseInput(platformAdminSchema, input);
    return transaction(async (db) => {
      if (await isEmailRegistered(db, data.email)) throw new AppError("conflict", "Ya existe una cuenta con ese email.");
      const created = await createUserAccount(db, data);
      const user = (await one<User>(
        db,
        `update users set platform_role = 'super_admin' where id = $1 returning ${userColumns()}`,
        [created.id],
      ))!;
      await queueEmail(db, {
        businessId: null,
        type: "platform_admin_added",
        to: user.email,
        secret: data.password,
        ...emailTemplates.platformAdminAdded({
          firstName: user.firstName,
          addedBy: getFullName(requireUser(ctx)),
          email: user.email,
          password: PASSWORD_MASK,
          loginUrl: `${appOrigin()}/login`,
        }),
      });
      await logAudit(db, {
        businessId: null,
        actor,
        action: "platform.admin_added",
        entityType: "user",
        entityId: user.id,
        summary: `Agregó a ${getFullName(user)} (${user.email}) como super admin`,
      });
      return { user, twoFactorEnabled: false, lastSignInAt: null };
    });
  },

  /** Crea un miembro del equipo de un negocio con la contraseña que elige el super admin. */
  async addBusinessMember(ctx: RequestContext, businessId: string, input: unknown): Promise<TeamMember> {
    const actor = authorizeSuperAdmin(ctx);
    const data = parseInput(adminMemberSchema, input);
    return transaction(async (db) => {
      const business = await findBusiness(db, businessId, true);
      if (await isEmailRegistered(db, data.email)) throw new AppError("conflict", "Ya existe una cuenta con ese email.");
      await assertRoleAllowed(db, businessId, data.role);
      await assertUserLimit(db, businessId);
      const user = await createUserAccount(db, data);
      await db.query("insert into business_users (business_id, user_id, role) values ($1, $2, $3)", [
        businessId,
        user.id,
        data.role,
      ]);
      await queueEmail(db, {
        businessId,
        type: "team_invite",
        to: user.email,
        secret: data.password,
        ...emailTemplates.teamInvite({
          firstName: user.firstName,
          businessName: business.name,
          roleLabel: ROLE_LABELS[data.role],
          email: user.email,
          password: PASSWORD_MASK,
          loginUrl: `${appOrigin()}/login`,
        }),
      });
      await logAudit(db, {
        businessId,
        actor,
        action: "platform.member_added",
        entityType: "team",
        entityId: user.id,
        summary: `Añadió a ${getFullName(user)} al equipo como ${ROLE_LABELS[data.role]}`,
      });
      return (await findTeamMember(db, businessId, user.id))!;
    });
  },

  /**
   * Auditoría de toda la plataforma. `scope`: "admin" (acciones del super admin), "security"
   * (inicios de sesión, intentos fallidos y cierres, con IP y navegador) o "all" (todo). Nunca los eventos
   * de la historia clínica (spec 025): sólo los ven el propietario y los miembros que él autoriza.
   */
  async listAuditLogs(ctx: RequestContext, query: Record<string, unknown>): Promise<AuditLogPage<AdminAuditLog>> {
    authorizeSuperAdmin(ctx);
    const { scope = "all", businessId, ...rest } = query;
    const where: string[] = ["l.entity_type <> 'clinical_record'"];
    const values: unknown[] = [];
    const selected = parseInput(z.enum(["admin", "security", "all"]), scope);
    if (selected === "admin") where.push("l.action like 'platform.%'");
    // También las cuentas de pacientes (revisión de seguridad 2026-11-18): intentos fallidos, esperas, contraseñas.
    if (selected === "security") where.push("l.entity_type in ('session', 'patient_account')");
    if (typeof businessId === "string" && businessId) {
      if (!isUuid(businessId)) throw new AppError("validation", "Negocio no válido.");
      values.push(businessId);
      where.push(`l.business_id = $${values.length}`);
    }
    return queryAuditLogs<AdminAuditLog>(pool, { ...ADMIN_AUDIT_QUERY, where, values }, parseAuditFilters(rest));
  },

  /**
   * Todos los emails de la plataforma (bandeja de salida global), los 200 más recientes, con su negocio, cuándo
   * salieron y, si fallaron, el motivo (o si se descartaron a propósito). `filter`:
   * - `today`: los de «Emails de hoy» del Inicio: los enviados hoy, los que fallaron hoy y todos los que siguen
   *   en cola (hoy, en Ecuador);
   * - `failed`: los que fallaron de verdad, sin los descartados a propósito, de cualquier día;
   * - otro valor o ninguno: todos.
   */
  async listEmails(ctx: RequestContext, query: Record<string, unknown> = {}): Promise<EmailNotification[]> {
    authorizeSuperAdmin(ctx);
    const filter = query.filter === "today" || query.filter === "failed" ? query.filter : "all";
    const where =
      filter === "today"
        ? `where (n.status = 'sent' and n.sent_at >= (select start from today))
              or (n.status = 'failed' and n.created_at >= (select start from today))
              or n.status = 'queued'`
        : filter === "failed"
          ? `where n.status = 'failed' and not ${discardedEmailSql("n")}`
          : "";
    return many<EmailNotification>(
      pool,
      `with today as (select date_trunc('day', now() at time zone $1) at time zone $1 as start)
       select ${notificationColumns("n")}, b.name as "businessName", n.sent_at as "sentAt",
              case when n.status = 'failed' then n.last_error end as error,
              (n.status = 'failed' and ${discardedEmailSql("n")}) as discarded
         from notifications n
         left join businesses b on b.id = n.business_id
        ${where}
        order by n.created_at desc
        limit 200`,
      [DEFAULT_TIMEZONE],
    );
  },

  /**
   * Colores del panel de plataforma (spec 007): se guardan en la cuenta de quien lo pide, nunca en la
   * de otro. Sin auditoría: es una preferencia personal que no cambia la plataforma.
   */
  async updatePanelColors(ctx: RequestContext, input: unknown): Promise<{ colors: BrandColors | null }> {
    const actor = authorizeSuperAdmin(ctx);
    const { colors } = parseInput(panelColorsSchema, input);
    await pool.query("update users set panel_colors = $2 where id = $1", [actor.userId, colors]);
    return { colors };
  },

  async updateSettings(ctx: RequestContext, input: unknown): Promise<PlatformSettings> {
    const actor = authorizeSuperAdmin(ctx);
    const data = parseInput(platformSettingsSchema, input);
    return transaction(async (db) => {
      const previous = await getPlatformSettings(db);
      const changes = [
        data.allowPublicSignup !== previous.allowPublicSignup &&
          (data.allowPublicSignup ? "Abrió el registro público" : "Cerró el registro público"),
        data.supportEmail !== previous.supportEmail && `Cambió el email de soporte a ${data.supportEmail}`,
        data.supportPhone !== previous.supportPhone &&
          (data.supportPhone ? `Cambió el teléfono de soporte a ${data.supportPhone}` : "Quitó el teléfono de soporte"),
      ].filter((change) => change !== false);
      await db.query("update platform_settings set allow_public_signup = $1, support_email = $2, support_phone = $3", [
        data.allowPublicSignup,
        data.supportEmail,
        data.supportPhone,
      ]);
      if (changes.length > 0) {
        await logAudit(db, {
          businessId: null,
          actor,
          action: "platform.settings_updated",
          entityType: "platform",
          entityId: null,
          summary: changes.join(" · "),
        });
      }
      return data;
    });
  },
};
