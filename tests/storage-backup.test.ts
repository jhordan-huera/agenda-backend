import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spawnSync } from "node:child_process";
import { emailParts } from "../scripts/backup.ts";
import { packStorage, unpackStorage } from "../scripts/storage-backup.ts";
import { decryptBackup } from "../scripts/backup-crypto.ts";

const pass = randomBytes(32).toString("hex");
const bytes = randomBytes(4096);
const inventory = {
  buckets: [{ id: "privado", public: false, file_size_limit: null, allowed_mime_types: null }],
  entries: [{ bucket: "privado", name: "a/b.pdf", size: bytes.length, mime: "application/pdf", version: "1" }],
};
const content = packStorage(inventory, [bytes], pass);
assert.deepEqual(unpackStorage(content, pass).files, [bytes]);
assert.throws(() => decryptBackup(content, pass));
assert.throws(() => unpackStorage(content, "incorrecta"));
assert.throws(() => unpackStorage(content.subarray(1), pass));
assert.throws(() => packStorage(inventory, [], pass));
assert.throws(() => packStorage(inventory, [bytes.subarray(1)], pass));
assert.throws(() => packStorage({ ...inventory, entries: [{ ...inventory.entries[0], name: "../fuera" }] }, [bytes], pass));
console.log("  ✓ Binarios recuperables, formato separado, rutas y tamaño comprobados");
const sql = { filename: "base.sql.gz.enc", content: Buffer.alloc(400_000) };
const storage = { filename: "base.storage.gz.enc", content: Buffer.alloc(23_500_000, 42) };
assert.deepEqual(emailParts(sql), [sql]);
assert.deepEqual(emailParts(storage), [storage]);
for (const size of [23_500_000, 25_000_000]) {
  const original = { ...storage, content: Buffer.alloc(size, 42) };
  const parts = emailParts(original, size < 24_500_000);
  assert.equal(parts.length, 2);
  assert.match(parts[0].filename, /part-0001-de-0002$/);
  assert.match(parts[1].filename, /part-0002-de-0002$/);
  assert.deepEqual(Buffer.concat(parts.map(p => p.content)), original.content);
}
console.log("  ✓ Adjuntos individuales y partes numeradas por tamaño o reintento");
const dir = mkdtempSync(join(tmpdir(), "agenda-storage-test-"));
try {
  const parts = [content.subarray(0, 200), content.subarray(200)].map((b, i) => {
    const name = join(dir, String(i));
    writeFileSync(name, b);
    return name;
  });
  const run = spawnSync(process.execPath, ["scripts/storage-backup.ts", "--extraer", ...parts], {
    env: { ...process.env, HOME: dir, BACKUP_PASSPHRASE: pass },
  });
  assert.equal(run.status, 0);
  const root = join(dir, "Agenda360-copias");
  assert.deepEqual(readFileSync(join(root, readdirSync(root)[0], "privado/a/b.pdf")), bytes);
  console.log("  ✓ Extracción local desde dos partes con su ruta original");
} finally {
  rmSync(dir, { recursive: true, force: true });
}

// Un archivo estable, uno que se reemplaza sin cambiar de tamaño y otro que se elimina.
const { createSnapshot, restoreSnapshot, openState } = await import("../scripts/storage-backup.ts");
const entry = inventory.entries[0];
const start = { ...inventory, entries: [entry, { ...entry, name: "otro" }, { ...entry, name: "borrar" }] };
const modified = randomBytes(bytes.length);
const calls: string[] = [];
const get = async (e: typeof entry) => {
  calls.push(e.name);
  return e.version === "2" ? modified : bytes;
};
const base = await createSnapshot(start, undefined, "2026-12-25", pass, get);
assert.equal(base.kind, "completa");
assert.equal(base.downloaded, bytes.length * 3);
calls.length = 0;
const unchanged = await createSnapshot(start, base.snapshot, "2026-12-26", pass, get);
assert.equal(unchanged.downloaded, 0);
assert.deepEqual(calls, []);
const next = { ...inventory, entries: [entry, { ...entry, name: "otro", version: "2" }, { ...entry, name: "nuevo" }] };
const delta = await createSnapshot(next, unchanged.snapshot, "2026-12-27", pass, get);
assert.deepEqual(calls, ["otro", "nuevo"]);
assert.equal(delta.removed, 1);
assert.deepEqual(delta.sources, [base.filename]);
const last = await createSnapshot(next, delta.snapshot, "2026-12-28", pass, get);
assert.equal(last.downloaded, 0);
assert.deepEqual(last.sources, [base.filename, delta.filename]);
const sources = new Map([[base.filename, base.file], [delta.filename, delta.file]]);
const restored = await restoreSnapshot(last.file, pass, async n => sources.get(n)!);
assert.deepEqual(restored.files, [bytes, modified, bytes]);
assert.deepEqual(restored.inventory.entries.map(e => e.name), [entry.name, "otro", "nuevo"]);
await assert.rejects(restoreSnapshot(last.file, pass, async () => base.file));
await assert.rejects(restoreSnapshot(delta.file, pass, async () => base.file.subarray(0, 100)));
const empty = await createSnapshot({ ...inventory, entries: [] }, last.snapshot, "2026-12-29", pass, get);
assert.equal(empty.downloaded, 0);
assert.equal(empty.removed, 3);
assert.deepEqual((await restoreSnapshot(empty.file, pass, async () => { throw Error(); })).files, []);
const rollover = await createSnapshot(next, last.snapshot, "2027-01-24", pass, get);
assert.equal(rollover.kind, "completa");
assert.deepEqual(rollover.sources, []);
assert.deepEqual((await restoreSnapshot(rollover.file, pass, async () => { throw Error(); })).files, restored.files);
console.log("  ✓ Sin descargas repetidas, altas, reemplazos, bajas, adjunto incorrecto y nueva completa a los 30 días");

const home = mkdtempSync(join(tmpdir(), "agenda-delta-"));
try {
  const target = join(home, last.filename);
  writeFileSync(target, last.file);
  writeFileSync(join(home, delta.filename), delta.file);
  const recover = () => spawnSync(process.execPath, ["scripts/storage-backup.ts", "--extraer", target], {
    env: { ...process.env, HOME: home, BACKUP_PASSPHRASE: pass },
  });
  assert.equal(recover().status, 1);
  assert(!readdirSync(home).includes("Agenda360-copias"));
  writeFileSync(join(home, base.filename + ".part-0001-de-0002"), base.file.subarray(0, 40));
  assert.equal(recover().status, 1);
  writeFileSync(join(home, base.filename + ".part-0002-de-0002"), base.file.subarray(40));
  assert.equal(recover().status, 0);
  const root = join(home, "Agenda360-copias");
  const folder = join(root, readdirSync(root)[0], "privado");
  assert.deepEqual(readFileSync(join(folder, "otro")), modified);
  assert(!readdirSync(folder).includes("borrar"));
} finally {
  rmSync(home, { recursive: true, force: true });
}
console.log("  ✓ CLI recompone las partes anteriores y rechaza una recuperación incompleta");
const url = process.env.TEST_DATABASE_URL;
if (url && ["localhost", "127.0.0.1"].includes(new URL(url).hostname)) {
  const state = await openState(url, pass, "demo", "destino");
  await state.save(base.snapshot);
  const reload = () => openState(url, pass, "demo", "destino");
  assert.deepEqual((await reload()).previous, base.snapshot);
  // Una entrega fallida no confirma la instantánea intermedia.
  const retry = await createSnapshot(next, (await reload()).previous, "2026-12-29", pass, get);
  assert.equal(retry.changed, 2);
  await (await reload()).save(retry.snapshot);
  assert.deepEqual((await reload()).previous, retry.snapshot);
  assert.equal((await openState(url, pass, "demo", "otro")).previous, undefined);
  assert.equal((await openState(url, pass + "cambio", "demo", "destino")).previous, undefined);
  console.log("  ✓ Estado cifrado, reintento tras fallo y reinicio al cambiar destinatario o clave");
}
