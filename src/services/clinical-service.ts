import { clinicalAttachmentColumns, clinicalNoteColumns, clinicalProfileColumns, extraClientIdsSql } from "../core/db/columns.ts";
import { isUuid, many, one, transaction, type Db } from "../core/db/pool.ts";
import { AppError } from "../core/http/errors.ts";
import { DEFAULT_TIMEZONE } from "../shared/lib/constants/app.ts";
import { CLINICAL_SUPPORT_BLOCKED_MESSAGE } from "../shared/lib/constants/business.ts";
import { formatNumericDate } from "../shared/lib/format.ts";
import { getZonedNow } from "../shared/lib/time.ts";
import {
  CLINICAL_NOTE_DATE_WINDOW_DAYS,
  clinicalAddendumSchema,
  clinicalNoteDataSchema,
  clinicalNoteDateRange,
  clinicalNoteDateSchema,
  clinicalNoteSchema,
  clinicalProfileSchema,
} from "../shared/lib/validations/clinical.ts";
import type {
  ClinicalAttachment,
  ClinicalField,
  ClinicalNote,
  ClinicalNoteAddendum,
  ClinicalProfile,
  ClinicalRecord,
  ClinicalTemplate,
  ClinicalTemplateVersion,
} from "../shared/types/index.ts";
import { agendaScope, assertClientInScope } from "../core/agenda-scope.ts";
import { logAudit } from "../core/audit.ts";
import { fileStorage } from "../core/file-storage.ts";
import { planOf } from "../core/plan-limits.ts";
import { authorize, parseInput, type Actor, type RequestContext } from "../core/context.ts";

/**
 * Historia clínica (datos de salud: datos sensibles).
 * - Sólo el propietario y los miembros que él autoriza. Ni el super admin en modo soporte
 *   ("Gestionar negocio"): no la ve ni la cambia (spec 025). Los formatos sí los gestiona.
 * - No hay borrado ni edición de evoluciones: se añaden aclaraciones con autor y fecha. Sólo la
 *   fecha de la consulta se puede corregir, dentro de los 30 días anteriores a su registro (spec 037).
 * - Cada acceso queda en la auditoría.
 */

/** Como mucho un registro de "consultó la historia" por persona y paciente en este intervalo. */
const VIEW_LOG_INTERVAL_MINUTES = 30;

/**
 * Lo clínico del paciente (antecedentes, evoluciones, archivos): el propietario y los miembros con
 * acceso clínico. El super admin en modo soporte, nunca: lo rechaza antes de mirar si la historia
 * está activada, para que reciba siempre el mensaje de privacidad. Toda ruta clínica nueva que la
 * use nace bloqueada para él.
 */
export async function authorizeClinical(db: Db, ctx: RequestContext, businessId: string, lock = false): Promise<Actor> {
  const actor = await authorize(db, ctx, businessId, undefined, { lock });
  if (actor.support) throw new AppError("forbidden", CLINICAL_SUPPORT_BLOCKED_MESSAGE);
  return assertClinicalAccess(db, businessId, actor);
}

/**
 * Los formatos de historia clínica: son plantillas, no datos de pacientes, así que el super admin en
 * modo soporte los sigue gestionando con los permisos del propietario (queda identificado en la
 * auditoría). Los demás, como en la historia.
 */
export async function authorizeClinicalTemplates(db: Db, ctx: RequestContext, businessId: string, lock = false): Promise<Actor> {
  return assertClinicalAccess(db, businessId, await authorize(db, ctx, businessId, undefined, { lock }));
}

/** La historia está activada en el negocio y, salvo el propietario, el miembro tiene acceso clínico. */
async function assertClinicalAccess(db: Db, businessId: string, actor: Actor): Promise<Actor> {
  const access = await one<{ enabled: boolean; clinicalAccess: boolean | null }>(
    db,
    `select b.clinical_records_enabled as enabled, bu.clinical_access as "clinicalAccess"
       from businesses b left join business_users bu on bu.business_id = b.id and bu.user_id = $2
      where b.id = $1`,
    [businessId, actor.userId],
  );
  if (!access?.enabled) throw new AppError("forbidden", "La historia clínica no está activada en este negocio.");
  if (actor.role !== "owner" && !access.clinicalAccess) {
    throw new AppError("forbidden", "No tienes acceso a las historias clínicas. Pide al propietario que te lo habilite.");
  }
  return actor;
}

/** "Hoy" en la zona horaria del negocio: la fecha del consentimiento. */
async function businessToday(db: Db, businessId: string): Promise<string> {
  const business = await one<{ timezone: string }>(db, "select timezone from businesses where id = $1", [businessId]);
  return getZonedNow(business?.timezone ?? DEFAULT_TIMEZONE).date;
}

/**
 * El día de registro de una evolución que se guarda en esta transacción: el de `now()` en la zona
 * del negocio, el mismo que comprueba la base (migración 053).
 */
async function registrationDay(db: Db, businessId: string): Promise<string> {
  const row = await one<{ day: string }>(
    db,
    "select to_char(now() at time zone timezone, 'YYYY-MM-DD') as day from businesses where id = $1",
    [businessId],
  );
  return row!.day;
}

/** La fecha de la consulta está entre los 30 días anteriores al día de registro y ese día. */
function assertNoteDate(date: string, registered: string, saved: boolean) {
  const { min, max } = clinicalNoteDateRange(registered);
  if (date > max) {
    throw new AppError(
      "validation",
      saved ? `La fecha no puede ser posterior al día en que se registró (${formatNumericDate(max)}).` : "La fecha de la consulta no puede ser futura.",
    );
  }
  if (date < min) {
    throw new AppError(
      "validation",
      saved
        ? `La fecha puede ser de hasta ${CLINICAL_NOTE_DATE_WINDOW_DAYS} días antes de su registro: desde el ${formatNumericDate(min)}.`
        : `La fecha de la consulta puede ser de hasta ${CLINICAL_NOTE_DATE_WINDOW_DAYS} días atrás: desde el ${formatNumericDate(min)}.`,
    );
  }
}

/**
 * El paciente es del negocio y, para el rol Profesional con "sólo sus pacientes", de los suyos (con
 * citas en su agenda o registrado por él): la historia de los demás no existe para él.
 */
export async function findPatient(db: Db, businessId: string, clientId: string, actor: Actor): Promise<{ name: string }> {
  const client = isUuid(clientId)
    ? await one<{ name: string }>(db, "select name from clients where id = $1 and business_id = $2", [clientId, businessId])
    : null;
  if (!client) throw new AppError("not_found", "Paciente no encontrado.");
  try {
    await assertClientInScope(db, await agendaScope(db, actor, businessId), clientId);
  } catch (error) {
    if (error instanceof AppError && error.code === "not_found") throw new AppError("not_found", "Paciente no encontrado.");
    throw error;
  }
  return client;
}

/** Evoluciones con sus aclaraciones, de la más reciente a la más antigua (también para la descarga, spec 028). */
export async function loadNotes(db: Db, where: string, values: unknown[]): Promise<ClinicalNote[]> {
  const notes = await many<Omit<ClinicalNote, "addenda">>(
    db,
    `select ${clinicalNoteColumns()} from clinical_notes where ${where} order by date desc, created_at desc`,
    values,
  );
  if (notes.length === 0) return [];
  const addenda = await many<ClinicalNoteAddendum & { noteId: string }>(
    db,
    `select id, note_id as "noteId", text, author_id as "authorId", author_name as "authorName", created_at as "createdAt"
       from clinical_note_addenda where note_id = any($1::uuid[]) order by created_at`,
    [notes.map((note) => note.id)],
  );
  return notes.map((note) => ({
    ...note,
    addenda: addenda.filter((a) => a.noteId === note.id).map(({ noteId: _, ...addendum }) => addendum),
  }));
}

/** Versiones de plantilla (con sus campos) por id. */
export async function loadTemplateVersions(db: Db, ids: string[]): Promise<Record<string, ClinicalTemplateVersion>> {
  if (ids.length === 0) return {};
  const versions = await many<ClinicalTemplateVersion>(
    db,
    `select id, template_id as "templateId", name, version, fields
       from clinical_template_versions where id = any($1::uuid[])`,
    [[...new Set(ids)]],
  );
  return Object.fromEntries(versions.map((version) => [version.id, version]));
}

/**
 * Plantillas que puede usar el negocio: las de la plataforma y las suyas, activas y en su versión
 * vigente. Primero las propias y luego las recomendadas para su especialidad. Una es el formato
 * del negocio (`isDefault`): el que eligió el propietario o, si no eligió ninguno (o lo
 * desactivó), la primera recomendada para su especialidad; si no hay, la evolución general.
 */
export async function availableTemplates(
  db: Db,
  businessId: string,
  options: { includeInactive?: boolean; templateId?: string } = {},
): Promise<ClinicalTemplate[]> {
  return many<ClinicalTemplate>(
    db,
    `with b as (
       select id, category, clinical_default_template_id as chosen from businesses where id = $1
     ), business_default as (
       select coalesce(
         (select t.id from clinical_templates t, b
           where t.id = b.chosen and t.is_active and (t.business_id is null or t.business_id = b.id)),
         (select t.id from clinical_templates t, b
           where t.business_id is null and t.is_active and b.category = any(t.categories)
           order by t.sort_order, t.name limit 1),
         'evolucion-general'
       ) as id
     )
     select t.id, t.business_id as "businessId", t.name, t.description, t.categories,
            b.category = any(t.categories) as recommended, t.id = d.id as "isDefault", t.is_active as "isActive",
            v.id as "versionId", v.version, v.fields
       from clinical_templates t
       join clinical_template_versions v on v.id = t.current_version_id
       cross join b
       cross join business_default d
      where (t.is_active or $2) and (t.business_id is null or t.business_id = $1) and ($3::text is null or t.id = $3)
      order by t.business_id is null, b.category = any(t.categories) desc, t.sort_order, t.name`,
    [businessId, options.includeInactive ?? false, options.templateId ?? null],
  );
}

export const clinicalService = {
  /** Formatos de evolución disponibles para el negocio (con `includeInactive`, también los propios desactivados). */
  async listTemplates(ctx: RequestContext, businessId: string, includeInactive = false): Promise<ClinicalTemplate[]> {
    return transaction(async (db) => {
      await authorizeClinicalTemplates(db, ctx, businessId);
      return availableTemplates(db, businessId, { includeInactive });
    });
  },

  /** Antecedentes y evoluciones del paciente (también para la impresión). Registra el acceso en la auditoría. */
  async get(ctx: RequestContext, businessId: string, clientId: string): Promise<ClinicalRecord> {
    return transaction(async (db) => {
      const actor = await authorizeClinical(db, ctx, businessId);
      const client = await findPatient(db, businessId, clientId, actor);
      const loggedRecently = await one(
        db,
        `select 1 from audit_logs
          where business_id = $1 and action = 'clinical_record.viewed' and entity_id = $2 and actor_id = $3
            and created_at > now() - make_interval(mins => $4)
          limit 1`,
        [businessId, clientId, actor.userId, VIEW_LOG_INTERVAL_MINUTES],
      );
      if (!loggedRecently) {
        await logAudit(db, {
          businessId,
          actor,
          action: "clinical_record.viewed",
          entityType: "clinical_record",
          entityId: clientId,
          summary: `Consultó la historia clínica de ${client.name}`,
        });
      }
      const notes = await loadNotes(db, "business_id = $1 and client_id = $2", [businessId, clientId]);
      const plan = await planOf(db, businessId);
      return {
        profile: await one<ClinicalProfile>(
          db,
          `select ${clinicalProfileColumns()} from clinical_profiles where business_id = $1 and client_id = $2`,
          [businessId, clientId],
        ),
        notes,
        templateVersions: await loadTemplateVersions(
          db,
          notes.map((note) => note.templateVersionId),
        ),
        attachments: await many<ClinicalAttachment>(
          db,
          `select ${clinicalAttachmentColumns()} from clinical_attachments
            where business_id = $1 and client_id = $2 and status = 'ready' order by created_at desc`,
          [businessId, clientId],
        ),
        attachmentAccess: !plan.clinicalAttachments ? "upgrade" : fileStorage ? "available" : "unavailable",
      };
    });
  },

  async saveProfile(ctx: RequestContext, businessId: string, clientId: string, input: unknown): Promise<ClinicalProfile> {
    const data = parseInput(clinicalProfileSchema, input);
    return transaction(async (db) => {
      const actor = await authorizeClinical(db, ctx, businessId, true);
      const client = await findPatient(db, businessId, clientId, actor);
      const previous = await one<{ consentDate: string | null }>(
        db,
        'select consent_date as "consentDate" from clinical_profiles where client_id = $1',
        [clientId],
      );
      // El consentimiento se fecha hoy la primera vez que se marca; después la fecha no cambia
      // ni se quita (lo garantiza también un trigger de la base de datos).
      const consentDate = data.consentSigned ? await businessToday(db, businessId) : null;
      const profile = (await one<ClinicalProfile>(
        db,
        `insert into clinical_profiles
           (business_id, client_id, document_id, birth_date, sex, blood_type, emergency_contact, allergies,
            conditions, medications, surgeries, family_history, consent_date, updated_at, updated_by_name)
         values ($1, $2, $3, nullif($4, '')::date, $5, $6, $7, $8, $9, $10, $11, $12, $13::date, now(), $14)
         on conflict (client_id) do update set
           document_id = excluded.document_id, birth_date = excluded.birth_date, sex = excluded.sex,
           blood_type = excluded.blood_type, emergency_contact = excluded.emergency_contact,
           allergies = excluded.allergies, conditions = excluded.conditions, medications = excluded.medications,
           surgeries = excluded.surgeries, family_history = excluded.family_history,
           consent_date = coalesce(clinical_profiles.consent_date, excluded.consent_date),
           updated_at = now(), updated_by_name = excluded.updated_by_name
         returning ${clinicalProfileColumns()}`,
        [
          businessId,
          clientId,
          data.documentId,
          data.birthDate,
          data.sex,
          data.bloodType,
          data.emergencyContact,
          data.allergies,
          data.conditions,
          data.medications,
          data.surgeries,
          data.familyHistory,
          consentDate,
          actor.name,
        ],
      ))!;
      await logAudit(db, {
        businessId,
        actor,
        action: "clinical_record.profile_updated",
        entityType: "clinical_record",
        entityId: clientId,
        summary:
          !previous?.consentDate && profile.consentDate
            ? `Actualizó los antecedentes de ${client.name} y registró su consentimiento informado`
            : `Actualizó los antecedentes de ${client.name}`,
      });
      return profile;
    });
  },

  async addNote(ctx: RequestContext, businessId: string, clientId: string, input: unknown): Promise<ClinicalNote> {
    const data = parseInput(clinicalNoteSchema, input);
    return transaction(async (db) => {
      const actor = await authorizeClinical(db, ctx, businessId, true);
      const client = await findPatient(db, businessId, clientId, actor);
      // Sólo la versión vigente de una plantilla disponible para el negocio.
      const template = isUuid(data.templateVersionId)
        ? await one<{ name: string; fields: ClinicalField[]; current: boolean }>(
            db,
            `select t.name, v.fields, t.current_version_id = v.id as current
               from clinical_template_versions v
               join clinical_templates t on t.id = v.template_id
              where v.id = $1 and t.is_active and (t.business_id is null or t.business_id = $2)`,
            [data.templateVersionId, businessId],
          )
        : null;
      if (!template) throw new AppError("not_found", "Ese formato de evolución no existe o ya no está disponible.");
      if (!template.current) {
        throw new AppError("conflict", "El formato de evolución cambió mientras escribías. Recarga la página para usar la versión nueva.");
      }
      const content = parseInput(clinicalNoteDataSchema(template.fields), data.data);
      const today = await registrationDay(db, businessId);
      const date = data.date ?? today;
      assertNoteDate(date, today, false);
      if (data.appointmentId) {
        const appointment = isUuid(data.appointmentId)
          ? await one<{ clientIds: string[] }>(
              db,
              `select array[client_id::text] || ${extraClientIdsSql("appointments")} as "clientIds"
                 from appointments where id = $1 and business_id = $2`,
              [data.appointmentId, businessId],
            )
          : null;
        if (!appointment) throw new AppError("not_found", "La cita no existe.");
        // En una cita con varios pacientes, cada uno tiene su evolución vinculada a la misma cita.
        if (!appointment.clientIds.includes(clientId)) throw new AppError("validation", "La cita es de otro paciente.");
      }
      const { id } = (await one<{ id: string }>(
        db,
        `insert into clinical_notes
           (business_id, client_id, appointment_id, date, template_version_id, data, author_id, author_name)
         values ($1, $2, $3, $4, $5, $6, $7, $8)
         returning id`,
        [
          businessId,
          clientId,
          data.appointmentId,
          date,
          data.templateVersionId,
          content,
          actor.userId,
          actor.name,
        ],
      ))!;
      await logAudit(db, {
        businessId,
        actor,
        action: "clinical_record.note_added",
        entityType: "clinical_record",
        entityId: clientId,
        summary: `Registró una evolución (${template.name}) en la historia clínica de ${client.name}`,
      });
      return (await loadNotes(db, "id = $1", [id]))[0];
    });
  },

  /** Aclaración a una evolución: la nota original nunca se modifica. */
  async addAddendum(ctx: RequestContext, businessId: string, noteId: string, input: unknown): Promise<ClinicalNote> {
    const { text } = parseInput(clinicalAddendumSchema, input);
    return transaction(async (db) => {
      const actor = await authorizeClinical(db, ctx, businessId, true);
      const note = isUuid(noteId)
        ? await one<{ clientId: string; clientName: string }>(
            db,
            `select n.client_id as "clientId", c.name as "clientName"
               from clinical_notes n join clients c on c.id = n.client_id
              where n.id = $1 and n.business_id = $2`,
            [noteId, businessId],
          )
        : null;
      if (!note) throw new AppError("not_found", "Evolución no encontrada.");
      await findPatient(db, businessId, note.clientId, actor);
      await db.query(
        "insert into clinical_note_addenda (note_id, business_id, text, author_id, author_name) values ($1, $2, $3, $4, $5)",
        [noteId, businessId, text, actor.userId, actor.name],
      );
      await logAudit(db, {
        businessId,
        actor,
        action: "clinical_record.addendum_added",
        entityType: "clinical_record",
        entityId: note.clientId,
        summary: `Añadió una aclaración a una evolución de ${note.clientName}`,
      });
      return (await loadNotes(db, "id = $1", [noteId]))[0];
    });
  },

  /**
   * Corrige la fecha de la consulta (spec 037): quien puede añadir aclaraciones, dentro de los 30 días
   * anteriores al día en que se registró. El contenido y la fecha de registro no cambian.
   */
  async changeNoteDate(ctx: RequestContext, businessId: string, noteId: string, input: unknown): Promise<ClinicalNote> {
    const { date } = parseInput(clinicalNoteDateSchema, input);
    return transaction(async (db) => {
      const actor = await authorizeClinical(db, ctx, businessId, true);
      const note = isUuid(noteId)
        ? await one<{ clientId: string; clientName: string; date: string; registered: string }>(
            db,
            `select n.client_id as "clientId", c.name as "clientName", n.date,
                    to_char(n.created_at at time zone b.timezone, 'YYYY-MM-DD') as registered
               from clinical_notes n
               join clients c on c.id = n.client_id
               join businesses b on b.id = n.business_id
              where n.id = $1 and n.business_id = $2
                for update of n`,
            [noteId, businessId],
          )
        : null;
      if (!note) throw new AppError("not_found", "Evolución no encontrada.");
      await findPatient(db, businessId, note.clientId, actor);
      assertNoteDate(date, note.registered, true);
      if (date !== note.date) {
        await db.query("update clinical_notes set date = $2 where id = $1", [noteId, date]);
        await logAudit(db, {
          businessId,
          actor,
          action: "clinical_record.note_date_changed",
          entityType: "clinical_record",
          entityId: note.clientId,
          summary: `Cambió la fecha de una evolución de ${note.clientName}: del ${formatNumericDate(note.date)} al ${formatNumericDate(date)}`,
        });
      }
      return (await loadNotes(db, "id = $1", [noteId]))[0];
    });
  },
};
