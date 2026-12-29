// Copia de agenda-front/src/lib/prospect-priority.ts: mantener ambos archivos iguales (sólo cambian las rutas de import).
/**
 * La prioridad de un prospecto (spec 076, 2026-12-23): quién es más probable que compre. Va escrita al inicio de sus notas
 * («Prioridad alta: agenda por WhatsApp.»), no en una columna aparte: así la hoja de Google sigue con el mismo código. Cuáles hay
 * se configura (spec 078): aquí llegan en `priorities`, de la que más importa a la que menos.
 */

/** El inicio de unas notas con una de esas prioridades. La más larga primero: «Muy alta» antes que «Muy». */
const prefixOf = (priorities: string[]) => {
  const names = [...priorities].sort((a, b) => b.length - a.length).map((name) => name.replace(/[^\p{L}\p{N}]+/gu, "\\s+"));
  return new RegExp(`^\\s*prioridad\\s+(${names.join("|")})(?![\\p{L}\\p{N}])\\s*[:.,;–—-]?\\s*`, "iu");
};
const same = (a: string, b: string) => a.toLowerCase().replace(/\s+/g, " ") === b.toLowerCase().replace(/\s+/g, " ");

/** Las notas de la celda, sin la prioridad con la que empiezan. */
export function splitNotes(text: string, priorities: string[]): { priority: string | null; notes: string } {
  const found = prefixOf(priorities).exec(text);
  const priority = found && priorities.find((name) => same(name, found[1]));
  return found && priority ? { priority, notes: text.slice(found[0].length).trim() } : { priority: null, notes: text };
}

/** Las notas como van en la celda. */
export function joinNotes(priority: string | null, notes: string, priorities: string[]): string {
  if (!priority) return notes;
  const rest = splitNotes(notes, priorities).notes;
  return `Prioridad ${priority.toLowerCase()}${rest ? `: ${rest}` : "."}`;
}

/** La primera de la lista antes, y quien no tiene, al final. */
export const priorityRank = (priority: string | null, priorities: string[]) => (priority && priorities.includes(priority) ? priorities.indexOf(priority) : priorities.length);

/**
 * La nota de alguien de la lista al ponerle la prioridad de un Excel: la suya queda entera, detrás del motivo. Si la del Excel ya
 * la incluye, no se repite.
 */
export function notesWithReason(notes: string, uploaded: string): string {
  const own = notes.trim();
  if (!own || uploaded.includes(own)) return uploaded;
  const reason = /^.*?[.!?](?=\s|$)/s.exec(uploaded)?.[0] ?? uploaded;
  return reason ? `${reason} ${own}` : own;
}
