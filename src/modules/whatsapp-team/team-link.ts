import { logAudit } from "../../core/audit.ts";
import { pool } from "../../core/db/pool.ts";
import { maskPhone } from "./team-phone.ts";
import { sealSession, updateDevice, type DeviceRow } from "./team-session.ts";
import { LinkFailed, type TeamTransport } from "./team-transport.ts";

/**
 * Vincular y desvincular el chip (spec 071, historia 1). El super admin lo pide desde el panel; lo hace la pasada del
 * cron, en GitHub Actions, porque tarda minutos (el código se escribe en el celular) y Lambda corta antes. El código
 * queda en la base mientras sirve, para que el panel lo muestre; al terminar, se borra.
 */

/** El código vale unos 3 minutos (lo que WhatsApp mantiene la conexión esperando). */
const PAIRING_MINUTES = 3;
/** La vinculación entera, como mucho: el código y la sincronización inicial. */
export const LINK_BUDGET_MS = 4 * 60_000;

const AS_ACTOR = { actorName: "WhatsApp del equipo" };

/** Vincula el chip pedido. Devuelve cómo terminó: «linked» o el motivo (sin datos). */
export async function linkDevice(device: DeviceRow, transport: TeamTransport, sessionKey: string, deadline: number): Promise<string> {
  try {
    const session = await transport.link(device.phone, {
      deadline,
      onCode: async (code) => {
        await updateDevice({
          status: "pairing",
          pairing_code: code,
          pairing_expires_at: new Date(Date.now() + PAIRING_MINUTES * 60_000),
          last_error: null,
        });
      },
    });
    await updateDevice({
      status: "linked",
      session: sealSession(session, sessionKey),
      pairing_code: null,
      pairing_expires_at: null,
      linked_at: new Date(),
      last_pass_at: new Date(),
      last_error: null,
    });
    await logAudit(pool, {
      businessId: null,
      actor: null,
      ...AS_ACTOR,
      action: "platform.whatsapp_team_linked",
      entityType: "platform",
      entityId: null,
      summary: `Quedó vinculado el WhatsApp del equipo (${maskPhone(device.phone)})`,
    });
    return "linked";
  } catch (error) {
    const reason = error instanceof LinkFailed ? error.reason : "error";
    if (!(error instanceof LinkFailed)) console.error(`[whatsapp-equipo] Falló la vinculación (${(error as Error)?.name ?? "error"}).`);
    await updateDevice({ status: "unlinked", session: null, pairing_code: null, pairing_expires_at: null, last_error: reason });
    return reason;
  }
}

/** Desvincular (pedido desde el panel): cierra el dispositivo en WhatsApp si puede y borra la sesión siempre. */
export async function unlinkDevice(session: string | null, transport: TeamTransport, deadline: number): Promise<void> {
  if (session) {
    const opened = await transport.open(session, { deadline }).catch(() => null);
    if (opened?.ok) await opened.connection.logout();
  }
  await updateDevice({ status: "unlinked", session: null, pairing_code: null, pairing_expires_at: null, last_error: null });
}

/** WhatsApp cerró la sesión por su cuenta (o se desvinculó desde el celular): los avisos quedan en espera. */
export async function markLoggedOut(device: DeviceRow): Promise<void> {
  await updateDevice({ status: "logged_out", session: null, last_error: "sesion_cerrada" });
  await logAudit(pool, {
    businessId: null,
    actor: null,
    ...AS_ACTOR,
    action: "platform.whatsapp_team_logged_out",
    entityType: "platform",
    entityId: null,
    summary: `WhatsApp desvinculó el chip del equipo (${maskPhone(device.phone)}): hay que volver a vincularlo`,
  });
}

/**
 * WhatsApp no deja entrar a la cuenta del chip. La sesión se conserva: si es por un tiempo o se resuelve en el celular,
 * vuelve sola. `last_pass_at` marca el intento, para no insistir en cada pasada.
 */
export async function markBlocked(device: DeviceRow, code: number | null): Promise<void> {
  await updateDevice({ last_error: "bloqueado", last_pass_at: new Date() });
  if (device.lastError === "bloqueado") return;
  await logAudit(pool, {
    businessId: null,
    actor: null,
    ...AS_ACTOR,
    action: "platform.whatsapp_team_blocked",
    entityType: "platform",
    entityId: null,
    summary: `WhatsApp bloqueó el número del chip del equipo (${maskPhone(device.phone)}${code ? `, código ${code}` : ""})`,
  });
}
