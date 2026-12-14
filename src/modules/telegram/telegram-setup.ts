import { config } from "../../core/config.ts";
import { queueTelegramAgendas } from "./telegram-agenda.ts";
import { callTelegram, TelegramError } from "./telegram-client.ts";
import { purgeExpiredCodes } from "./telegram-links.ts";
import { processTelegramQueue, purgeOldTelegramMessages, type TelegramQueueReport } from "./telegram-outbox.ts";
import { purgeOldSupportMessages } from "./telegram-support.ts";
import { BOT_DESCRIPTION, BOT_SHORT_DESCRIPTION, COMMANDS } from "./telegram-text.ts";

/**
 * El bot se configura solo desde el cron (spec 062, research §7): que el webhook apunte a la API con su clave y los
 * mensajes que se usan, y que los comandos y la descripción sean los de hoy. Sólo llama a `setWebhook` si algo no
 * coincide. Y la pasada de Telegram del cron: la agenda de la mañana, los reintentos y la limpieza.
 */

const ALLOWED_UPDATES = ["message", "callback_query", "my_chat_member"];

const sameList = (a: readonly string[], b: readonly string[]) => a.length === b.length && [...a].sort().join() === [...b].sort().join();

export type TelegramSetup = "ok" | "updated" | "skipped" | "failed";

/** Pone el webhook y los comandos si no son los esperados. «skipped»: no se configura desde aquí (ver config). */
export async function ensureTelegramSetup(): Promise<TelegramSetup> {
  const bot = config.telegram;
  if (!bot?.webhookUrl) return "skipped";
  try {
    let updated = false;
    const info = await callTelegram<{ url?: string; allowed_updates?: string[] }>("getWebhookInfo");
    if (info.url !== bot.webhookUrl || !sameList(info.allowed_updates ?? [], ALLOWED_UPDATES)) {
      await callTelegram("setWebhook", {
        url: bot.webhookUrl,
        secret_token: bot.webhookSecret,
        allowed_updates: ALLOWED_UPDATES,
        drop_pending_updates: false,
      });
      updated = true;
    }
    const commands = await callTelegram<{ command: string; description: string }[]>("getMyCommands");
    const expected = COMMANDS.map(({ command, description }) => `${command}:${description}`);
    if (updated || !sameList(commands.map(({ command, description }) => `${command}:${description}`), expected)) {
      await callTelegram("setMyCommands", { commands: COMMANDS });
      await callTelegram("setMyDescription", { description: BOT_DESCRIPTION });
      await callTelegram("setMyShortDescription", { short_description: BOT_SHORT_DESCRIPTION });
      updated = true;
    }
    return updated ? "updated" : "ok";
  } catch (error) {
    console.error(`[telegram] No se pudo revisar la configuración del bot (${error instanceof TelegramError ? error.kind : "error"}).`);
    return "failed";
  }
}

/** Lo que hizo la pasada de Telegram del cron (sólo cifras: el registro es público). */
export interface TelegramCronReport extends TelegramQueueReport {
  setup: TelegramSetup;
  /** Agendas de la mañana puestas en cola. */
  agendas: number;
  /** Avisos de más de 30 días, mensajes del soporte de más de 30 días (spec 063) y códigos vencidos borrados. */
  purged: number;
}

const failedStep = (step: string) => (error: unknown) => {
  console.error(`[telegram] Falló «${step}» (${(error as { code?: string })?.code ?? "error"}).`);
  return 0;
};

/**
 * La pasada de Telegram del cron, después de los emails: el bot, la agenda de la mañana (en la misma ventana que el
 * email), el envío de lo que quedó (hasta `deadline`) y la limpieza (también la del soporte). null: Telegram no está
 * configurado.
 */
export async function runTelegramJobs(deadline: number): Promise<TelegramCronReport | null> {
  if (!config.telegram) return null;
  const setup = await ensureTelegramSetup();
  const agendas = await queueTelegramAgendas().catch(failedStep("agenda de la mañana"));
  const pass = await processTelegramQueue({ deadline });
  const purged =
    (await purgeOldTelegramMessages().catch(failedStep("limpieza de avisos"))) +
    (await purgeOldSupportMessages().catch(failedStep("limpieza del soporte"))) +
    (await purgeExpiredCodes().catch(failedStep("limpieza de códigos")));
  return { setup, agendas, ...pass, purged };
}
