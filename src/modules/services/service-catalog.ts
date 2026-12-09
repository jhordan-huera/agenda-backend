import { serviceColumns } from "../../core/db/columns.ts";
import { many, one, pool, transaction, type Db } from "../../core/db/pool.ts";
import { findOwned } from "../../core/db/find-owned.ts";
import { AppError } from "../../core/http/errors.ts";
import { serviceSchema } from "../../shared/lib/validations/service.ts";
import type { Business, Service } from "../../shared/types/index.ts";
import { logAudit } from "../../core/audit.ts";
import { SERVICE_FIELDS, diffChanges } from "../../core/audit-changes.ts";
import { authorize, parseInput, type RequestContext } from "../../core/context.ts";

/**
 * El catálogo de servicios del negocio (precio, duración, formato de historia clínica y personas por sesión) y cuántas
 * personas cuentan en cada uno.
 */

const byName = (a: { name: string }, b: { name: string }) => a.name.localeCompare(b.name, "es");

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
