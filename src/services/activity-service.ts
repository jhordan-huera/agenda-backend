import { z } from "zod";
import { auditLogColumns, auditLogConnectionColumns, notificationColumns } from "../core/db/columns.ts";
import { many, one, pool, type Db } from "../core/db/pool.ts";
import type { ActivityDay, AuditLog, AuditLogPage, EmailNotification } from "../shared/types/index.ts";
import { authorize, authorizeSuperAdmin, parseInput, type RequestContext } from "../core/context.ts";
import { DEFAULT_TIMEZONE } from "../shared/lib/constants/app.ts";

const AUDIT_ENTITY_TYPES = [
  "appointment",
  "client",
  "service",
  "schedule",
  "blocked_time",
  "professional",
  "business",
  "team",
  "subscription",
  "user",
  "platform",
  "clinical_record",
  "waitlist",
  "session",
] as const;

/** Filtros de la auditoría (query string). Las fechas, en ISO 8601; `cursor`: id de la última entrada vista. */
export const auditFiltersSchema = z.object({
  entityType: z.enum(AUDIT_ENTITY_TYPES).optional(),
  entityId: z.uuid().optional(),
  /** Un usuario, "online" (reservas desde la página pública) o "support" (el super admin). */
  actorId: z.union([z.uuid(), z.enum(["online", "support"])]).optional(),
  action: z.string().trim().max(60).optional(),
  from: z.iso.datetime({ offset: true }).optional(),
  to: z.iso.datetime({ offset: true }).optional(),
  q: z.string().trim().max(100).optional(),
  cursor: z.uuid().optional(),
  limit: z.coerce.number().int().min(1).max(1000).default(50),
});
export type AuditFilters = z.infer<typeof auditFiltersSchema>;

/** Los días de la gráfica de /admin → Actividad: los mismos que los de los emails del Resumen. */
const CHART_DAYS = 14;

/** GET /api/admin/activity/days (spec 081): cuántas acciones y cuántos intentos fallidos hubo cada uno de los últimos 14 días. */
export async function listActivityDays(ctx: RequestContext): Promise<ActivityDay[]> {
  authorizeSuperAdmin(ctx);
  return many<ActivityDay>(
    pool,
    `with days as (select generate_series((now() at time zone $1)::date - ($2::int - 1), (now() at time zone $1)::date, interval '1 day')::date as day),
          logs as (
            select (l.created_at at time zone $1)::date as day,
                   count(*) filter (where l.entity_type not in ('session', 'clinical_record'))::int as actions,
                   count(*) filter (where l.action = 'session.login_failed')::int as failed
              from audit_logs l
             where l.created_at >= ((now() at time zone $1)::date - ($2::int - 1))::timestamp at time zone $1
             group by 1
          )
     select d.day as date, coalesce(l.actions, 0) as actions, coalesce(l.failed, 0) as "failedLogins"
       from days d left join logs l on l.day = d.day
      order by d.day`,
    [DEFAULT_TIMEZONE, CHART_DAYS],
  );
}

/** Sólo los parámetros con valor (la query string puede traer vacíos o repetidos). */
export function parseAuditFilters(query: Record<string, unknown>): AuditFilters {
  const clean = Object.fromEntries(Object.entries(query).filter(([, value]) => typeof value === "string" && value !== ""));
  return parseInput(auditFiltersSchema, clean);
}

const escapeLike = (text: string) => text.replace(/[\\%_]/g, (char) => `\\${char}`);

/**
 * Una página de la auditoría, de la más reciente a la más antigua. `select` y `from` dicen qué
 * columnas y tablas (alias `l` para audit_logs); `where`, las condiciones fijas de quien consulta.
 */
export async function queryAuditLogs<T extends AuditLog>(
  db: Db,
  query: { select: string; from: string; where: string[]; values: unknown[] },
  filters: AuditFilters,
): Promise<AuditLogPage<T>> {
  const values = [...query.values];
  const where = [...query.where];
  const param = (value: unknown) => {
    values.push(value);
    return `$${values.length}`;
  };
  if (filters.entityType) where.push(`l.entity_type = ${param(filters.entityType)}`);
  if (filters.entityId) where.push(`l.entity_id = ${param(filters.entityId)}::uuid`);
  if (filters.actorId === "online") where.push("l.actor_id is null and l.entity_type <> 'session'");
  else if (filters.actorId === "support") {
    where.push("exists (select 1 from users u where u.id = l.actor_id and u.platform_role = 'super_admin')");
  } else if (filters.actorId) where.push(`l.actor_id = ${param(filters.actorId)}::uuid`);
  if (filters.action) where.push(`l.action = ${param(filters.action)}`);
  if (filters.from) where.push(`l.created_at >= ${param(filters.from)}::timestamptz`);
  if (filters.to) where.push(`l.created_at < ${param(filters.to)}::timestamptz`);
  if (filters.q) {
    const pattern = param(`%${escapeLike(filters.q)}%`);
    where.push(`(l.summary ilike ${pattern} or l.actor_name ilike ${pattern})`);
  }
  // Por el id de la última entrada vista: compara con su fecha exacta (varias pueden compartir la misma).
  if (filters.cursor) {
    where.push(`(l.created_at, l.id) < (select c.created_at, c.id from audit_logs c where c.id = ${param(filters.cursor)}::uuid)`);
  }
  const rows = await many<T>(
    db,
    `select ${query.select} from ${query.from}
      ${where.length ? `where ${where.join(" and ")}` : ""}
      order by l.created_at desc, l.id desc
      limit ${filters.limit + 1}`,
    values,
  );
  const entries = rows.slice(0, filters.limit);
  return { entries, nextCursor: rows.length > filters.limit ? entries[entries.length - 1].id : null };
}

/** Emails de un negocio que van al equipo de la plataforma, no al negocio. */
const PLATFORM_TEAM_EMAIL_TYPES = ["plan_change_requested"];

export const notificationService = {
  /** Emails del negocio y emails de cuenta del propio usuario (bandeja de salida). */
  async list(ctx: RequestContext, businessId: string): Promise<EmailNotification[]> {
    await authorize(pool, ctx, businessId, "business.manage");
    // Los emails de cuenta (sin negocio: bienvenida, contraseñas) sólo los ve su destinatario. Los del
    // negocio dirigidos al equipo de la plataforma (la solicitud de cambio de plan a los super admin)
    // no: dirían a quién se envían (spec 009).
    return many<EmailNotification>(
      pool,
      `select ${notificationColumns()} from notifications
        where (business_id = $1 and type <> all($3::text[])) or (business_id is null and to_email = $2)
        order by created_at desc
        limit 100`,
      [businessId, ctx.user!.email, PLATFORM_TEAM_EMAIL_TYPES],
    );
  },
};

export const auditLogService = {
  /**
   * Actividad del negocio. Sin los eventos de sesión (inicios de sesión, IP y navegador): ésos
   * sólo los ve el super admin. Los de la historia clínica (quién la consultó, nombres de archivos…)
   * sólo quien tiene acceso clínico: el propietario y los miembros que él autorizó; el super admin
   * en modo soporte, no (spec 025). Los cambios de acceso del equipo (`team`) sí los ve.
   */
  async list(ctx: RequestContext, businessId: string, query: Record<string, unknown>): Promise<AuditLogPage> {
    const actor = await authorize(pool, ctx, businessId, "audit.view");
    const filters = parseAuditFilters(query);
    const clinicalAccess =
      !actor.support &&
      (actor.role === "owner" ||
        Boolean(
          await one(pool, "select 1 from business_users where business_id = $1 and user_id = $2 and clinical_access", [
            businessId,
            actor.userId,
          ]),
        ));
    return queryAuditLogs<AuditLog>(
      pool,
      {
        select: auditLogColumns("l"),
        from: "audit_logs l",
        where: ["l.business_id = $1", "l.entity_type <> 'session'", ...(clinicalAccess ? [] : ["l.entity_type <> 'clinical_record'"])],
        values: [businessId],
      },
      filters,
    );
  },
};

/** Columnas de la vista del super admin: con el negocio y, en las sesiones, desde dónde. */
export const ADMIN_AUDIT_QUERY = {
  select: `${auditLogColumns("l")}, ${auditLogConnectionColumns("l")}, b.name as "businessName"`,
  from: "audit_logs l left join businesses b on b.id = l.business_id",
};
