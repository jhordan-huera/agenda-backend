// Copia de agenda-front/src/lib/validations/fields.ts: mantener ambos archivos iguales (sólo cambian las rutas de import).
import { z } from "zod";
import { normalizeDocumentId } from "../identity.ts";

const TIME_REGEX = /^([01]\d|2[0-3]):[0-5]\d$/;
const DATE_REGEX = /^\d{4}-\d{2}-\d{2}$/;

/** Saneamiento: elimina caracteres de control invisibles que no aportan nada a un texto. */
export const stripControlChars = (value: string) =>
  // eslint-disable-next-line no-control-regex
  value.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, "");

export const requiredText = (label: string, min = 2, max = 120) =>
  z
    .string()
    .transform(stripControlChars)
    .pipe(
      z
        .string()
        .trim()
        .min(1, `${label} es obligatorio`)
        .min(min, `${label} es demasiado corto`)
        .max(max, `${label} es demasiado largo`),
    );

/**
 * Nombre de una persona escrito por el público (reserva online y registro). Sale en los emails que
 * la plataforma envía a otras direcciones («Hola Ana:», «Ana reservó para ti…»), así que sólo admite
 * un nombre: sin saltos de línea, emails ni enlaces que conviertan ese email en un mensaje ajeno.
 */
// El dominio va acotado a 63 caracteres (lo más largo de una parte de un dominio): con `+` sin tope, un
// texto como «a-a-a-…» tardaba el cuadrado de su largo y bloqueaba la API (2026-11-14).
const LINK_PATTERNS = [/@/, /:\/\//, /\bwww\./i, /\b[\p{L}\d-]{1,63}\.(com|net|org|ec|io|app|co|me|info|online|site|xyz|ly|link|biz|store|shop)\b/iu];
const NOT_A_NAME = [/[\r\n]/, ...LINK_PATTERNS];
const hasLink = (value: string) => LINK_PATTERNS.some((pattern) => pattern.test(value));
const PERSON_NAME_MAX = 120;
export const personNameField = (label: string) =>
  requiredText(label, 2, PERSON_NAME_MAX).refine(
    // Zod sigue validando aunque el texto pase del máximo: uno demasiado largo ya es inválido y no se revisa.
    (value) => value.length > PERSON_NAME_MAX || !NOT_A_NAME.some((pattern) => pattern.test(value)),
    `${label}: escribe sólo el nombre, sin enlaces ni emails`,
  );

export const optionalText = (max: number) =>
  z.string().transform(stripControlChars).pipe(z.string().trim().max(max, `Máximo ${max} caracteres`));

export const moneyField = z.coerce
  .number<string | number>("Ingresa un precio")
  .min(0, "El precio no puede ser negativo")
  .max(100_000, "Precio demasiado alto");

/**
 * Precio que hay que indicar: vacío no cuenta como $0 (z.coerce convierte "" en 0). Los números
 * (lo que llega a la API) pasan igual que con moneyField.
 */
export const requiredMoneyField = z
  .custom<string | number>(
    (value) => typeof value === "number" || (typeof value === "string" && value.trim() !== ""),
    "Escribe el precio",
  )
  .pipe(moneyField);

export const emailField = z.string().trim().toLowerCase().pipe(z.email("Ingresa un email válido"));

export const optionalEmailField = z
  .string()
  .trim()
  .toLowerCase()
  .refine((value) => value === "" || z.email().safeParse(value).success, "Ingresa un email válido");

/**
 * Lo que el iPhone mete al pegar o autocompletar un teléfono (desde Contactos o WhatsApp): marcas
 * invisibles de dirección del texto («099 000 1122» entre U+202A y U+202C), guiones y espacios
 * especiales. Se quitan o se cambian por los normales: así no da «Ingresa un teléfono válido» a un
 * número correcto (2026-10-29).
 */
const cleanPhone = (value: string) =>
  value
    .replace(/\p{Cf}/gu, "")
    .replace(/[‐-―−]/g, "-")
    .replace(/[   ]/g, " ");

/** Teléfono opcional: vacío o con formato válido (el obligatorio es requiredPhoneField). */
export const phoneField = z
  .string()
  .transform(cleanPhone)
  .pipe(z.string().trim().refine((value) => value === "" || /^[+\d][\d\s()-]{6,19}$/.test(value), "Ingresa un teléfono válido"));

export const timeField = z.string().regex(TIME_REGEX, "Hora inválida");

const ONLY_DIGITS_MESSAGE = "Escribe sólo números, sin letras ni guiones";

/**
 * Cédula, pasaporte o documento de cualquier país: de 5 a 20 letras y números (spec 038). Es lo que
 * admite la base (clients_document_id_check).
 */
const DOCUMENT_CHARS_MESSAGE = "Escribe sólo letras y números, sin espacios ni guiones";
const DOCUMENT_ID_REGEX = /^[A-Z0-9]{5,20}$/;

/** Documento (normalizado: en mayúsculas y sin espacios, puntos ni guiones). */
export const documentIdField = z
  .string({ error: "Ingresa tu número de cédula" })
  .transform(normalizeDocumentId)
  .pipe(
    z
      .string()
      .min(1, "Ingresa tu número de cédula")
      .regex(/^[A-Z0-9]*$/, DOCUMENT_CHARS_MESSAGE)
      .regex(DOCUMENT_ID_REGEX, "Ingresa un número de cédula válido"),
  );

/** Igual que documentIdField, pero puede quedar vacío (clientes antiguos sin cédula). */
export const optionalDocumentIdField = z
  .string()
  .default("")
  .transform(normalizeDocumentId)
  .refine((value) => /^[A-Z0-9]*$/.test(value), DOCUMENT_CHARS_MESSAGE)
  .refine((value) => value === "" || DOCUMENT_ID_REGEX.test(value), "Ingresa un número de cédula válido");

/** Documento opcional sin mínimo de largo (antecedentes de la historia clínica). */
export const optionalDocumentField = z
  .string()
  .trim()
  .transform(normalizeDocumentId)
  .pipe(z.string().max(20, "Máximo 20 caracteres").regex(/^[A-Z0-9]*$/, DOCUMENT_CHARS_MESSAGE));

/** Sólo números, opcional (la cédula o el RUC del titular de una cuenta bancaria). */
export const optionalDigitsField = z.string().trim().max(20, "Máximo 20 dígitos").regex(/^\d*$/, ONLY_DIGITS_MESSAGE);

/** Teléfono obligatorio (reservas online). */
export const requiredPhoneField = z
  // Sin el campo (un formulario viejo, spec 073) responde lo mismo que vacío.
  .string({ error: "El teléfono es obligatorio" })
  .transform(cleanPhone)
  .pipe(z.string().trim().min(1, "El teléfono es obligatorio").regex(/^[+\d][\d\s()-]{6,19}$/, "Ingresa un teléfono válido"));

/**
 * El teléfono en un solo formato, +<código de país><número> (spec 052: con él entra el paciente). «0991234567»,
 * «099 123 4567» y «+593 99 123 4567» son el mismo. Sin prefijo, el del país (Ecuador, 593). null si no es un teléfono.
 */
export function normalizePhone(phone: string, callingCode = "593"): string | null {
  const trimmed = phone.trim();
  const digits = trimmed.replace(/\D/g, "");
  let full: string;
  if (trimmed.startsWith("+")) full = digits;
  else if (digits.startsWith("00")) full = digits.slice(2);
  else if (digits.startsWith(callingCode) && digits.length > 10) full = digits;
  else full = callingCode + digits.replace(/^0+/, "");
  // «+593 099…»: el 0 del número local no va después del código del país (como en comparablePhone).
  if (full.startsWith(callingCode)) full = callingCode + full.slice(callingCode.length).replace(/^0+/, "");
  return /^[1-9]\d{7,14}$/.test(full) ? `+${full}` : null;
}

/** El teléfono con el que entra el paciente, ya normalizado (+593…). */
export const patientPhoneField = z
  .string({ error: "Escribe tu teléfono" })
  .max(30, "Ingresa un teléfono válido")
  .transform((value, ctx) => {
    const phone = normalizePhone(value);
    if (!phone) {
      ctx.addIssue({ code: "custom", message: "Ingresa un teléfono válido, por ejemplo 0991234567" });
      return z.NEVER;
    }
    return phone;
  });

/** Contraseña de una cuenta (bcrypt sólo usa los primeros 72 bytes). */
export const passwordField = z
  .string({ error: "Escribe una contraseña" })
  .min(8, "La contraseña debe tener al menos 8 caracteres")
  .max(72, "La contraseña es demasiado larga");

/** Dirección de una cita a domicilio (las coordenadas vienen del mapa). */
export const homeVisitSchema = z.object({
  address: requiredText("La dirección", 5, 200),
  reference: optionalText(200),
  lat: z.number().min(-90).max(90).nullable(),
  lng: z.number().min(-180).max(180).nullable(),
});

/**
 * La misma dirección, escrita por el público en la página de reservas: sale en el email que va a la dirección que
 * escribió quien reserva, así que no admite enlaces ni emails (si no, cualquiera mandaba enlaces desde el Gmail del
 * negocio, 2026-11-15). El lugar exacto se marca en el mapa. En el panel el equipo sí puede pegar un enlace.
 */
const ADDRESS_MAX = 200;
export const publicHomeVisitSchema = homeVisitSchema.extend({
  address: requiredText("La dirección", 5, ADDRESS_MAX).refine(
    (value) => value.length > ADDRESS_MAX || !hasLink(value),
    "La dirección: escríbela sin enlaces ni emails (el lugar exacto se marca en el mapa)",
  ),
  reference: optionalText(ADDRESS_MAX).refine((value) => value.length > ADDRESS_MAX || !hasLink(value), "La referencia: escríbela sin enlaces ni emails"),
});
export const dateField = z.string().regex(DATE_REGEX, "Selecciona una fecha");
