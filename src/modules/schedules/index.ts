/**
 * Horarios: el horario semanal de cada agenda y los bloqueos (vacaciones, feriados, una tarde libre).
 *
 * Ofrece: sus rutas (`scheduleRoutes`) y `listSchedules`, que usan la reserva online, la lista de espera y las citas que
 * se repiten para saber qué horas están libres.
 * Depende de: la base común y, por ahora sin módulo, las agendas (`professional-service`).
 */
export { listSchedules } from "./schedule-service.ts";
export { scheduleRoutes } from "./routes.ts";
