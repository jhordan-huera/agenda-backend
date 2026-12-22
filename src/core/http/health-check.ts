/** Por qué no conecta la base, sin datos sensibles. La comprobación devuelve null si la base respondió. */
export type DatabaseFailure = { problem: string; code: string | null };

/**
 * La comprobación de la base de /api/health, compartida (spec 070): las llamadas a la vez esperan la misma consulta
 * y un resultado correcto se reutiliza `keepMs`. Un fallo no se guarda: la llamada siguiente vuelve a comprobar.
 * Así, muchas llamadas seguidas hacen como mucho una consulta cada `keepMs` por instancia. `check` nunca rechaza.
 */
export function sharedHealthCheck(
  check: () => Promise<DatabaseFailure | null>,
  keepMs: number,
  now: () => number = Date.now,
): () => Promise<DatabaseFailure | null> {
  let last: { at: number; result: Promise<DatabaseFailure | null> } | null = null;
  return () => {
    if (last && now() - last.at < keepMs) return last.result;
    const current = { at: now(), result: check() };
    last = current;
    void current.result.then((failure) => {
      if (failure && last === current) last = null;
    });
    return current.result;
  };
}
