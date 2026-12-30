import { many, one, pool, transaction, type Db } from "../../core/db/pool.ts";
import { logAudit } from "../../core/audit.ts";
import { authorize, authorizeSuperAdmin, parseInput, type RequestContext } from "../../core/context.ts";
import { stalledNoticeSchema } from "../../shared/lib/validations/admin.ts";
import type { FirstStep, FirstSteps, StalledBusiness, StalledNotice } from "../../shared/types/index.ts";

/**
 * «Primeros pasos» de un negocio nuevo (spec 082) y el aviso al super admin de los que no empiezan.
 *
 * - **Se marcan solos con lo que hay en el negocio:** el logo, un servicio activo con precio y una cita. Compartir el enlace no deja rastro:
 *   se anota la primera vez que alguien lo copia o lo comparte, y también vale una reserva online, que sólo llega con el enlace.
 * - **La lista es del negocio, no de cada persona:** si alguien la oculta, no la ve nadie.
 * - **El sistema nunca le escribe al negocio:** el super admin recibe el aviso y decide si escribirle.
 */

const STEPS: readonly FirstStep[] = ["logo", "services", "link", "appointment"];

type StepRow = Record<FirstStep, boolean> & { id: string; closed: boolean };

/** Qué pasos lleva cada negocio. `alias` de businesses: `b`. */
const STEPS_SQL = `b.logo_url is not null as logo,
  exists (select 1 from services s where s.business_id = b.id and s.is_active and s.price > 0) as services,
  (b.first_steps_link_at is not null
    or exists (select 1 from appointments a where a.business_id = b.id and a.source = 'booking_page')) as link,
  exists (select 1 from appointments a where a.business_id = b.id) as appointment`;

const toSteps = (row: StepRow): FirstSteps["steps"] => STEPS.map((key) => ({ key, done: row[key] }));

/** Los pasos de varios negocios, para la lista de /admin. */
export async function firstStepsOf(db: Db, businessIds: string[]): Promise<Map<string, FirstSteps["steps"]>> {
  const rows = await many<StepRow>(db, `select b.id, ${STEPS_SQL} from businesses b where b.id = any($1::uuid[])`, [businessIds]);
  return new Map(rows.map((row) => [row.id, toSteps(row)]));
}

/** Sólo los que se crearon en este plazo: uno que lleva meses sin empezar no se queda para siempre en «Por resolver». */
const STALLED_WINDOW_DAYS = 45;

const stalledSql = (extra = "") => `select b.id, b.name, floor(extract(epoch from now() - b.created_at) / 86400)::int as days
   from businesses b cross join platform_settings p
  where p.stalled_business_days > 0 and b.status = 'active' and b.owner_id is not null
    and b.created_at <= now() - make_interval(days => p.stalled_business_days)
    and b.created_at > now() - make_interval(days => ${STALLED_WINDOW_DAYS})
    and not exists (select 1 from appointments a where a.business_id = b.id) ${extra}
  order by b.created_at`;

/**
 * Los negocios activos con propietario que llevan los días elegidos sin ninguna cita, ni cancelada: los más antiguos primero. Vacío si el
 * super admin eligió no recibir el aviso.
 */
export const findStalledBusinesses = (db: Db): Promise<StalledBusiness[]> => many<StalledBusiness>(db, stalledSql());

/**
 * Una pasada del cron: avisa al super admin de cada negocio sin empezar, una sola vez (`businesses.stalled_notified_at`). `notify` guarda el
 * aviso. Si falla, el negocio queda sin marcar y se reintenta en la próxima; la clave del aviso evita repetirlo. Devuelve cuántos avisó.
 */
export async function runStalledNotices(notify: (business: StalledBusiness) => Promise<unknown>): Promise<number> {
  const pending = await many<StalledBusiness>(pool, stalledSql("and b.stalled_notified_at is null"));
  for (const business of pending) {
    await notify(business);
    await pool.query("update businesses set stalled_notified_at = now() where id = $1", [business.id]);
  }
  return pending.length;
}

export const firstStepsService = {
  async get(ctx: RequestContext, businessId: string): Promise<FirstSteps> {
    await authorize(pool, ctx, businessId, "business.manage");
    const row = (await one<StepRow>(
      pool,
      `select b.id, b.first_steps_closed_at is not null as closed, ${STEPS_SQL} from businesses b where b.id = $1`,
      [businessId],
    ))!;
    const steps = toSteps(row);
    return { open: !row.closed && steps.some((step) => !step.done), steps };
  },

  /** Copió o compartió el enlace de reservas. Sólo cuenta la primera vez y en un negocio con la lista abierta; el soporte no cuenta. */
  async linkShared(ctx: RequestContext, businessId: string): Promise<{ ok: true }> {
    return transaction(async (db) => {
      const actor = await authorize(db, ctx, businessId, "business.manage");
      if (actor.support) return { ok: true };
      const first = await one(
        db,
        `update businesses set first_steps_link_at = now()
          where id = $1 and first_steps_link_at is null and first_steps_closed_at is null returning id`,
        [businessId],
      );
      if (first) {
        await logAudit(db, {
          businessId,
          actor,
          action: "business.booking_link_shared",
          entityType: "business",
          entityId: businessId,
          summary: "Compartió por primera vez el enlace de su página de reservas",
        });
      }
      return { ok: true };
    });
  },

  /** «Ocultar» la lista, para todo el equipo. */
  async close(ctx: RequestContext, businessId: string): Promise<{ ok: true }> {
    return transaction(async (db) => {
      const actor = await authorize(db, ctx, businessId, "business.manage");
      const closed = await one(db, "update businesses set first_steps_closed_at = now() where id = $1 and first_steps_closed_at is null returning id", [businessId]);
      if (closed) {
        await logAudit(db, {
          businessId,
          actor,
          action: "business.first_steps_closed",
          entityType: "business",
          entityId: businessId,
          summary: "Ocultó la lista «Primeros pasos»",
        });
      }
      return { ok: true };
    });
  },
};

/** «Negocios sin empezar» en /admin: quiénes son y a los cuántos días se avisa. */
export const stalledNoticeService = {
  async get(ctx: RequestContext): Promise<StalledNotice> {
    authorizeSuperAdmin(ctx);
    return readNotice(pool);
  },

  async set(ctx: RequestContext, input: unknown): Promise<StalledNotice> {
    const actor = authorizeSuperAdmin(ctx);
    const { days } = parseInput(stalledNoticeSchema, input ?? {});
    return transaction(async (db) => {
      const before = (await one<{ days: number }>(db, "select stalled_business_days as days from platform_settings for update"))!;
      if (before.days !== days) {
        await db.query("update platform_settings set stalled_business_days = $1", [days]);
        await logAudit(db, {
          businessId: null,
          actor,
          action: "platform.stalled_notice_changed",
          entityType: "platform",
          entityId: null,
          summary:
            days === 0
              ? "Dejó de recibir el aviso de los negocios sin empezar"
              : `Cambió el aviso de los negocios sin empezar: a los ${days} ${days === 1 ? "día" : "días"} sin citas`,
        });
      }
      return readNotice(db);
    });
  },
};

async function readNotice(db: Db): Promise<StalledNotice> {
  const row = (await one<{ days: number }>(db, "select stalled_business_days as days from platform_settings"))!;
  return { days: row.days, businesses: await findStalledBusinesses(db) };
}
