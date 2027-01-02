// Copia de agenda-front/src/types/index.ts: mantener ambos archivos iguales (sólo cambian las rutas de import).
/**
 * Modelos de dominio.
 *
 * Cada interfaz corresponde a una tabla PostgreSQL (snake_case en la base de datos,
 * camelCase aquí). Todas las entidades que pertenecen a un negocio llevan
 * `businessId`: es la clave de aislamiento multi-tenant (la API filtra siempre por él).
 *
 * Convenciones:
 * - IDs: string (uuid en PostgreSQL).
 * - Fechas de calendario: "YYYY-MM-DD" en la zona horaria del negocio.
 * - Horas: "HH:mm" (24 h) en la zona horaria del negocio.
 * - Timestamps de auditoría: ISO 8601 (timestamptz).
 */

export type ISODate = string;
export type TimeString = string;
export type ISODateTime = string;

/** Rol a nivel de plataforma (quien opera el SaaS), independiente de los negocios. */
export type PlatformRole = "super_admin";

/**
 * Modo de pantalla de cada persona (spec 019), guardado en su cuenta. "auto": sigue al modo del
 * celular o la computadora. Las páginas de los pacientes siempre siguen a su aparato.
 */
export type ThemeMode = "light" | "dark" | "auto";

export interface User {
  id: string;
  firstName: string;
  lastName: string;
  email: string;
  phone: string;
  avatarUrl: string | null;
  /** "super_admin" para el operador de la plataforma; null para el resto de usuarios. */
  platformRole: PlatformRole | null;
  /**
   * Super admin principal: el único que agrega, desactiva o cambia la contraseña de los demás
   * super admins (el equipo de soporte). Nadie puede tocar su cuenta.
   */
  platformOwner: boolean;
  /** false = el super admin desactivó el acceso de esta cuenta. */
  isActive: boolean;
  createdAt: ISODateTime;
}

/** Identificador de una categoría de negocio (tabla business_categories), p. ej. "psychology". */
export type BusinessCategory = string;

/**
 * Tipo de negocio. Las categorías están en la base de datos y las gestiona el super admin
 * (panel /admin → Categorías).
 */
export interface BusinessCategoryInfo {
  id: BusinessCategory;
  name: string;
  /** Ícono de la lista CATEGORY_ICONS (p. ej. "brain"). */
  icon: string;
  /** Negocios de salud: la historia clínica viene activada al crear el negocio. */
  isHealth: boolean;
  /** Primer servicio sugerido al crear un negocio de esta categoría. */
  suggestedService: { name: string; durationMinutes: number; price: number };
  /** Las inactivas no se ofrecen a negocios nuevos; los que ya la tienen la conservan. */
  isActive: boolean;
  sortOrder: number;
}

/** Categoría vista desde el panel del super admin. */
export interface AdminBusinessCategory extends BusinessCategoryInfo {
  businessCount: number;
}

export interface BookingSettings {
  /**
   * true: las horas se ofrecen según la duración del servicio (1 h → 08:00, 09:00, 10:00…),
   * desde el inicio de cada intervalo del horario. false: cada `slotIntervalMinutes`.
   */
  alignSlotsToDuration: boolean;
  /** Intervalo entre horas ofrecidas cuando `alignSlotsToDuration` es false. */
  slotIntervalMinutes: number;
  /** Anticipación mínima para reservar, en horas. */
  minNoticeHours: number;
  /** Anticipación máxima para reservar, en días. */
  maxAdvanceDays: number;
  allowCancellations: boolean;
  /** Horas mínimas de antelación para que el cliente pueda cancelar. */
  cancellationNoticeHours: number;
  /** Texto de la política de cancelación que ve el cliente al reservar. */
  cancellationPolicy: string;
  /**
   * Citas que una misma persona (su cédula) puede tener el mismo día al reservar desde la página
   * pública; 0 = sin límite. Desde el panel, el profesional agenda las que quiera.
   */
  maxClientBookingsPerDay: number;
  /**
   * Con varias agendas: el paciente elige con quién atenderse (o "el primero disponible"). false: no
   * se le pregunta y la cita va al primer profesional libre.
   */
  chooseProfessional: boolean;
  /**
   * Lista de espera (spec 047): la página de reservas deja anotarse y, cuando se libera una hora, el cron
   * avisa a quien la espera. Sólo la cambia el propietario; los negocios guardados antes no lo traen (= apagada).
   */
  waitlist?: boolean;
}

/** Qué emails automáticos se envían a los clientes. */
export interface NotificationSettings {
  /** Reserva, confirmación y modificación de citas. */
  confirmations: boolean;
  reminders: boolean;
  cancellations: boolean;
  reminderHoursBefore: number;
  /**
   * Al confirmar, cancelar o reprogramar una cita desde el panel, proponer el aviso por WhatsApp
   * con el mensaje ya escrito (enlace wa.me: lo envía el profesional).
   */
  whatsappOnStatusChange: boolean;
  /** Lo mismo al marcar Completada ("gracias por tu visita") o No asistió ("¿reagendamos?"). */
  whatsappFollowUps: boolean;
  /**
   * Emails de seguimiento al marcar Atendida ("gracias por tu visita") o No asistió ("elige otra
   * hora"), sólo de citas de los últimos 7 días (spec 008). Los negocios guardados antes no lo
   * traen: cuenta como encendido.
   */
  followUps: boolean;
  /**
   * Informe mensual al propietario (spec 040): el día 1, el resumen del mes anterior por email. Encendido por
   * defecto; sólo lo cambia el propietario. Los negocios guardados antes no lo traen: cuenta como encendido.
   */
  monthlyReport: boolean;
  /**
   * Encuesta después de la cita (spec 048): al día siguiente de una cita Atendida, «¿Cómo te fue?». Apagada por
   * defecto; sólo la cambia el propietario. Los negocios guardados antes no lo traen (= apagada).
   */
  surveys?: boolean;
  /**
   * Recordatorio de control (spec 051): el día que le toca volver, «Te toca tu control». Apagado por defecto. Los
   * negocios guardados antes no lo traen (= apagado).
   */
  controlReminders?: boolean;
}

/**
 * Avisos por WhatsApp que se proponen al cambiar una cita. "pending": una cita cancelada vuelve a
 * quedar pendiente; "unconfirmed": una cita confirmada (o atendida, o no asistió) vuelve a
 * pendiente de confirmar (spec 008).
 */
export type WhatsAppNoticeKind =
  | "confirmed"
  | "cancelled"
  | "rescheduled"
  | "completed"
  | "no_show"
  | "pending"
  | "unconfirmed"
  /** «Cancelar ésta y las siguientes» de una serie (spec 011): un mensaje con todas las fechas. */
  | "series_cancelled";

/** Un negocio suspendido no puede usar el panel ni recibir reservas online. */
export type BusinessStatus = "active" | "suspended";

export interface Business {
  id: string;
  /** null: el super admin lo creó y aún no le agregó propietario. */
  ownerId: string | null;
  status: BusinessStatus;
  name: string;
  /** Identificador público usado en /book/[username]. Único globalmente. */
  slug: string;
  description: string;
  category: BusinessCategory;
  timezone: string;
  currency: string;
  logoUrl: string | null;
  phone: string;
  email: string;
  address: string;
  /** Punto exacto del local en el mapa (null si no se marcó: se usa la dirección escrita). */
  lat: number | null;
  lng: number | null;
  bookingSettings: BookingSettings;
  notificationSettings: NotificationSettings;
  /** Historia clínica de los clientes (pacientes). Por defecto, activa en negocios de salud. */
  clinicalRecordsEnabled: boolean;
  /**
   * Formato de historia clínica de todo el negocio: el que se propone en cada evolución nueva
   * (salvo que el servicio de la cita tenga el suyo). null: el recomendado para la especialidad.
   */
  clinicalDefaultTemplateId: string | null;
  /** Colores del panel y de la página de reservas; null: los de Agenda360. */
  brandColors: BrandColors | null;
  /**
   * Las redes del negocio (spec 052): salen en la página de reservas y en la tarjeta del paciente, sólo las que tiene.
   * Un backend anterior no las manda: se tratan como vacías.
   */
  socialLinks?: SocialLinks;
  /** Qué pacientes ve quien tiene el rol Profesional: todos los del negocio o sólo los suyos. */
  professionalScope: ProfessionalScope;
  /**
   * Datos del paciente obligatorios al crearlo o editarlo desde el panel (el nombre lo es siempre). Los
   * elige el super admin para cada negocio; la reserva online no cambia (pide cédula, nombre, email y teléfono).
   */
  clientRequiredFields: ClientRequiredFields;
  /**
   * Citas con varios pacientes (p. ej. sesiones de pareja): hasta 3 por cita. Lo activa el super admin
   * para cada negocio; el negocio no lo cambia.
   */
  multiClientAppointments: boolean;
  /**
   * La tarjeta de fidelización (spec 052): sólo en los negocios que habilita el super admin (migración 060); el
   * negocio no lo cambia. Sin ella no hay «Fidelización», «Escanear» ni «QR para tus pacientes».
   */
  loyaltyAllowed: boolean;
  /**
   * Recordatorios de cita por WhatsApp (spec 060): sólo en los negocios que habilita el super admin; el negocio no
   * lo cambia. Salen, además del email, a los pacientes que aceptaron. Un backend anterior no lo manda: apagado.
   */
  whatsappReminders?: boolean;
  /**
   * Avisos de la agenda por WhatsApp al equipo (spec 071): sólo en los negocios que habilita el super admin; el
   * negocio no lo cambia. Un backend anterior no lo manda: apagado.
   */
  whatsappTeam?: boolean;
  /**
   * «Pedir el comprobante de pago» (spec 039): recordatorios diarios por email al paciente para que suba
   * el comprobante de su cita. Lo activa el super admin para cada negocio; el negocio no lo cambia. Un
   * backend anterior no lo manda: el panel lo trata como apagado.
   */
  paymentReminders: PaymentReminderSettings;
  createdAt: ISODateTime;
}

/**
 * Qué días salen los recordatorios del comprobante, siempre antes de la cita (spec 039): los 3 días anteriores
 * a la cita, los 3 días siguientes a la reserva, o los 2 días anteriores y la mañana del mismo día.
 */
export type PaymentReminderDays = "before_three" | "after_booking" | "before_and_morning";

/** El interruptor del super admin (spec 039) y los días de los recordatorios, que también elige él. */
export interface PaymentReminderSettings {
  enabled: boolean;
  days: PaymentReminderDays;
  /** El paciente puede elegir «Pagaré en la consulta» y dejar de recibirlos (spec 082). Una API anterior no lo trae: no. */
  atVisit?: boolean;
}

/** «Primeros pasos» de un negocio nuevo (spec 082), en el orden en que se muestran. */
export type FirstStep = "logo" | "services" | "link" | "appointment";

export interface FirstSteps {
  /** false: completados, ocultados o el negocio ya tenía citas. */
  open: boolean;
  steps: { key: FirstStep; done: boolean }[];
}

/** Un negocio activo que pasó los días elegidos sin ninguna cita (spec 082), en /admin. */
export interface StalledBusiness {
  id: string;
  name: string;
  /** Días desde que se creó. */
  days: number;
}

/** A los cuántos días sin citas se avisa al super admin (spec 082); 0: no se avisa. */
export interface StalledNotice {
  days: number;
  businesses: StalledBusiness[];
}

/** "own": sólo los pacientes con citas en su agenda o que registró él. */
export type ProfessionalScope = "all" | "own";

/** true: el dato es obligatorio en la ficha del paciente; false: opcional (ver Business.clientRequiredFields). */
export interface ClientRequiredFields {
  documentId: boolean;
  email: boolean;
  phone: boolean;
  address: boolean;
}

/** Un dato del paciente que el negocio puede hacer obligatorio (el nombre lo es siempre). */
export type ClientRequiredField = keyof ClientRequiredFields;

/**
 * Roles dentro de un negocio (tabla business_users). "staff" es Recepción (todas las agendas);
 * "professional", quien sólo atiende su propia agenda.
 */
export type BusinessRole = "owner" | "admin" | "staff" | "professional";

/** Pertenencia de un usuario a un negocio: base del multi-tenant y de los permisos. */
export interface BusinessUser {
  businessId: string;
  userId: string;
  role: BusinessRole;
  /** Puede ver y escribir historias clínicas. El propietario siempre puede; al resto lo autoriza él. */
  clinicalAccess: boolean;
  createdAt: ISODateTime;
}

/** Miembro del equipo con sus datos de usuario (vista para la interfaz). */
export interface TeamMember extends BusinessUser {
  firstName: string;
  lastName: string;
  email: string;
  avatarUrl: string | null;
}

/** Colores de marca de un negocio ("#rrggbb"). De ellos sale toda la paleta (lib/brand-theme.ts). */
export interface BrandColors {
  /** Botones, títulos y lo activo. */
  primary: string;
  /** Lo elegido o lo nuevo: la hora reservada, el día elegido. */
  highlight: string;
}

/**
 * Resumen de las citas de un cliente: lo calcula la API (en la base de datos) para que el panel no
 * descargue el historial completo de citas del negocio.
 */
export interface ClientActivity {
  clientId: string;
  /** Citas no canceladas. */
  totalAppointments: number;
  completed: number;
  cancelled: number;
  noShow: number;
  /** Suma de las citas completadas. */
  totalSpent: number;
  /** Fecha de su primera cita no cancelada (null si no tiene ninguna). */
  firstVisit: ISODate | null;
  /** Última cita ya pasada (no cancelada). */
  lastAppointment: Appointment | null;
  /** Próxima cita activa. */
  nextAppointment: Appointment | null;
  /** «Por cobrar» (spec 046): la suma de sus sesiones atendidas sin pagar, sólo como paciente principal. */
  pendingAmount: number;
  /** Cuántas sesiones son. */
  pendingCount: number;
}

/** El total «Por cobrar» de la tarjeta de Inicio (spec 046), con el alcance de quien lo pide. */
export interface PendingPaymentsSummary {
  amount: number;
  /** Pacientes que deben algo. */
  clients: number;
  sessions: number;
}

/**
 * Persona que atiende citas: cada una tiene su agenda (horario, bloqueos y servicios). Los planes
 * Free y Pro tienen una; Business, las que se contraten.
 */
export interface Professional {
  id: string;
  businessId: string;
  /** Miembro del equipo que usa esta agenda; null: profesional sin cuenta en el sistema. */
  userId: string | null;
  displayName: string;
  /** Especialidad que ven los pacientes: "Odontóloga", "Psicólogo clínico". */
  title: string;
  avatarUrl: string | null;
  /** Color de sus citas en el calendario ("#rrggbb"). */
  color: string;
  /** A dónde se le avisa de sus citas ("" = sin avisos). */
  email: string;
  /** true: atiende todos los servicios; false: sólo los de `serviceIds`. */
  allServices: boolean;
  serviceIds: string[];
  /** Email por cada cita nueva en su agenda que no creó él. */
  notifyNewAppointments: boolean;
  /** Email cada mañana con sus citas del día. */
  dailyAgenda: boolean;
  /**
   * Cada cita de los próximos días le llega como invitación de calendario (spec 027): Google, iPhone u
   * Outlook la añaden y la actualizan solos. Apagado al principio.
   */
  calendarInvites: boolean;
  /**
   * A dónde le llegan las invitaciones de calendario (y la copia de los emails al paciente): `email` o,
   * si está vacío, el de su usuario. "" = la agenda no tiene email y no puede activarlas.
   */
  calendarEmail: string;
  /** Enlace de su sala de videollamada (Meet, Zoom…) para las citas virtuales ("" = sin enlace). */
  meetingUrl: string;
  /**
   * Cuentas a las que le pueden transferir sus pacientes (hasta 3; la primera es la principal).
   * Vacía: no cobra por transferencia.
   */
  bankAccounts: BankAccount[];
  /** Inactivo: no recibe citas nuevas ni aparece en la página de reservas; su historial se conserva. */
  isActive: boolean;
  sortOrder: number;
  createdAt: ISODateTime;
}

export type BankAccountType = "savings" | "checking";

/** Datos para que el paciente pague la cita por transferencia. */
export interface BankAccount {
  /** "Banco Pichincha", "Produbanco"… */
  bank: string;
  accountType: BankAccountType;
  number: string;
  /** Nombre del titular, tal como lo pide el banco. */
  holder: string;
  /** Cédula o RUC del titular ("" = no se indica). */
  holderId: string;
}

export type PlanId = "free" | "pro" | "business";
export type SubscriptionStatus = "active" | "trialing" | "past_due" | "canceled";

export interface Subscription {
  id: string;
  businessId: string;
  plan: PlanId;
  status: SubscriptionStatus;
  /** Para el cobro (otra spec): hoy no se muestra, porque no hay renovación. */
  currentPeriodEnd: ISODateTime | null;
  /** Desde cuándo está en su plan: el alta o el último cambio de plan (spec 015). */
  planSince: ISODateTime;
  /** Agendas contratadas (plan Business): las fija el super admin. null: las del plan. */
  maxProfessionals: number | null;
}

/** Límites de un plan; `null` = ilimitado. */
export interface PlanLimits {
  appointmentsPerMonth: number | null;
  clients: number | null;
  users: number | null;
  /** Agendas (profesionales activos). */
  professionals: number | null;
}

export interface PlanUsage {
  plan: PlanId;
  /** Los del plan, con las agendas contratadas del negocio si el super admin las fijó. */
  limits: PlanLimits;
  /** Citas no canceladas del mes en curso. */
  appointmentsThisMonth: number;
  clients: number;
  users: number;
  /** Profesionales activos. */
  professionals: number;
}

export interface Client {
  id: string;
  businessId: string;
  name: string;
  /** Cédula o documento de identidad (normalizado). Único por negocio; "" si no se registró. */
  documentId: string;
  email: string;
  phone: string;
  address: string;
  notes: string;
  isActive: boolean;
  createdAt: ISODateTime;
  /**
   * Sólo para un Profesional con «sólo sus pacientes»: paciente de una reserva online en su agenda que el
   * negocio aún no confirmó. Llega sólo con el nombre (sin contacto ni notas) para mostrar la cita; su
   * ficha y su historia no se abren hasta que recepción, un administrador o el propietario la gestione.
   */
  restricted?: true;
  /**
   * «Por verificar»: paciente creado por una reserva online con la cédula de otra ficha (su id) pero
   * con un email y un teléfono que no coinciden con ella. Va aparte, sin cédula y sin acceso a esa
   * ficha, hasta que el negocio lo une a ella o cancela la cita. null: paciente normal.
   */
  claimedClientId: string | null;
  /** De dónde salió: el panel, la página de reservas o una importación desde un archivo (spec 012). */
  source: ClientSource;
  /**
   * Acepta los recordatorios de cita por WhatsApp (spec 060). Lo de fábrica es «no». Un backend anterior no lo
   * manda: no acepta.
   */
  whatsappReminders?: boolean;
  /** Desde cuándo acepta o desde cuándo no (la última vez que cambió); null si nunca cambió. */
  whatsappRemindersAt?: ISODateTime | null;
  /** Cómo cambió la última vez; null si nunca cambió. */
  whatsappRemindersSource?: WhatsAppConsentSource | null;
}

/**
 * Cómo cambió el consentimiento de WhatsApp de una ficha (spec 060): la casilla de la reserva online, el equipo
 * desde el panel o el paciente al responder «BAJA» al número de Agenda360.
 */
export type WhatsAppConsentSource = "booking" | "team" | "reply";

/**
 * Origen de un paciente. "import": lo creó una importación desde un Excel o un CSV (spec 012); no
 * cuenta como paciente nuevo del mes en el Inicio, pero sí en el total y en el tope del plan.
 */
export type ClientSource = "dashboard" | "booking_page" | "import";

/**
 * Una fila de la importación de pacientes (spec 012), tal como la manda el panel: con las columnas ya
 * asignadas y los datos como vienen en el archivo (la limpieza la hacen los dos lados con las mismas
 * reglas, ver lib/validations/client-import.ts). `row`: el número de fila en la hoja, como lo muestra Excel.
 */
export interface ClientImportRow {
  row: number;
  name: string;
  documentId: string;
  email: string;
  phone: string;
  address: string;
  /** La columna Notas y las columnas «Añadir a las notas», una por línea («Título: valor»). */
  notes: string;
}

/** Resultado de una importación (o de su revisión): los números de fila son los de la hoja. */
export interface ClientImportResult {
  /** Pacientes creados (en la revisión, los que se crearán). */
  created: number;
  /** Ya eran pacientes del negocio: no se tocan. `clientId`: su ficha. */
  existing: { row: number; clientId: string }[];
  /** La misma persona que una fila anterior del archivo (`firstRow`, la que se usa). */
  repeated: { row: number; firstRow: number }[];
  /** No pasan las reglas del formulario del paciente. `reason` nunca repite el valor de la celda. */
  errors: { row: number; reason: string }[];
  /** No entran por el tope de pacientes del plan. */
  overLimit: number[];
  /**
   * Con «Importar también los que tienen datos por completar» (ampliación del 2026-10-15): las filas
   * que se crean aunque les falte un dato obligatorio del negocio (`missing`, en el orden del
   * formulario). Ya cuentan en `created`; quedan «Por completar» hasta que se completan en su ficha.
   * Sin la casilla, esas filas van a `errors` y esta lista queda vacía.
   */
  incomplete: { row: number; missing: ClientRequiredField[] }[];
}

/** Modalidades de un servicio: en el local, en casa del cliente o por videollamada. */
export type ServiceMode = "business" | "home" | "virtual";

export interface Service {
  id: string;
  businessId: string;
  name: string;
  description: string;
  durationMinutes: number;
  price: number;
  /**
   * Si es false, los clientes no ven ningún precio (ni en la página pública ni en los emails); con
   * precio 0, ven "Gratis". El profesional siempre ve y edita el precio real.
   */
  showPrice: boolean;
  /** Dónde se atiende (al menos una). Con varias, el cliente elige al reservar. */
  modes: ServiceMode[];
  /** Recargo por atender a domicilio; se suma al precio. */
  homeVisitFee: number;
  /**
   * Personas por sesión: 1 (individual), 2 (pareja) o 3 (familia). Sólo vale si el negocio tiene
   * multiClientAppointments; en la página de reservas llega ya con el valor efectivo (1 sin él).
   */
  peoplePerSession: number;
  /**
   * «Volver en» (spec 051): los días después de una cita Atendida en que le toca volver al paciente (7, 14, 30, 60,
   * 90, 180 o 365). null: No.
   */
  returnAfterDays: number | null;
  isActive: boolean;
  createdAt: ISODateTime;
}

/**
 * Lugar de una cita a domicilio. Las coordenadas salen del mapa donde el cliente marca
 * su ubicación exacta; pueden faltar si el profesional crea la cita sólo con la dirección.
 */
export interface HomeVisitAddress {
  address: string;
  /** Indicaciones para llegar: "casa blanca, junto a la farmacia". */
  reference: string;
  lat: number | null;
  lng: number | null;
}

export type AppointmentStatus =
  | "pending"
  | "confirmed"
  | "completed"
  | "cancelled"
  | "no_show";

export type AppointmentSource = "dashboard" | "booking_page";

/**
 * De dónde vino el pago de una cita (spec 065): «completion», al completarla; «backfill», las completadas de antes
 * que marcó la migración 066. Sin origen (null) es un pago puesto a mano. Sólo cuenta si la cita tiene `paidAt`.
 */
export type PaidOrigin = "completion" | "backfill";

export interface Appointment {
  id: string;
  businessId: string;
  /** Paciente principal: el de la reserva y el del pago. */
  clientId: string;
  /** Otros pacientes de la sesión (hasta 2, en orden; vacío si no hay). Ver Business.multiClientAppointments. */
  extraClientIds: string[];
  serviceId: string;
  professionalId: string;
  date: ISODate;
  startTime: TimeString;
  endTime: TimeString;
  status: AppointmentStatus;
  notes: string;
  /** Precio congelado al crear la cita: los cambios de tarifa no alteran el historial. */
  price: number;
  /** null = en el local del negocio (o virtual). */
  homeVisit: HomeVisitAddress | null;
  /** Por videollamada: el enlace es el del profesional (Professional.meetingUrl). */
  isVirtual: boolean;
  source: AppointmentSource;
  /** Cuándo llegó el paciente (recepción lo marca); null: aún no llegó o no se registró. */
  arrivedAt: ISODateTime | null;
  /** Enlace privado de pago (/pago/:token): datos para transferir y subida del comprobante. */
  paymentToken: string;
  /** Último comprobante de pago que envió el paciente; null: ninguno. */
  receiptAt: ISODateTime | null;
  /** El paciente eligió «Pagaré en la consulta» (spec 082); null: no. Una API anterior no lo trae. */
  payAtVisitAt?: ISODateTime | null;
  /** Cuándo se marcó como pagada; null: sin marcar. */
  paidAt: ISODateTime | null;
  /**
   * De dónde vino el pago (spec 065); null: a mano o sin pagar. Para el paciente sólo el pago a mano está
   * confirmado (ver isPaymentConfirmed). Un backend anterior no lo manda: el panel lo trata como null.
   */
  paidOrigin?: PaidOrigin | null;
  /**
   * Quienes confirmaron que van desde su email (spec 010), el principal primero. Vacía: nadie. Un
   * backend anterior no la manda: el panel la trata como vacía.
   */
  clientConfirmations: ClientConfirmation[];
  /**
   * La serie con la que se agendó («cada semana, 8 sesiones», spec 011); null: una cita suelta. Un
   * backend anterior no la manda: el panel la trata como null.
   */
  series: AppointmentSeriesRef | null;
  /**
   * Por qué se canceló, quién y cuándo (spec 058); null: no está cancelada o se canceló antes de la spec.
   * Un backend anterior no lo manda: el panel lo trata como null.
   */
  cancelDetails: AppointmentCancelDetails | null;
  createdAt: ISODateTime;
  updatedAt: ISODateTime;
}

/** Quién canceló la cita (spec 058): el equipo desde el panel o el paciente desde «Tu cita». */
export type CancelSource = "team" | "patient";

/** Los motivos del equipo (spec 058): obligatorio al cancelar desde el panel. */
export type TeamCancelReason = "patient_notified" | "professional_unavailable" | "rescheduled" | "other";

/** Los motivos del paciente (spec 058): opcional al cancelar desde «Tu cita». */
export type PatientCancelReason = "cannot_attend" | "prefers_other_date" | "not_needed" | "other";

/** El motivo de una cita cancelada (spec 058). Es interno: no va en los emails, los avisos ni las invitaciones. */
export interface AppointmentCancelDetails {
  source: CancelSource;
  /** null: el paciente canceló sin elegir motivo. */
  reason: TeamCancelReason | PatientCancelReason | null;
  /** La nota opcional, hasta 300 caracteres; null: sin nota. */
  note: string | null;
  /** El nombre del miembro del equipo, o «Paciente (desde su email)». */
  byName: string;
  at: ISODateTime;
}

/** «Confirmo que voy» de un paciente de la cita (spec 010): no cambia el estado de la cita. */
export interface ClientConfirmation {
  clientId: string;
  confirmedAt: ISODateTime;
}

/**
 * Cada cuánto se repite una serie de citas (spec 011). «Cada mes» es el mismo día del mes que la primera
 * (el 15 de cada mes); si ese mes no lo tiene, el último.
 */
export type AppointmentSeriesFrequency = "weekly" | "biweekly" | "monthly";

/** La serie de una cita (spec 011): «Cita 3 de 8 · cada semana». */
export interface AppointmentSeriesRef {
  id: string;
  /** Su número en la serie: 1, 2, 3… sin huecos. */
  index: number;
  /** Cuántas citas se crearon con la serie («Cita 3 de 8»): sin las quitadas ni las que chocaron. */
  total: number;
  frequency: AppointmentSeriesFrequency;
}

/**
 * La marca de una fecha en la lista de la serie, antes de crearla (spec 011): libre, otra cita del
 * profesional, un bloqueo, un día que no atiende, fuera de su horario o más allá del cupo del plan.
 */
export type SeriesDateStatus = "free" | "busy" | "blocked" | "day_off" | "outside_hours" | "plan_limit";

/** Una fecha de la lista de la serie (respuesta de la vista previa: no se guarda). */
export interface SeriesDatePreview {
  date: ISODate;
  startTime: TimeString;
  endTime: TimeString;
  status: SeriesDateStatus;
  /** Lo que se muestra («Ya hay una cita de 10:00 a 11:00», «Bloqueado: Vacaciones»…); null si está libre. */
  reason: string | null;
  /** Las horas libres de ese día para «Otra hora» (sólo en las marcadas busy, blocked y outside_hours). */
  freeTimes: TimeString[];
}

/** Las citas que quedan en el cupo del plan en cada mes de la serie ("2026-11": 12), topadas en 24. */
export type SeriesPlanRemaining = Record<string, number>;

/** La lista de fechas de una serie, antes de crearla (POST …/appointment-series/preview). */
export interface AppointmentSeriesPreview {
  dates: SeriesDatePreview[];
  /** null: el plan no tiene tope de citas al mes. */
  planRemaining: SeriesPlanRemaining | null;
  /** El tope de citas al mes del plan (5 en Free), para el motivo de la marca; null: sin tope. */
  monthlyLimit: number | null;
}

/** La serie creada (POST …/appointment-series): las citas, en orden, y las fechas que no se crearon. */
export interface AppointmentSeriesCreated {
  series: { id: string; total: number; frequency: AppointmentSeriesFrequency };
  created: Appointment[];
  /** Llegaron y no se crearon: se ocuparon, se bloquearon o pasaron el cupo mientras se revisaba la lista. */
  skipped: { date: ISODate; startTime: TimeString; reason: string }[];
}

/* ------------------------------------------- Citas por cerrar (spec 018) -- */

/**
 * Una cita de la lista «Por cerrar» (GET …/appointments/to-close): ya terminó, en la hora del negocio, y
 * sigue Pendiente o Confirmada. Trae lo que se ve en la agenda, sin tener que cargar los pacientes.
 */
export interface AppointmentToClose {
  id: string;
  date: ISODate;
  startTime: TimeString;
  endTime: TimeString;
  status: Extract<AppointmentStatus, "pending" | "confirmed">;
  professionalId: string;
  /** Los pacientes de la cita, el principal primero (con varios pacientes se cierra la cita entera). */
  clientNames: string[];
  serviceName: string;
  professionalName: string;
  /** De un día anterior al de hoy en la zona del negocio: ésas bloquean el panel. false: de hoy. */
  overdue: boolean;
  /**
   * De un mes anterior al de hoy en la zona del negocio (spec 021): ésas bloquean sin «Más tarde». Una API
   * antigua no lo trae: cuenta como false.
   */
  previousMonth?: boolean;
}

/** Cuántas hay por cerrar, en el alcance de quien pregunta (el rol Profesional, sólo su agenda). */
export interface AppointmentsToCloseCount {
  /** De días anteriores: con alguna, el panel pide cerrarlas al entrar. */
  overdue: number;
  /** De hoy que ya terminaron: salen en la lista, pero no bloquean (el día aún no termina). */
  today: number;
  /**
   * De ellas, las de un mes anterior al de hoy en la zona del negocio (spec 021): con alguna, el panel se
   * bloquea sin «Más tarde» hasta cerrarlas. Una API antigua no lo trae: cuenta como 0.
   */
  previousMonth?: number;
}

/** Una tanda de la lista «Por cerrar», de la más vieja a la más nueva, con las cifras de toda la lista. */
export interface AppointmentsToClose extends AppointmentsToCloseCount {
  appointments: AppointmentToClose[];
  /** Para «Cargar más»: la fecha, la hora y el id de la última («2026-10-14|09:30|…»); null si no hay más. */
  nextCursor: string | null;
}

/** «Marcar todas como completadas» (POST …/appointments/close-all). */
export interface CloseAllResult {
  /** Las que se cerraron, cada una con su entrada en la actividad. */
  closed: number;
  /** Las que ya no estaban por cerrar (alguien las cerró antes) o no son de su alcance: no se tocan. */
  skipped: number;
}

export interface TimeRange {
  start: TimeString;
  end: TimeString;
}

/** 0 = domingo … 6 = sábado (igual que Date.getDay y EXTRACT(DOW) en PostgreSQL). */
export type DayOfWeek = 0 | 1 | 2 | 3 | 4 | 5 | 6;

/** Horario de atención de un día de la semana. Admite varios intervalos (horario partido). */
export interface Schedule {
  id: string;
  businessId: string;
  /** Cada profesional tiene su horario. */
  professionalId: string;
  dayOfWeek: DayOfWeek;
  isActive: boolean;
  intervals: TimeRange[];
}

/**
 * Bloqueo de agenda (vacaciones, trámites…). Cubre todos los días entre
 * `startDate` y `endDate`; si `allDay` es false, sólo la franja startTime–endTime de cada día.
 */
export interface BlockedTime {
  id: string;
  businessId: string;
  /** null: bloquea a todo el negocio (feriado, cierre); si no, sólo la agenda de ese profesional. */
  professionalId: string | null;
  reason: string;
  startDate: ISODate;
  endDate: ISODate;
  allDay: boolean;
  startTime: TimeString | null;
  endTime: TimeString | null;
  createdAt: ISODateTime;
}

export type EmailType =
  | "welcome"
  | "password_reset"
  /** «¿Olvidaste tu contraseña?»: la contraseña temporal, que sirve una vez y vence en 1 hora (spec 054). */
  | "temporary_password"
  | "team_invite"
  | "booking_created"
  | "booking_received"
  | "appointment_confirmed"
  | "appointment_updated"
  | "appointment_cancelled"
  | "appointment_reminder"
  | "business_created"
  | "business_suspended"
  | "business_reactivated"
  | "plan_change_requested"
  | "plan_change_approved"
  | "plan_changed"
  | "plan_change_rejected"
  | "platform_admin_added"
  | "professional_new_appointment"
  | "professional_daily_agenda"
  | "payment_receipt_received"
  /** Copia al profesional de un email al paciente sobre su cita (también la de los recordatorios). */
  | "appointment_copy"
  /** La cita vuelve a quedar pendiente de confirmar (spec 008). */
  | "appointment_pending"
  /** La cita quedó como atendida: gracias por la visita (spec 008). */
  | "appointment_completed"
  /** El paciente no asistió: invitación a elegir otra hora (spec 008). */
  | "appointment_no_show"
  /** Cambio de seguridad en una cuenta de super admin: verificación en dos pasos o contraseña (spec 009). */
  | "account_security_changed"
  /** Aviso al negocio: el paciente canceló su cita desde «Tu cita», el enlace de sus emails (spec 010). */
  | "patient_cancelled"
  /** Al paciente: todas las fechas de una serie de citas nueva, en un solo email (spec 011). */
  | "appointment_series"
  /** Al paciente: «Cancelar ésta y las siguientes» de una serie, con las fechas canceladas (spec 011). */
  | "appointment_series_cancelled"
  /** Al profesional: la cita como invitación de calendario, su cambio o su cancelación (spec 027). */
  | "calendar_invite"
  /** Al propietario, tres días antes del día de pago: el monto y las cuentas para transferir (spec 029). */
  | "billing_reminder"
  /** Al propietario: el super admin confirmó el pago de su mensualidad (spec 029). */
  | "billing_paid"
  /** Al propietario: el super admin rechazó el comprobante, con el motivo (spec 029). */
  | "billing_rejected"
  /** Al propietario: el super admin anuló el cobro de un mes, con el motivo (spec 029). */
  | "billing_voided"
  /**
   * Al paciente: el recordatorio para que envíe el comprobante de pago, uno al día con todas sus citas
   * pendientes de comprobante en el negocio (spec 039). Sin copia al profesional.
   */
  | "payment_reminder"
  | "monthly_report"
  /** Al paciente: «Te anotamos en la lista de espera», con el enlace para salir (spec 047). Sin copia al profesional. */
  | "waitlist_joined"
  /** Al paciente: «Se liberó una hora», con «Reservar esta hora» (spec 047). Sin copia, y se descarta a las 3 horas. */
  | "waitlist_offer"
  /** Al paciente: «¿Cómo te fue en tu cita?», con las estrellas (spec 048). Sin copia, y se descarta a los 2 días en la cola. */
  | "survey_request"
  /** Al paciente: «Te toca tu control», el día que le toca volver (spec 051). Sin copia al profesional. */
  | "control_reminder"
  /** Al paciente: «Ganaste un premio», al desbloquear una recompensa de la tarjeta (spec 052). Con copia al profesional. */
  | "loyalty_reward"
  /**
   * Al email de la ficha: «Tu cuenta quedó unida», cuando el consultorio une una cuenta de paciente a su ficha (spec
   * 052): si no fue él, se entera y avisa. Sin copia al profesional: no es de una cita.
   */
  | "loyalty_linked";

/**
 * Email generado por el sistema (tabla notifications). La API lo guarda "en cola" y lo
 * envía por Gmail en segundo plano; queda "enviado" o, tras varios intentos, "fallido".
 */
export interface EmailNotification {
  id: string;
  /** null para emails de cuenta (registro, recuperación de contraseña). */
  businessId: string | null;
  type: EmailType;
  to: string;
  subject: string;
  body: string;
  appointmentId: string | null;
  status: "queued" | "sent" | "failed";
  createdAt: ISODateTime;
  /** Sólo en la bandeja del super admin (/admin → Actividad): el negocio (null en los de cuenta o de plataforma). */
  businessName?: string | null;
  /** Sólo en la del super admin: cuándo salió (null si no salió). */
  sentAt?: ISODateTime | null;
  /** Sólo en la del super admin: el motivo, si falló. */
  error?: string | null;
  /** Sólo en la del super admin: falló a propósito (un recordatorio de una cita que cambió, una dirección de demostración). */
  discarded?: boolean;
}

/** El filtro de los emails de /admin → Actividad: los de «Emails de hoy», los fallidos de verdad o todos. */
export type AdminEmailFilter = "today" | "failed" | "all";

export type AuditEntityType =
  | "appointment"
  | "client"
  | "service"
  | "schedule"
  | "blocked_time"
  | "professional"
  | "business"
  | "team"
  | "subscription"
  | "user"
  | "platform"
  | "clinical_record"
  /** Las personas de la lista de espera (spec 047). */
  | "waitlist"
  /** La tarjeta de fidelización: el programa, los beneficios, las recompensas y la unión de la cuenta (spec 052). */
  | "loyalty"
  /** Inicios y cierres de sesión e intentos fallidos: sólo los ve el super admin. */
  | "session"
  /** Las cuentas de pacientes (spec 052): intentos fallidos, esperas y contraseñas; sólo los ve el super admin. */
  | "patient_account";

/** Un campo que cambió en una edición. `before`/`after` null: valor que no se muestra (p. ej. notas). */
export interface AuditChange {
  label: string;
  before: string | null;
  after: string | null;
}

/** Registro de auditoría: quién hizo qué y cuándo (tabla audit_logs). */
export interface AuditLog {
  id: string;
  /** null en acciones de plataforma que no afectan a un negocio (usuarios, configuración). */
  businessId: string | null;
  /** null cuando la acción la origina un cliente desde la página pública. */
  actorId: string | null;
  actorName: string;
  action: string;
  entityType: AuditEntityType;
  entityId: string | null;
  summary: string;
  /** Qué cambió en una edición (null si no es una edición o no hubo cambios). */
  changes: AuditChange[] | null;
  createdAt: ISODateTime;
}

/** Una página de la auditoría. `nextCursor`: para "Cargar más" (null si no hay más). */
export interface AuditLogPage<T extends AuditLog = AuditLog> {
  entries: T[];
  nextCursor: string | null;
}

/* -------------------------------------------------------- Historia clínica ---- */

/**
 * Antecedentes del paciente (uno por cliente). Datos de salud: datos sensibles. Sólo los ven
 * el propietario y los miembros que él autoriza; ni el super admin en modo soporte (spec 025).
 */
export interface ClinicalProfile {
  businessId: string;
  clientId: string;
  /** Cédula o documento de identidad. */
  documentId: string;
  birthDate: ISODate | "";
  sex: "" | "female" | "male" | "other";
  bloodType: string;
  emergencyContact: string;
  allergies: string;
  conditions: string;
  medications: string;
  surgeries: string;
  familyHistory: string;
  /** Fecha en que el paciente firmó el consentimiento informado. */
  consentDate: ISODate | "";
  updatedAt: ISODateTime;
  updatedByName: string;
}

/** Aclaración posterior a una evolución: la nota original nunca se edita ni se borra. */
export interface ClinicalNoteAddendum {
  id: string;
  text: string;
  authorId: string;
  authorName: string;
  createdAt: ISODateTime;
}

/* ------------------------------------------ Plantillas de historia clínica ---- */

/** Columna de un campo de tipo lista (p. ej. la receta: cantidad, principio activo…). */
export interface ClinicalListColumn {
  id: string;
  label: string;
  type: "text" | "number";
  placeholder?: string;
}

interface ClinicalFieldBase {
  /** Clave del valor en `ClinicalNote.data`: no cambia entre versiones de la plantilla. */
  id: string;
  label: string;
  hint?: string;
  required?: boolean;
}

/**
 * Campo de una plantilla de evolución. Cada especialidad registra cosas distintas (signos
 * vitales, odontograma, antropometría…): la plantilla dice qué se pide y cómo.
 */
export type ClinicalField =
  /** Título que agrupa los campos siguientes (no guarda valor). */
  | (ClinicalFieldBase & { type: "section" })
  | (ClinicalFieldBase & { type: "text" | "textarea"; placeholder?: string })
  | (ClinicalFieldBase & { type: "number"; unit?: string; min?: number; max?: number; step?: number })
  /** Escala de puntos, p. ej. dolor 0–10. */
  | (ClinicalFieldBase & { type: "scale"; min: number; max: number; minLabel?: string; maxLabel?: string })
  | (ClinicalFieldBase & { type: "select" | "multiselect"; options: string[] })
  /** Sí / No. */
  | (ClinicalFieldBase & { type: "boolean" })
  | (ClinicalFieldBase & { type: "date" })
  /** Filas con columnas: receta, diagnósticos CIE-10, procedimientos por pieza… */
  | (ClinicalFieldBase & { type: "list"; columns: ClinicalListColumn[]; addLabel?: string })
  /** Índice de masa corporal calculado de otros dos campos (peso en kg y talla en cm); no guarda valor. */
  | (ClinicalFieldBase & { type: "bmi"; weightField: string; heightField: string })
  /** Cuestionario con puntaje (PHQ-9, GAD-7…): cada pregunta se responde con una opción que suma puntos. */
  | (ClinicalFieldBase & {
      type: "questionnaire";
      /** Enunciado común de las preguntas ("Durante las últimas 2 semanas…"). */
      prompt?: string;
      items: string[];
      options: { label: string; points: number }[];
      /** Interpretación del total: el primer rango que lo contiene. */
      ranges: { min: number; max: number; label: string }[];
      /** Avisos por pregunta (p. ej. ideación suicida en la 9 del PHQ-9). */
      alerts?: { item: number; minPoints: number; message: string }[];
    })
  /** Odontograma (numeración FDI): estado por superficie y de la pieza completa. */
  | (ClinicalFieldBase & { type: "odontogram" })
  /** Mapa del cuerpo (frente y espalda) para marcar lesiones o zonas de dolor. */
  | (ClinicalFieldBase & { type: "bodymap" });

export type ClinicalFieldType = ClinicalField["type"];

export type ClinicalListRow = Record<string, string | number | null>;

/** Superficies de una pieza: oclusal/incisal, mesial, distal, vestibular y lingual/palatina. */
export type ToothSurface = "O" | "M" | "D" | "V" | "L";
export type ToothSurfaceState = "caries" | "obturado" | "sellante" | "fractura";
export type ToothWholeState = "corona" | "endodoncia" | "extraccion" | "ausente" | "implante";

/** Estado de una pieza en el odontograma (sólo las piezas con hallazgos). */
export interface ToothState {
  surfaces?: Partial<Record<ToothSurface, ToothSurfaceState>>;
  whole?: ToothWholeState;
  note?: string;
}

/** Odontograma: por número de pieza FDI ("16", "21", "55"…). */
export type OdontogramValue = Record<string, ToothState>;

/** Marca en el mapa del cuerpo: vista y posición relativa (0 a 1). */
export interface BodyMapMark {
  view: "front" | "back";
  x: number;
  y: number;
  note: string;
}

/**
 * Valor de un campo: texto, número, sí/no, opciones elegidas, filas de una lista, respuestas de un
 * cuestionario (puntos por pregunta), odontograma o marcas del mapa del cuerpo.
 */
export type ClinicalFieldValue =
  | string
  | number
  | boolean
  | string[]
  | number[]
  | ClinicalListRow[]
  | OdontogramValue
  | BodyMapMark[];

/** Contenido de una evolución: sólo los campos completados, por id de campo. */
export type ClinicalNoteData = Record<string, ClinicalFieldValue>;

/** Formato de evolución disponible para el negocio, en su versión vigente. */
export interface ClinicalTemplate {
  /** "atencion-medica" en las de la plataforma. */
  id: string;
  /** null: plantilla de la plataforma, disponible para todos los negocios. */
  businessId: string | null;
  name: string;
  description: string;
  /** Especialidades (ids de categoría) para las que se recomienda; vacío = general. */
  categories: string[];
  /** Recomendada para la especialidad de este negocio. */
  recommended: boolean;
  /**
   * Formato de todo el negocio: el elegido por el propietario o, si no eligió ninguno, el
   * recomendado para su especialidad. Siempre hay exactamente uno.
   */
  isDefault: boolean;
  /** Las propias se pueden desactivar (dejan de ofrecerse; sus evoluciones se siguen viendo). */
  isActive: boolean;
  /** Versión vigente: las evoluciones nuevas se escriben con ella. */
  versionId: string;
  version: number;
  fields: ClinicalField[];
}

/**
 * Versión de una plantilla tal como era al escribir una evolución. Nunca cambia: si la
 * plantilla se modifica, las evoluciones antiguas se siguen mostrando con sus campos.
 */
export interface ClinicalTemplateVersion {
  id: string;
  templateId: string;
  name: string;
  version: number;
  fields: ClinicalField[];
}

/** Evolución: registro de una consulta con el formato (plantilla) de la especialidad. */
export interface ClinicalNote {
  id: string;
  businessId: string;
  clientId: string;
  appointmentId: string | null;
  date: ISODate;
  templateVersionId: string;
  data: ClinicalNoteData;
  authorId: string;
  authorName: string;
  createdAt: ISODateTime;
  addenda: ClinicalNoteAddendum[];
}

/** Archivo de la historia clínica (radiografía, examen, foto…). No se borra. */
export interface ClinicalAttachment {
  id: string;
  clientId: string;
  fileName: string;
  contentType: string;
  sizeBytes: number;
  description: string;
  uploadedByName: string;
  createdAt: ISODateTime;
}

/** Subida directa al almacenamiento (Supabase Storage): el navegador envía el archivo a esta URL. */
export interface UploadTarget {
  url: string;
  method: "PUT";
  headers: Record<string, string>;
}

export interface ClinicalAttachmentUpload {
  attachment: ClinicalAttachment;
  upload: UploadTarget;
}

/** Para qué es una imagen: foto del propio perfil, logo del negocio o foto de un profesional. */
export type ImageTarget = "avatar" | "logo" | "professional";

/** Subida de una imagen pública: `url` es la dirección que se guarda (logoUrl, avatarUrl). */
export interface ImageUpload {
  upload: UploadTarget;
  url: string;
}

/** Comprobante de pago (foto o PDF) que envió el paciente desde su enlace de pago. */
export interface PaymentReceipt {
  id: string;
  appointmentId: string;
  fileName: string;
  contentType: string;
  sizeBytes: number;
  createdAt: ISODateTime;
}

export interface PaymentReceiptUpload {
  receipt: PaymentReceipt;
  upload: UploadTarget;
}

export interface ClinicalRecord {
  profile: ClinicalProfile | null;
  /** De la más reciente a la más antigua. */
  notes: ClinicalNote[];
  /** Versiones de plantilla con que se escribieron las evoluciones (por id). */
  templateVersions: Record<string, ClinicalTemplateVersion>;
  /** Archivos ya subidos, del más reciente al más antiguo. */
  attachments: ClinicalAttachment[];
  /**
   * ¿Se pueden subir archivos? "upgrade": el plan no lo incluye (Pro y Business sí);
   * "unavailable": el almacenamiento no está configurado.
   */
  attachmentAccess: "available" | "upgrade" | "unavailable";
}

/* -------------------------------------- Descargar los datos del negocio (spec 028) -- */

/**
 * Qué se lleva quien descarga: el propietario, todo el negocio (`business`); el rol Profesional, lo de
 * su agenda (`agenda`): sus pacientes (con la regla de «sólo sus pacientes», aunque el negocio esté en
 * «todos»), sus citas y, con acceso clínico, las historias de esos pacientes. Nadie más descarga: ni el
 * administrador, ni la recepción, ni el super admin, tampoco en modo soporte.
 */
export type DataExportScope = "business" | "agenda";

/**
 * ¿Lleva las historias clínicas y sus archivos? `no_access`: el profesional no tiene acceso clínico;
 * `disabled`: la historia clínica no está activada en el negocio.
 */
export type DataExportClinical = "included" | "no_access" | "disabled";

/** GET …/export: con qué empieza cada descarga. Pedirlo la deja en la actividad (una entrada por descarga). */
export interface DataExportSummary {
  scope: DataExportScope;
  business: { name: string; slug: string; timezone: string; currency: string; address: string; phone: string };
  /** Quién descarga: va al pie de cada historia. */
  exportedBy: string;
  /** Cuándo empezó: la fecha del ZIP y del LEEME. */
  exportedAt: ISODateTime;
  clinical: DataExportClinical;
  /** Lo que trae; las historias y los archivos, 0 si no lleva lo clínico. */
  counts: { clients: number; appointments: number; clinicalRecords: number; attachments: number; waitlist: number; surveys: number };
}

/** Una persona de lista-de-espera.xlsx (spec 047): las abiertas y las cerradas que todavía se guardan (30 días). */
export interface DataExportWaitlistEntry {
  id: string;
  name: string;
  email: string;
  phone: string;
  service: string;
  /** "" = «Cualquiera». */
  professional: string;
  days: DayOfWeek[];
  dayParts: WaitlistDayPart[];
  until: ISODate;
  source: "booking_page" | "dashboard";
  createdAt: ISODateTime;
  closedAt: ISODateTime | null;
  closedReason: WaitlistCloseReason | null;
}

/** Una parte de la descarga. `nextCursor`: con qué pedir la siguiente (null: era la última). */
export interface DataExportPage<T> {
  items: T[];
  nextCursor: string | null;
}

/** Un paciente de pacientes.xlsx, con todos sus datos: el email y el teléfono completos (son del negocio). */
export interface DataExportClient {
  id: string;
  name: string;
  documentId: string;
  email: string;
  phone: string;
  address: string;
  notes: string;
  isActive: boolean;
  /** «Por verificar» (spec 009): una reserva online con la cédula de otro paciente, aún sin unir. */
  pendingVerification: boolean;
  /** Acepta los recordatorios por WhatsApp (spec 060). */
  whatsappReminders: boolean;
  createdAt: ISODateTime;
}

/** Una cita de citas.xlsx. */
export interface DataExportAppointment {
  id: string;
  date: ISODate;
  startTime: TimeString;
  endTime: TimeString;
  status: AppointmentStatus;
  /** El paciente principal primero y luego los demás de la sesión. */
  clients: string[];
  service: string;
  professional: string;
  /** En el local, a domicilio o por videollamada. */
  modality: ServiceMode;
  /** La dirección de la visita a domicilio ("" si no es a domicilio). */
  homeAddress: string;
  price: number;
  paid: boolean;
  notes: string;
  /** El motivo de la cancelación, con su texto (spec 058); "" si no está cancelada o no tiene. */
  cancelReason: string;
  /** La nota de la cancelación; "" si no tiene. */
  cancelNote: string;
}

/** La historia clínica de un paciente, como «Imprimir / PDF». */
export interface DataExportClinicalRecord {
  client: Pick<Client, "id" | "name" | "documentId" | "email" | "phone" | "address">;
  profile: ClinicalProfile | null;
  /** De la más antigua a la más reciente, con el servicio de su cita (null: sin cita o sin servicio). */
  notes: (ClinicalNote & { serviceName: string | null })[];
  /** Los archivos ya subidos, del más antiguo al más reciente. */
  attachments: ClinicalAttachment[];
}

/** Una parte de las historias: unos pocos pacientes y las versiones de formato de sus evoluciones. */
export interface DataExportClinicalPage extends DataExportPage<DataExportClinicalRecord> {
  /** Las versiones de formato con que se escribieron sus evoluciones (por id). */
  templateVersions: Record<string, ClinicalTemplateVersion>;
}

/* ------------------------------------------------------- Cambios de plan ---- */

export type PlanRequestStatus = "pending" | "approved" | "rejected" | "cancelled";

/**
 * Solicitud de cambio de plan: el super admin la aprueba (se aplica el plan) o la rechaza. Hay como
 * mucho una pendiente por negocio. El panel del negocio ya no tiene la pestaña Suscripción (no ve
 * planes ni precios): hoy nadie la crea desde la web, aunque la API la sigue aceptando.
 */
export interface PlanChangeRequest {
  id: string;
  businessId: string;
  currentPlan: PlanId;
  requestedPlan: PlanId;
  status: PlanRequestStatus;
  requestedByName: string;
  createdAt: ISODateTime;
  resolvedAt: ISODateTime | null;
  resolvedByName: string | null;
  /** Motivo del rechazo (puede estar vacío). */
  rejectionReason: string;
}

/** Solicitud vista desde el panel del super admin. */
export interface AdminPlanRequest extends PlanChangeRequest {
  businessName: string;
  ownerEmail: string | null;
}

/* ------------------------------------------------------------- Plataforma ---- */

/** Configuración global de la plataforma (tabla platform_settings, una sola fila). */
export interface PlatformSettings {
  /** Si es false, sólo el super admin puede crear negocios y cuentas. */
  allowPublicSignup: boolean;
  /** Contacto que se muestra a negocios suspendidos y cuentas desactivadas. */
  supportEmail: string;
  /** Teléfono de soporte (WhatsApp) que se muestra junto al email; "" si no hay. */
  supportPhone: string;
}

/** Una cifra de lo que va del mes y la de los mismos días del mes pasado (inicio del super admin). */
export interface GrowthPair {
  current: number;
  previous: number;
}

/** Lo de un día en la plataforma: citas agendadas, reservas online y pacientes nuevos (inicio del super admin). */
export interface DailyCounts {
  appointments: number;
  onlineBookings: number;
  newClients: number;
}

/** Métricas globales para el panel del super admin. */
export interface PlatformStats {
  businesses: { total: number; active: number; suspended: number; newThisMonth: number };
  businessesByPlan: Record<PlanId, number>;
  users: number;
  appointmentsThisMonth: number;
  onlineBookingsThisMonth: number;
  /** Negocios creados por mes (últimos 6 meses, "YYYY-MM"). */
  signupsByMonth: { month: string; count: number }[];
  /**
   * Crecimiento del mes (spec 006): desde el día 1 hasta hoy, frente a los mismos días del mes pasado
   * (en Ecuador). Citas agendadas (creadas, sin las canceladas), reservas online, pacientes y negocios nuevos.
   */
  growth: {
    from: ISODate;
    to: ISODate;
    previousFrom: ISODate;
    previousTo: ISODate;
    appointments: GrowthPair;
    onlineBookings: GrowthPair;
    newClients: GrowthPair;
    newBusinesses: GrowthPair;
    /**
     * Día a día, del 1 al mayor entre hoy y el último día del mes pasado (para el gráfico): `current`
     * es null después de hoy y `previous`, si el mes pasado no tuvo ese día.
     */
    daily: { day: number; current: DailyCounts | null; previous: DailyCounts | null }[];
  };
  /** Salud del sistema (spec 006). Sólo cifras: sin emails ni cuentas. */
  health: {
    /** Emails de hoy: enviados, fallidos (sin los descartados a propósito) y los que siguen en cola. */
    emailsToday: { sent: number; failed: number; queued: number };
    /**
     * El cupo diario de la cuenta de Gmail (spec 015): los envíos de las últimas 24 h frente al cupo, el
     * límite de los emails al paciente (el cupo menos la reserva del equipo) y los que esperan cupo en la
     * cola, al paciente y al negocio (copias al profesional y avisos).
     */
    emailQuota: { quota: number; sent24h: number; patientLimit: number; waiting: { patient: number; business: number } };
    /** Última pasada del cron (null: ninguna) y sus errores (negocios con fallos y emails que no salieron). */
    cron: { lastRunAt: ISODateTime | null; failures: number };
    /** Última copia de seguridad registrada (null: ninguna todavía). */
    backup: { ranAt: ISODateTime; ok: boolean; sizeBytes: number | null; error: string } | null;
    /**
     * Lo que ocupa la base de datos frente al tope del plan gratuito de Supabase (500 MB por defecto,
     * DATABASE_LIMIT_MB). null: no se pudo medir.
     */
    database: { sizeBytes: number; limitBytes: number } | null;
    /** Intentos fallidos de inicio de sesión en 24 h y cuentas con 10 o más en la última hora. */
    security: { failedLogins24h: number; accountsOnAlert: number };
    /** Si está la clave con que el cron pide el aviso de los prospectos (spec 079). Una API anterior no lo trae. */
    prospectsKey?: boolean;
    /** Emails de los últimos 14 días (hoy el último), en Ecuador: enviados y fallidos (sin los descartados). */
    emailsByDay: { date: ISODate; sent: number; failed: number }[];
  };
  /**
   * El cobro de las mensualidades (spec 029): los comprobantes por revisar y los cobros atrasados (por pagar
   * desde hace BILLING_OVERDUE_DAYS días o más). Una API anterior no lo trae.
   */
  billing?: PlatformBilling;
}

/** Los cobros en el Resumen del super admin. Lo de la spec 080 es opcional: una API anterior no lo trae. */
export interface PlatformBilling {
  inReview: number;
  overdue: number;
  /**
   * Lo cobrado, en dólares, por el día en que se confirmó el pago (como «Cobrado» en Cobros): lo que va del mes, los mismos
   * días del mes pasado y los últimos seis meses, el actual al final.
   */
  paid?: PaidMonths;
  /** El comprobante que más lleva esperando y el cobro más atrasado, para decir de quién son. */
  oldest?: { inReview: PlatformBillingCharge | null; overdue: PlatformBillingCharge | null };
  /** El próximo cobro (spec 069), o null si ningún negocio genera cobros. */
  next?: AdminUpcomingCharge | null;
}

export interface PlatformBillingCharge {
  business: { id: string; name: string };
  amount: number;
  /** Días desde su día de pago, en la zona del negocio. */
  daysLate: number;
}

/**
 * Lo que espera una respuesta del super admin, para los números de su menú (spec 067). Baja al resolverlo, no al
 * verlo. Sólo cifras, con los mismos criterios que las páginas donde se resuelve.
 */
export interface AdminPending {
  /** «Cobros»: los comprobantes por revisar y las mensualidades atrasadas (como `PlatformStats.billing`). */
  billing: { inReview: number; overdue: number };
  /** «Planes»: las solicitudes de cambio de plan sin responder. */
  planRequests: number;
  /** «Resumen»: los descuentos por referidos ganados y sin aplicar (spec 023). */
  referralRewards: number;
}

export interface AdminBusinessSummary {
  business: Business;
  owner: { id: string; name: string; email: string } | null;
  subscription: Subscription | null;
  usage: PlanUsage;
  lastActivityAt: ISODateTime | null;
  /** Citas agendadas en lo que va del mes y en los mismos días del mes pasado (spec 006). */
  growth: GrowthPair;
  /** Su código del programa de referidos (spec 023): el buscador de «Recomendado por» también lo encuentra. */
  referralCode: string;
  /** Quién lo recomendó (el id de otro negocio), o null. */
  referredBy: string | null;
  /** Los primeros pasos que lleva (spec 082), también con la lista oculta. Una API anterior no lo trae. */
  firstSteps?: FirstSteps["steps"];
  /** Lo que paga al mes hoy, en dólares: 0 si no genera cobros (spec 081). Una API anterior no lo trae. */
  monthlyFee?: number;
  /** Sus citas sin cancelar de los últimos 30 días, hoy incluido, en 10 tramos de 3 días (spec 081). */
  recent?: number[];
}

export interface AdminBusinessDetail extends AdminBusinessSummary {
  members: TeamMember[];
  recentActivity: AuditLog[];
  /** Su parte de la última foto de 30 días de la analítica (spec 016), para «Frente a su tipo»; null: aún no hay foto. */
  analytics: AdminBusinessAnalytics | null;
  /** El programa de referidos (spec 023): quién lo recomendó y a quién recomendó. Una API anterior no lo trae. */
  referrals?: AdminBusinessReferrals;
  /**
   * La última vez que el propietario o un profesional descargó sus datos (spec 028), según la actividad;
   * null: ninguna. Una API anterior no lo trae.
   */
  lastDataExportAt?: ISODateTime | null;
  /** Su mensualidad (spec 029): no va en `Subscription`, que la ve todo el equipo. Una API anterior no la trae. */
  billing?: AdminBusinessBilling;
}

/* ------------------------------------------------ Programa de referidos (spec 023) -- */

/** La tarjeta «Recomienda Agenda360» de Configuración → Negocio: sólo la ve el propietario. */
export interface BusinessReferrals {
  /** Su código (6 caracteres): no cambia aunque cambie el enlace de reservas. */
  code: string;
  /** `<portada>/?ref=<código>`. */
  link: string;
  /** Negocios que recomendó. */
  referred: number;
  /** De ellos, los que se quedaron: activos a los 30 días de crearse (o con el descuento ya aplicado). */
  qualified: number;
}

/** Un negocio que otro recomendó, en la ficha de /admin («Recomendó a»). */
export interface ReferredBusiness {
  id: string;
  name: string;
  status: BusinessStatus;
  createdAt: ISODateTime;
  /** Activo y con 30 días o más: su recomendación se quedó y ganó el descuento. */
  qualified: boolean;
  /** Cuándo se aplicó su descuento; null: todavía no. */
  rewardAppliedAt: ISODateTime | null;
}

/** Los referidos de un negocio en su ficha de /admin. */
export interface AdminBusinessReferrals {
  /** Quién lo recomendó (null: nadie). */
  referredBy: { id: string; name: string } | null;
  /** A quién recomendó, el más nuevo primero. */
  referred: ReferredBusiness[];
}

/** Un descuento ganado y pendiente de aplicar, en «Descuentos por referidos» del Inicio de /admin. */
export interface ReferralReward {
  /** El negocio recomendado: cada uno da un solo descuento. */
  business: { id: string; name: string };
  /** Quién lo recomendó: paga menos en su siguiente mensualidad. */
  referrer: { id: string; name: string };
  /** Cuándo se ganó: 30 días después del alta del recomendado. */
  earnedAt: ISODateTime;
  /** En USD (REFERRAL_DISCOUNT). */
  amount: number;
}

/* ------------------------------------- El cobro de las mensualidades (spec 029) -- */

/**
 * El estado de un cobro: por pagar (`due`), en revisión (con comprobante), pagado, rechazado (con un
 * motivo: vuelve a pedir el comprobante) o anulado (con un motivo: ya no se cobra).
 */
export type BillingStatus = "due" | "in_review" | "paid" | "rejected" | "void";

/** Cómo se pagó: por transferencia (el comprobante aprobado) u otra vía (efectivo…, sin comprobante). */
export type BillingPaidMethod = "transfer" | "other";

/** El comprobante de una mensualidad (foto o PDF): privado, lo ven el propietario y el super admin. */
export interface BillingReceipt {
  id: string;
  fileName: string;
  contentType: string;
  sizeBytes: number;
  createdAt: ISODateTime;
}

export interface BillingReceiptUpload {
  receipt: BillingReceipt;
  upload: UploadTarget;
}

/**
 * El cobro de un mes. Se crea en su día de pago con la mensualidad de ese momento, menos el descuento de
 * las recomendaciones ganadas y sin aplicar (REFERRAL_DISCOUNT cada una, sin pasar de la mensualidad).
 */
export interface BillingCharge {
  id: string;
  /** Su día de pago (el del mes o, si el mes no lo tiene, el último). */
  dueDate: ISODate;
  /** La mensualidad de ese mes. */
  baseAmount: number;
  /** El descuento de referidos (0: ninguno). */
  referralDiscount: number;
  /** Cuántas recomendaciones usa ese descuento. */
  referralCount: number;
  /** Lo que se paga: `baseAmount − referralDiscount`. */
  amount: number;
  status: BillingStatus;
  /** El motivo del último rechazo (null: nunca se rechazó). */
  rejectionReason: string | null;
  /** El motivo de la anulación (sólo en los anulados). */
  voidReason: string | null;
  paidMethod: BillingPaidMethod | null;
  paidAt: ISODateTime | null;
  /** El último comprobante que llegó (null: ninguno). */
  receipt: BillingReceipt | null;
  createdAt: ISODateTime;
}

/**
 * La mensualidad del propietario (Configuración → Negocio y la pantalla de pago). Sólo la ve el propietario
 * (y el super admin en modo soporte): nunca la lista de planes ni los precios de otros (constitución,
 * principio III).
 */
export interface BusinessBilling {
  /** Sólo durante la prueba, con la mensualidad que tendrá este propietario. */
  trial?: { endsAt: ISODateTime; monthlyFee: number };
  /**
   * Su total en USD, antes del descuento de referidos (que va en cada cobro): el de su plan o su precio
   * especial, sin decir de dónde sale. 0: sin cobros (plan gratis o cortesía).
   */
  monthlyFee: number;
  /** El día del mes en que paga (null: sin cobros). */
  billingDay: number | null;
  /** El próximo día de pago que todavía no tiene su cobro (null: sin cobros). */
  nextDueDate: ISODate | null;
  /** El cobro pendiente más antiguo (por pagar o rechazado): el que abre la pantalla de pago. */
  pending: BillingCharge | null;
  /**
   * Hay un pendiente: desde su día de pago, la pantalla de pago no se cierra hasta subir el comprobante (sin
   * «Más tarde» ni días de gracia, desde el 2026-10-20). La API no bloquea nada: lo hace la pantalla.
   */
  blocked: boolean;
  /** Las cuentas de Agenda360 para transferir (las pone el super admin en /admin → Configuración). */
  bankAccounts: BankAccount[];
  /** Su historial, el más nuevo primero. */
  charges: BillingCharge[];
  /** false: la API no tiene dónde guardar los comprobantes (se envían por WhatsApp al soporte). */
  receiptsEnabled: boolean;
}

/** La mensualidad de un negocio en su ficha de /admin («Suscripción y uso»). */
export interface AdminBusinessBilling {
  /**
   * La mensualidad que se le cobra (effectiveMonthlyFee): su precio especial o, sin él, el de su plan con sus
   * agendas. 0: sin cobros (el plan gratis o un negocio de cortesía).
   */
  monthlyFee: number;
  /** El precio de su plan con sus agendas (planMonthlyPrice), aunque tenga un precio especial. */
  planPrice: number;
  /** Su precio especial (null: el de su plan; 0: cortesía, sin cobros). */
  customFee: number | null;
  /** Las agendas que cuenta el precio de Business: las contratadas o, sin tope, las activas. */
  agendas: number;
  billingDay: number | null;
  /** La fecha del primer cobro (null: todavía sin cobros). */
  billingStart: ISODate | null;
  /** El próximo día de pago (null: sin cobros: mensualidad 0, plan gratis o sin el día de pago). */
  nextDueDate: ISODate | null;
  /** Sus cobros pendientes: por pagar, en revisión o rechazados. */
  openCharges: number;
}

/**
 * Los precios de los planes, en USD (spec 029, ampliación del 2026-10-20): los cambia el super admin en
 * /admin → Planes y valen desde el siguiente cobro de cada negocio. Free no tiene precio (sin cobros). Nunca
 * los ve un negocio ni van en la configuración pública: el propietario sólo ve su mensualidad.
 */
export interface PlanPrices {
  proPrice: number;
  /** Business con sus agendas incluidas. */
  businessPrice: number;
  /** Las agendas que incluye el precio de Business. */
  businessIncludedAgendas: number;
  /** Lo que suma cada agenda de Business sobre las incluidas. */
  businessExtraAgendaPrice: number;
}

/**
 * Los filtros de /admin → Cobros: cada cobro está en uno solo. Los por pagar se separan por los días desde
 * su día de pago (BILLING_OVERDUE_DAYS, sólo para el super admin: el propietario no tiene gracia): «Por
 * pagar» (menos de 5) y «Atrasados» (5 o más); los rechazados van aparte, con su motivo.
 */
export type AdminBillingFilter = "in_review" | "due" | "overdue" | "paid" | "rejected" | "void";

/** Un cobro en /admin → Cobros. */
export interface AdminBillingCharge extends BillingCharge {
  business: { id: string; name: string };
  /**
   * Días que le faltan a un cobro por pagar para salir como «Atrasado»: 5 en su día de pago, 1 el quinto
   * día y 0 desde el sexto (0 también si no está por pagar). Sólo para el super admin.
   */
  overdueInDays: number;
  /** Días desde el día de pago de un cobro por pagar, en la zona del negocio; 0 en los demás estados (spec 068). */
  daysLate: number;
  /** Lo que escribió el super admin al marcarlo pagado sin comprobante (sólo lo ve él). */
  paidNote: string | null;
  /** Quién lo marcó pagado, lo rechazó o lo anuló (null: nadie todavía, o ya no existe la cuenta). */
  reviewedByName: string | null;
  updatedAt: ISODateTime;
}

/**
 * /admin → Cobros: los cobros de un mes (spec 068) o los de un filtro, y las cifras de cada uno. Las cifras suman
 * todos los de la vista, aunque la lista llegue a su tope.
 */
export interface AdminBillingList {
  charges: AdminBillingCharge[];
  counts: Record<AdminBillingFilter, number>;
  /** La suma de cada estado, en dólares. */
  amounts: Record<AdminBillingFilter, number>;
  /** Los meses que tienen algún cobro en su vista, y el actual, del más nuevo al más antiguo. */
  months: AnalyticsMonth[];
  /** Los próximos cobros de cada negocio que se cobra (spec 069): sólo con el mes actual; con otro, vacía. */
  upcoming: AdminUpcomingCharge[];
  /**
   * Lo cobrado en el mes elegido y en los cinco anteriores (spec 081), sólo con `month`. `previous`: los mismos días del mes anterior si
   * está en curso; si no, ese mes entero.
   */
  paid?: PaidMonths;
  /** De los cobros que vencieron en esos seis meses, pagados o atrasados, los que se pagaron sin llegar a estar atrasados. */
  onTime?: { count: number; total: number };
}

/** Lo cobrado por mes, en dólares, por el día en que se confirmó el pago; el mes mirado, al final. */
export type PaidMonths = GrowthPair & { byMonth: { month: AnalyticsMonth; amount: number }[] };

/**
 * El próximo cobro de un negocio (spec 069): no se guarda, se calcula al pedir la lista. Su próximo día de pago que
 * todavía no tiene cobro y el monto con la mensualidad de hoy, con la misma cuenta que el cobro y el email de aviso.
 */
export interface AdminUpcomingCharge {
  business: { id: string; name: string };
  dueDate: ISODate;
  baseAmount: number;
  referralDiscount: number;
  referralCount: number;
  amount: number;
}

/* ------------------------------------------ Analítica del super admin (spec 016) -- */

/**
 * Periodo de la analítica: los últimos 30 o 90 días, sin contar hoy (en la zona de cada negocio),
 * siempre comparado con el periodo anterior de la misma duración.
 */
export type AnalyticsPeriodDays = 30 | 90;

/** Un mes del calendario (spec 057): «AAAA-MM». */
export type AnalyticsMonth = string;

/** El periodo que se mira en la analítica: los últimos 30 o 90 días, o un mes (spec 057). */
export type AnalyticsPeriod = { days: AnalyticsPeriodDays } | { month: AnalyticsMonth };

/** Las funciones de Agenda360 cuyo uso se mide en cada negocio (R6). */
export type FeatureKey =
  | "bookingPage"
  | "reminders"
  | "patientConfirm"
  | "series"
  | "clientImport"
  | "push"
  | "bell"
  | "clinical"
  | "payments"
  | "multiAgenda";

/** Las tasas que se comparan con las del tipo de negocio. */
export type AnalyticsRateKey = "onlineRate" | "noShowRate" | "cancelRate" | "confirmRate";

/** Salud de un negocio: de 70 a 100 sano, de 40 a 69 en riesgo y menos de 40 crítico (R4). */
export type HealthGroup = "healthy" | "risk" | "critical";

/**
 * Una tasa del negocio frente a la de su tipo (R3): muy por encima o muy por debajo (el doble o la
 * mitad, con 5 puntos de diferencia o más), parecida, o null si no se puede comparar (pocos datos).
 */
export type VersusType = "above" | "below" | "similar" | null;

/** Las cifras de cada día de un periodo, del primero al último (spec 081). `revenue`: el precio de las atendidas. */
export interface AnalyticsDays {
  appointments: number[];
  online: number[];
  completed: number[];
  noShow: number[];
  revenue: number[];
}

/**
 * Las cifras de un negocio en el periodo (R2–R7). Las tasas son fracciones de 0 a 1 (0,25 = 25 %);
 * null cuando no hay con qué calcularlas (p. ej. ninguna cita pasada). Con menos de 10 citas en el
 * periodo, `fewData`: las tasas se muestran con «pocos datos» y no cuentan para su tipo.
 */
export interface BusinessAnalytics {
  id: string;
  name: string;
  /** El tipo de negocio (su categoría); id null: «Sin tipo». */
  category: { id: string | null; name: string };
  plan: PlanId;
  status: BusinessStatus;
  createdAt: ISODateTime;
  timezone: string;
  currency: string;
  /** Sólo el propietario, para llamarlo (nunca datos de pacientes). null: el negocio aún no tiene. */
  owner: { name: string; phone: string; email: string } | null;
  /** Citas con fecha en el periodo, sin las canceladas. */
  appointments: number;
  /** Las mismas, en el periodo anterior. */
  previousAppointments: number;
  /** Frente al periodo anterior (0,45 = +45 %); "new" si el negocio es más nuevo que el periodo o antes no tuvo citas. */
  growth: number | "new";
  /** Reservas desde la página ÷ citas. */
  onlineRate: number | null;
  /** No asistió ÷ (atendidas + no asistió). */
  noShowRate: number | null;
  /** Canceladas ÷ todas las del periodo. */
  cancelRate: number | null;
  /** «Confirmo que voy» ÷ citas que recibieron un recordatorio o un email con el enlace «Tu cita». */
  confirmRate: number | null;
  versusType: Record<AnalyticsRateKey, VersusType>;
  /** Pacientes con alguna cita en el periodo. */
  activeClients: number;
  /** Pacientes creados en el periodo (como cuenta el tope del plan y sin los importados). */
  newClients: number;
  /** El precio de las citas atendidas, en la moneda del negocio. */
  estimatedRevenue: number;
  /** El precio de las citas marcadas como pagadas. */
  collected: number;
  /** Ingresos estimados ÷ atendidas con precio (null: ninguna con precio). */
  averageTicket: number | null;
  /** El mes en curso frente al tope del plan (limit null: sin tope). */
  planUsage: {
    appointments: { used: number; limit: number | null };
    clients: { used: number; limit: number | null };
    users: { used: number; limit: number | null };
  };
  /** Profesionales activos y, en Business, las agendas contratadas. */
  agendas: { active: number; contracted: number | null };
  /** Personas del equipo (0: «nadie», ni siquiera el propietario). */
  teamMembers: number;
  /** El último inicio de sesión de alguien del equipo (la auditoría guarda 90 días); null: ninguno. */
  lastTeamLoginAt: ISODateTime | null;
  /** Citas pasadas del periodo que siguen Pendientes o Confirmadas. */
  unclosed: number;
  health: { score: number; group: HealthGroup; reasons: string[] };
  /** Por qué está listo para subir de plan (R5); vacío si no lo está. */
  upsell: string[];
  features: Record<FeatureKey, boolean>;
  /** Lo que le dio Agenda360 en el periodo (R7). */
  value: {
    /** Todas las citas del periodo, también las canceladas. */
    appointments: number;
    online: number;
    reminders: number;
    confirmations: number;
    /** Canceladas 24 h o más antes de la cita: la hora quedó libre. */
    timelyCancellations: number;
    /**
     * Inasistencias de los 60 días antes y después de empezar a usar los recordatorios o «Confirmo que
     * voy» (`since`), si cada lado tiene 20 citas cerradas o más; si no, null.
     */
    noShowBefore: number | null;
    noShowAfter: number | null;
    since: ISODate | null;
  };
  fewData: boolean;
  /**
   * Las cuentas con que se calculan sus tasas, para sumar las de la plataforma (spec 057). Las fotos de antes
   * de la 057 no las tienen.
   */
  counts?: {
    /** Atendidas, no asistió y canceladas del periodo. */
    completed: number;
    noShow: number;
    cancelled: number;
    /** Todas las del periodo, también las canceladas. */
    total: number;
    /** Reservas desde la página, sin las canceladas. */
    online: number;
    /** Citas (sin canceladas) que recibieron un recordatorio o un email con el enlace «Tu cita», y de ellas las confirmadas. */
    reached: number;
    confirmedReached: number;
    /** El negocio se creó dentro del periodo. */
    createdInPeriod: boolean;
  };
  /** Día a día, para las gráficas (spec 081): el periodo y el anterior. Las fotos de antes de la 081 no lo tienen. */
  daily?: { current: AnalyticsDays; previous: AnalyticsDays };
}

/** Las cifras de un tipo de negocio (R3), sólo con sus negocios activos. */
export interface CategoryAnalytics {
  /** null: «Sin tipo». */
  id: string | null;
  name: string;
  /** Negocios activos del tipo. */
  businesses: number;
  /** Los que tienen datos suficientes (10 citas o más): sólo ellos cuentan para las medianas. */
  withData: number;
  /** La mediana de cada tasa (null con «pocos datos»: menos de 3 negocios con datos). */
  medians: Record<AnalyticsRateKey, number | null>;
  /** La mediana del ticket promedio. */
  averageTicket: number | null;
  /** La mediana de las citas por agenda en el periodo. */
  appointmentsPerAgenda: number | null;
  /** Los 3 días de la semana y las 3 horas de inicio con más citas en el periodo. */
  topDays: { day: DayOfWeek; appointments: number }[];
  topHours: { hour: number; appointments: number }[];
  fewData: boolean;
  /** Toda la demanda del periodo, por día de la semana y por hora de inicio (spec 057; no está en las fotos de antes). */
  demand?: {
    days: { day: DayOfWeek; appointments: number }[];
    hours: { hour: number; appointments: number }[];
  };
}

/** Los totales de la plataforma en el periodo (R7) y la adopción de cada función (R6). */
export interface PlatformTotals {
  businesses: { active: number; total: number };
  /** Todas las citas del periodo, también las canceladas («Agenda360 gestionó…»). */
  appointments: number;
  online: number;
  reminders: number;
  confirmations: number;
  newClients: number;
  /** Negocios activos que usan cada función y su parte (0 a 1). */
  adoption: Record<FeatureKey, { businesses: number; rate: number }>;
  /* Spec 057: para las gráficas. No están en las fotos de antes de la 057. */
  /** Las citas del periodo sin las canceladas. */
  booked?: number;
  /** Cómo terminaron las citas del periodo («sin cerrar»: pasadas y todavía Pendientes o Confirmadas). */
  outcomes?: { completed: number; noShow: number; cancelled: number; unclosed: number };
  /** Las tasas de la plataforma, con todas las citas juntas (null: sin citas con qué calcularla). */
  rates?: Record<AnalyticsRateKey, number | null>;
  /** Ingresos estimados y cobrados de los negocios en dólares; `otherCurrency`: los negocios en otra moneda, que no se suman. */
  revenue?: { estimated: number; collected: number; otherCurrency: number };
  /** Negocios con alguna cita en el periodo (sin contar las canceladas) y negocios creados en el periodo. */
  businessesWithAppointments?: number;
  newBusinesses?: number;
}

/** La foto diaria de la analítica (tabla analytics_snapshots): la prepara el cron, la página sólo la lee. */
export interface AnalyticsSnapshot {
  computedAt: ISODateTime;
  /** Los días del periodo: 30 o 90, o los del mes (los que ya pasaron, si está en curso). */
  periodDays: number;
  /** El periodo en la hora de Ecuador: desde (incluido) y hasta (sin incluir; hoy, salvo en un mes cerrado). */
  from: ISODate;
  to: ISODate;
  /** Una por negocio activo: los suspendidos no salen en la analítica (2026-11-10; las fotos de antes sí los traen). */
  businesses: BusinessAnalytics[];
  /** Una por tipo con negocios activos, más «Sin tipo» si hace falta. */
  categories: CategoryAnalytics[];
  platform: PlatformTotals;
  /** 2 desde la spec 057 (con `counts`, `demand` y los totales nuevos); sin esto, una foto de antes. */
  version?: number;
  /** Sólo en la foto de un mes (spec 057). */
  month?: AnalyticsMonthInfo;
}

/** De qué mes es una foto y con qué se compara (spec 057). */
export interface AnalyticsMonthInfo {
  month: AnalyticsMonth;
  /** El mes estaba en curso al prepararla: va hasta ayer y se compara con los mismos días del anterior. */
  partial: boolean;
  /** El periodo con que se compara, en la hora de Ecuador: desde (incluido) y hasta (sin incluir). */
  previousFrom: ISODate;
  previousTo: ISODate;
  /**
   * Cifras que salen de registros que se borran con el tiempo y faltaban al prepararla: `bell`, las lecturas de la
   * campana (30 días); `activity`, las cancelaciones con tiempo y la importación de pacientes (la actividad, 3 meses).
   */
  incomplete: { bell: boolean; activity: boolean };
}

/** Lo de un mes que usan las gráficas de «Mes a mes» (spec 057): los totales de la plataforma, sólo negocios activos. */
export interface AnalyticsMonthTotals {
  /** Citas sin las canceladas, y de ellas las reservadas desde la página. */
  booked: number;
  online: number;
  rates: Record<AnalyticsRateKey, number | null>;
  revenue: { estimated: number; collected: number; otherCurrency: number };
  businessesWithAppointments: number;
  newBusinesses: number;
  newClients: number;
}

/** Un mes de «Mes a mes». */
export interface AnalyticsMonthPoint {
  month: AnalyticsMonth;
  /** ready: con su foto (o el día 1 del mes en curso, en cero); pending: todavía sin preparar. */
  status: "ready" | "pending";
  /** El mes en curso: «hasta hoy». */
  partial: boolean;
  computedAt: ISODateTime | null;
  /** null si está pendiente. */
  totals: AnalyticsMonthTotals | null;
  /** Las citas (sin canceladas) de cada negocio activo en el mes, por su id: la línea de su hoja. */
  businesses: Record<string, number>;
}

/** GET /api/admin/analytics/months (spec 057). */
export interface AnalyticsMonths {
  /** Los meses con su foto, del más reciente al más viejo: el selector «Mes». */
  available: AnalyticsMonth[];
  /** Los últimos 12 meses (o desde el primero preparado), del más viejo al más reciente, terminando en el mes en curso. */
  series: AnalyticsMonthPoint[];
}

/** El periodo de «Pacientes e ingresos» (spec 084): desde el inicio, los últimos 30 o 90 días, o un mes. */
export type PatientsPeriod = "all" | "30" | "90" | AnalyticsMonth;

/** Lo de un negocio en un periodo de «Pacientes e ingresos» (spec 084). Sólo cuentas, nunca quién es cada paciente. */
export interface PatientsFigures {
  /** Pacientes que se registraron en el periodo, también los importados. */
  registered: number;
  /** Pacientes distintos con alguna cita atendida, y de ellos los que tuvieron una que no era la primera («Han vuelto»). */
  attended: number;
  returned: number;
  /** De los atendidos, cuántos vinieron en el periodo 1 vez, 2 o 3, de 4 a 9, y 10 o más. */
  visits: [number, number, number, number];
  /** Citas sin las canceladas, y de ellas las reservadas desde la página. */
  booked: number;
  online: number;
  completed: number;
  noShow: number;
  cancelled: number;
  /** El precio de las citas atendidas, en la moneda del negocio. */
  revenue: number;
  /** Las citas atendidas de cada servicio y lo ganado con ellas, de más a menos. */
  services: { name: string; completed: number; revenue: number }[];
  /** Citas sin las canceladas, por día de la semana y hora de inicio (sólo las casillas con alguna). */
  demand: { day: DayOfWeek; hour: number; appointments: number }[];
}

/** Un mes de un negocio en «Pacientes e ingresos» (spec 084). */
export interface PatientsMonth {
  month: AnalyticsMonth;
  registered: number;
  /** Los registrados hasta el final de ese mes. */
  totalRegistered: number;
  /** Pacientes atendidos en el mes: los que venían por primera vez y los que ya habían venido. */
  firstTime: number;
  returning: number;
  completed: number;
  revenue: number;
}

/** Un día con algo que contar (spec 085): el día, los registrados, las citas atendidas, lo ganado con ellas y las reservas online. */
export type PatientsDay = [day: ISODate, registered: number, completed: number, revenue: number, online: number];

export interface BusinessPatients {
  id: string;
  name: string;
  currency: string;
  /** Todos sus pacientes registrados al preparar las cifras. */
  registered: number;
  /** Pacientes con una cita por venir, pendiente o confirmada. */
  upcoming: number;
  months: PatientsMonth[];
  /** Las cifras del periodo pedido; null si ese periodo no se preparó. */
  figures: PatientsFigures | null;
  /** Los días del periodo con algo, en orden; suman lo mismo que `figures`. */
  days: PatientsDay[];
}

/** GET /api/admin/analytics/patients (spec 084): lo prepara el cron una vez al día. Sólo negocios activos. */
export interface PatientsAnalytics {
  computedAt: ISODateTime;
  period: PatientsPeriod;
  /** Los días del periodo: desde (incluido) y hasta (sin incluir). «Desde el inicio» empieza en el primer día con algo. */
  from: ISODate;
  to: ISODate;
  businesses: BusinessPatients[];
}

/** La parte de un negocio en la última foto de 30 días, para la tarjeta «Frente a su tipo» de su ficha. */
export interface AdminBusinessAnalytics {
  computedAt: ISODateTime;
  periodDays: AnalyticsPeriodDays;
  business: BusinessAnalytics;
  category: CategoryAnalytics | null;
}

/*
 * El calendario de la plataforma (spec 035): sólo cifras. Nunca lleva al paciente, el servicio, las notas,
 * el identificador de una cita ni su hora exacta; las citas de un negocio se ven en modo soporte.
 */

/** Los filtros del calendario: un tipo de negocio (el id de su categoría) o un negocio. */
export interface AdminCalendarFilters {
  category?: string;
  businessId?: string;
}

/** Un día del calendario del super admin. */
export interface AdminCalendarDayTotals {
  date: ISODate;
  /** Citas sin las canceladas. */
  appointments: number;
  cancelled: number;
  /** De días pasados que siguen Pendientes o Confirmadas. */
  unclosed: number;
  /** Negocios con alguna cita sin cancelar. */
  businesses: number;
}

/** Las citas sin cancelar que empiezan en una hora (de 0 a 23, en la hora de cada negocio). */
export interface AdminCalendarHourTotals {
  date: ISODate;
  hour: number;
  appointments: number;
}

/** GET /api/admin/calendar: los días con citas del rango y sus horas (los vacíos no vienen). */
export interface AdminCalendar {
  from: ISODate;
  /** Incluido. */
  to: ISODate;
  days: AdminCalendarDayTotals[];
  hours: AdminCalendarHourTotals[];
}

/** Las citas de un negocio por estado, con las columnas del tablero (spec 034). */
export interface AdminCalendarStatusCounts {
  pending: number;
  confirmed: number;
  /** Atendidas sin pagar. */
  completed: number;
  /** Atendidas y pagadas. */
  paid: number;
  noShow: number;
  cancelled: number;
}

/** Un negocio en el panel de un día o de una hora. */
export interface AdminCalendarBusiness {
  id: string;
  name: string;
  categoryName: string;
  /** Citas sin las canceladas. */
  appointments: number;
  counts: AdminCalendarStatusCounts;
  /** Sin cancelar, llegadas por la página de reservas. */
  online: number;
  unclosed: number;
  /** Cada agenda con sus citas sin cancelar, de más a menos. */
  professionals: { id: string; name: string; appointments: number }[];
}

/** Un negocio en el detalle de una tarjeta de «Crecimiento del mes» (spec 042): sólo cifras. */
export interface AdminGrowthBusiness {
  id: string;
  name: string;
  status: BusinessStatus;
  /** Lo que va del mes. */
  current: number;
  /** Los mismos días del mes pasado. */
  previous: number;
}

/**
 * GET /api/admin/growth: el detalle de las tarjetas de «Crecimiento del mes» (spec 042), con los mismos periodos
 * y criterios que `PlatformStats.growth`, por negocio y de más a menos. Sólo cifras: ni pacientes ni citas sueltas.
 * Los negocios en 0 en los dos periodos no salen.
 */
export interface AdminGrowthDetail {
  from: ISODate;
  to: ISODate;
  previousFrom: ISODate;
  previousTo: ISODate;
  appointments: AdminGrowthBusiness[];
  onlineBookings: AdminGrowthBusiness[];
  /** `online` y `dashboard`: de lo que va del mes, cuántos llegaron por la página de reservas y cuántos desde el panel. */
  newClients: (AdminGrowthBusiness & { online: number; dashboard: number })[];
  /** Los negocios creados en lo que va del mes, del más nuevo al más antiguo. */
  newBusinesses: { id: string; name: string; status: BusinessStatus; plan: PlanId | null; createdAt: ISODateTime }[];
}

/** GET /api/admin/calendar/day: los negocios con citas ese día (o a esa hora), de más a menos citas. */
export interface AdminCalendarDay {
  date: ISODate;
  hour: number | null;
  businesses: AdminCalendarBusiness[];
}

/** Un super admin del equipo de la plataforma (Configuración del panel /admin). */
export interface PlatformAdmin {
  user: User;
  /** Tiene activada la verificación en dos pasos. */
  twoFactorEnabled: boolean;
  /** Último inicio de sesión (null si nunca entró). */
  lastSignInAt: ISODateTime | null;
}

export interface AdminUserSummary {
  user: User;
  memberships: { businessId: string; businessName: string; role: BusinessRole }[];
  /** El inicio de sesión más reciente o el último uso de una sesión abierta (null si nunca entró). Una API anterior no lo trae. */
  lastSignInAt?: ISODateTime | null;
}

/** GET /api/admin/users/days (spec 081): cuántas cuentas de los negocios usaron el panel un día. Sólo la cantidad. */
export interface AccountDay {
  date: ISODate;
  accounts: number;
}

export interface AdminAuditLog extends AuditLog {
  businessName: string | null;
  /** Sólo en los eventos de sesión: desde dónde se conectó. */
  ip: string | null;
  userAgent: string | null;
}

/** GET /api/admin/activity/days (spec 081): lo de un día en la actividad, en la hora de Ecuador. Sólo cifras. */
export interface ActivityDay {
  date: ISODate;
  /** Lo que alguien hizo, sin los inicios de sesión ni la historia clínica. */
  actions: number;
  /** Intentos fallidos de inicio de sesión. */
  failedLogins: number;
}

/** La ficha de una cuenta en /admin → Usuarios (spec 072). */
export interface AdminUserDetail extends AdminUserSummary {
  /** El inicio de sesión más reciente o el último uso de una sesión abierta (null si nunca entró). */
  lastSignInAt: ISODateTime | null;
  /** Sesiones sin vencer. */
  openSessions: number;
  twoFactorEnabled: boolean;
  /** Entró con una contraseña temporal y aún no la cambió (spec 054). */
  passwordChangeRequired: boolean;
  /** Sus 5 acciones más recientes, sin los inicios de sesión ni la historia clínica. */
  recentActivity: AdminAuditLog[];
}

/** Inicio de sesión con la verificación en dos pasos activada: la contraseña es correcta y falta el código. */
export interface TwoFactorChallenge {
  twoFactorRequired: true;
  /** Token del paso intermedio (unos minutos): se envía junto con el código. */
  challenge: string;
}

export interface TwoFactorStatus {
  enabled: boolean;
  enabledAt: ISODateTime | null;
  /** Códigos de recuperación sin usar. */
  recoveryCodesLeft: number;
  /** Obligatoria (con datos reales, siempre): sin ella no se usa el panel /admin ni el modo soporte. */
  required: boolean;
}

/** Clave para la app de autenticación: el QR lleva `otpauthUrl`; `secret`, para escribirla a mano. */
export interface TwoFactorSetup {
  secret: string;
  otpauthUrl: string;
}

/** Códigos de recuperación de un solo uso: sólo se muestran al generarlos. */
export interface RecoveryCodes {
  recoveryCodes: string[];
}

/** Franja ocupada expuesta a la página pública: sin datos personales del cliente. */
export type BusySlot = Pick<Appointment, "date" | "startTime" | "endTime" | "professionalId">;

/** El negocio en la página pública: sin datos internos (propietario, estado, avisos…). */
export type PublicBusiness = Omit<
  Business,
  | "ownerId"
  | "status"
  | "notificationSettings"
  | "clinicalRecordsEnabled"
  | "clinicalDefaultTemplateId"
  | "professionalScope"
  | "clientRequiredFields"
  | "multiClientAppointments"
  | "paymentReminders"
  | "whatsappReminders"
  | "whatsappTeam"
  | "createdAt"
>;
/**
 * Sin su cuenta, su email ni sus avisos. `acceptsTransfers` (spec 056): si tiene cuentas para transferir, sin
 * mostrarlas (se ven al reservar). Así la página de reservas sabe desde el inicio si habrá paso «Pago».
 */
export type PublicProfessional = Pick<Professional, "id" | "displayName" | "title" | "avatarUrl" | "allServices" | "serviceIds"> & {
  acceptsTransfers: boolean;
};
/**
 * Con el precio oculto (`showPrice` false), `price` y `homeVisitFee` llegan a 0. `hasPrice` y `hasHomeVisitFee`
 * (spec 056) dicen sólo si se cobran, sin el monto: así la página de reservas sabe si habrá paso «Pago».
 */
export type PublicService = Omit<Service, "isActive" | "createdAt"> & { hasPrice: boolean; hasHomeVisitFee: boolean };
/** Sin el motivo: el cliente sólo necesita saber que esas horas no están disponibles. */
export type PublicBlockedTime = Omit<BlockedTime, "reason" | "createdAt">;

/** Información pública de un negocio para la página de reservas. */
export interface PublicBusinessProfile {
  business: PublicBusiness;
  /** Profesionales activos, en el orden del negocio. */
  professionals: PublicProfessional[];
  /** El primero de `professionals` (compatibilidad con páginas abiertas antes de las varias agendas). */
  professional: PublicProfessional;
  services: PublicService[];
  schedules: Schedule[];
  blockedTimes: PublicBlockedTime[];
  busySlots: BusySlot[];
  /** Site Key de Cloudflare Turnstile: buscar por cédula y reservar exigen el CAPTCHA. null: no se pide. */
  captchaSiteKey: string | null;
  /**
   * Recordatorios por WhatsApp (spec 060): el número de Agenda360 desde el que llegan («+593…»), para la casilla
   * de la reserva. null (o ausente, con un backend anterior): el negocio no está habilitado o aún no hay número.
   */
  whatsapp?: { from: string } | null;
}

/**
 * Resultado de buscar una cédula en la página pública de reservas. Nunca incluye datos de
 * contacto: sólo el nombre y la inicial del apellido para saludar ("María L.").
 */
/**
 * Respuesta de la búsqueda por cédula de las versiones anteriores de la página pública: siempre la
 * misma, para no revelar si alguien es paciente del negocio.
 */
export interface PublicClientLookup {
  found: false;
  greetingName: null;
}

export interface BookingConfirmation {
  appointmentId: string;
  serviceName: string;
  /** Quién atiende (también si el paciente eligió "el primero disponible"). */
  professionalId: string;
  professionalName: string;
  businessName: string;
  date: ISODate;
  startTime: TimeString;
  endTime: TimeString;
  price: number;
  /** false: no se muestra el precio al cliente. */
  showPrice: boolean;
  homeVisit: HomeVisitAddress | null;
  isVirtual: boolean;
  /** Enlace de la videollamada (citas virtuales, si el profesional lo configuró). */
  meetingUrl: string | null;
  /** A dónde se envió la confirmación; "" si no es el email que escribió el paciente (va al de su ficha). */
  clientEmail: string;
  /** true si se envió el email de confirmación al cliente. */
  emailSent: boolean;
  /** Pago por transferencia: la agenda tiene datos bancarios y la cita tiene precio. */
  payment: BookingPayment | null;
  /**
   * La misma reserva otra vez (se perdió la respuesta y el paciente volvió a confirmar): la cita se
   * paga por transferencia, pero los datos y el enlace de pago no van en la respuesta (le llegaron por email).
   */
  paymentByEmail: boolean;
}

export interface BookingPayment {
  /** Cuentas de la agenda (al menos una): el paciente transfiere a cualquiera. */
  bankAccounts: BankAccount[];
  /** Enlace privado de pago de la cita (/pago/:token). */
  token: string;
  /** false: no se pueden subir comprobantes (sólo enviarlos por WhatsApp). */
  receiptsEnabled: boolean;
}

/** Página de pago de una cita (/pago/:token), sin sesión: el token es la autorización. */
export interface PublicPayment {
  business: Pick<PublicBusiness, "name" | "slug" | "logoUrl" | "phone" | "timezone" | "currency" | "brandColors">;
  /** Para el mensaje de WhatsApp: "María L.". */
  clientName: string;
  serviceName: string;
  professionalName: string;
  date: ISODate;
  startTime: TimeString;
  endTime: TimeString;
  status: AppointmentStatus;
  /** Monto a transferir; null: el negocio no muestra el precio de este servicio. */
  amount: number | null;
  /** Cuentas de la agenda (la primera es la principal); vacía: ya no tiene datos bancarios. */
  bankAccounts: BankAccount[];
  /** Comprobantes enviados, del más antiguo al más reciente. */
  receipts: Pick<PaymentReceipt, "id" | "fileName" | "createdAt">[];
  /** El negocio ya marcó la cita como pagada. */
  paid: boolean;
  receiptsEnabled: boolean;
  /** Puede elegir «Pagaré en la consulta» (spec 082): el negocio lo permite y la cita aún no empieza. */
  canPayAtVisit?: boolean;
  /** Ya lo eligió: no le llegan más recordatorios de esta cita. */
  payAtVisit?: boolean;
}

/** Página «Tu cita» (/cita/:token), sin sesión: el token es la autorización (spec 010). */
export interface PublicAppointment {
  business: Pick<
    PublicBusiness,
    "name" | "slug" | "logoUrl" | "phone" | "address" | "lat" | "lng" | "timezone" | "brandColors"
  >;
  serviceName: string;
  professionalName: string;
  date: ISODate;
  startTime: TimeString;
  endTime: TimeString;
  /** En el local, virtual o a domicilio (sin la dirección de la visita ni el enlace de la videollamada). */
  place: ServiceMode;
  status: AppointmentStatus;
  /** Ya empezó o pasó, en la hora del negocio. */
  past: boolean;
  /** Cuándo confirmó que va quien abre el enlace; null: aún no. */
  confirmedAt: ISODateTime | null;
  /** Puede pulsar «Confirmo que voy»: la cita está pendiente o confirmada y aún no empieza. */
  canConfirm: boolean;
  cancellation: {
    /**
     * allowed: puede cancelar aquí · too_late: falta menos que la antelación · disabled: el negocio no
     * permite cancelaciones · not_main: es otra persona de la sesión · closed: cancelada, atendida,
     * no asistió o ya pasó.
     */
    status: "allowed" | "too_late" | "disabled" | "not_main" | "closed";
    /** La antelación del negocio, en horas («Para cancelar con menos de 24 h…»). */
    noticeHours: number;
    /** La política de cancelación del negocio ("" si no permite cancelaciones). */
    policy: string;
  };
  /** Quien abre es el principal y la cita tiene un pago por transferencia pendiente: la página lleva a /pago/:token. */
  payment: boolean;
}

/** Respuesta de «Confirmo que voy» y de «Cancelar mi cita». */
export interface PublicAppointmentResult {
  appointment: PublicAppointment;
  /** Ya estaba confirmada (o cancelada, en /cancel): no se hizo nada. */
  already: boolean;
}

/* ------------------------------------ La pantalla «Base de datos» (spec 024) -- */

/**
 * Una sección de la pantalla que no se pudo leer (tardó más de 5 segundos o falló): dice «No se pudo
 * leer ahora» y las demás se ven igual.
 */
export interface DatabaseSectionError {
  error: string;
}

/** Lo que ocupa la base frente al tope del plan de Supabase (DATABASE_LIMIT_MB). */
export interface DatabaseSize {
  sizeBytes: number;
  limitBytes: number;
}

/** Los archivos de Supabase Storage, frente a su tope (FILES_LIMIT_MB): no cuentan en la base. */
export interface DatabaseFiles {
  totalBytes: number;
  limitBytes: number;
  /** Uno por bucket, del que más ocupa al que menos. */
  buckets: { bucket: string; label: string; files: number; bytes: number }[];
}

/** Una tabla en «Qué ocupa»: sólo su nombre y cifras, nunca sus filas. */
export interface DatabaseTableStat {
  /** El esquema: «public» (las de Agenda360), «auth», «storage»… */
  schema: string;
  /** El nombre técnico: «notifications». */
  name: string;
  /** En palabras: «Emails (cola e historial)». null: una tabla que no está en el mapa (sale su nombre técnico). */
  label: string | null;
  /** Si se borra sola y cuándo: «El contenido a los 30 días; queda el registro», «Nunca». null: no se sabe (las de Supabase). */
  retention: string | null;
  /** Lo que ocupa en total: los datos, los índices y los textos largos (toast). */
  totalBytes: number;
  dataBytes: number;
  indexBytes: number;
  toastBytes: number;
  /** Filas, según la última estimación de PostgreSQL (null: todavía no la calculó). */
  rows: number | null;
}

/** Lo que trae Supabase, aparte: el inicio de sesión (auth), el almacenamiento (storage) y lo interno. */
export interface DatabaseTableGroup {
  key: "auth" | "storage" | "internal";
  label: string;
  totalBytes: number;
  tables: DatabaseTableStat[];
}

/** «Qué ocupa». */
export interface DatabaseTables {
  /** Las de Agenda360 (esquema public), de la que más ocupa a la que menos. */
  app: DatabaseTableStat[];
  /** Sólo los grupos que tienen tablas. */
  supabase: DatabaseTableGroup[];
  /** Lo que no es de ninguna tabla: el catálogo de PostgreSQL y lo demás (el total menos las tablas). */
  otherBytes: number;
}

/** Quién hace trabajar a la base: la app, el cron, las conexiones (el pooler), Supabase u otra cuenta. */
export type DatabaseWorker = "app" | "cron" | "pooler" | "supabase" | "other";

/** Una de las consultas que más tiempo consumen (pg_stat_statements), sin valores. */
export interface DatabaseQueryStat {
  /** En palabras, cuando se reconoce: «El cron revisa su última pasada». */
  label: string | null;
  /** El texto normalizado ($1), sin comentarios, con los textos entre comillas tapados ('…') y recortado. */
  text: string;
  who: DatabaseWorker;
  calls: number;
  totalMs: number;
  meanMs: number;
  /** Su parte del tiempo total (0 a 1). */
  share: number;
}

/** «Qué la hace trabajar». */
export interface DatabaseWork {
  /** Desde cuándo cuentan las estadísticas de consultas (null: no se sabe). */
  since: ISODateTime | null;
  totalMs: number;
  calls: number;
  /** El reparto por quién, del que más trabaja al que menos (sólo los que trabajaron). */
  byWho: { who: DatabaseWorker; label: string; totalMs: number; calls: number; share: number }[];
  /** Las 10 que más tiempo consumen. */
  top: DatabaseQueryStat[];
}

/** Una tabla con muchas escrituras: sus filas vivas y muertas y su última limpieza (vacuum). */
export interface DatabaseTableActivity {
  schema: string;
  name: string;
  label: string | null;
  /** Filas insertadas, cambiadas y borradas desde que se reiniciaron las estadísticas. */
  writes: number;
  liveRows: number;
  deadRows: number;
  /** La última limpieza, a mano o automática (null: nunca). */
  lastVacuumAt: ISODateTime | null;
}

/** «Mantenimiento». */
export interface DatabaseMaintenance {
  /** Desde cuándo cuentan las estadísticas de las tablas (null: desde que arrancó la base). */
  since: ISODateTime | null;
  /** Las 10 con más escrituras. */
  tables: DatabaseTableActivity[];
  /** Los índices de Agenda360 que nunca se usaron (sin los únicos ni los de una restricción). */
  unusedIndexes: { name: string; table: string; tableLabel: string | null; bytes: number }[];
  /** Las conexiones abiertas ahora, por cuenta y estado, frente al máximo de PostgreSQL. */
  connections: {
    total: number;
    max: number;
    byRole: { role: string; who: DatabaseWorker; state: string; count: number }[];
  };
}

/** Una foto diaria del historial (la guarda el cron después de las 06:00 de Ecuador). */
export interface DatabaseHistoryPoint {
  day: ISODate;
  sizeBytes: number;
  /** null: no se pudieron medir los archivos ese día. */
  filesBytes: number | null;
}

/** «A este ritmo, se llena en…»: una regresión lineal del historial (7 días o más). */
export interface DatabaseProjection {
  /** Días de historial con los que se calculó. */
  days: number;
  /** Lo que crece cada 30 días (negativo si baja). */
  bytesPerMonth: number;
  /** Meses hasta el 70 % y hasta el tope desde la última foto (0: ya llegó; null: no crece). */
  monthsTo70: number | null;
  monthsToFull: number | null;
}

/**
 * GET /api/admin/database (spec 024): sólo el super admin principal, con la verificación en dos pasos.
 * Sólo nombres de tablas, tamaños y cifras; nunca datos de filas. Cada sección puede venir con su error.
 */
export interface DatabaseStats {
  computedAt: ISODateTime;
  size: DatabaseSize | DatabaseSectionError;
  /** null: sin Supabase Storage (en local los archivos van a una carpeta). */
  files: DatabaseFiles | DatabaseSectionError | null;
  tables: DatabaseTables | DatabaseSectionError;
  /** null: la estadística de consultas (pg_stat_statements) no está disponible. */
  work: DatabaseWork | DatabaseSectionError | null;
  maintenance: DatabaseMaintenance | DatabaseSectionError;
  /** Los últimos 90 días, del más viejo al más nuevo. */
  history: DatabaseHistoryPoint[] | DatabaseSectionError;
  /** null: menos de 7 días de historial («Hacen falta unos días de datos para calcularlo»). */
  projection: DatabaseProjection | null;
}

/* ------------------------------------------- Avisos en el celular (spec 013) -- */

/**
 * Tipos de aviso en el celular (Web Push). Los ocho primeros son del propietario del negocio y los
 * siete siguientes, del super admin (ver src/lib/constants/push.ts). `test` es el aviso de prueba:
 * siempre sale y no se puede apagar. `morning_summary` y `reminders_sent` son de la spec 021, y
 * `billing_receipt` (un propietario subió el comprobante de su mensualidad), de la spec 029;
 * `prospects_today` (la lista del día de los prospectos), de la spec 079, y `business_stalled` (un negocio
 * nuevo que sigue sin citas), de la spec 082.
 */
export type PushKind =
  | "booking"
  | "receipt"
  | "patient_confirm"
  | "patient_cancel"
  | "new_appointment"
  | "unclosed"
  | "evening_summary"
  | "morning_summary"
  /** Lista de espera (spec 047): sólo en la campana, sin push ni ntfy. */
  | "waitlist_joined"
  | "waitlist_slot"
  /** Encuesta (spec 048): una respuesta de 1 o 2 estrellas. Sólo en la campana. */
  | "survey_low"
  | "new_business"
  | "plan_request"
  | "account_security"
  | "login_attack"
  | "reminders_sent"
  | "billing_receipt"
  | "prospects_today"
  | "business_stalled"
  | "test";

/** Lo que necesita el front antes de activar los avisos (GET /api/push/config). */
export interface PushConfig {
  /** false: la API no tiene las claves del servicio de avisos (no se ofrece activarlos). */
  available: boolean;
  /** Clave pública VAPID en base64url (87 caracteres); null si no están disponibles. */
  publicKey: string | null;
  /** Los tipos del rol, en el orden de la tarjeta. */
  kinds: PushKind[];
}

/** El aparato (este navegador) con los avisos activados. La dirección y las claves nunca salen de la API. */
export interface PushDevice {
  /** Los tipos apagados en este aparato: los demás llegan (también los que se añadan en el futuro). */
  mutedKinds: PushKind[];
  createdAt: ISODateTime;
}

/* ----------------------------------------- Centro de avisos del panel (spec 014) -- */

/**
 * Los avisos de la campana del panel: los mismos tipos que en el celular, sin el aviso de prueba (R13).
 * Los ocho del negocio y los seis del super admin (ver src/lib/constants/notices.ts).
 */
export type NoticeKind = Exclude<PushKind, "test">;

/** Un aviso de la campana, ya armado para quien lo lee (con el nombre completo del paciente). */
export interface PanelNotice {
  id: string;
  kind: NoticeKind;
  /** «Nueva reserva» */
  title: string;
  /** «Mañana 16:00 · Limpieza · Juan Pérez» */
  body: string;
  /** La pantalla que abre al tocarlo: «/dashboard/calendar?date=…&appointment=…». */
  url: string;
  createdAt: ISODateTime;
  /** Esta persona ya lo leyó (cada una lleva el suyo). */
  read: boolean;
}

/** Una página de la campana o de la página «Avisos». */
export interface PanelNoticePage {
  notices: PanelNotice[];
  /** Los sin leer de esta persona (todos, no sólo los de esta página). */
  unread: number;
  /** Para «Cargar más»: el createdAt y el id del último («2026-10-15T09:12:00.000000Z|…»); null si no hay más. */
  nextCursor: string | null;
}

/* ------------------------------------------------------------------ Lista de espera (spec 047) -- */

/** La parte del día que le sirve a quien espera: mañana (antes de las 12), tarde (12 a 18) o noche (desde las 18). */
export type WaitlistDayPart = "morning" | "afternoon" | "evening";

/** Por qué salió de la lista: reservó, salió con su enlace, el equipo la quitó o la agendó, venció o el servicio o el profesional se desactivaron. */
export type WaitlistCloseReason = "booked" | "left" | "removed" | "scheduled" | "expired" | "inactive";

/** Una persona de la lista de espera, como la ve el equipo en el panel. */
export interface WaitlistEntry {
  id: string;
  serviceId: string;
  /** null: «Cualquiera». */
  professionalId: string | null;
  /** El paciente que eligió el equipo al anotarla (null: anotada desde la página o con datos nuevos). */
  clientId: string | null;
  name: string;
  email: string | null;
  phone: string;
  /** Días de la semana (0 = domingo). */
  days: DayOfWeek[];
  dayParts: WaitlistDayPart[];
  until: ISODate;
  source: "booking_page" | "dashboard";
  createdAt: ISODateTime;
}

/**
 * Lo que ve la persona en su enlace (/lista-de-espera/:token): lo que pidió y sus datos, para reservar. Cerrada
 * (salió, reservó o venció), sólo el negocio: el enlace queda en los emails y no debe seguir mostrando sus datos
 * ni lo que pidió (2026-11-15).
 */
export type PublicWaitlistEntry =
  | {
      closed: false;
      businessName: string;
      businessSlug: string;
      serviceName: string;
      /** null: «Cualquiera». */
      professionalName: string | null;
      days: DayOfWeek[];
      dayParts: WaitlistDayPart[];
      until: ISODate;
      name: string;
      email: string | null;
      phone: string;
    }
  | { closed: true; businessName: string; businessSlug: string };

/* ----------------------------------------------------------- Recordatorio de control (spec 051) -- */

/**
 * Un control: le toca volver al paciente a un servicio. Sale de su última cita Atendida de ese servicio (`appointmentId`)
 * más el «Volver en» del servicio. La hoja «Controles» de la Agenda y la ficha del paciente.
 */
export interface ControlReminder {
  /** La cita Atendida de la que sale: identifica el control. */
  appointmentId: string;
  clientId: string;
  clientName: string;
  clientPhone: string;
  serviceId: string;
  serviceName: string;
  professionalId: string;
  professionalName: string;
  /** La fecha de esa cita. */
  lastDate: ISODate;
  /** Cuándo le toca volver. */
  dueOn: ISODate;
  /** Cuándo se le escribió el email (null: todavía no). */
  emailedAt: ISODateTime | null;
}

/** Lo que ve el paciente en /recordatorio/:token, para no recibir más recordatorios de control de ese negocio. */
export interface PublicControlReminder {
  businessName: string;
  /** Ya pidió no recibirlos. */
  optedOut: boolean;
}

/* ------------------------------------------------------- Encuesta después de la cita (spec 048) -- */

/**
 * Lo que ve el paciente en /encuesta/:token. `status`: abierta, ya respondida o cerrada (pasaron 14 días). La cita
 * (el servicio, con quién y la fecha) sólo mientras está abierta: el enlace queda en el email (2026-11-15).
 */
export type PublicSurvey =
  | {
      status: "open";
      businessName: string;
      professionalName: string;
      serviceName: string;
      /** La fecha de la cita. */
      date: ISODate;
      /** El nombre de pila del paciente, para saludarlo. */
      firstName: string;
      rating: null;
    }
  /** Ya respondió: sus estrellas. */
  | { status: "answered"; businessName: string; firstName: string; rating: number }
  | { status: "expired"; businessName: string };

/** Una respuesta, como la ve el equipo en Reportes y en la ficha del paciente. */
export interface SurveyResponse {
  id: string;
  appointmentId: string;
  appointmentDate: ISODate;
  answeredAt: ISODateTime;
  clientId: string;
  clientName: string;
  professionalId: string;
  professionalName: string;
  serviceName: string;
  rating: number;
  comment: string;
}

/** Las opiniones de un periodo: el promedio (null sin respuestas), cuántas, cuántas de cada estrella y las últimas. */
export interface SurveySummary {
  average: number | null;
  count: number;
  /** Cuántas respuestas de 1, 2, 3, 4 y 5 estrellas (en ese orden). */
  byRating: [number, number, number, number, number];
  /** Las más recientes primero, hasta 50. */
  responses: SurveyResponse[];
}

/** Una respuesta de encuestas.xlsx (spec 048). */
export interface DataExportSurvey {
  id: string;
  appointmentDate: ISODate;
  client: string;
  professional: string;
  service: string;
  rating: number;
  comment: string;
  answeredAt: ISODateTime;
}

/* ------------------------------------------------------- Tarjeta de fidelización (spec 052) -- */

/** Las redes del negocio: el enlace de cada una ('' = no la tiene). */
export interface SocialLinks {
  facebook: string;
  instagram: string;
  tiktok: string;
}

/** El ícono del sello que elige el negocio (se dibuja en cada casilla ganada). */
export type StampIcon =
  | "tooth"
  | "brain"
  | "heart"
  | "leaf"
  | "scissors"
  | "sparkles"
  | "hand"
  | "droplet"
  | "smile"
  | "star"
  | "paw"
  | "stethoscope"
  | "dumbbell";

/** Al ganar el último beneficio: seguir sumando sellos o empezar una tarjeta nueva (y subir de nivel). */
export type LoyaltyAfterLast = "keep" | "restart";

export type LoyaltyBenefitKind = "percent" | "fixed" | "free_appointment" | "free_service" | "custom";

/** «Vencida» se calcula con `expiresAt`; «Bloqueada» no es una recompensa (es un beneficio que aún no alcanza). */
export type LoyaltyRewardStatus = "available" | "redeemed" | "expired" | "voided";

/** El nivel: la tarjeta 1 es Clásica, la 2 Plata y de la 3 en adelante Oro. */
export type LoyaltyLevel = "classic" | "silver" | "gold";

/** El programa del negocio (uno por negocio). Apagado (`enabled` false) no suma sellos. */
export interface LoyaltyProgram {
  enabled: boolean;
  /** Desde cuándo suman las citas Atendidas (null: apagado). */
  enabledAt: ISODateTime | null;
  name: string;
  description: string;
  stampIcon: StampIcon;
  afterLast: LoyaltyAfterLast;
}

/** Un beneficio: lo que gana el paciente al llegar a `visitsRequired` citas Atendidas. */
export interface LoyaltyBenefit {
  id: string;
  name: string;
  description: string;
  visitsRequired: number;
  kind: LoyaltyBenefitKind;
  /** Porcentaje (1 a 100) o valor fijo; null en los demás tipos. */
  value: number | null;
  /** El servicio de «Servicio gratis» (null en los demás o si se borró el servicio). */
  serviceId: string | null;
  serviceName: string | null;
  conditions: string;
  /** Vence a los N días de desbloquearse (null: no vence). */
  validDays: number | null;
  isActive: boolean;
  /** Cuántas recompensas salieron de él: con alguna, «Eliminar» lo archiva. */
  timesWon: number;
}

/** Una recompensa ganada, con la copia del beneficio tal como era al desbloquearse. */
export interface LoyaltyReward {
  id: string;
  clientId: string;
  clientName: string;
  benefitId: string;
  cardNumber: number;
  name: string;
  description: string;
  kind: LoyaltyBenefitKind;
  value: number | null;
  serviceName: string;
  /** El servicio de «Servicio gratis» (null en los demás tipos o si se borró): el canje sólo vale en una cita de ese servicio. */
  serviceId: string | null;
  conditions: string;
  visitsRequired: number;
  code: string;
  unlockedAt: ISODateTime;
  expiresAt: ISODateTime | null;
  status: LoyaltyRewardStatus;
  redeemedAt: ISODateTime | null;
  redeemedByName: string | null;
  redeemedAppointmentId: string | null;
  voidedAt: ISODateTime | null;
  voidedReason: string | null;
}

/** El próximo premio de una tarjeta: el beneficio activo siguiente y cuántas citas faltan. */
export interface LoyaltyNext {
  benefitId: string;
  name: string;
  visitsRequired: number;
  missing: number;
}

/** La tarjeta de un paciente en el negocio, como la ve el equipo («Pacientes» de Fidelización). */
export interface LoyaltyMember {
  clientId: string;
  clientName: string;
  clientPhone: string;
  cardNumber: number;
  level: LoyaltyLevel;
  /** Sellos de la tarjeta actual. */
  stamps: number;
  /** Sellos de todas sus tarjetas. */
  totalStamps: number;
  next: LoyaltyNext | null;
  availableRewards: number;
  /** Tiene cuenta de paciente unida a esta ficha. */
  hasAccount: boolean;
}

/** El bloque «Tarjeta de fidelización» de la ficha: el programa, la tarjeta del paciente y sus recompensas. */
export interface ClientLoyalty {
  program: LoyaltyProgram;
  /** null: todavía no tiene sellos ni cuenta unida en este negocio. */
  card: LoyaltyMember | null;
  rewards: LoyaltyReward[];
  /**
   * La cuenta de paciente de esta ficha: «linked», unida; «pending», hay una cuenta con el teléfono de la ficha que
   * todavía no se unió (falta escanear su QR); «elsewhere», la cuenta de ese teléfono está unida a otra ficha de este
   * negocio (un teléfono compartido); «none», no hay cuenta con su teléfono.
   */
  account: "linked" | "pending" | "elsewhere" | "none";
}

/** Las cifras de «Fidelización». */
export interface LoyaltySummary {
  participants: number;
  stamps: number;
  available: number;
  redeemed: number;
  expired: number;
}

/* -- La cuenta del paciente (spec 052): aparte de la del equipo; ve sólo sus tarjetas. -- */

export interface PatientAccount {
  id: string;
  name: string;
  /** +593…: con él entra. */
  phone: string;
  /** El QR: `${origen}/q/${qrToken}`. */
  qrToken: string;
  /** El último cambio de contraseña con un enlace del consultorio (el aviso al entrar). */
  passwordReset: { businessName: string; at: ISODateTime } | null;
  createdAt: ISODateTime;
}

/** Una recompensa como la ve el paciente. */
export interface PatientReward {
  id: string;
  name: string;
  description: string;
  conditions: string;
  visitsRequired: number;
  code: string;
  status: LoyaltyRewardStatus;
  unlockedAt: ISODateTime;
  expiresAt: ISODateTime | null;
  redeemedAt: ISODateTime | null;
}

/** La tarjeta de un negocio, como la ve el paciente en «Mi tarjeta». */
export interface PatientCard {
  business: {
    id: string;
    name: string;
    slug: string;
    logoUrl: string | null;
    brandColors: BrandColors | null;
    socialLinks: SocialLinks;
    timezone: string;
  };
  program: Pick<LoyaltyProgram, "name" | "description" | "stampIcon" | "afterLast">;
  level: LoyaltyLevel;
  cardNumber: number;
  /** Sellos de la tarjeta actual. */
  stamps: number;
  /** Las casillas: hasta el último beneficio activo (5 como mínimo). */
  slots: number;
  /** Los beneficios activos, de menos a más citas. */
  benefits: Pick<LoyaltyBenefit, "visitsRequired" | "name" | "description" | "conditions" | "validDays">[];
  next: LoyaltyNext | null;
  rewards: PatientReward[];
  /** Sus visitas que sumaron (las más recientes primero, hasta 50). */
  visits: { date: ISODate; serviceName: string }[];
}

/** Una cita de hoy que se puede marcar con el QR. */
export interface ScanAppointment {
  id: string;
  clientId: string;
  clientName: string;
  serviceName: string;
  professionalName: string;
  startTime: TimeString;
  status: AppointmentStatus;
  /**
   * El teléfono de la ficha es el de la cuenta (normalizado): la señal para elegir quién es al unir. El nombre no
   * sirve: lo escribe el dueño de la cuenta (revisión de seguridad de la spec 052).
   */
  phoneMatches: boolean;
  /** Es una sesión con varios pacientes: escanear a uno no la marca sola (se marca para todos con el botón). */
  withOthers: boolean;
  /**
   * Al escanear, queda Atendida sola si es la única así: pendiente o confirmada, de un solo paciente y desde una hora
   * antes de su inicio (decisión del dueño, 2026-11-16). Las demás, con «Marcar como atendida».
   */
  completesOnScan: boolean;
}

/**
 * La invitación del consultorio a su tarjeta (el QR para sus pacientes, /mi-tarjeta?consultorio=<slug>): su nombre,
 * su logo y sus colores para la página de entrar, y el nombre del programa si está encendido.
 */
export interface PatientInvite {
  name: string;
  logoUrl: string | null;
  brandColors: BrandColors | null;
  programName: string | null;
}

/** Una ficha del negocio con el mismo teléfono que la cuenta escaneada: se une sin cita de hoy. */
export interface ScanClient {
  clientId: string;
  clientName: string;
  /** Los 4 últimos caracteres de su cédula, para comprobar que es la persona (null: sin cédula). */
  documentEnd: string | null;
  /** La ficha ya está unida a otra cuenta: no se puede elegir. */
  linkedToOther: boolean;
  /** Una ficha inactiva no suma sellos: hay que activarla antes de unirla. */
  isActive: boolean;
}

/**
 * Lo que devuelve «Escanear»: si la cuenta todavía no está unida en el negocio, su nombre, las fichas con su mismo
 * teléfono y las citas de hoy para elegir quién es; si ya está unida, el paciente y sus citas de hoy. Al escanear (o
 * al unir), su única cita de hoy pendiente o confirmada queda atendida sola: `completedNow` (pedido del dueño).
 */
export type ScanResult =
  | {
      status: "unlinked";
      accountName: string;
      /** Los 4 últimos dígitos del teléfono de la cuenta, para comparar con la ficha. */
      accountPhoneEnd: string;
      phoneClients: ScanClient[];
      appointments: ScanAppointment[];
    }
  | {
      status: "linked";
      clientId: string;
      clientName: string;
      appointments: ScanAppointment[];
      /** La cita que este escaneo acaba de marcar como atendida (null: ninguna). */
      completedNow: ScanAppointment | null;
    };

/** El enlace de un solo uso para que el paciente cree otra contraseña, con el teléfono para el WhatsApp. */
export interface PatientResetLink {
  url: string;
  phone: string;
  expiresAt: ISODateTime;
}

/* ------------------------------------------- Recordatorios por WhatsApp (spec 060) -- */

/**
 * El número de Agenda360: «connected» (puede enviar), «disconnected» (el servidor no responde o WhatsApp cerró la
 * sesión) o «unconfigured» (faltan las claves del servidor). Lo comprueba el cron en cada pasada.
 */
export type WhatsAppState = "unconfigured" | "connected" | "disconnected";

/** El estado del número para el panel del super admin. */
export interface WhatsAppStatus {
  state: WhatsAppState;
  /** El número conectado («+593…»); "" si aún no se conoce. */
  number: string;
  /** La última vez que el cron lo comprobó; null si nunca. */
  checkedAt: ISODateTime | null;
  /** El último recordatorio enviado; null si ninguno. */
  lastSentAt: ISODateTime | null;
  /** Recordatorios enviados hoy (día de Ecuador) y el tope diario. */
  sentToday: number;
  dailyLimit: number;
  /** Negocios habilitados por el super admin. */
  enabledBusinesses: number;
}

/* ---------------------------------------- Avisos por WhatsApp al equipo (spec 071) -- */

/**
 * El chip del equipo: sin vincular; vinculación pedida (la hace la pasada siguiente del cron); con el código en
 * pantalla; vinculado; desvinculación pedida; o WhatsApp lo desvinculó por su cuenta.
 */
export type WhatsAppTeamState = "unlinked" | "link_requested" | "pairing" | "linked" | "unlink_requested" | "logged_out";

/** El WhatsApp del equipo para el panel del super admin. */
export interface WhatsAppTeamStatus {
  state: WhatsAppTeamState;
  /** El número del chip («+593…»); "" si no hay. */
  phone: string;
  /** «ABCD-1234» mientras se puede escribir en el celular; null en otro momento. */
  pairingCode: string | null;
  pairingExpiresAt: ISODateTime | null;
  requestedAt: ISODateTime | null;
  linkedAt: ISODateTime | null;
  /** La última vez que el cron se conectó. */
  lastPassAt: ISODateTime | null;
  /** Por qué terminó mal lo último: «codigo_vencido», «sin_conexion», «sesion_cerrada»… null si nada. */
  lastError: string | null;
  /** Mensajes en cola, enviados hoy (día de Ecuador) y el tope diario. */
  pending: number;
  sentToday: number;
  dailyLimit: number;
  lastSentAt: ISODateTime | null;
  /** Negocios habilitados por el super admin y números que respondieron BAJA. */
  enabledBusinesses: number;
  optedOut: number;
}

/** GET /api/admin/whatsapp-team/days (spec 081): los mensajes del chip este mes, en la hora de Ecuador. Al empezar el siguiente, se borran. */
export interface WhatsAppTeamMonth {
  /** Del día 1 a hoy. */
  days: { date: ISODate; sent: number; failed: number; received: number }[];
  /** A cuántos profesionales les llegó algo y cuántos de ellos respondieron. */
  reached: number;
  replied: number;
}

/** Un mensaje del chat con un profesional en /admin → WhatsApp (spec 074). */
export interface WhatsAppTeamMessage {
  id: string;
  /** Lo que envió el chip («out») o lo que respondió el profesional («in»). */
  direction: "out" | "in";
  kind: "notice" | "agenda" | "reminder" | "reply" | "received" | "closing";
  /**
   * El tipo de aviso («new_booking»…) o de respuesta («baja»…); «media» si llegó un archivo, que no se guarda. Del cierre
   * del día (spec 077), «header» (el de entrada) o «appointment» (el de cada cita, con botones).
   */
  notice: string | null;
  /** El texto con el formato de WhatsApp (*negrita*). null: uno de antes de la spec 074, o que ya no va a salir. */
  text: string | null;
  status: "pending" | "sent" | "failed" | "skipped" | "received";
  /** Por qué no salió: «sin_whatsapp», «baja», «viejo»… */
  reason: string | null;
  /** Los botones que lleva, en su orden (sólo el cierre del día). */
  buttons: string[] | null;
  /** Cuándo salió o se escribió; en cola, cuándo se puso. */
  at: ISODateTime;
}

/** El chat con una agenda: el profesional, a dónde le llega y su último mensaje. */
export interface WhatsAppTeamChat {
  professionalId: string;
  professionalName: string;
  avatarUrl: string | null;
  businessId: string;
  businessName: string;
  /** Tapado («+593•••••••30»); null si no hay a dónde enviarle. */
  phone: string | null;
  /** Va al teléfono del negocio: la agenda no tiene cuenta o su cuenta no tiene celular. */
  toBusinessPhone: boolean;
  /** Su negocio tiene los avisos encendidos. */
  enabled: boolean;
  /** Ese número respondió BAJA. */
  optedOut: boolean;
  last: WhatsAppTeamMessage | null;
}

/** La conversación, del más viejo al más nuevo. `truncated`: hay más viejos que no se muestran. */
export interface WhatsAppTeamConversation {
  chat: WhatsAppTeamChat;
  messages: WhatsAppTeamMessage[];
  truncated: boolean;
}

/* ---------------------------------------- Prospectos (spec 075) -- */

/** El Excel de los prospectos como está guardado: `version` identifica lo que se leyó, para no pisar cambios más nuevos. */
export interface ProspectsFile {
  source: "excel";
  version: string;
  /** El .xlsx en base64. */
  content: string;
}

/** Los datos de un prospecto como textos; `nextDate`, un día ISO o null. La especialidad («type») va aparte. */
export interface ProspectValues {
  name: string;
  zone: string;
  phone: string;
  website: string;
  status: string;
  nextStep: string;
  nextDate: string | null;
  notes: string;
}

/** La hoja de Google (spec 076): una pestaña por especialidad y el historial, como están ahora. */
export interface ProspectsSheet {
  source: "sheet";
  /** Para abrirla en Google. */
  url: string;
  /** Tiene pegado un código anterior: funciona, pero su lista de estados no cambia sola (spec 078). */
  outdated: boolean;
  tabs: { type: string; prospects: ProspectValues[] }[];
  history: { date: string; name: string; what: string; detail: string }[];
}

/**
 * Un cambio por lo que significa, no por su celda: agregar un negocio, cambiar los datos de uno (se busca por su nombre) o
 * anotar en el historial. Sirve igual para la hoja de Google y para el Excel.
 */
export type ProspectOp =
  | { op: "add"; type: string; values: ProspectValues }
  | { op: "set"; type: string; name: string; values: Partial<Pick<ProspectValues, "status" | "nextStep" | "nextDate" | "notes">> }
  | { op: "log"; date: ISODate; name: string; what: string; detail: string };

/** Un estado de los prospectos (spec 078). Van en el orden en que avanza un negocio: un contacto nunca lo hace retroceder. */
export interface ProspectStatusOption {
  name: string;
  /** El color de su celda en la hoja y en el Excel («#dbeafe»); null: sin color. */
  color: string | null;
  /** Se resalta en la lista del panel. */
  highlighted: boolean;
  /** Ya no hay nada que hacer con ellos: van al final y sus fechas no avisan. */
  closed: boolean;
  /** Quien llega aquí respondió: cuenta en las gráficas (spec 081). Sin elegirlo, lo deduce `countsAsReply`. */
  replied?: boolean;
  /** Lo que sigue y en cuántos días: se pone solo. null: nada. */
  followUp: { step: string; days: number } | null;
  /** Borradores por orden de uso. Sin ellos se escribe a mano. */
  followUpMessages?: string[];
}

/** Lo que el dueño configura de los prospectos (spec 078). Está en la base; el código no trae ninguna lista. */
export interface ProspectOptions {
  statuses: ProspectStatusOption[];
  /** El de quien entra a la lista. */
  initialStatus: string;
  /** Al escribirle por WhatsApp: cómo se anota y a qué estado avanza. */
  wrote: { name: string; status: string };
  /** «Qué pasó» al anotar algo, y a qué estado avanza; null: sólo se anota. */
  noteKinds: { name: string; status: string | null }[];
  /** De la que más importa a la que menos. */
  priorities: string[];
  /** El primer mensaje. Vale el primero cuya especialidad contiene una de sus palabras; el que no tiene palabras, para las demás. */
  messages: { name: string; words: string[]; text: string }[];
  /** La lista del día (spec 079). Falta sólo en lo que manda una pestaña abierta desde antes. */
  daily?: ProspectDaily;
}

/** La lista del día de los prospectos y su aviso de la mañana (spec 079). */
export interface ProspectDaily {
  /** A cuántos escribirles en un día, como mucho. */
  limit: number;
  /** De ésos, los lugares reservados para quienes faltan por contactar: tampoco entran más. */
  maxNew: number;
  /** Avisar en el celular. */
  notify: boolean;
  /** La hora del aviso, en la de Ecuador. */
  time: TimeString;
  /** Los días del aviso; 0 es domingo. */
  days: DayOfWeek[];
}

/** Lo que ve el propietario en sus ajustes de avisos. */
export interface WhatsAppSummary {
  /** El super admin habilitó el negocio. */
  enabled: boolean;
  state: WhatsAppState;
  /** Pacientes activos que aceptaron. */
  consenting: number;
}

/** Un WhatsApp de la lista del negocio (junto a los emails enviados). */
export interface WhatsAppMessage {
  id: string;
  createdAt: ISODateTime;
  sentAt: ISODateTime | null;
  /** El paciente; null en una respuesta a quien no es paciente del negocio. */
  clientName: string | null;
  /** Un recordatorio, la confirmación de una baja o la respuesta automática. */
  kind: "reminder" | "opt_out" | "auto_reply";
  status: "pending" | "sent" | "failed" | "skipped";
  /** Por qué no salió; null si salió o sigue en cola. */
  reason: "no_whatsapp" | "expired" | "cancelled" | "rescheduled" | "consent_removed" | "disabled" | null;
}

/* ------------------------------------- Avisos por Telegram al profesional y su calendario (spec 062) -- */

/** El chat de Telegram unido a la ficha de un profesional en un negocio. */
export interface TelegramLink {
  /** El nombre que muestra Telegram, para reconocer la cuenta («Conectado como …»); "" si Telegram no lo dio. */
  telegramName: string;
  linkedAt: ISODateTime;
}

/**
 * La agenda de un profesional en el calendario del celular: una suscripción con un enlace secreto, que se puede
 * cambiar. Sólo lleva sus citas no canceladas, con el paciente a medias.
 */
export interface CalendarFeed {
  /** La página que la agrega según el aparato: `<app>/calendario/<token>`. */
  pageUrl: string;
  /** `webcal://…/api/calendar/<token>.ics`: el iPhone la abre directo en el Calendario. */
  webcalUrl: string;
  /** La última vez que un calendario la leyó (se anota como mucho una vez por hora); null: nunca. */
  readAt: ISODateTime | null;
}

/** GET …/professionals/:professionalId/telegram: el propio profesional o quien tenga `professionals.manage`. */
export interface TelegramStatus {
  /** false: faltan las claves del bot en la API y no se puede vincular (el calendario funciona igual). */
  configured: boolean;
  /** El usuario del bot, sin «@»; null sin configurar. */
  botUsername: string | null;
  /** null: sin conectar. */
  link: TelegramLink | null;
  /** El enlace se crea la primera vez que se pide el estado. */
  calendar: CalendarFeed;
}

/** El código para vincular: de un solo uso y por 15 minutos, dentro del enlace al bot (para el QR y «Abrir Telegram»). */
export interface TelegramLinkCode {
  /** `https://t.me/<bot>?start=<código>`. */
  deepLink: string;
  expiresAt: ISODateTime;
}

/** GET /api/public/calendar/:token: lo que necesita la página /calendario/:token, sin sesión. */
export interface PublicCalendarFeed {
  /** «Agenda360 · <negocio>». */
  calendarName: string;
  webcalUrl: string;
  /** Agrega la suscripción en Google Calendar (Android y computadora). */
  googleUrl: string;
}
