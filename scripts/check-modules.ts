/**
 * `npm run check:modules` (spec 059): los límites entre los módulos del backend. Ver docs/arquitectura.md.
 *
 * El código de la app está en la base común (`src/core`) y en un módulo por área (`src/modules/<módulo>`). Cada
 * módulo ofrece a los demás sólo lo que exporta su `index.ts` (la puerta pública); lo demás es interno. Este script
 * lee los imports de `src` y `scripts` y lista:
 *
 *   1. «interno»: un archivo de fuera de un módulo que usa un archivo interno del módulo;
 *   2. «base»: la base común que usa algo que no es de la base (un módulo, un punto de entrada o código sin módulo);
 *   3. «entrada»: un módulo que usa un punto de entrada (`src/app.ts`, `src/routes.ts`, `src/jobs`, `scripts`…);
 *   4. «ciclo»: módulos que se necesitan entre sí, salvo los de ALLOWED_CYCLES;
 *   5. «puerta»: un módulo sin `index.ts`, sin su comentario de cabecera, o con `export *`;
 *   6. «tamaño»: un archivo de `src` de más de 800 líneas, salvo los de SIZE_EXCEPTIONS;
 *   7. «pendiente»: código que todavía no está en la base ni en un módulo (mientras dura la reorganización).
 *
 * Las pruebas (`tests/`) no cuentan: pueden usar lo interno de cualquier módulo. El código compartido con el front
 * (`src/shared`) lo usan todos y no es de ningún módulo.
 *
 * MODE «informe» muestra la lista y termina bien; «obligatoria» falla si encuentra algo. Lee los imports con
 * TypeScript (ya está en el proyecto), que ignora los comentarios y los textos.
 */
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import ts from "typescript";

const MODE = "informe" as "informe" | "obligatoria";
const MAX_LINES = 800;
/** Archivos que pueden pasar de MAX_LINES: datos, no lógica (ver docs/arquitectura.md, «Excepciones»). */
const SIZE_EXCEPTIONS = new Set(["src/db/seed-data.ts"]);
/** Ciclos justificados en docs/arquitectura.md: cada uno, los módulos del ciclo en orden alfabético. */
const ALLOWED_CYCLES: string[][] = [];

const ROOT = path.resolve(import.meta.dirname, "..");

type Place =
  | { kind: "core" }
  | { kind: "module"; name: string }
  | { kind: "entry" }
  | { kind: "shared" }
  | { kind: "pending" };

type Rule = "interno" | "base" | "entrada" | "ciclo" | "puerta" | "tamaño" | "pendiente";

interface Finding {
  rule: Rule;
  message: string;
}

const ENTRY_FILES = new Set(["src/app.ts", "src/server.ts", "src/routes.ts"]);
const ENTRY_DIRS = ["src/jobs/", "src/db/", "scripts/"];

function placeOf(file: string): Place {
  if (file.startsWith("src/core/")) return { kind: "core" };
  const module = /^src\/modules\/([^/]+)\//.exec(file);
  if (module) return { kind: "module", name: module[1] };
  if (file.startsWith("src/shared/")) return { kind: "shared" };
  if (ENTRY_FILES.has(file) || ENTRY_DIRS.some((dir) => file.startsWith(dir))) return { kind: "entry" };
  return { kind: "pending" };
}

/** «src/modules/citas/x.ts» → «citas (x.ts)»; para los mensajes. */
const describe = (file: string, place: Place) =>
  place.kind === "module" ? `${place.name} (${file.slice(`src/modules/${place.name}/`.length)})` : file;

/** El archivo al que apunta un import relativo, o null si es un paquete o no está entre los archivos. */
function resolveImport(from: string, specifier: string, files: Map<string, string>): string | null {
  if (!specifier.startsWith(".")) return null;
  const target = path.posix.normalize(path.posix.join(path.posix.dirname(from), specifier));
  for (const candidate of [target, `${target}.ts`, `${target}/index.ts`]) if (files.has(candidate)) return candidate;
  return null;
}

/** Los ciclos entre módulos (componentes fuertemente conexos de más de un módulo, algoritmo de Tarjan). */
function cyclesOf(edges: Map<string, Set<string>>): string[][] {
  let index = 0;
  const stack: string[] = [];
  const onStack = new Set<string>();
  const order = new Map<string, number>();
  const low = new Map<string, number>();
  const found: string[][] = [];
  const visit = (node: string) => {
    order.set(node, index);
    low.set(node, index++);
    stack.push(node);
    onStack.add(node);
    for (const next of edges.get(node) ?? []) {
      if (!order.has(next)) {
        visit(next);
        low.set(node, Math.min(low.get(node)!, low.get(next)!));
      } else if (onStack.has(next)) low.set(node, Math.min(low.get(node)!, order.get(next)!));
    }
    if (low.get(node) === order.get(node)) {
      const component: string[] = [];
      let member: string;
      do {
        member = stack.pop()!;
        onStack.delete(member);
        component.push(member);
      } while (member !== node);
      if (component.length > 1) found.push(component.sort());
    }
  };
  for (const node of edges.keys()) if (!order.has(node)) visit(node);
  return found;
}

/** Revisa un conjunto de archivos (ruta relativa al repo → contenido). */
export function findViolations(files: Map<string, string>): Finding[] {
  const findings: Finding[] = [];
  const edges = new Map<string, Set<string>>();
  const modules = new Set<string>();
  const pendingByFolder = new Map<string, number>();

  for (const [file, text] of files) {
    const from = placeOf(file);
    if (from.kind === "shared") continue;
    if (from.kind === "module") {
      modules.add(from.name);
      if (!edges.has(from.name)) edges.set(from.name, new Set());
    }
    if (from.kind === "pending") {
      const folder = path.posix.dirname(file);
      pendingByFolder.set(folder, (pendingByFolder.get(folder) ?? 0) + 1);
    }
    const lines = text.split("\n").length - (text.endsWith("\n") ? 1 : 0);
    if (file.startsWith("src/") && lines > MAX_LINES && !SIZE_EXCEPTIONS.has(file)) {
      findings.push({ rule: "tamaño", message: `${file} tiene ${lines} líneas (el máximo es ${MAX_LINES}): pártelo por tema.` });
    }

    for (const imported of ts.preProcessFile(text, true, true).importedFiles) {
      const target = resolveImport(file, imported.fileName, files);
      if (!target) continue;
      const to = placeOf(target);
      const where = `${file}:${text.slice(0, imported.pos).split("\n").length}`;
      if (to.kind === "shared") continue;

      if (to.kind === "module" && !(from.kind === "module" && from.name === to.name) && target !== `src/modules/${to.name}/index.ts`) {
        findings.push({
          rule: "interno",
          message: `${where} usa lo interno de ${describe(target, to)}. Usa src/modules/${to.name}/index.ts (si no lo ofrece, agrégalo ahí).`,
        });
      }
      if (from.kind === "core" && to.kind !== "core") {
        findings.push({ rule: "base", message: `${where}: la base común no puede usar ${target}. Pasa lo que necesita a src/core o recíbelo como parámetro.` });
      }
      if (from.kind === "module" && to.kind === "entry") {
        findings.push({ rule: "entrada", message: `${where}: un módulo no puede usar el punto de entrada ${target}.` });
      }
      if (from.kind === "module" && to.kind === "module" && from.name !== to.name) edges.get(from.name)!.add(to.name);
    }
  }

  for (const module of modules) {
    const index = files.get(`src/modules/${module}/index.ts`);
    if (index === undefined) {
      findings.push({ rule: "puerta", message: `src/modules/${module} no tiene index.ts: créalo con lo que el módulo ofrece a los demás.` });
      continue;
    }
    if (!index.trimStart().startsWith("/**")) {
      findings.push({ rule: "puerta", message: `src/modules/${module}/index.ts no empieza con su comentario: qué hace, qué ofrece y de qué depende.` });
    }
    if (/^\s*export\s+(type\s+)?\*/m.test(index)) {
      findings.push({ rule: "puerta", message: `src/modules/${module}/index.ts usa «export *»: exporta con nombre lo que ofrece, para que se vea qué es público.` });
    }
  }

  const allowed = new Set(ALLOWED_CYCLES.map((cycle) => [...cycle].sort().join(" ")));
  for (const cycle of cyclesOf(edges)) {
    if (allowed.has(cycle.join(" "))) continue;
    const pairs = cycle.flatMap((a) => cycle.filter((b) => edges.get(a)!.has(b)).map((b) => `${a} → ${b}`));
    findings.push({ rule: "ciclo", message: `${cycle.join(", ")} se necesitan entre sí (${pairs.join("; ")}). Corta el ciclo o justifícalo en docs/arquitectura.md.` });
  }

  for (const [folder, count] of [...pendingByFolder].sort()) {
    findings.push({ rule: "pendiente", message: `${folder}: ${count} archivo(s) todavía sin módulo.` });
  }
  return findings;
}

/** Un caso de prueba en memoria: si el script no encuentra estos tres, no sirve y se detiene. */
function selfTest(): void {
  const sample = new Map([
    ["src/modules/a/index.ts", `/** A. */\nexport { x } from "./x.ts";\n`],
    ["src/modules/a/x.ts", `import { y } from "../b/y.ts";\nexport const x = y;\n`],
    ["src/modules/b/index.ts", `/** B. */\nexport { y } from "./y.ts";\n`],
    ["src/modules/b/y.ts", `// import { nada } from "../a/x.ts";\nimport { x } from "../a/index.ts";\nexport const y = 1;\n`],
    ["src/core/c.ts", `import { y } from "../modules/b/index.ts";\n`],
  ]);
  const rules = findViolations(sample).map((finding) => finding.rule);
  const expected: Rule[] = ["interno", "base", "ciclo"];
  const missing = expected.filter((rule) => !rules.includes(rule));
  if (missing.length || rules.length !== expected.length) {
    console.error(`✗ check:modules no pasó su propio caso de prueba (esperaba ${expected.join(", ")}; encontró ${rules.join(", ") || "nada"}).`);
    process.exit(1);
  }
}

function readRepo(): Map<string, string> {
  const files = new Map<string, string>();
  for (const dir of ["src", "scripts"]) {
    for (const entry of readdirSync(path.join(ROOT, dir), { recursive: true, withFileTypes: true })) {
      if (!entry.isFile() || !entry.name.endsWith(".ts") || entry.name.endsWith(".d.ts")) continue;
      const absolute = path.join(entry.parentPath, entry.name);
      files.set(path.relative(ROOT, absolute).split(path.sep).join("/"), readFileSync(absolute, "utf8"));
    }
  }
  return files;
}

selfTest();
const findings = findViolations(readRepo());
const TITLES: Record<Rule, string> = {
  interno: "Usa lo interno de otro módulo",
  base: "La base común usa algo de fuera",
  entrada: "Un módulo usa un punto de entrada",
  ciclo: "Ciclos entre módulos",
  puerta: "Puertas públicas",
  tamaño: `Archivos de más de ${MAX_LINES} líneas`,
  pendiente: "Pendiente: código sin módulo todavía",
};
for (const rule of Object.keys(TITLES) as Rule[]) {
  const list = findings.filter((finding) => finding.rule === rule);
  if (!list.length) continue;
  console.log(`\n${TITLES[rule]} (${list.length})`);
  for (const finding of list) console.log(`  · ${finding.message}`);
}
const counts = (Object.keys(TITLES) as Rule[]).map((rule) => `${rule} ${findings.filter((finding) => finding.rule === rule).length}`);
console.log(`\ncheck:modules (${MODE}): ${counts.join(" · ")}`);
if (!findings.length) console.log("✓ Los módulos respetan sus límites.");
else if (MODE === "obligatoria") {
  console.error("✗ Hay límites rotos: arréglalos antes de fusionar (ver docs/arquitectura.md).");
  process.exit(1);
} else console.log("Modo informe: la lista no frena el PR mientras dura la reorganización (spec 059).");
