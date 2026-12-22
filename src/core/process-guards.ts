import { errorForLog } from "./http/errors.ts";

let installed = false;

/**
 * Una promesa rechazada que nadie maneja (spec 070): se registra sin datos de pacientes (errorForLog), se avisa con
 * `report` (Sentry) y el proceso sigue. Desde Node 15 un rechazo así termina el proceso: en Lambda cortaba la
 * petición en curso y obligaba a un arranque en frío. Los errores síncronos sin capturar siguen terminándolo.
 * Se instala una sola vez aunque se llame más (app.ts lo llama al cargarse).
 */
export function catchUnhandledRejections(report: (reason: unknown) => void): void {
  if (installed) return;
  installed = true;
  process.on("unhandledRejection", (reason) => {
    console.error("Promesa rechazada sin manejar (la API sigue):", errorForLog(reason));
    try {
      report(reason);
    } catch {
      // El aviso nunca tumba el proceso.
    }
  });
}
