// Copia de agenda-front/src/lib/validations/booking.ts: mantener ambos archivos iguales (sólo cambian las rutas de import).
import { z } from "zod";
import { dateField, documentIdField, emailField, optionalText, personNameField, publicHomeVisitSchema, requiredPhoneField, timeField } from "./fields.ts";

/**
 * Otra persona de una sesión en pareja o en familia (servicio de 2 o 3 personas): los mismos datos
 * que quien reserva, y la API la reconoce por su cédula con la misma regla.
 */
export const bookingPersonSchema = z.object({
  documentId: documentIdField,
  name: personNameField("Su nombre"),
  email: emailField,
  phone: requiredPhoneField,
});

/**
 * Reserva desde la página pública. El paciente escribe siempre su cédula, nombre, email y teléfono:
 * la página no dice si la cédula ya es de un cliente del negocio. Si lo es, la API sólo une la
 * reserva a esa ficha cuando coincide el email guardado (el teléfono solo no basta, spec 050); si no,
 * la reserva sale igual y queda «Por verificar» para que el negocio la revise. En un servicio para varias
 * personas, quien reserva es el paciente principal y las demás van en `extraPatients`.
 */
export const publicBookingSchema = z
  .object({
    serviceId: z.string().min(1, "Selecciona un servicio"),
    date: dateField,
    startTime: timeField,
    documentId: documentIdField,
    name: personNameField("Tu nombre"),
    email: emailField,
    phone: requiredPhoneField,
    /** Las demás personas de la sesión (servicio de 2 o 3 personas); [] en una cita individual. */
    extraPatients: z.array(bookingPersonSchema).max(2, "Una sesión puede tener como máximo 3 personas.").default([]),
    notes: optionalText(500),
    /** null = cita en el local (o virtual). A domicilio, la ubicación exacta marcada en el mapa es obligatoria. */
    homeVisit: publicHomeVisitSchema.nullable().default(null),
    /** Por videollamada. */
    isVirtual: z.boolean().default(false),
    /** Con quién se atiende; null: el primer profesional libre a esa hora. */
    professionalId: z.string().nullable().default(null),
    /**
     * La casilla «Recordarme la cita por WhatsApp» (spec 060), sin marcar de fábrica. Vale para quien reserva y
     * sólo si su ficha tiene el teléfono que escribió (ver acceptFromBooking en el backend).
     */
    whatsappReminders: z.boolean().default(false),
  })
  .refine((data) => !data.homeVisit || (data.homeVisit.lat !== null && data.homeVisit.lng !== null), {
    path: ["homeVisit", "lat"],
    message: "Marca tu ubicación en el mapa",
  })
  .refine((data) => !(data.isVirtual && data.homeVisit), { path: ["isVirtual"], message: "Una cita virtual no es a domicilio" })
  .superRefine((data, ctx) => {
    const seen = new Set([data.documentId]);
    data.extraPatients.forEach((person, index) => {
      if (seen.has(person.documentId)) {
        ctx.addIssue({ code: "custom", path: ["extraPatients", index, "documentId"], message: "Cada persona debe tener su propia cédula." });
      }
      seen.add(person.documentId);
    });
  });

/**
 * Búsqueda por cédula de las versiones anteriores de la página pública. La API la sigue aceptando
 * (una página abierta o guardada sin conexión aún la usa), pero ya no dice si la cédula es de un cliente.
 */
export const clientLookupSchema = z.object({ documentId: documentIdField });

export type PublicBookingInput = z.infer<typeof publicBookingSchema>;
export type BookingPerson = z.infer<typeof bookingPersonSchema>;
