import { attachDatabasePool } from "@vercel/functions";
import pg from "pg";
import { config } from "../config.ts";
import { databaseTls } from "./tls.ts";

/*
 * Conversión de tipos de PostgreSQL a los del dominio (src/shared/types):
 * fechas "YYYY-MM-DD", horas "HH:mm", importes como number y timestamps ISO 8601.
 */
const { types } = pg;
const parseTimestamptz = types.getTypeParser(types.builtins.TIMESTAMPTZ);
types.setTypeParser(types.builtins.DATE, (value) => value);
types.setTypeParser(types.builtins.TIME, (value) => value.slice(0, 5));
types.setTypeParser(types.builtins.NUMERIC, (value) => Number(value));
types.setTypeParser(types.builtins.INT8, (value) => Number(value));
types.setTypeParser(types.builtins.TIMESTAMPTZ, (value) => (parseTimestamptz(value) as Date).toISOString());

export const pool = new pg.Pool({
  connectionString: config.databaseUrl,
  // Cifrada y comprobando el certificado: el de Supabase, con su CA raíz (ver tls.ts).
  ssl: databaseTls(config.databaseUrl, config.databaseSsl),
  max: config.databasePoolMax,
  // Desde un equipo propio (dev:prod) cada conexión nueva a Supabase cuesta 1–4 s (TLS y
  // autenticación a ~180 ms por ida y vuelta): se mantienen abiertas 5 min en vez de cerrarlas a
  // los 10 s sin uso. En Vercel y Lambda, el valor por defecto.
  ...(config.hosted ? {} : { idleTimeoutMillis: 5 * 60_000, keepAlive: true }),
  // En la API publicada, si la base no contesta se responde un 503 antes de que Lambda corte a los 30 s (spec 082). Los cuenta este proceso:
  // un `SET statement_timeout` de sesión se quedaría en el pooler de Supabase para los demás (2026-10-13). El cron no los lleva.
  ...(config.databaseTimeouts && { connectionTimeoutMillis: config.databaseTimeouts.connect, query_timeout: config.databaseTimeouts.query }),
});

pool.on("error", (error) => console.error("Error en una conexión inactiva de PostgreSQL:", error.message));

// Un corte de red en una conexión prestada (el pooler de Supabase la cierra con ECONNRESET mientras
// una petición la usa) llega como evento `error` del cliente, y sin quien lo escuche Node termina el
// proceso entero (pasó el 2026-10-19 con `npm run dev` contra producción). Así sólo falla esa consulta:
// el cliente queda marcado como roto y el pool lo descarta al devolverlo.
pool.on("connect", (client) => {
  client.on("error", (error) => console.error("Se cortó una conexión de PostgreSQL en uso:", error.message));
});

// En Vercel, cierra las conexiones inactivas antes de que la función se suspenda.
if (config.onVercel) attachDatabasePool(pool);

/** Pool o conexión dentro de una transacción: los servicios aceptan cualquiera de los dos. */
export interface Db {
  query(text: string, values?: unknown[]): Promise<pg.QueryResult>;
}

export async function many<T>(db: Db, text: string, values: unknown[] = []): Promise<T[]> {
  return (await db.query(text, values)).rows as T[];
}

export async function one<T>(db: Db, text: string, values: unknown[] = []): Promise<T | null> {
  return ((await db.query(text, values)).rows[0] as T | undefined) ?? null;
}

/** Se pasó el tiempo máximo de una consulta (`query_timeout`): esa conexión sigue ocupada con ella. */
export const isQueryTimeout = (error: unknown): boolean => error instanceof Error && error.message === "Query read timeout";

/**
 * Ejecuta `work` en una transacción: si lanza un error, no se guarda nada. Una conexión que no pudo deshacerla, o que sigue ocupada con una
 * consulta que se pasó de tiempo, se cierra en vez de volver al pool (spec 082): PostgreSQL deshace la transacción al cerrarla.
 */
export async function transaction<T>(work: (db: Db) => Promise<T>): Promise<T> {
  const client = await pool.connect();
  let broken = false;
  try {
    await client.query("begin");
    const result = await work(client);
    await client.query("commit");
    return result;
  } catch (error) {
    broken =
      isQueryTimeout(error) ||
      (await client.query("rollback").then(
        () => false,
        () => true,
      ));
    throw error;
  } finally {
    client.release(broken);
  }
}

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Los ids que llegan en la URL se comprueban antes de usarlos en una consulta uuid. */
export function isUuid(value: unknown): value is string {
  return typeof value === "string" && UUID_REGEX.test(value);
}
