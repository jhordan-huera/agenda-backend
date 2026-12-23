/**
 * Espera las respuestas del cierre del día por WhatsApp (spec 077): lo ejecuta .github/workflows/cron.yml después de cada
 * pasada del cron. Si a algún profesional le llegó el cierre hace menos de 2 horas y le quedan citas sin marcar, el chip se
 * queda conectado hasta ESCUCHAR_HASTA (epoch en segundos): al tocar un botón, la cita cambia y se le contesta en segundos.
 * Si no hay nada que esperar, termina enseguida y sin conectarse. Lo que ponga en cola (emails, avisos) sale en la próxima
 * pasada. Los registros de Actions son públicos: sólo cifras.
 *
 * Variables: DATABASE_URL, DATABASE_SSL, FRONTEND_URL y WHATSAPP_SESSION_KEY (sin ella no hace nada).
 */
import { changeAppointmentStatus } from "../src/modules/appointments/index.ts";
import { disableImmediateTelegramDelivery } from "../src/modules/telegram/index.ts";
import { listenTeamClosings } from "../src/modules/whatsapp-team/index.ts";
import { pool } from "../src/core/db/pool.ts";
import { disableImmediateDelivery } from "../src/services/mailer.ts";
import { disableImmediatePushDelivery } from "../src/services/push-delivery.ts";

disableImmediateDelivery();
disableImmediatePushDelivery();
disableImmediateTelegramDelivery();

const until = Number(process.env.ESCUCHAR_HASTA) * 1000;
if (!Number.isFinite(until) || until <= Date.now()) {
  console.info("Cierre del día por WhatsApp: no queda tiempo en esta pasada.");
} else {
  try {
    const report = await listenTeamClosings({ deadline: until, changeAppointmentStatus });
    console.info(
      report
        ? `Cierre del día por WhatsApp: ${report.unreachable ? "sin conexión · " : ""}citas marcadas ${report.answered} · ` +
            `recibidos ${report.received} · enviados ${report.sent}`
        : "Cierre del día por WhatsApp: nada que esperar.",
    );
  } catch (error) {
    // No tumba el cron: la próxima pasada lee lo que haya llegado.
    console.error(`Cierre del día por WhatsApp: falló la espera (${(error as { code?: string })?.code ?? (error as Error)?.name ?? "error"}).`);
  }
}
await pool.end();
process.exit(0);
