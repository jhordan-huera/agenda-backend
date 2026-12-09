import { createHash, randomBytes } from "node:crypto";
import { userColumns } from "./db/columns.ts";
import { one, pool, type Db } from "./db/pool.ts";
import type { ThemeMode, User } from "../shared/types/index.ts";
import type { RequestContext } from "./context.ts";

/**
 * Las sesiones del equipo (tabla `sessions`): crearlas al iniciar sesión y buscarlas en cada petición. Está en la base
 * común porque el middleware de sesión (core/http/session.ts) la usa en las rutas de todos los módulos; iniciar y cerrar
 * sesión, la verificación en dos pasos y las contraseñas siguen en el inicio de sesión (services/auth-service.ts).
 */

/** Token de sesión recién emitido: la ruta lo guarda en una cookie httpOnly. */
export interface IssuedSession {
  token: string;
  expiresAt: Date;
  /** "Recordarme": la cookie sobrevive al cierre del navegador. */
  persistent: boolean;
}

/**
 * Caducidad de las sesiones. Con «Recordarme», REMEMBER_DAYS sin usarla (se renueva con el uso) y,
 * como mucho, REMEMBER_MAX_DAYS desde que se inició (SUPER_ADMIN_REMEMBER_DAYS la del super admin: su
 * cuenta llega a todos los negocios). Antes no tenía tope y una cookie robada valía mientras se usara
 * (spec 009). Sin «Recordarme», IDLE_HOURS sin usarla y, como mucho, MAX_SESSION_HOURS desde que se
 * inició (la cookie, además, se borra al cerrar el navegador). El último uso se anota como mucho cada
 * RENEW_EVERY_MINUTES.
 */
const REMEMBER_DAYS = 14;
const REMEMBER_MAX_DAYS = 30;
const SUPER_ADMIN_REMEMBER_DAYS = 7;
const IDLE_HOURS = 12;
const MAX_SESSION_HOURS = 24;
const RENEW_EVERY_MINUTES = 5;

const sha256 = (value: string) => createHash("sha256").update(value).digest("hex");

/** `passwordChangeRequired`: la sesión se abre con una contraseña temporal y sólo puede crear la nueva (spec 054). */
export async function createSession(db: Db, userId: string, remember: boolean, passwordChangeRequired = false): Promise<IssuedSession> {
  const token = randomBytes(32).toString("base64url");
  const row = (await one<{ expiresAt: string }>(
    db,
    `insert into sessions (user_id, token_hash, expires_at, remember, password_change_required)
     select u.id, $2,
            case when $3::boolean then now() + make_interval(days => least($4::int, case when u.platform_role = 'super_admin' then $5::int else $6::int end))
                 else now() + make_interval(hours => $7) end,
            $3, $8
       from users u where u.id = $1
     returning expires_at as "expiresAt"`,
    [userId, sha256(token), remember, REMEMBER_DAYS, SUPER_ADMIN_REMEMBER_DAYS, REMEMBER_MAX_DAYS, IDLE_HOURS, passwordChangeRequired],
  ))!;
  return { token, expiresAt: new Date(row.expiresAt), persistent: remember };
}

/** Sesión de la cookie y, si se acaba de renovar una con «Recordarme», su caducidad nueva (para la cookie). */
export interface FoundSession extends RequestContext {
  renewedUntil: Date | null;
}

/**
 * Busca la sesión de la cookie (null si no existe, caducó o pasó demasiado tiempo sin usarse) y
 * anota su uso: la caducidad se corre IDLE_HOURS (o REMEMBER_DAYS con «Recordarme») desde ahora.
 * Una sola consulta: se lee y, si hace falta, se renueva. Trae también el modo de pantalla de la cuenta
 * (spec 019), que llega con la sesión sin otra consulta.
 */
export async function findSessionByToken(token: string): Promise<FoundSession | null> {
  const row = await one<
    User & {
      sessionId: string;
      remember: boolean;
      stale: boolean;
      twoFactorEnabled: boolean;
      themeMode: ThemeMode;
      renewedUntil: string | null;
      passwordChangeRequired: boolean;
    }
  >(
    pool,
    `with found as (
       select s.id as "sessionId", s.remember, s.last_seen_at < now() - make_interval(mins => $2) as stale,
              s.password_change_required as "passwordChangeRequired",
              u.two_factor_secret is not null as "twoFactorEnabled", u.theme_mode as "themeMode", ${userColumns("u")}
         from sessions s
         join users u on u.id = s.user_id
        where s.token_hash = $1 and s.expires_at > now()
          -- Tope de «Recordarme» desde que se inició: también las sesiones abiertas antes de existir.
          and (not s.remember
               or s.created_at > now() - make_interval(days => case when u.platform_role = 'super_admin' then $6::int else $7::int end))
     ), renewed as (
       update sessions s
          set last_seen_at = now(),
              expires_at = case
                when s.remember then least(
                  s.created_at + make_interval(days => case when f."platformRole" = 'super_admin' then $6::int else $7::int end),
                  now() + make_interval(days => $3))
                else least(s.created_at + make_interval(hours => $4), now() + make_interval(hours => $5))
              end
         from found f
        where s.id = f."sessionId" and f.stale
       returning s.expires_at
     )
     select f.*, (select r.expires_at from renewed r) as "renewedUntil" from found f`,
    [sha256(token), RENEW_EVERY_MINUTES, REMEMBER_DAYS, MAX_SESSION_HOURS, IDLE_HOURS, SUPER_ADMIN_REMEMBER_DAYS, REMEMBER_MAX_DAYS],
  );
  if (!row) return null;
  const { sessionId, remember, twoFactorEnabled, themeMode, renewedUntil, passwordChangeRequired, stale: _stale, ...user } = row;
  return {
    user,
    sessionId,
    twoFactorEnabled,
    themeMode,
    passwordChangeRequired,
    renewedUntil: remember && renewedUntil ? new Date(renewedUntil) : null,
  };
}

