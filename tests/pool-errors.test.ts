/**
 * Un corte de red en una conexión prestada no tumba el proceso (2026-10-19: el pooler de Supabase cerró
 * con ECONNRESET una conexión en uso y `npm run dev` terminó con «Unhandled 'error' event»). Se simula
 * rompiendo el socket de un cliente que está fuera del pool.
 */
import { checks } from "./helpers/harness.ts";

const { ok, done } = checks();
// Los tiempos máximos de la API publicada (spec 082), cortos para la prueba.
process.env.DATABASE_QUERY_TIMEOUT_MS = "400";
process.env.DATABASE_POOL_MAX = "1";
const { isQueryTimeout, pool, transaction } = await import("../src/core/db/pool.ts");
const { isDatabaseUnavailable } = await import("../src/core/http/errors.ts");
let crashed: unknown = null;
process.on("uncaughtException", (error) => {
  crashed = error;
});

console.log("Un corte de red en una conexión en uso");
const client = await pool.connect();
const reset = Object.assign(new Error("read ECONNRESET"), { code: "ECONNRESET" });
(client as unknown as { connection: { stream: { destroy(error: Error): void } } }).connection.stream.destroy(reset);
await new Promise((resolve) => setTimeout(resolve, 200));
ok(crashed === null, "el proceso sigue vivo: el error se escucha", crashed instanceof Error ? crashed.message : crashed);
const failed = await client.query("select 1").then(
  () => false,
  () => true,
);
ok(failed, "la consulta en esa conexión falla, como debe");
client.release();
const fresh = await pool.query("select 1 as uno").then(
  (r) => r.rows[0]?.uno === 1,
  () => false,
);
ok(fresh, "el pool descarta la conexión rota y la siguiente consulta funciona");

console.log("Una consulta que no contesta (spec 082)");
const failure = (work: () => Promise<unknown>) => work().then(() => null, (error: unknown) => error);
let started = Date.now();
const slow = await failure(() => pool.query("select pg_sleep(3)"));
ok(isQueryTimeout(slow) && isDatabaseUnavailable(slow), "se corta y la API responde 503", slow);
ok(Date.now() - started < 1500, "antes de que termine", Date.now() - started);
const pid = async () => (await pool.query("select pg_backend_pid() as pid")).rows[0].pid as number;
const before = await pid();
started = Date.now();
const slowTransaction = await failure(() =>
  transaction(async (db) => {
    await db.query("create table prueba_tiempo (id int)");
    await db.query("select pg_sleep(3)");
  }),
);
ok(isQueryTimeout(slowTransaction), "también dentro de una transacción", slowTransaction);
ok(Date.now() - started < 1500, "sin esperar otra vez por el rollback", Date.now() - started);
ok((await pid()) !== before, "esa conexión se cierra: la siguiente es nueva");
ok((await pool.query("select to_regclass('prueba_tiempo') as tabla")).rows[0].tabla === null, "y no quedó nada guardado");
const kept = await pid();
await failure(() => transaction((db) => db.query("select 1 / 0")));
ok((await pid()) === kept, "un error normal se deshace y conserva la conexión");
await pool.end();

done("de los cortes de conexión");
