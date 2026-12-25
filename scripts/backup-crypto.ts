import { createCipheriv, createDecipheriv, randomBytes, scryptSync } from "node:crypto";
import { gunzipSync, gzipSync } from "node:zlib";

/**
 * Formato de las copias de seguridad (.sql.gz.enc): el volcado SQL comprimido con gzip y cifrado
 * con AES-256-GCM. La clave sale de BACKUP_PASSPHRASE con scrypt (lento a propósito: adivinarla
 * por fuerza bruta es inviable) y GCM detecta cualquier cambio en el archivo.
 *
 * Archivo: MAGIC · sal (16 bytes) · IV (12) · etiqueta GCM (16) · datos cifrados.
 */

const MAGIC = Buffer.from("AGENDA360-BACKUP-1\n");
const STORAGE_MAGIC = Buffer.from("AGENDA360-STORAGE-1\n");
const DELTA_MAGIC = Buffer.from("AGENDA360-DELTA-1\n");
const SALT_BYTES = 16;
const IV_BYTES = 12;
const TAG_BYTES = 16;
/** scrypt N=2^16, r=8: ~64 MB de memoria y una fracción de segundo por intento. */
const SCRYPT = { N: 2 ** 16, r: 8, p: 1, maxmem: 128 * 2 ** 16 * 8 * 2 };
/** Mínimo para que la clave no se pueda adivinar. */
export const MIN_PASSPHRASE_LENGTH = 20;

function deriveKey(passphrase: string, salt: Buffer): Buffer {
  return scryptSync(passphrase, salt, 32, SCRYPT);
}

export function encryptBackup(sql: string, passphrase: string): Buffer {
  return encryptBytes(Buffer.from(sql, "utf8"), passphrase, MAGIC);
}

export function encryptStorage(data: Buffer, passphrase: string): Buffer {
  return encryptBytes(data, passphrase, STORAGE_MAGIC);
}

export function encryptDelta(data: Buffer, passphrase: string): Buffer {
  return encryptBytes(data, passphrase, DELTA_MAGIC);
}

export function decryptDelta(file: Buffer, passphrase: string): Buffer {
  return decryptBytes(file, passphrase, DELTA_MAGIC);
}

export function isDelta(file: Buffer): boolean {
  return file.subarray(0, DELTA_MAGIC.length).equals(DELTA_MAGIC);
}

function encryptBytes(data: Buffer, passphrase: string, magic: Buffer): Buffer {
  const salt = randomBytes(SALT_BYTES);
  const iv = randomBytes(IV_BYTES);
  const cipher = createCipheriv("aes-256-gcm", deriveKey(passphrase, salt), iv);
  const encrypted = Buffer.concat([cipher.update(gzipSync(data, { level: 9 })), cipher.final()]);
  return Buffer.concat([magic, salt, iv, cipher.getAuthTag(), encrypted]);
}

export class BackupDecryptError extends Error {}

export function decryptBackup(file: Buffer, passphrase: string): string {
  return decryptBytes(file, passphrase, MAGIC).toString("utf8");
}

export function decryptStorage(file: Buffer, passphrase: string): Buffer {
  return decryptBytes(file, passphrase, STORAGE_MAGIC);
}

function decryptBytes(file: Buffer, passphrase: string, magic: Buffer): Buffer {
  if (file.length < magic.length + SALT_BYTES + IV_BYTES + TAG_BYTES || !file.subarray(0, magic.length).equals(magic)) {
    throw new BackupDecryptError("Ese archivo no es una copia de seguridad de Agenda360.");
  }
  let offset = magic.length;
  const salt = file.subarray(offset, (offset += SALT_BYTES));
  const iv = file.subarray(offset, (offset += IV_BYTES));
  const tag = file.subarray(offset, (offset += TAG_BYTES));
  const decipher = createDecipheriv("aes-256-gcm", deriveKey(passphrase, salt), iv);
  decipher.setAuthTag(tag);
  try {
    return gunzipSync(Buffer.concat([decipher.update(file.subarray(offset)), decipher.final()]));
  } catch {
    throw new BackupDecryptError("La clave no es correcta o el archivo está dañado.");
  }
}
