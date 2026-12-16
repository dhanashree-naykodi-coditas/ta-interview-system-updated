import { randomBytes } from 'node:crypto';
import { ConfigError } from '../../../platform/config.js';

/** One photo encryption key: an id stored with each photo, and 32 secret bytes. */
export interface PhotoKey {
  readonly id: string;
  readonly key: Buffer;
}

/**
 * `PHOTO_KEYS=id:base64,id:base64`. The first key encrypts new photos; every key can still decrypt,
 * so rotating means putting a new key first and dropping the old one after the 7-day retention has
 * aged its photos out (docs/security-design.md section 6). The error names the variable, never a value.
 * Unset means photos are switched off: check-in itself never depends on them (FR-CHK-05).
 */
export function loadPhotoKeys(env: Record<string, string | undefined>): PhotoKey[] {
  const raw = env.PHOTO_KEYS?.trim();
  if (!raw) return [];
  const keys: PhotoKey[] = [];
  for (const part of raw.split(',')) {
    const [id, encoded, ...rest] = part.trim().split(':');
    const key = encoded ? Buffer.from(encoded, 'base64') : Buffer.alloc(0);
    if (!id || !/^[A-Za-z0-9_-]{1,32}$/.test(id) || rest.length > 0 || key.length !== 32) {
      throw new ConfigError(['PHOTO_KEYS']);
    }
    if (keys.some((k) => k.id === id)) throw new ConfigError(['PHOTO_KEYS']);
    keys.push({ id, key });
  }
  return keys;
}

/** A fresh random key in the `PHOTO_KEYS` format, for the operator and for tests. */
export function generatePhotoKey(id: string): string {
  return `${id}:${randomBytes(32).toString('base64')}`;
}
