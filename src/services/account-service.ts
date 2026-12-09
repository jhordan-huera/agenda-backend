import { z } from "zod";
import {
  businessColumns,
  planRequestColumns,
  subscriptionColumns,
  teamMemberColumns,
  userColumns,
} from "../core/db/columns.ts";
import { isUuid, many, one, pool, transaction, type Db } from "../core/db/pool.ts";
import { AppError } from "../core/http/errors.ts";
import { getPlan } from "../shared/lib/constants/plans.ts";
import { emailTemplates } from "../shared/lib/email/templates.ts";
import { getFullName } from "../shared/lib/format.ts";
import { ROLE_LABELS } from "../shared/lib/permissions.ts";
import { planIdSchema } from "../shared/lib/validations/admin.ts";
import { currentPasswordSchema } from "../shared/lib/validations/auth.ts";
import {
  bookingSettingsSchema,
  brandColorsSchema,
  businessProfileSchema,
  notificationSettingsSchema,
  onboardingSchema,
  professionalScopeSchema,
  profileSchema,
  socialLinksSchema,
} from "../shared/lib/validations/business.ts";
import { weeklyScheduleSchema } from "../shared/lib/validations/schedule.ts";
import { serviceSchema } from "../shared/lib/validations/service.ts";
import { teamRoleSchema } from "../shared/lib/validations/team.ts";
import type {
  Business,
  BusinessRole,
  PlanChangeRequest,
  PlanId,
  PlanUsage,
  Subscription,
  TeamMember,
  User,
} from "../shared/types/index.ts";
import { logAudit } from "../core/audit.ts";
import { businessChanges, type BusinessForAudit } from "../core/audit-changes.ts";
import { isCurrentPassword } from "./auth-service.ts";
import { assertStoredImage, imageFolder, releaseImages } from "./image-service.ts";
import { insertBusiness, isSlugTaken, uniqueSlug } from "./business-factory.ts";
import { requireAssignableCategory } from "./category-service.ts";
import { authorize, parseInput, requireUser, type RequestContext } from "../core/context.ts";
import { assertRoleAllowed, countUsers, getPlanUsage } from "../core/plan-limits.ts";
import { appOrigin, queueEmail } from "./notifications.ts";
import { notifyNewBusiness, notifyPlanRequest } from "./push-notices.ts";
import { logSessionEvent, recordFailedSessionCheck, startSessionCheck, type ClientConnection } from "./session-security.ts";

const ROLE_ORDER: Record<BusinessRole, number> = { owner: 0, admin: 1, professional: 2, staff: 3 };

export const byRoleThenName = (a: TeamMember, b: TeamMember) =>
  ROLE_ORDER[a.role] - ROLE_ORDER[b.role] || a.firstName.localeCompare(b.firstName, "es");

export async function findTeamMember(db: Db, businessId: string, userId: string): Promise<TeamMember | null> {
  return one<TeamMember>(
    db,
    `select ${teamMemberColumns("bu", "u")}
       from business_users bu join users u on u.id = bu.user_id
      where bu.business_id = $1 and bu.user_id = $2`,
    [businessId, userId],
  );
}

export async function listTeamMembers(db: Db, businessId: string): Promise<TeamMember[]> {
  const members = await many<TeamMember>(
    db,
    `select ${teamMemberColumns("bu", "u")}
       from business_users bu join users u on u.id = bu.user_id
      where bu.business_id = $1`,
    [businessId],
  );
  return members.sort(byRoleThenName);
}

/* --------------------------------- Usuarios ---------------------------------- */

export const userService = {
  async getById(ctx: RequestContext, userId: string): Promise<User | null> {
    const me = requireUser(ctx);
    if (!isUuid(userId)) return null;
    // Un usuario puede leer su perfil y el de sus compañeros de negocio; el super admin, todos.
    const canRead =
      userId === me.id ||
      me.platformRole === "super_admin" ||
      Boolean(
        await one(
          pool,
          `select 1 from business_users mine
             join business_users theirs on theirs.business_id = mine.business_id
            where mine.user_id = $1 and theirs.user_id = $2`,
          [me.id, userId],
        ),
      );
    if (!canRead) return null;
    return one<User>(pool, `select ${userColumns()} from users where id = $1`, [userId]);
  },

  /**
   * El propio perfil. Cambiar el email (con el que se inicia sesión) pide la contraseña actual: con
   * sólo una sesión abierta no basta.
   */
  async update(ctx: RequestContext, userId: string, input: unknown, connection: ClientConnection): Promise<User> {
    const me = requireUser(ctx);
    if (me.id !== userId) throw new AppError("forbidden", "Sólo puedes editar tu propio perfil.");
    const data = parseInput(profileSchema, input);
    const emailChanged = data.email !== me.email;
    if (emailChanged) {
      const { currentPassword } = parseInput(currentPasswordSchema, {
        currentPassword: (input as { currentPassword?: unknown } | null)?.currentPassword ?? "",
      });
      // Cuenta para el bloqueo de la cuenta, como al iniciar sesión (spec 009): con una sesión robada
      // tampoco se puede adivinar la contraseña, ni gastar CPU con bcrypt sin límite.
      const attempt = await startSessionCheck(me, connection);
      if (!(await isCurrentPassword(me.id, currentPassword))) {
        await recordFailedSessionCheck(me, connection, "Contraseña incorrecta al cambiar el email de la cuenta");
        throw new AppError("validation", "La contraseña actual no es correcta. Para cambiar el email hace falta tu contraseña.");
      }
      await attempt.succeeded();
    }
    // Las fotos que deja de usar (la suya y la de su agenda) se borran del almacenamiento después.
    const replaced: (string | null)[] = [];
    const updated = await transaction(async (db) => {
      if (await one(db, "select 1 from users where email = $1 and id <> $2", [data.email, userId])) {
        throw new AppError("conflict", "Ese email ya está registrado en otra cuenta.");
      }
      assertStoredImage(data.avatarUrl, me.avatarUrl, "La foto", [imageFolder.avatar(userId)]);
      const agendas = await many<{ avatarUrl: string | null }>(db, 'select avatar_url as "avatarUrl" from professionals where user_id = $1', [userId]);
      replaced.push(me.avatarUrl, ...agendas.map((agenda) => agenda.avatarUrl));
      const user = (await one<User>(
        db,
        `update users set first_name = $2, last_name = $3, email = $4, phone = $5, avatar_url = $6
          where id = $1
          returning ${userColumns()}`,
        [userId, data.firstName, data.lastName, data.email, data.phone, data.avatarUrl],
      ))!;
      await db.query("update professionals set display_name = $2, avatar_url = $3 where user_id = $1", [
        userId,
        getFullName(user),
        user.avatarUrl,
      ]);
      if (emailChanged) {
        await logSessionEvent(
          user,
          { action: "session.email_changed", summary: `Cambió el email de su cuenta (antes: ${me.email})` },
          connection,
          db,
        );
      }
      return user;
    });
    await releaseImages(replaced);
    return updated;
  },
};

/* --------------------------------- Negocios ---------------------------------- */

/** Columnas editables del perfil del negocio (camelCase → snake_case). */
const BUSINESS_PROFILE_COLUMNS: Record<string, string> = {
  name: "name",
  description: "description",
  category: "category",
  slug: "slug",
  timezone: "timezone",
  phone: "phone",
  email: "email",
  address: "address",
  lat: "lat",
  lng: "lng",
  logoUrl: "logo_url",
};

/** El negocio con el nombre de su categoría y el punto del mapa, para la auditoría. */
async function businessForAudit(db: Db, business: Business): Promise<BusinessForAudit> {
  const category = await one<{ name: string }>(db, "select name from business_categories where id = $1", [business.category]);
  return {
    ...business,
    categoryName: category?.name ?? business.category,
    location: business.lat === null || business.lng === null ? null : `${business.lat},${business.lng}`,
  };
}

export const businessService = {
  async getById(ctx: RequestContext, businessId: string): Promise<Business | null> {
    await authorize(pool, ctx, businessId);
    return one<Business>(pool, `select ${businessColumns()} from businesses where id = $1`, [businessId]);
  },

  /** Onboarding: crea negocio, membresía owner, profesional, suscripción Free, horario y primer servicio. */
  async create(ctx: RequestContext, input: unknown): Promise<Business> {
    const owner = requireUser(ctx);
    if (owner.platformRole) {
      throw new AppError(
        "forbidden",
        "La cuenta de super admin no gestiona negocios. Crea el negocio desde el panel de plataforma.",
      );
    }
    const raw = (input ?? {}) as { schedules?: unknown; firstService?: unknown };
    const data = parseInput(onboardingSchema, input);
    const schedules = parseInput(weeklyScheduleSchema, raw.schedules);
    const firstService = parseInput(serviceSchema, raw.firstService);

    return transaction(async (db) => {
      // Bloquea al usuario: dos envíos seguidos del onboarding no crean dos negocios.
      await db.query("select 1 from users where id = $1 for update", [owner.id]);
      if (await one(db, "select 1 from business_users where user_id = $1", [owner.id])) {
        throw new AppError("conflict", "Tu cuenta ya pertenece a un negocio.");
      }
      const business = await insertBusiness(db, {
        owner,
        profile: data,
        slug: await uniqueSlug(db, data.name),
        plan: "free",
        schedules,
        services: [firstService],
      });
      const actor = { userId: owner.id, name: getFullName(owner) };
      await logAudit(db, {
        businessId: business.id,
        actor,
        action: "business.created",
        entityType: "business",
        entityId: business.id,
        summary: `Creó el negocio ${business.name}`,
      });
      // «Negocio nuevo» en el celular de los super admin (spec 013): sólo el alta del onboarding.
      await notifyNewBusiness(db, business);
      await logAudit(db, {
        businessId: business.id,
        actor,
        action: "subscription.created",
        entityType: "subscription",
        entityId: business.id,
        summary: "Activó el plan Free",
      });
      return business;
    });
  },

  async update(ctx: RequestContext, businessId: string, input: unknown): Promise<Business> {
    // Los datos obligatorios del paciente, las citas con varios pacientes y «Pedir el comprobante de pago»
    // (spec 039) no se cambian aquí (ni el negocio ni el super admin en modo soporte): sólo desde /admin
    // (PUT /admin/businesses/:id/client-required-fields, /multi-client-appointments, /payment-reminders y
    // /whatsapp-reminders, spec 060). Se ignoran.
    const {
      bookingSettings,
      notificationSettings,
      clinicalRecordsEnabled,
      brandColors,
      professionalScope,
      clientRequiredFields: _clientRequiredFields,
      multiClientAppointments: _multiClientAppointments,
      loyaltyAllowed: _loyaltyAllowed,
      whatsappReminders: _whatsappReminders,
      paymentReminders: _paymentReminders,
      socialLinks,
      ...profile
    } = (input ?? {}) as Record<string, unknown>;
    const profileData = Object.keys(profile).length ? parseInput(businessProfileSchema.partial(), profile) : {};
    const booking = bookingSettings ? parseInput(bookingSettingsSchema, bookingSettings) : null;
    const notifications = notificationSettings ? parseInput(notificationSettingsSchema, notificationSettings) : null;
    const clinical = clinicalRecordsEnabled === undefined ? null : parseInput(z.boolean(), clinicalRecordsEnabled);
    // undefined: no se tocan; null: vuelven los colores de Agenda360.
    const brand = brandColors === undefined ? undefined : parseInput(brandColorsSchema, brandColors);
    const scope = professionalScope === undefined ? null : parseInput(professionalScopeSchema, professionalScope);
    // Las redes del negocio (spec 052): undefined, no se tocan.
    const social = socialLinks === undefined ? null : parseInput(socialLinksSchema, socialLinks);

    const updated = await transaction(async (db) => {
      const actor = await authorize(db, ctx, businessId, "business.manage", { lock: true });
      const previous = await one<Business>(db, `select ${businessColumns()} from businesses where id = $1`, [businessId]);
      assertStoredImage(profileData.logoUrl, previous?.logoUrl ?? null, "El logo", [imageFolder.logo(businessId)]);
      if (profileData.category) {
        const current = await one<{ category: string }>(db, "select category from businesses where id = $1", [businessId]);
        // La categoría sólo la cambia el super admin (desde /admin o en modo soporte).
        if (profileData.category !== current?.category && requireUser(ctx).platformRole !== "super_admin") {
          throw new AppError("forbidden", "Sólo el equipo de la plataforma puede cambiar la categoría del negocio.");
        }
        await requireAssignableCategory(db, profileData.category, current?.category);
      }
      // El punto del mapa va completo (latitud y longitud) o se quita entero.
      const hasLat = profileData.lat != null;
      const hasLng = profileData.lng != null;
      if (("lat" in profileData || "lng" in profileData) && hasLat !== hasLng) {
        throw new AppError("validation", "Marca la ubicación en el mapa de nuevo.");
      }
      if (profileData.slug && (await isSlugTaken(db, profileData.slug, businessId))) {
        throw new AppError("conflict", "Ese enlace ya está en uso. Prueba con otro.");
      }

      const assignments: string[] = [];
      const values: unknown[] = [businessId];
      for (const [key, value] of Object.entries(profileData)) {
        if (value === undefined) continue;
        values.push(value);
        assignments.push(`${BUSINESS_PROFILE_COLUMNS[key]} = $${values.length}`);
      }
      if (booking) {
        values.push(booking);
        assignments.push(`booking_settings = $${values.length}`);
      }
      if (notifications) {
        // El informe mensual (spec 040) sólo lo cambia el propietario: si lo manda otra persona del equipo o el
        // super admin en modo soporte, se conserva el guardado (sin el campo guardado, encendido).
        if (previous?.ownerId !== actor.userId) notifications.monthlyReport = previous?.notificationSettings.monthlyReport ?? true;
        values.push(notifications);
        assignments.push(`notification_settings = $${values.length}`);
        // Recordatorio de control (spec 051): al encenderlo, desde cuándo vale (no se escribe por lo que ya había
        // vencido); al apagarlo, sin fecha.
        if (notifications.controlReminders !== (previous?.notificationSettings.controlReminders === true)) {
          assignments.push(`control_reminders_since = ${notifications.controlReminders ? "now()" : "null"}`);
        }
      }
      if (clinical !== null) {
        values.push(clinical);
        assignments.push(`clinical_records_enabled = $${values.length}`);
      }
      if (brand !== undefined) {
        values.push(brand === null ? null : JSON.stringify(brand));
        assignments.push(`brand_colors = $${values.length}::jsonb`);
      }
      if (scope !== null) {
        values.push(scope);
        assignments.push(`professional_scope = $${values.length}`);
      }
      if (social !== null) {
        values.push(social.facebook, social.instagram, social.tiktok);
        assignments.push(
          `facebook_url = $${values.length - 2}`,
          `instagram_url = $${values.length - 1}`,
          `tiktok_url = $${values.length}`,
        );
      }
      const business = assignments.length
        ? await one<Business>(
            db,
            `update businesses set ${assignments.join(", ")} where id = $1 returning ${businessColumns()}`,
            values,
          )
        : await one<Business>(db, `select ${businessColumns()} from businesses where id = $1`, [businessId]);
      if (!business) throw new AppError("not_found", "Negocio no encontrado.");

      const section = booking
        ? "la configuración de agenda"
        : notifications
          ? "las notificaciones"
          : clinical !== null
            ? `la historia clínica (${clinical ? "activada" : "desactivada"})`
            : brand !== undefined
              ? "los colores de la marca"
              : scope !== null
                ? "qué pacientes ve cada profesional"
                : social !== null
                  ? "las redes del negocio"
                  : "los datos del negocio";
      await logAudit(db, {
        businessId,
        actor,
        action: "business.updated",
        entityType: "business",
        entityId: businessId,
        summary: `Actualizó ${section}`,
        changes: previous ? businessChanges(await businessForAudit(db, previous), await businessForAudit(db, business)) : null,
      });
      return { business, previousLogo: previous?.logoUrl ?? null };
    });
    if (updated.previousLogo !== updated.business.logoUrl) await releaseImages([updated.previousLogo]);
    return updated.business;
  },

  async isSlugAvailable(ctx: RequestContext, slug: string, excludeBusinessId?: string): Promise<boolean> {
    requireUser(ctx);
    return !(await isSlugTaken(pool, slug.trim().toLowerCase(), isUuid(excludeBusinessId) ? excludeBusinessId : undefined));
  },
};

/* ---------------------------------- Equipo ----------------------------------- */

// Los miembros los crea el super admin (adminService.addBusinessMember) con la contraseña que
// elige; el propietario puede cambiar su rol o quitarlos.

export const teamService = {
  async list(ctx: RequestContext, businessId: string): Promise<TeamMember[]> {
    await authorize(pool, ctx, businessId);
    return listTeamMembers(pool, businessId);
  },

  async updateRole(ctx: RequestContext, businessId: string, userId: string, role: unknown): Promise<void> {
    const newRole = parseInput(teamRoleSchema, role);
    await transaction(async (db) => {
      const actor = await authorize(db, ctx, businessId, "team.manage", { lock: true });
      const member = isUuid(userId) ? await findTeamMember(db, businessId, userId) : null;
      if (!member) throw new AppError("not_found", "Miembro no encontrado.");
      if (member.role === "owner") throw new AppError("forbidden", "No se puede cambiar el rol del propietario.");
      await assertRoleAllowed(db, businessId, newRole);
      await db.query("update business_users set role = $3 where business_id = $1 and user_id = $2", [
        businessId,
        userId,
        newRole,
      ]);
      await logAudit(db, {
        businessId,
        actor,
        action: "team.role_changed",
        entityType: "team",
        entityId: userId,
        summary: `Cambió el rol de ${member.firstName} ${member.lastName} a ${ROLE_LABELS[newRole]}`,
      });
    });
  },

  /**
   * Autoriza (o retira) el acceso de un miembro a las historias clínicas. Sólo el propietario, desde
   * su sesión: el super admin en modo soporte no (spec 025), porque crea los miembros con la
   * contraseña que elige y podría entrar con uno autorizado.
   */
  async setClinicalAccess(ctx: RequestContext, businessId: string, userId: string, access: unknown): Promise<void> {
    const allowed = parseInput(z.boolean(), access);
    await transaction(async (db) => {
      const actor = await authorize(db, ctx, businessId, "team.manage", { lock: true });
      if (actor.support) throw new AppError("forbidden", "Sólo el propietario puede dar o quitar el acceso a la historia clínica.");
      const member = isUuid(userId) ? await findTeamMember(db, businessId, userId) : null;
      if (!member) throw new AppError("not_found", "Miembro no encontrado.");
      if (member.role === "owner") {
        throw new AppError("forbidden", "El propietario siempre tiene acceso a las historias clínicas.");
      }
      await db.query("update business_users set clinical_access = $3 where business_id = $1 and user_id = $2", [
        businessId,
        userId,
        allowed,
      ]);
      await logAudit(db, {
        businessId,
        actor,
        action: allowed ? "team.clinical_access_granted" : "team.clinical_access_revoked",
        entityType: "team",
        entityId: userId,
        summary: `${allowed ? "Autorizó" : "Retiró"} el acceso a historias clínicas de ${member.firstName} ${member.lastName}`,
      });
    });
  },

  async remove(ctx: RequestContext, businessId: string, userId: string): Promise<void> {
    await transaction(async (db) => {
      const actor = await authorize(db, ctx, businessId, "team.manage", { lock: true });
      const member = isUuid(userId) ? await findTeamMember(db, businessId, userId) : null;
      if (!member) throw new AppError("not_found", "Miembro no encontrado.");
      if (member.role === "owner") throw new AppError("forbidden", "No se puede eliminar al propietario.");
      await db.query("delete from business_users where business_id = $1 and user_id = $2", [businessId, userId]);
      // Su agenda sigue (con su historial), ya sin usuario: el propietario decide si la desactiva.
      await db.query("update professionals set user_id = null where business_id = $1 and user_id = $2", [businessId, userId]);
      // Sin negocio, la cuenta queda desactivada (el super admin puede reactivarla) y se cierran sus sesiones.
      await db.query("update users set is_active = false where id = $1", [userId]);
      await db.query("delete from sessions where user_id = $1", [userId]);
      await logAudit(db, {
        businessId,
        actor,
        action: "team.removed",
        entityType: "team",
        entityId: userId,
        summary: `Quitó a ${member.firstName} ${member.lastName} del equipo`,
      });
    });
  },
};

/* -------------------------------- Suscripción -------------------------------- */

export const subscriptionService = {
  async get(ctx: RequestContext, businessId: string): Promise<Subscription | null> {
    await authorize(pool, ctx, businessId);
    return one<Subscription>(pool, `select ${subscriptionColumns()} from subscriptions where business_id = $1`, [
      businessId,
    ]);
  },

  async getUsage(ctx: RequestContext, businessId: string): Promise<PlanUsage> {
    await authorize(pool, ctx, businessId);
    return getPlanUsage(pool, businessId);
  },

  async getPendingRequest(ctx: RequestContext, businessId: string): Promise<PlanChangeRequest | null> {
    await authorize(pool, ctx, businessId);
    return one<PlanChangeRequest>(
      pool,
      `select ${planRequestColumns()} from plan_change_requests where business_id = $1 and status = 'pending'`,
      [businessId],
    );
  },

  /**
   * El propietario pide otro plan: se avisa por email a los super admins, que lo aprueban o
   * rechazan desde su panel. El plan sólo cambia allí (adminService), nunca desde el panel del negocio.
   */
  async requestPlanChange(ctx: RequestContext, businessId: string, plan: unknown): Promise<PlanChangeRequest> {
    if (ctx.user?.platformRole === "super_admin") {
      throw new AppError("validation", "Como super admin, cambia el plan directamente.");
    }
    const requested = getPlan(parseInput(planIdSchema, plan));
    return transaction(async (db) => {
      const actor = await authorize(db, ctx, businessId, "billing.manage", { lock: true });
      const subscription = await one<{ plan: PlanId }>(db, "select plan from subscriptions where business_id = $1", [
        businessId,
      ]);
      const current = getPlan(subscription?.plan ?? "free");
      if (current.id === requested.id) throw new AppError("conflict", `Ya tienes el plan ${requested.name}.`);
      if (await one(db, "select 1 from plan_change_requests where business_id = $1 and status = 'pending'", [businessId])) {
        throw new AppError("conflict", "Ya tienes una solicitud pendiente. Cancélala para pedir otro plan.");
      }
      const users = await countUsers(db, businessId);
      if (requested.limits.users !== null && users > requested.limits.users) {
        throw new AppError(
          "conflict",
          `El plan ${requested.name} permite ${requested.limits.users} usuario(s) y tu negocio tiene ${users}. Quita miembros del equipo antes de pedirlo.`,
        );
      }
      const request = (await one<PlanChangeRequest>(
        db,
        `insert into plan_change_requests (business_id, current_plan, requested_plan, requested_by, requested_by_name)
         values ($1, $2, $3, $4, $5)
         returning ${planRequestColumns()}`,
        [businessId, current.id, requested.id, actor.userId, actor.name],
      ))!;
      const business = (await one<{ name: string }>(db, "select name from businesses where id = $1", [businessId]))!;
      const superAdmins = await many<{ email: string }>(
        db,
        "select email from users where platform_role = 'super_admin' and is_active",
      );
      for (const admin of superAdmins) {
        await queueEmail(db, {
          businessId,
          type: "plan_change_requested",
          to: admin.email,
          ...emailTemplates.planChangeRequested({
            businessName: business.name,
            requestedByName: actor.name,
            requestedByEmail: ctx.user!.email,
            currentPlanName: current.name,
            requestedPlanName: requested.name,
            reviewUrl: `${appOrigin()}/admin`,
          }),
        });
      }
      await logAudit(db, {
        businessId,
        actor,
        action: "subscription.plan_change_requested",
        entityType: "subscription",
        entityId: request.id,
        summary: `Solicitó cambiar el plan de ${current.name} a ${requested.name}`,
      });
      // Aviso en el celular de los super admin (spec 013), además de su email.
      await notifyPlanRequest(db, {
        id: request.id,
        businessId,
        businessName: business.name,
        currentPlanName: current.name,
        requestedPlanName: requested.name,
      });
      return request;
    });
  },

  async cancelPlanRequest(ctx: RequestContext, businessId: string): Promise<void> {
    await transaction(async (db) => {
      const actor = await authorize(db, ctx, businessId, "billing.manage", { lock: true });
      const request = await one<PlanChangeRequest>(
        db,
        `update plan_change_requests set status = 'cancelled', resolved_at = now(), resolved_by_name = $2
          where business_id = $1 and status = 'pending'
          returning ${planRequestColumns()}`,
        [businessId, actor.name],
      );
      if (!request) throw new AppError("not_found", "No hay ninguna solicitud pendiente.");
      await logAudit(db, {
        businessId,
        actor,
        action: "subscription.plan_change_cancelled",
        entityType: "subscription",
        entityId: request.id,
        summary: `Canceló la solicitud del plan ${getPlan(request.requestedPlan).name}`,
      });
    });
  },
};
