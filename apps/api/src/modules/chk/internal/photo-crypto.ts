import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';
import { AppError } from '../../../platform/errors.js';
import type { PhotoKey } from './photo-keys.js';

const TAG_BYTES = 16;

export interface Sealed {
  readonly ciphertext: Buffer;
  readonly nonce: Buffer;
  readonly keyId: string;
}

/**
 * AES-256-GCM with a fresh random 12-byte nonce for every photo. The visit id is bound in as
 * additional authenticated data, so a row copied onto another visit fails to decrypt (design
 * section 2). The 16-byte tag is stored at the end of the ciphertext.
 */
export function seal(bytes: Buffer, visitId: string, keys: readonly PhotoKey[]): Sealed {
  const active = keys[0];
  if (!active) throw new AppError('not_ready', 'Photos are not set up on this server.');
  const nonce = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', active.key, nonce);
  cipher.setAAD(Buffer.from(visitId));
  const ciphertext = Buffer.concat([cipher.update(bytes), cipher.final(), cipher.getAuthTag()]);
  return { ciphertext, nonce, keyId: active.id };
}

export function open(
  row: { ciphertext: Buffer; nonce: Buffer; key_id: string },
  visitId: string,
  keys: readonly PhotoKey[],
): Buffer {
  const key = keys.find((k) => k.id === row.key_id);
  if (!key) throw new AppError('not_ready', 'This photo cannot be read on this server.');
  try {
    const decipher = createDecipheriv('aes-256-gcm', key.key, row.nonce);
    decipher.setAAD(Buffer.from(visitId));
    decipher.setAuthTag(row.ciphertext.subarray(row.ciphertext.length - TAG_BYTES));
    return Buffer.concat([
      decipher.update(row.ciphertext.subarray(0, row.ciphertext.length - TAG_BYTES)),
      decipher.final(),
    ]);
  } catch {
    // Wrong key, wrong visit or damaged bytes: the photo is treated as unreadable, never partly shown.
    throw new AppError('not_found', 'There is no photo for this visit.');
  }
}
