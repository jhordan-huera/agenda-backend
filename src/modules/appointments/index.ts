/**
 * Citas: la agenda del panel, crear y editar una cita, sus cambios de estado, la llegada a la sala de espera, «Por
 * cerrar» (spec 018), las citas con varios pacientes (spec 004) y las que se repiten (spec 011).
 *
 * Ofrece:
 * - sus rutas (`appointmentRoutes`);
 * - `changeAppointmentStatus`, el cambio de estado con sus avisos y su actividad («Escanear», spec 052);
 * - `cancelFromPatientLink` y `PATIENT_LINK_ACTOR`: lo que hace el paciente desde «Tu cita» (spec 010) y cómo lo
 *   nombra la actividad (también la encuesta, la lista de espera y el recordatorio de control);
 * - `saveExtraClients`, los otros pacientes de la cita, que usa la reserva online de un servicio en pareja;
 * - `WITHOUT_NOTICE`, el final del resumen de un cambio hecho sin avisar al paciente, que lee el aviso de ntfy.
 *
 * Depende de: la base común, los horarios y, por ahora sin módulo, las agendas, los emails, la fidelización, los avisos
 * en el celular y las invitaciones de calendario.
 */
export { saveExtraClients } from "./appointment-clients.ts";
export { cancelFromPatientLink, changeAppointmentStatus, PATIENT_LINK_ACTOR, WITHOUT_NOTICE } from "./appointment-status.ts";
export { appointmentRoutes } from "./routes.ts";
