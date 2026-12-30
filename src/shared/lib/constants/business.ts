// Copia de agenda-front/src/lib/constants/business.ts: mantener ambos archivos iguales (sólo cambian las rutas de import).
import type {
  BankAccountType,
  BillingStatus,
  BookingSettings,
  ClientRequiredFields,
  DayOfWeek,
  NotificationSettings,
  PaymentReminderDays,
  PaymentReminderSettings,
  ServiceMode,
  TimeRange,
  WaitlistDayPart,
} from "../../types/index.ts";
import { cachedDateFormat } from "../time.ts";

/**
 * Zonas horarias admitidas, con el país del negocio: prefijo telefónico (enlaces de
 * WhatsApp), código ISO (búsqueda de direcciones) y ciudad principal (centro inicial del mapa).
 */
export const TIMEZONES: {
  value: string;
  label: string;
  callingCode: string;
  countryCode: string;
  center: [lat: number, lng: number];
}[] = [
  { value: "America/Guayaquil", label: "Ecuador (GMT-5)", callingCode: "593", countryCode: "ec", center: [-0.1807, -78.4678] },
  { value: "America/Bogota", label: "Colombia (GMT-5)", callingCode: "57", countryCode: "co", center: [4.711, -74.0721] },
  { value: "America/Lima", label: "Perú (GMT-5)", callingCode: "51", countryCode: "pe", center: [-12.0464, -77.0428] },
  { value: "America/Mexico_City", label: "México – Ciudad de México (GMT-6)", callingCode: "52", countryCode: "mx", center: [19.4326, -99.1332] },
  { value: "America/Panama", label: "Panamá (GMT-5)", callingCode: "507", countryCode: "pa", center: [8.9824, -79.5199] },
  { value: "America/Caracas", label: "Venezuela (GMT-4)", callingCode: "58", countryCode: "ve", center: [10.4806, -66.9036] },
  { value: "America/La_Paz", label: "Bolivia (GMT-4)", callingCode: "591", countryCode: "bo", center: [-16.4897, -68.1193] },
  { value: "America/Santiago", label: "Chile (Santiago)", callingCode: "56", countryCode: "cl", center: [-33.4489, -70.6693] },
  { value: "America/Argentina/Buenos_Aires", label: "Argentina (GMT-3)", callingCode: "54", countryCode: "ar", center: [-34.6037, -58.3816] },
  { value: "America/Montevideo", label: "Uruguay (GMT-3)", callingCode: "598", countryCode: "uy", center: [-34.9011, -56.1645] },
  { value: "America/Sao_Paulo", label: "Brasil – São Paulo (GMT-3)", callingCode: "55", countryCode: "br", center: [-23.5505, -46.6333] },
  { value: "America/New_York", label: "EE. UU. – Este", callingCode: "1", countryCode: "us", center: [40.7128, -74.006] },
  { value: "America/Los_Angeles", label: "EE. UU. – Pacífico", callingCode: "1", countryCode: "us", center: [34.0522, -118.2437] },
  { value: "Europe/Madrid", label: "España – Madrid", callingCode: "34", countryCode: "es", center: [40.4168, -3.7038] },
];

export function getTimezoneInfo(timezone: string) {
  return TIMEZONES.find((zone) => zone.value === timezone) ?? TIMEZONES[0];
}

/** Nombre IANA ("America/Guayaquil", "UTC"); no se aceptan desfases sueltos como "+05:00". */
const TIMEZONE_NAME = /^[A-Za-z][A-Za-z_]*(?:\/[A-Za-z0-9_+-]+)*$/;

/**
 * ¿Existe la zona horaria? Una inválida rompe los recordatorios, la agenda y los reportes del
 * negocio: tanto Intl como PostgreSQL fallan con ella.
 */
export function isValidTimezone(timezone: string): boolean {
  if (TIMEZONES.some((zone) => zone.value === timezone)) return true;
  if (!TIMEZONE_NAME.test(timezone)) return false;
  try {
    return Boolean(Intl.DateTimeFormat("en-US", { timeZone: timezone }).resolvedOptions().timeZone);
  } catch {
    return false;
  }
}

/**
 * "hora de Ecuador, GMT-5": la zona del negocio junto a la hora de una cita (emails de las citas
 * virtuales: el paciente puede estar en otro país). Con la etiqueta de TIMEZONES si la zona está en
 * la lista; si no, su nombre. El desfase es el de ese día (cambia con el horario de verano).
 */
export function describeTimezone(timezone: string, at: Date = new Date()): string {
  const known = TIMEZONES.find((zone) => zone.value === timezone);
  // "Ecuador (GMT-5)" → "Ecuador": el desfase se calcula aparte.
  const name = known ? known.label.replace(/\s*\(GMT[^)]*\)$/, "") : timezone;
  let offset = "";
  try {
    offset =
      cachedDateFormat("en-US", { timeZone: timezone, timeZoneName: "shortOffset" })
        .formatToParts(at)
        .find((part) => part.type === "timeZoneName")?.value ?? "";
  } catch {
    // Zona desconocida: sólo el nombre.
  }
  return offset ? `hora de ${name}, ${offset}` : `hora de ${name}`;
}

/** Dónde se presta un servicio (formulario de servicios y página pública). */
export const SERVICE_MODES: { value: ServiceMode; label: string; description: string }[] = [
  { value: "business", label: "En el local", description: "El cliente viene a tu negocio." },
  { value: "home", label: "A domicilio", description: "Vas a casa del cliente: marca su ubicación al reservar." },
  { value: "virtual", label: "Virtual", description: "Por videollamada: el paciente recibe el enlace de la sala del profesional." },
];

/** "En el local", "Virtual", "En el local o virtual", "En el local, a domicilio o virtual". */
export function describeServiceModes(modes: ServiceMode[]): string {
  const labels = SERVICE_MODES.filter((mode) => modes.includes(mode.value)).map((mode, index) =>
    index === 0 ? mode.label : mode.label.toLowerCase(),
  );
  return labels.length <= 1 ? (labels[0] ?? "") : `${labels.slice(0, -1).join(", ")} o ${labels.at(-1)}`;
}

export const BANK_ACCOUNT_TYPE_LABELS: Record<BankAccountType, string> = {
  savings: "Ahorros",
  checking: "Corriente",
};

/** Días ordenados de lunes a domingo, como se muestran en la interfaz. */
export const WEEK_DAYS: { value: DayOfWeek; label: string; short: string }[] = [
  { value: 1, label: "Lunes", short: "Lun" },
  { value: 2, label: "Martes", short: "Mar" },
  { value: 3, label: "Miércoles", short: "Mié" },
  { value: 4, label: "Jueves", short: "Jue" },
  { value: 5, label: "Viernes", short: "Vie" },
  { value: 6, label: "Sábado", short: "Sáb" },
  { value: 0, label: "Domingo", short: "Dom" },
];

export const SLOT_INTERVAL_OPTIONS = [15, 30, 45, 60];
export const DURATION_OPTIONS = [15, 30, 45, 60, 75, 90, 120, 150, 180];

/**
 * Anticipación mínima con que los clientes reservan desde la página pública, al crear un negocio.
 * Cada profesional la cambia en Configuración → Agenda (de 0 a 720 horas). Desde su panel puede
 * agendar a cualquier hora (incluso para dentro de una hora).
 */
export const DEFAULT_MIN_NOTICE_HOURS = 24;

/**
 * Citas por día que una misma persona puede reservar desde la página pública (lo cambia cada
 * negocio en Configuración → Agenda; 0 = sin límite).
 */
export const DEFAULT_MAX_CLIENT_BOOKINGS_PER_DAY = 1;

export const DEFAULT_BOOKING_SETTINGS: BookingSettings = {
  alignSlotsToDuration: true,
  slotIntervalMinutes: 30,
  minNoticeHours: DEFAULT_MIN_NOTICE_HOURS,
  maxAdvanceDays: 60,
  allowCancellations: true,
  cancellationNoticeHours: 24,
  cancellationPolicy: "Puedes cancelar o reprogramar tu cita sin costo hasta 24 horas antes.",
  maxClientBookingsPerDay: DEFAULT_MAX_CLIENT_BOOKINGS_PER_DAY,
  chooseProfessional: true,
  waitlist: false,
};

export const DEFAULT_NOTIFICATION_SETTINGS: NotificationSettings = {
  confirmations: true,
  reminders: true,
  cancellations: true,
  reminderHoursBefore: 24,
  whatsappOnStatusChange: true,
  whatsappFollowUps: true,
  followUps: true,
  monthlyReport: true,
  surveys: false,
  controlReminders: false,
};

/** Emails de seguimiento (Atendida, No asistió): sólo de citas de hoy o de los últimos 7 días (spec 008). */
export const FOLLOW_UP_DAYS = 7;

/**
 * La cita es de hoy o de los últimos FOLLOW_UP_DAYS días ("YYYY-MM-DD"): al poner al día citas viejas
 * no se escribe a sus pacientes, y una futura marcada por error tampoco.
 */
export function isFollowUpDate(date: string, today: string): boolean {
  const [year, month, day] = today.split("-").map(Number);
  const from = new Date(Date.UTC(year, month - 1, day - FOLLOW_UP_DAYS)).toISOString().slice(0, 10);
  return date >= from && date <= today;
}

/**
 * El paciente principal puede cancelar desde «Tu cita» (spec 010): el negocio lo permite y falta más
 * que su antelación («más que»: con 24 h, a las 24 h justas ya no). `minutesUntilStart`: los que
 * faltan para la cita, en la hora del negocio. Lo usan la API, los emails y la beta.
 */
export const canCancelOnline = (
  settings: Pick<BookingSettings, "allowCancellations" | "cancellationNoticeHours">,
  minutesUntilStart: number,
) => settings.allowCancellations && minutesUntilStart > settings.cancellationNoticeHours * 60;

/**
 * Días después de la cita en que sus enlaces privados dejan de abrirse: «Tu cita» (spec 010) y, desde
 * el 2026-11-10, también el de pago (/pago/:token). Así un enlace viejo, reenviado o filtrado ya no
 * enseña las cuentas del negocio ni deja subir comprobantes.
 */
export const APPOINTMENT_PAGE_DAYS = 30;

/**
 * «Por cobrar» (spec 046) cuenta las sesiones atendidas desde el día en que se publicó la función: así un
 * negocio que nunca marcó los pagos no amanece con sesiones viejas que en realidad ya cobró. Las anteriores
 * siguen en el tablero y en su cita como siempre. La usan la API (en SQL), el panel y Reportes.
 */
export const PENDING_PAYMENTS_SINCE = "2026-11-12";

/**
 * Lista de espera (spec 047): las partes del día que elige quien espera, las mismas de las horas de la página de
 * reservas (mañana antes de las 12, tarde de 12 a 18 y noche desde las 18).
 */
export const WAITLIST_DAY_PARTS: { value: WaitlistDayPart; label: string; from: number; to: number }[] = [
  { value: "morning", label: "Mañana", from: 0, to: 12 },
  { value: "afternoon", label: "Tarde", from: 12, to: 18 },
  { value: "evening", label: "Noche", from: 18, to: 24 },
];

/** La parte del día de una hora ("09:30" → "morning"). */
export function dayPartOf(time: string): WaitlistDayPart {
  const hour = Number(time.slice(0, 2));
  return hour < 12 ? "morning" : hour < 18 ? "afternoon" : "evening";
}

/** «Lunes, miércoles y viernes», «De lunes a viernes» o «Todos los días». */
export function describeWaitlistDays(days: readonly DayOfWeek[]): string {
  const set = new Set(days);
  if (set.size === 7) return "Todos los días";
  if (set.size === 5 && [1, 2, 3, 4, 5].every((day) => set.has(day as DayOfWeek))) return "De lunes a viernes";
  const names = WEEK_DAYS.filter((day) => set.has(day.value)).map((day) => day.label.toLowerCase());
  const text = names.length <= 1 ? (names[0] ?? "") : `${names.slice(0, -1).join(", ")} y ${names[names.length - 1]}`;
  return text.charAt(0).toUpperCase() + text.slice(1);
}

/** «Mañana», «Mañana o tarde» o «Mañana, tarde o noche». */
export function describeDayParts(parts: readonly WaitlistDayPart[]): string {
  const names = WAITLIST_DAY_PARTS.filter((part) => parts.includes(part.value)).map((part, index) => (index === 0 ? part.label : part.label.toLowerCase()));
  return names.length <= 1 ? (names[0] ?? "") : `${names.slice(0, -1).join(", ")} o ${names[names.length - 1]}`;
}

/** Hasta qué fecha espera, si no elige otra: 30 días (o menos, si el negocio deja reservar menos días hacia adelante). */
export const WAITLIST_DEFAULT_DAYS = 30;
/** Esperas abiertas de una misma persona (su email) en un negocio. */
export const WAITLIST_MAX_OPEN_PER_PERSON = 5;
/** Emails de horas libres al día a una misma persona, y horas en cada email. */
export const WAITLIST_MAX_OFFERS_PER_DAY = 3;
export const WAITLIST_TIMES_PER_OFFER = 3;
/** El aviso de una hora libre que no salió en estas horas (p. ej. sin cupo de Gmail) se descarta: ya no sirve. */
export const WAITLIST_OFFER_DISCARD_HOURS = 3;
/**
 * Encuesta después de la cita (spec 048): sale desde las 10:00 de la hora del negocio, del día siguiente a la cita
 * y hasta 3 días después; a un paciente se le pregunta como mucho una vez cada 90 días; el enlace vale 14 días y el
 * email que esperó 2 días en la cola (sin cupo de Gmail) se descarta. Con 1 o 2 estrellas avisa la campana.
 */
export const SURVEY_SEND_HOUR = 10;
export const SURVEY_MAX_DAYS_AFTER = 3;
export const SURVEY_DAYS_BETWEEN = 90;
export const SURVEY_LINK_DAYS = 14;
export const SURVEY_QUEUE_DISCARD_HOURS = 48;
export const SURVEY_LOW_RATING = 2;

/** «Muy mal» a «Muy bien»: lo que dice cada estrella, en el email y en la página. */
export const SURVEY_RATING_LABELS: Record<number, string> = { 1: "Muy mal", 2: "Mal", 3: "Regular", 4: "Bien", 5: "Muy bien" };

/** Las esperas cerradas se borran a los 30 días. */
export const WAITLIST_KEEP_CLOSED_DAYS = 30;

/**
 * Recordatorio de control (spec 051): «Volver en» de cada servicio, en días (1 mes = 30, 1 año = 365). El email sale
 * desde las 10:00 de la hora del negocio del día que vence y hasta 30 días después; la hoja «Controles» muestra los
 * vencidos y los de los próximos 30 días.
 */
export const RETURN_AFTER_OPTIONS = [
  { days: 7, label: "1 semana" },
  { days: 14, label: "2 semanas" },
  { days: 30, label: "1 mes" },
  { days: 60, label: "2 meses" },
  { days: 90, label: "3 meses" },
  { days: 180, label: "6 meses" },
  { days: 365, label: "1 año" },
] as const;
export const RETURN_AFTER_DAYS: readonly number[] = RETURN_AFTER_OPTIONS.map((option) => option.days);
export const CONTROL_SEND_HOUR = 10;
export const CONTROL_EMAIL_DAYS_LATE = 30;
export const CONTROL_LIST_DAYS_AHEAD = 30;
/** Hasta cuántos días de vencido sale un control en la hoja (lo más antiguo: Reportes → «Pacientes que no volvieron»). */
export const CONTROL_LIST_DAYS_BEHIND = 90;

/** «6 meses», o null si el servicio no tiene «Volver en». */
export function describeReturnAfter(days: number | null | undefined): string | null {
  return RETURN_AFTER_OPTIONS.find((option) => option.days === days)?.label ?? null;
}

/**
 * Las invitaciones de calendario (spec 027) sólo salen para las citas de hoy a los próximos 14 días: las
 * de más lejos reciben la suya cuando entran en esa ventana (el cron). Así una serie de 24 citas no llena
 * el correo. Lo usan la API y la explicación del interruptor: si cambia, cambia aquí.
 */
export const CALENDAR_INVITE_DAYS = 14;

/**
 * Datos obligatorios del paciente en el panel, si el super admin no eligió otros para el negocio (como
 * hasta ahora: cédula y email). Igual que el valor por defecto de la migración 031.
 */
export const DEFAULT_CLIENT_REQUIRED_FIELDS: ClientRequiredFields = {
  documentId: true,
  email: true,
  phone: false,
  address: false,
};

/** Los datos del paciente que pueden ser obligatorios u opcionales, en el orden del formulario. */
export const CLIENT_REQUIRED_FIELD_OPTIONS: { key: keyof ClientRequiredFields; label: string }[] = [
  { key: "documentId", label: "Cédula" },
  { key: "email", label: "Email" },
  { key: "phone", label: "Teléfono" },
  { key: "address", label: "Dirección" },
];

/** Los datos obligatorios del paciente en un negocio (con los de por defecto si aún no los trae). */
export function clientRequiredFieldsOf(business: { clientRequiredFields?: ClientRequiredFields } | null | undefined) {
  return { ...DEFAULT_CLIENT_REQUIRED_FIELDS, ...business?.clientRequiredFields };
}

/**
 * Recordatorios del comprobante de pago (spec 039), siempre antes de la cita: como mucho 3 por cita y uno al
 * día, desde las 9:00 en la hora del negocio. Los usan la API y la tarjeta del super admin: si cambian,
 * cambian aquí.
 */
export const PAYMENT_REMINDERS_PER_APPOINTMENT = 3;
export const PAYMENT_REMINDER_HOUR = 9;

/** Apagado y, al activarlo, los 3 días anteriores a la cita: lo mismo que la migración 055. */
export const DEFAULT_PAYMENT_REMINDERS: PaymentReminderSettings = { enabled: false, days: "before_three", atVisit: false };

/** El ajuste del negocio (apagado si un backend anterior aún no lo manda). */
export function paymentRemindersOf(business: { paymentReminders?: PaymentReminderSettings } | null | undefined): PaymentReminderSettings {
  return { ...DEFAULT_PAYMENT_REMINDERS, ...business?.paymentReminders };
}

/**
 * Qué días salen los recordatorios (los elige el super admin), con un ejemplo de fechas. Con las tres, el día de
 * la cita también entra antes de que empiece, si aún no le llegaron 3 (2026-11-10).
 */
export const PAYMENT_REMINDER_DAYS_OPTIONS: { value: PaymentReminderDays; label: string; example: string }[] = [
  {
    value: "before_three",
    label: "Los 3 días anteriores a la cita",
    example: "Con la cita el viernes: el martes, el miércoles y el jueves (y el viernes antes de la cita, si aún no le llegaron 3).",
  },
  {
    value: "after_booking",
    label: "Los 3 días siguientes a la reserva",
    example: "Con una reserva del lunes: el martes, el miércoles y el jueves, y el día de la cita antes de que empiece si aún no le llegaron 3.",
  },
  {
    value: "before_and_morning",
    label: "Los 2 días anteriores y la mañana del mismo día",
    example: "Con la cita el viernes a las 15:00: el miércoles, el jueves y el viernes a las 9:00.",
  },
];

/** «Los 3 días anteriores a la cita»… */
export const paymentReminderDaysLabel = (days: PaymentReminderDays) =>
  PAYMENT_REMINDER_DAYS_OPTIONS.find((option) => option.value === days)?.label ?? days;

/**
 * El programa de referidos (spec 023): por cada negocio recomendado que sigue activo a los 30 días de
 * crearse, quien lo recomendó paga $1,50 (USD) menos en su siguiente mensualidad, una sola vez. Desde la
 * spec 029 el descuento va solo en el siguiente cobro y queda aplicado al pagarse. Con la mensualidad del
 * propietario, es la única cifra de dinero que ve un negocio (constitución, principio III).
 */
export const REFERRAL_DISCOUNT = 1.5;
/** Días que el negocio recomendado tiene que seguir activo para que su recomendación «se quede». */
export const REFERRAL_QUALIFY_DAYS = 30;

/** «$1,50», «$9,99»: un monto en dólares como lo dicen la mensualidad, los referidos y /admin. */
export const formatUsdAmount = (amount: number) => `$${amount.toFixed(2).replace(".", ",")}`;

/** «$1,50», «$3,00»: el descuento como lo dicen la tarjeta del propietario y /admin. */
export const formatReferralAmount = formatUsdAmount;

/**
 * El cobro de las mensualidades por transferencia (spec 029, 2026-10-20). Desde su día de pago, el
 * propietario ve al entrar la pantalla con el monto y las cuentas, y no se cierra hasta subir el comprobante:
 * no hay «Más tarde» ni días de gracia. Sólo se bloquea el panel del propietario: su equipo y su página de
 * reservas siguen.
 *
 * BILLING_OVERDUE_DAYS es sólo del super admin: los días desde el día de pago (que es el primero) tras los
 * que un cobro por pagar sale como «Atrasado» en /admin → Cobros y en su Inicio. Es también la ventana en
 * que se crea el cobro del mes: un mes que el negocio pasó suspendido o sin propietario no se cobra después.
 */
export const BILLING_OVERDUE_DAYS = 5;
/** Días antes del día de pago en que le llega al propietario el email con el monto y las cuentas. */
export const BILLING_REMINDER_DAYS = 3;
/** Meses que se guardan los comprobantes de las mensualidades; después se borran solos (3 desde el 2026-12-17, antes 12). */
export const BILLING_RECEIPT_RETENTION_MONTHS = 3;

/** El estado de un cobro, como lo ven el propietario y /admin. */
export const BILLING_STATUS_LABELS: Record<BillingStatus, string> = {
  due: "Por pagar",
  in_review: "En revisión",
  paid: "Pagado",
  rejected: "Rechazado",
  void: "Anulado",
};

/** «$9,99 − $1,50 por 1 recomendación»: lo que se descuenta de la mensualidad de un cobro ("" sin descuento). */
export function describeBillingDiscount(charge: { baseAmount: number; referralDiscount: number; referralCount: number }): string {
  if (charge.referralDiscount <= 0) return "";
  const recommendations = charge.referralCount === 1 ? "1 recomendación" : `${charge.referralCount} recomendaciones`;
  return `${formatUsdAmount(charge.baseAmount)} − ${formatUsdAmount(charge.referralDiscount)} por ${recommendations}`;
}

/**
 * La historia clínica no se ve en modo soporte (spec 025, 2026-10-19): la API lo responde con este
 * mensaje y la pantalla lo muestra en la pestaña, la impresión y la cita.
 */
export const CLINICAL_SUPPORT_BLOCKED_MESSAGE =
  "Por privacidad, el soporte de Agenda360 no tiene acceso a la historia clínica de los pacientes.";

/**
 * Descargar los datos del negocio (spec 028, 2026-10-20): sólo el propietario (todo el negocio) y cada
 * profesional (lo suyo). La API responde con este mensaje al super admin, también en modo soporte, al
 * administrador y a la recepción.
 */
export const DATA_EXPORT_BLOCKED_MESSAGE = "Por privacidad, sólo el propietario y cada profesional descargan sus datos.";

/** Horario sugerido en el onboarding: lunes a viernes 08:00–17:00, sábado 09:00–13:00, domingo cerrado. */
export const DEFAULT_WEEKLY_SCHEDULE: { dayOfWeek: DayOfWeek; isActive: boolean; intervals: TimeRange[] }[] =
  WEEK_DAYS.map(({ value }) => ({
    dayOfWeek: value,
    isActive: value !== 0,
    intervals: [value === 6 ? { start: "09:00", end: "13:00" } : { start: "08:00", end: "17:00" }],
  }));

/** «Primeros pasos» (spec 082): a los cuántos días sin citas se avisa al super admin. 0: no se avisa. */
export const STALLED_DAYS_OPTIONS = [0, 1, 2, 3, 5, 7, 14] as const;
