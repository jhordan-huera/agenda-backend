/**
 * `npm run telegram:poll` (spec 062): en local no hay webhook (Telegram no llega a este equipo). Este script lee los
 * mensajes del bot con `getUpdates` y pasa cada uno por el mismo manejador que el webhook de la API: `/start`, los
 * comandos, «✅ Confirmar», el bloqueo y el soporte (spec 063, con `TELEGRAM_SUPPORT_CHAT_ID` en el .env). Los avisos
 * los sigue enviando la API local (`npm run dev:local`).
 *
 * Se niega a correr con datos reales (producción, la nube o la base de producción desde este equipo) y si el bot tiene
 * un webhook puesto: Telegram no permite las dos cosas, y borrarlo apagaría el bot de producción. Para probar en local
 * hace falta un bot aparte, de desarrollo (BotFather → /newbot), con sus tres variables en el .env.
 *
 * En el registro, sólo qué pasó con cada mensaje; nunca textos ni nombres. Ctrl+C lo detiene.
 */
const { config } = await import("../src/core/config.ts");
const { pool } = await import("../src/core/db/pool.ts");

async function stop(message: string): Promise<never> {
  console.error(message);
  await pool.end();
  process.exit(1);
}

if (config.isProduction || config.hosted || config.productionDbFromHere) {
  await stop("Es con datos reales: en producción los mensajes llegan por el webhook. Este script es sólo para la base local.");
}
if (!config.telegram) {
  await stop("Faltan TELEGRAM_BOT_TOKEN, TELEGRAM_BOT_USERNAME y TELEGRAM_WEBHOOK_SECRET (los de un bot de desarrollo) en el .env.");
}

const { changeAppointmentStatus } = await import("../src/modules/appointments/index.ts");
const { callTelegram, handleTelegramUpdate } = await import("../src/modules/telegram/index.ts");
type TelegramUpdate = import("../src/modules/telegram/index.ts").TelegramUpdate;

const webhook = await callTelegram<{ url?: string }>("getWebhookInfo").catch(() => stop("No se pudo hablar con Telegram: revisa el token."));
if (webhook.url) {
  await stop(
    "Este bot tiene un webhook puesto (¿es el de producción?): leer sus mensajes desde aquí lo apagaría. Usa un bot " +
      "aparte, de desarrollo.",
  );
}

let running = true;
process.on("SIGINT", () => {
  running = false;
  console.info("\nDeteniendo…");
});

const deps = { changeAppointmentStatus };
let offset = 0;
console.info(`Leyendo los mensajes de @${config.telegram!.username} (Ctrl+C para salir)…`);
while (running) {
  try {
    const updates = await callTelegram<(TelegramUpdate & { update_id: number })[]>(
      "getUpdates",
      { offset, timeout: 25, allowed_updates: ["message", "callback_query", "my_chat_member"] },
      { timeoutMs: 35_000 },
    );
    for (const update of updates) {
      offset = update.update_id + 1;
      console.info(`[telegram] mensaje recibido: ${await handleTelegramUpdate(update, deps)}`);
    }
  } catch (error) {
    console.error(`[telegram] No se pudo leer (${error instanceof Error ? error.message : "error"}); reintento en 5 s.`);
    await new Promise((resolve) => setTimeout(resolve, 5_000));
  }
}
await pool.end();
