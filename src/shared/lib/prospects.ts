// Copia de agenda-front/src/lib/prospects.ts: mantener ambos archivos iguales (sólo cambian las rutas de import).
import { normalizeSearch } from "./format.ts";
import { priorityRank, splitNotes } from "./prospect-priority.ts";
import { addDaysISO, getDayOfWeek } from "./time.ts";
import type { ISODate, ProspectDaily, ProspectOptions, ProspectsSheet } from "../types/index.ts";

/**
 * Lo de los prospectos que comparten el panel y la API: leer la hoja de Google, el próximo paso que sale solo y la lista del día
 * (spec 079). La API la necesita para el aviso de la mañana: con las mismas reglas, dice los mismos números que la pantalla.
 */

export interface Prospect {
  /** Su orden en la lista (en el Excel, su fila). */
  row: number;
  name: string;
  /** La especialidad: en la hoja de Google, su pestaña. */
  type: string;
  zone: string;
  phone: string;
  website: string;
  status: string;
  nextStep: string;
  /** null: sin fecha, o escrita de una forma que no se entiende. */
  nextDate: ISODate | null;
  /** Está al inicio de las notas de la celda; `notes` va sin ella. */
  priority: string | null;
  notes: string;
  /**
   * El próximo paso y su fecha salieron solos (del estado y del último contacto) y se guardan con el próximo cambio: aquí, lo que
   * hay escrito de verdad. null: se ve lo que está escrito.
   */
  stored: NextStep | null;
}

export type NextStep = { nextStep: string; nextDate: ISODate | null };

export interface HistoryEntry {
  row: number;
  /** Como está en el Excel («23/12/2026»). */
  date: string;
  name: string;
  what: string;
  detail: string;
}

/** Los prospectos y su historial, vengan de donde vengan. */
export interface ProspectsList {
  prospects: Prospect[];
  history: HistoryEntry[];
  options: ProspectOptions;
}

export const key = (text: string) => normalizeSearch(text.trim());

export const statusOf = (options: ProspectOptions, name: string) => options.statuses.find((status) => status.name === name);
/** Ya no hay nada que hacer con él: va al final y su fecha no avisa. Un estado escrito a mano no cierra. */
export const isClosed = (options: ProspectOptions, status: string) => statusOf(options, status)?.closed ?? false;

/** «24/12/2026» o «2026-12-24» → ISO; null si no es un día. */
export function dateFromCell(text: string): ISODate | null {
  const local = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(text.trim());
  const iso = local ? `${local[3]}-${local[2].padStart(2, "0")}-${local[1].padStart(2, "0")}` : text.trim();
  if (!/^\d{4}-\d\d-\d\d$/.test(iso)) return null;
  const date = new Date(`${iso}T00:00:00Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().startsWith(iso) ? iso : null;
}

/** Dentro de unos días; si cae domingo, el lunes. */
function inDays(from: ISODate, days: number): ISODate {
  const date = addDaysISO(from, days);
  return days > 0 && getDayOfWeek(date) === 0 ? addDaysISO(date, 1) : date;
}

/**
 * Lo que sigue al pasar a un estado, según lo configurado. Lo que escribió alguien no se pisa: sólo se le pone fecha si no tiene o
 * si ya pasó. Con un estado que no lleva próximo paso, lo automático se quita.
 */
export function nextFor(options: ProspectOptions, status: string, before: NextStep, today: ISODate): NextStep {
  const automatic = options.statuses.some(({ followUp }) => followUp?.step === before.nextStep);
  const own = before.nextStep ? !automatic : before.nextDate !== null;
  const known = statusOf(options, status);
  if (!known?.followUp) return own || !known ? before : { nextStep: "", nextDate: null };
  if (own && before.nextDate !== null && before.nextDate >= today) return before;
  return { nextStep: own && before.nextStep ? before.nextStep : known.followUp.step, nextDate: inDays(today, known.followUp.days) };
}

/** Lo escrito, si el próximo paso puede salir solo: no hay ninguno, y la fecha está vacía o se entiende. */
export const openStep = (nextStep: string, date: string): NextStep | null => (nextStep || (date && !dateFromCell(date)) ? null : { nextStep, nextDate: dateFromCell(date) });

/**
 * A los ya contactados sin próximo paso (o que otra persona cambió en la hoja) les sale solo, contado desde su última anotación. Una
 * fecha sin próximo paso que no pasa de esa anotación es el día en que se les escribió, no lo que sigue.
 */
export function withNextSteps(prospects: Prospect[], history: HistoryEntry[], options: ProspectOptions): Prospect[] {
  const last = new Map<string, ISODate>();
  for (const entry of history) {
    const [name, date] = [key(entry.name), dateFromCell(entry.date)];
    if (date && date > (last.get(name) ?? "")) last.set(name, date);
  }
  return prospects.map((prospect) => {
    const from = last.get(key(prospect.name));
    const open = prospect.stored && from && statusOf(options, prospect.status)?.followUp && (prospect.nextDate === null || prospect.nextDate <= from);
    return open ? { ...prospect, ...nextFor(options, prospect.status, { nextStep: "", nextDate: null }, from) } : { ...prospect, stored: null };
  });
}

/** La hoja de Google: cada pestaña es una especialidad. Las filas sin nombre todavía no son de nadie: se saltan. */
export function readSheet(sheet: ProspectsSheet, options: ProspectOptions): ProspectsList {
  let row = 0;
  const prospects = sheet.tabs.flatMap(({ type, prospects: rows }) =>
    rows
      .filter((values) => values.name)
      .map(
        (values): Prospect => ({
          ...values,
          row: ++row,
          type,
          status: values.status || options.initialStatus,
          nextDate: dateFromCell(values.nextDate ?? ""),
          ...splitNotes(values.notes, options.priorities),
          stored: openStep(values.nextStep, values.nextDate ?? ""),
        }),
      ),
  );
  const history = sheet.history.map((entry, index) => ({ ...entry, row: index }));
  return { prospects: withNextSteps(prospects, history, options), history, options };
}

/** Su próximo paso es hoy o ya pasó. */
export const isDue = (prospect: Prospect, today: ISODate, options: ProspectOptions) => prospect.nextDate !== null && prospect.nextDate <= today && !isClosed(options, prospect.status);

/* --------------------------------------------------------------------------- La lista del día (spec 079) -- */

/**
 * El celular al que se le puede escribir, sólo con dígitos («593991234567»); null si no hay uno solo que se entienda. Sin prefijo es
 * de Ecuador, y ahí sólo valen los celulares: a un fijo no le llega un WhatsApp.
 */
export function mobileOf(phone: string): string | null {
  const text = phone.trim();
  if (/[/,;|]/.test(text)) return null;
  const digits = text.replace(/\D/g, "").replace(/^00/, "");
  const national = digits.replace(/^593/, "").replace(/^0/, "");
  if (/^9\d{8}$/.test(national)) return `593${national}`;
  const foreign = (text.startsWith("+") || text.startsWith("00")) && !digits.startsWith("593");
  return foreign && digits.length >= 10 && digits.length <= 15 ? digits : null;
}

export interface DailyList {
  /** A quién falta escribirle, en orden: primero los nuevos. */
  pending: Prospect[];
  followUps: number;
  fresh: number;
  /** A cuántos ya se les escribió hoy. */
  written: number;
}

/**
 * A quién escribirle hoy: los nuevos por prioridad, con sus lugares reservados (`maxNew`, 2026-12-29), y en los demás los seguimientos de
 * hoy o atrasados. Si faltan nuevos, sus lugares son para los seguimientos; al revés no. Lo que ya se escribió hoy cuenta en los dos topes: son para cuidar el número. No salen los cerrados, los que no tienen un celular válido, los que pidieron
 * BAJA (`optOuts`, con cualquier formato) ni los que se saltaron hoy (`skipped`).
 */
export function dailyList(
  { prospects, history, options }: ProspectsList,
  { limit, maxNew }: Pick<ProspectDaily, "limit" | "maxNew">,
  today: ISODate,
  { optOuts = [], skipped = () => false }: { optOuts?: string[]; skipped?: (prospect: Prospect) => boolean } = {},
): DailyList {
  const wrote = key(options.wrote.name);
  const before = new Set<string>();
  const now = new Set<string>();
  for (const entry of history) {
    if (key(entry.what) === wrote) (dateFromCell(entry.date) === today ? now : before).add(key(entry.name));
  }
  const used = new Set(optOuts.map((phone) => mobileOf(phone) ?? phone.replace(/\D/g, "")));
  for (const prospect of prospects) {
    const mobile = now.has(key(prospect.name)) && mobileOf(prospect.phone);
    if (mobile) used.add(mobile);
  }
  const isNew = (prospect: Prospect) => prospect.status === options.initialStatus && !before.has(key(prospect.name));
  const rank = (prospect: Prospect) => priorityRank(prospect.priority, options.priorities);
  const byTurn = (a: Prospect, b: Prospect) => (a.nextDate ?? "").localeCompare(b.nextDate ?? "") || rank(a) - rank(b) || a.row - b.row;
  // Uno repetido en la hoja, o dos negocios con el mismo celular: un solo mensaje.
  const available = (prospect: Prospect) => {
    const mobile = mobileOf(prospect.phone);
    if (!mobile || used.has(mobile) || now.has(key(prospect.name)) || isClosed(options, prospect.status) || skipped(prospect)) return false;
    used.add(mobile);
    return true;
  };
  // De uno en uno: el celular de quien no entró no le quita el lugar a otro.
  const take = (candidates: Prospect[], places: number) => {
    const taken: Prospect[] = [];
    for (const prospect of candidates) {
      if (taken.length >= places) break;
      if (available(prospect)) taken.push(prospect);
    }
    return taken;
  };
  const room = Math.max(0, limit - now.size);
  const newToday = [...now].filter((name) => !before.has(name)).length;
  // Uno nuevo con una fecha puesta para después espera a ese día.
  const fresh = take(
    prospects.filter((prospect) => isNew(prospect) && (prospect.nextDate === null || prospect.nextDate <= today)).sort((a, b) => rank(a) - rank(b) || a.row - b.row),
    Math.max(0, Math.min(room, maxNew - newToday)),
  );
  const due = take(prospects.filter((prospect) => !isNew(prospect) && isDue(prospect, today, options)).sort(byTurn), room - fresh.length);
  return { pending: [...fresh, ...due], followUps: due.length, fresh: fresh.length, written: now.size };
}
