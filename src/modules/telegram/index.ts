/**
 * Telegram: los avisos de la agenda al profesional por el bot de Agenda360 (spec 062) y su agenda en el calendario del
 * celular. Cada profesional se conecta desde el panel con un código de un solo uso; le llegan las citas nuevas, movidas
 * y canceladas, la confirmación del paciente, el comprobante (con el archivo) y la agenda de la mañana, y puede
 * confirmar una cita pendiente con «✅ Confirmar», igual que en el panel. Sólo agrega avisos: si Telegram falla, nada
 * del sistema cambia. Por el mismo bot, el soporte de Agenda360 (spec 063): lo que escribe un profesional conectado
 * llega al grupo de soporte del equipo y la respuesta vuelve por el bot.
 *
 * Ofrece:
 * - a las citas, la reserva, «Tu cita» y los pagos: `queueTelegramNotice` (pone el aviso en cola en su punto de guardado);
 * - a app.ts: `flushTelegramDelivery` (en Lambda, el envío antes de responder);
 * - al cron: `runTelegramJobs` y `disableImmediateTelegramDelivery`;
 * - a src/routes.ts: `telegramRoutes`, `telegramWebhookRoutes`, `calendarFeedRoutes` y `publicCalendarRoutes`;
 * - a `npm run telegram:poll`: `handleTelegramUpdate`, y `callTelegram` para leer los mensajes;
 * - al WhatsApp del equipo (spec 071), que manda los mismos avisos: `noticeStateFor`, `noticeText`, `agendaUrl`,
 *   `dedupeKeyOf`, `agendaMessage` y `outsideAgendaWindow`.
 *
 * Depende de: la base común y, por ahora sin módulo, la ventana de la agenda del día (`notifications`) y el `.ics`
 * (`calendar-invites`). No usa el módulo de citas: confirmar recibe `changeAppointmentStatus` como parámetro
 * (`TelegramInboxDeps`), porque citas sí usa éste para avisar.
 */
export { calendarFeedRoutes, publicCalendarRoutes, telegramRoutes, telegramWebhookRoutes } from "./routes.ts";
export { callTelegram } from "./telegram-client.ts";
export {
  handleTelegramUpdate,
  type ChangeAppointmentStatus,
  type StatusChangeOrigin,
  type TelegramInboxDeps,
  type TelegramUpdate,
} from "./telegram-inbox.ts";
export { agendaMessage, outsideAgendaWindow } from "./telegram-agenda.ts";
export { telegramAuthor } from "./telegram-links.ts";
export {
  dedupeKeyOf,
  disableImmediateTelegramDelivery,
  flushTelegramDelivery,
  noticeStateFor,
  queueTelegramNotice,
  type TelegramNoticeInput,
} from "./telegram-outbox.ts";
export { agendaUrl, noticeText, type NoticeData, type NoticeKind, type NoticeState } from "./telegram-text.ts";
export { runTelegramJobs, type TelegramCronReport } from "./telegram-setup.ts";
