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
