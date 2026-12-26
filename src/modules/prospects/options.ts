import { z } from "zod";
import { authorizeSuperAdmin, parseInput, type RequestContext } from "../../core/context.ts";
import { one, pool } from "../../core/db/pool.ts";
import { AppError } from "../../core/http/errors.ts";
import type { ProspectOptions } from "../../shared/types/index.ts";

/**
 * Lo que el dueño configura de los prospectos (spec 078): estados, anotaciones, prioridades y mensajes. Vive en la base
 * (`prospects_options`, con los valores de siempre desde la migración 073): aquí sólo se comprueba que tenga sentido.
 */

/** Las listas de una celda de Excel van en un solo texto, separadas por comas, con este tope. */
const EXCEL_LIST_MAX = 255;
const PLACEHOLDERS = ["{nombre}", "{remitente}"];

const plain = (text: string) => text.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/\s+/g, " ").trim();
const label = (what: string, max = 40) =>
  z
    .string()
    .trim()
    .min(1, `Falta el nombre de ${what}.`)
    .max(max, `El nombre de ${what} es muy largo: hasta ${max} letras.`)
    .refine((name) => !/[,"\r\n]/.test(name), `El nombre de ${what} no puede llevar comas ni comillas.`);

const messageText = z.string().trim().min(1, "Escribe el mensaje.").max(2_000, "El mensaje es muy largo: hasta 2.000 letras.");
const statusSchema = z.strictObject({
  name: label("un estado"),
  color: z.string().regex(/^#[0-9a-f]{6}$/i, "Elige el color otra vez.").nullable(),
  highlighted: z.boolean(),
  closed: z.boolean(),
  followUpMessages: z.array(messageText).max(5, "Hasta 5 mensajes de seguimiento por estado.").optional(),
  followUp: z
    .strictObject({
      step: z.string().trim().min(1, "Escribe el próximo paso, o quítalo.").max(200, "El próximo paso es muy largo."),
      days: z.int("Los días van sin decimales.").min(0, "Los días van desde 0.").max(365, "Hasta 365 días."),
    })
    .nullable(),
});

const optionsSchema: z.ZodType<ProspectOptions> = z
  .strictObject({
    statuses: z.array(statusSchema).min(2, "Deja al menos dos estados.").max(15, "Son demasiados estados: hasta 15."),
    initialStatus: z.string(),
    wrote: z.strictObject({ name: label("lo que se anota al escribirle"), status: z.string() }),
    noteKinds: z
      .array(z.strictObject({ name: label("una anotación"), status: z.string().nullable() }))
      .min(1, "Deja al menos una anotación.")
      .max(15, "Son demasiadas anotaciones: hasta 15."),
    priorities: z
      .array(label("una prioridad", 20).refine((name) => /^[\p{L}\p{N} ]+$/u.test(name), "Una prioridad lleva sólo letras y números."))
      .min(1, "Deja al menos una prioridad.")
      .max(6, "Son demasiadas prioridades: hasta 6."),
    messages: z
      .array(
        z.strictObject({
          name: label("un mensaje", 60),
          words: z.array(z.string().trim().min(2, "Cada palabra lleva al menos 2 letras.").max(30, "Una palabra es muy larga.")).max(20, "Son demasiadas palabras: hasta 20."),
          text: messageText,
        }),
      )
      .max(20, "Son demasiados mensajes: hasta 20."),
  })
  .superRefine((options, ctx) => {
    const wrong = (message: string) => ctx.addIssue({ code: "custom", message });
    const repeated = (names: string[]) => names.find((name, at) => names.findIndex((other) => plain(other) === plain(name)) !== at);
    const statuses = options.statuses.map((status) => status.name);
    const known = (name: string) => statuses.includes(name);
    const kinds = [options.wrote.name, ...options.noteKinds.map((kind) => kind.name)];
    for (const names of [statuses, kinds, options.priorities, options.messages.map((message) => message.name)]) {
      const twice = repeated(names);
      if (twice) wrong(`«${twice}» está dos veces.`);
    }
    if (statuses.join().length > EXCEL_LIST_MAX) wrong("Los nombres de los estados suman demasiado texto: acorta alguno.");
    if (kinds.join().length > EXCEL_LIST_MAX) wrong("Los nombres de las anotaciones suman demasiado texto: acorta alguno.");
    const initial = options.statuses.find((status) => status.name === options.initialStatus);
    if (!initial || initial.closed) wrong("Elige con qué estado entra un negocio nuevo; no puede ser uno que cierra.");
    if (!known(options.wrote.status)) wrong("Elige a qué estado pasa al escribirle.");
    for (const kind of options.noteKinds) if (kind.status !== null && !known(kind.status)) wrong(`Elige a qué estado pasa «${kind.name}».`);
    for (const status of options.statuses) if (status.closed && status.followUp) wrong(`«${status.name}» cierra: no lleva próximo paso.`);
    if (options.messages.filter((message) => message.words.length === 0).length !== 1) wrong("Deja un solo mensaje sin palabras: el de las demás especialidades.");
    const followUps = options.statuses.flatMap(({ name, followUpMessages = [] }) => {
      if (repeated(followUpMessages)) wrong(`Hay mensajes de seguimiento repetidos en «${name}».`);
      return followUpMessages.map((text) => ({ name, text }));
    });
    for (const { name, text } of [...options.messages, ...followUps]) {
      const unknown = text.match(/\{[^{}\s]{1,30}\}/g)?.find((mark) => !PLACEHOLDERS.includes(mark));
      if (unknown) wrong(`En el mensaje «${name}», ${unknown} no existe. Usa ${PLACEHOLDERS.join(" o ")}.`);
    }
  });

/** Lo configurado ahora. */
export async function prospectOptions(): Promise<ProspectOptions> {
  return (await one<{ options: ProspectOptions }>(pool, "select options from prospects_options"))!.options;
}

export async function readOptions(ctx: RequestContext): Promise<ProspectOptions> {
  authorizeSuperAdmin(ctx);
  return prospectOptions();
}

/** Como todo lo de los prospectos, no va a la actividad (pedido del dueño, 2026-12-23). */
export async function saveOptions(ctx: RequestContext, input: unknown): Promise<ProspectOptions> {
  authorizeSuperAdmin(ctx);
  const options = parseInput(optionsSchema, input);
  // Una pestaña de la versión anterior no conoce los seguimientos y los borraría al guardar.
  const hasField = options.statuses.some((status) => status.followUpMessages !== undefined);
  const saved = await pool.query(
    `update prospects_options set options = $1, updated_at = now()
     where $2::boolean or not jsonb_path_exists(options, '$.statuses[*].followUpMessages')`,
    [JSON.stringify(options), hasField],
  );
  if (!saved.rowCount) throw new AppError("conflict", "Recarga la página para conservar los mensajes de seguimiento.");
  return options;
}
