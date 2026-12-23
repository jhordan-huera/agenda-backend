// Copia de agenda-front/src/lib/validations/business.ts: mantener ambos archivos iguales (sólo cambian las rutas de import).
import { z } from "zod";
import { DEFAULT_MAX_CLIENT_BOOKINGS_PER_DAY, isValidTimezone } from "../constants/business.ts";
import { normalizeSocialLink } from "../constants/loyalty.ts";
import { emailField, optionalEmailField, optionalText, requiredPhoneField, requiredText } from "./fields.ts";
import { imageUrlField } from "./images.ts";

/** Categoría del negocio: la API comprueba que exista en la base de datos y esté activa. */
export const businessCategorySchema = z
  .string({ error: "Selecciona el tipo de negocio" })
  .trim()
  .min(1, "Selecciona el tipo de negocio")
  .max(60, "Categoría inválida");

export const slugSchema = z
  .string()
  .trim()
  .toLowerCase()
  .min(3, "Mínimo 3 caracteres")
  .max(40, "Máximo 40 caracteres")
  .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, "Usa sólo minúsculas, números y guiones");

/** Zona horaria del negocio: tiene que existir (una inválida rompería los recordatorios y la agenda). */
export const timezoneField = z
  .string({ error: "Selecciona una zona horaria" })
  .trim()
  .min(1, "Selecciona una zona horaria")
  .refine(isValidTimezone, "Zona horaria no válida: elige una de la lista");

/** El teléfono es obligatorio en la cuenta y en el negocio (spec 073): no se puede dejar vacío. */
export const profileSchema = z.object({
  firstName: requiredText("El nombre"),
  lastName: requiredText("El apellido"),
  email: emailField,
  phone: requiredPhoneField,
  avatarUrl: imageUrlField,
});

export const businessProfileSchema = z.object({
  name: requiredText("El nombre del negocio"),
  description: optionalText(400),
  category: businessCategorySchema,
  slug: slugSchema,
  timezone: timezoneField,
  phone: requiredPhoneField,
  email: optionalEmailField,
  address: optionalText(200),
  /** Punto del local en el mapa: los dos o ninguno (null). */
  lat: z.number().min(-90).max(90).nullable(),
  lng: z.number().min(-180).max(180).nullable(),
  logoUrl: imageUrlField,
});

export const bookingSettingsSchema = z.object({
  alignSlotsToDuration: z.boolean(),
  slotIntervalMinutes: z.coerce.number<string | number>().int().min(5).max(240),
  minNoticeHours: z.coerce
    .number<string | number>("Ingresa un número")
    .int("Usa horas enteras")
    .min(0, "No puede ser negativo")
    .max(720, "Máximo 720 horas (30 días)"),
  maxAdvanceDays: z.coerce
    .number<string | number>("Ingresa un número")
    .int("Usa días enteros")
    .min(1, "Mínimo 1 día")
    .max(365, "Máximo 365 días"),
  allowCancellations: z.boolean(),
  cancellationNoticeHours: z.coerce
    .number<string | number>("Ingresa un número")
    .int("Usa horas enteras")
    .min(0, "No puede ser negativo")
    .max(168, "Máximo 168 horas"),
  cancellationPolicy: optionalText(500),
  // Con valor por defecto: los negocios guardados antes no lo traen.
  maxClientBookingsPerDay: z.coerce
    .number<string | number>()
    .int()
    .min(0, "No puede ser negativo")
    .max(10, "Máximo 10 citas por día")
    .default(DEFAULT_MAX_CLIENT_BOOKINGS_PER_DAY),
  chooseProfessional: z.boolean().default(true),
  // Lista de espera (spec 047): apagada en los negocios guardados antes.
  waitlist: z.boolean().default(false),
});

/** Qué pacientes ve quien tiene el rol Profesional. */
export const professionalScopeSchema = z.enum(["all", "own"], { error: "Elige qué pacientes ve cada profesional" });

const hexColorField = z
  .string()
  .trim()
  .toLowerCase()
  .regex(/^#[0-9a-f]{6}$/, "Escribe el color como #RRGGBB");

/** Una red del negocio (spec 052): el enlace o el @usuario, guardado como enlace de esa red; vacío = no la tiene. */
const socialLinkField = (network: "facebook" | "instagram" | "tiktok", label: string) =>
  z
    .string()
    .max(200, `${label}: máximo 200 caracteres`)
    .transform((value, ctx) => {
      const url = normalizeSocialLink(network, value);
      if (url === null) {
        ctx.addIssue({ code: "custom", message: `Escribe tu usuario de ${label} (@usuario) o el enlace de tu página` });
        return z.NEVER;
      }
      return url;
    });

/** Las redes del negocio: salen en la página de reservas y en la tarjeta del paciente, sólo las que tiene. */
export const socialLinksSchema = z.object({
  facebook: socialLinkField("facebook", "Facebook"),
  instagram: socialLinkField("instagram", "Instagram"),
  tiktok: socialLinkField("tiktok", "TikTok"),
});

/** Colores de marca; null vuelve a los de Agenda360. */
export const brandColorsSchema = z.object({ primary: hexColorField, highlight: hexColorField }).nullable();

export const notificationSettingsSchema = z.object({
  confirmations: z.boolean(),
  reminders: z.boolean(),
  cancellations: z.boolean(),
  reminderHoursBefore: z.number().int().min(1).max(72),
  // Con valor por defecto: los negocios guardados antes de los avisos por WhatsApp no los traen.
  whatsappOnStatusChange: z.boolean().default(true),
  whatsappFollowUps: z.boolean().default(true),
  // Emails de Atendida y No asistió (spec 008): encendido también en los negocios guardados antes.
  followUps: z.boolean().default(true),
  // Informe mensual al propietario (spec 040): encendido también en los negocios guardados antes.
  monthlyReport: z.boolean().default(true),
  // Encuesta después de la cita (spec 048): apagada en los negocios guardados antes.
  surveys: z.boolean().default(false),
  // Recordatorio de control (spec 051): apagado en los negocios guardados antes.
  controlReminders: z.boolean().default(false),
});

/** Datos del negocio pedidos en el onboarding (pasos 1–3). */
export const onboardingSchema = z.object({
  name: requiredText("El nombre del negocio"),
  category: businessCategorySchema,
  timezone: timezoneField,
  phone: requiredPhoneField,
  email: optionalEmailField,
  address: optionalText(200),
  description: optionalText(400),
});

export type ProfileInput = z.infer<typeof profileSchema>;
export type BusinessProfileInput = z.infer<typeof businessProfileSchema>;
export type BookingSettingsInput = z.infer<typeof bookingSettingsSchema>;
export type NotificationSettingsInput = z.infer<typeof notificationSettingsSchema>;
export type OnboardingInput = z.infer<typeof onboardingSchema>;

/**
 * «Agrega tu teléfono» (spec 073): lo que le falta a quien entra. El de su cuenta y, si es el propietario, el del
 * negocio; la API pide los que falten y no pisa los que ya hay.
 */
export const requiredPhonesSchema = z.object({
  phone: requiredPhoneField.optional(),
  businessPhone: requiredPhoneField.optional(),
});

export type RequiredPhonesInput = z.infer<typeof requiredPhonesSchema>;
