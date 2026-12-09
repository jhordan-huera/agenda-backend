// La lista de rutas de la API (spec 059): al repartir el código en módulos, ninguna ruta puede cambiar de
// método ni de camino, aparecer o desaparecer. La prueba carga la app sin arrancar el servidor, recorre los
// routers en el orden en que Express los atiende y compara la lista con la foto de tests/fixtures/api-routes.txt.
//
// También falla si una ruta con `:parámetro` tapa a una de camino fijo registrada después (p. ej.
// GET /x/:id antes de GET /x/nueva): esa ruta nunca se atendería. Es lo único que podría cambiar al repartir
// los routers de un archivo en varios.
//
// Para rehacer la foto a propósito (una ruta nueva o quitada en otra spec): UPDATE_ROUTES=1 npm test -- api-routes
import { readFileSync, writeFileSync } from "node:fs";
import express from "express";
import { checks } from "./helpers/harness.ts";

const { ok, done } = checks();
const FIXTURE = new URL("./fixtures/api-routes.txt", import.meta.url);

interface RouterLike {
  stack: Layer[];
}
interface Layer {
  route?: { path: string | string[]; methods: Record<string, boolean> };
  handle: unknown;
  /** El camino con que se montó (lo anota el registro de abajo). */
  mountPath?: string | string[];
}

// Express 5 no guarda en texto el camino con que se monta un router: se anota al montarlo.
const routerProto = (express.Router as unknown as { prototype: { use: (...args: unknown[]) => unknown } }).prototype;
const originalUse = routerProto.use;
routerProto.use = function (this: RouterLike, ...args: unknown[]) {
  const before = this.stack.length;
  const result = originalUse.apply(this, args);
  let first = args[0];
  while (Array.isArray(first) && first.length) first = first[0];
  const path = typeof first === "function" ? "/" : (args[0] as string | string[]);
  for (const layer of this.stack.slice(before)) layer.mountPath = path;
  return result;
};

const { app } = await import("../src/app.ts");

const isRouter = (handle: unknown): handle is RouterLike =>
  typeof handle === "function" && Array.isArray((handle as Partial<RouterLike>).stack);
const join = (prefix: string, path: string) => (prefix + (path === "/" ? "" : path)).replace(/\/{2,}/g, "/") || "/";
const asList = (path: string | string[]) => (Array.isArray(path) ? path : [path]);

/** Las rutas en el orden en que Express las prueba: «MÉTODO /camino». */
function collect(router: RouterLike, prefix: string, out: string[]): void {
  for (const layer of router.stack) {
    if (layer.route) {
      const methods = Object.keys(layer.route.methods).filter((m) => layer.route!.methods[m]);
      for (const path of asList(layer.route.path)) {
        for (const method of methods) out.push(`${method === "_all" ? "ALL" : method.toUpperCase()} ${join(prefix, path) || "/"}`);
      }
    } else if (isRouter(layer.handle)) {
      for (const path of asList(layer.mountPath ?? "/")) collect(layer.handle, join(prefix, path), out);
    }
  }
}

const routes: string[] = [];
collect((app as unknown as { router: RouterLike }).router, "", routes);

console.log("La lista de rutas");
ok(routes.length > 100, `la app tiene sus rutas (${routes.length})`, routes.length);
// Un comodín sólo al final («*path», como en /files/public/:bucket/*path); partes opcionales, ninguna.
ok(!routes.some((r) => /[{}()]|\*[^/]*\//.test(r)), "sin partes opcionales ni comodines en medio (la comparación de abajo no los entiende)", routes.filter((r) => /[{}()]|\*[^/]*\//.test(r)));

const sorted = [...routes].sort();
if (process.env.UPDATE_ROUTES === "1") {
  writeFileSync(FIXTURE, sorted.join("\n") + "\n");
  console.log(`  · foto rehecha: ${sorted.length} rutas`);
}
const expected = readFileSync(FIXTURE, "utf8").trim().split("\n");
const missing = expected.filter((r) => !sorted.includes(r));
const added = sorted.filter((r) => !expected.includes(r));
ok(missing.length === 0, "no falta ninguna ruta de la foto", missing);
ok(added.length === 0, "no hay rutas que no estén en la foto", added);
ok(sorted.length === expected.length, `las mismas rutas, ni repetidas (${sorted.length} y ${expected.length} en la foto)`);

console.log("Ninguna ruta tapa a otra");
const segments = (route: string) => route.split(" ")[1].split("/");
/**
 * `a` atiende el camino fijo de `b`: mismo método y cada tramo de `a` es igual, un parámetro donde `b` tiene un
 * tramo fijo, o un comodín final que se lleva el resto.
 */
function covers(a: string, b: string): boolean {
  const [methodA] = a.split(" ");
  const [methodB] = b.split(" ");
  if (methodA !== methodB && methodA !== "ALL") return false;
  const sa = segments(a);
  const sb = segments(b);
  for (let i = 0; i < sa.length; i++) {
    if (sa[i].startsWith("*")) return i < sb.length && !sb[i].startsWith("*");
    if (i >= sb.length) return false;
    if (sa[i] === sb[i]) continue;
    if (!sa[i].startsWith(":") || sb[i].startsWith(":") || sb[i].startsWith("*")) return false;
  }
  return sa.length === sb.length && a !== b;
}
const shadowed: string[] = [];
routes.forEach((b, index) => {
  const a = routes.slice(0, index).find((earlier) => covers(earlier, b));
  if (a) shadowed.push(`${a} tapa ${b}`);
});
ok(shadowed.length === 0, "ningún camino con :parámetro tapa uno fijo registrado después", shadowed);

done("de la lista de rutas");
// La app abre el pool y temporizadores al cargarse: la prueba termina aquí.
process.exit();
