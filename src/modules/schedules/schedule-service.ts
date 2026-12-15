import { blockedTimeColumns, scheduleColumns } from "../../core/db/columns.ts";
import { many, one, pool, transaction, type Db } from "../../core/db/pool.ts";
import { findOwned } from "../../core/db/find-owned.ts";
import { AppError } from "../../core/http/errors.ts";
import { formatNumericDate } from "../../shared/lib/format.ts";
import { blockedTimeSchema, weeklyScheduleSchema } from "../../shared/lib/validations/schedule.ts";
import type { BlockedTime, Schedule } from "../../shared/types/index.ts";
import { logAudit } from "../../core/audit.ts";
import { scheduleChanges } from "../../core/audit-changes.ts";
import { agendaScope } from "../../core/agenda-scope.ts";
import { authorize, parseInput, type RequestContext } from "../../core/context.ts";
import {
  findProfessional,
  listProfessionals,
  resolveAppointmentProfessional,
} from "../../services/professional-service.ts";

/** Los horarios de atención de cada agenda y los bloqueos (vacaciones, feriados, una tarde libre). */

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

/** Citas pendientes o confirmadas dentro de un bloqueo: las de su agenda o, si es de todo el negocio, todas. */
async function countAppointmentsInside(db: Db, block: BlockedTime): Promise<number> {
  const row = await one<{ count: number }>(
    db,
    `select count(*)::int as count from appointments
      where business_id = $1 and status in ('pending', 'confirmed')
        and date between $2::date and $3::date
        and ($4::uuid is null or professional_id = $4::uuid)
        and ($5::boolean or (start_time < $7::time and end_time > $6::time))`,
    [block.businessId, block.startDate, block.endDate, block.professionalId, block.allDay, block.startTime, block.endTime],
  );
  return row?.count ?? 0;
}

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
      // El bloqueo no cancela las citas que ya había: el panel avisa y se bloquea «igualmente» (2026-12-15).
      // Cuántas quedaron dentro va a la actividad.
      const inside = await countAppointmentsInside(db, blockedTime);
      await logAudit(db, {
        businessId,
        actor,
        action: "blocked_time.created",
        entityType: "blocked_time",
        entityId: blockedTime.id,
        summary: `Bloqueó ${professional ? `la agenda de ${professional.displayName}` : "la agenda de todo el negocio"}: ${data.reason} (${range}${data.allDay ? "" : `, ${data.startTime}–${data.endTime}`})${inside === 0 ? "" : inside === 1 ? "; quedó 1 cita dentro" : `; quedaron ${inside} citas dentro`}`,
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
