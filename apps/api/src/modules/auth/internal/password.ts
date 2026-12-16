import { argon2, randomBytes, randomInt, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';
import { COMMON_PASSWORDS } from './common-passwords.js';

/**
 * Passwords: Argon2id hashing with Node's built-in implementation, and the policy of FR-AUTH-06
 * (docs/modules/AUTH/design.md section 3). No composition rules; length, a common-password list and
 * two equality checks, as current guidance recommends.
 */

export const ARGON2_PARAMS = { memory: 19456, passes: 2, parallelism: 1, tagLength: 32 } as const;

const SALT_BYTES = 16;
// A stored hash with absurd parameters could make a sign-in use all memory; refuse to run it.
const MAX_MEMORY_KIB = 262_144;
const MAX_PASSES = 10;
const MAX_PARALLELISM = 8;

const deriveKey = promisify(argon2);

const encode = (bytes: Buffer): string => bytes.toString('base64').split('=').join('');

async function derive(
  password: string,
  salt: Buffer,
  params: { memory: number; passes: number; parallelism: number; tagLength: number },
): Promise<Buffer> {
  return deriveKey('argon2id', { message: password, nonce: salt, ...params });
}

/** `$argon2id$v=19$m=19456,t=2,p=1$<salt>$<hash>`: the parameters travel with the hash. */
export async function hashPassword(password: string): Promise<string> {
  const salt = randomBytes(SALT_BYTES);
  const hash = await derive(password, salt, ARGON2_PARAMS);
  const { memory, passes, parallelism } = ARGON2_PARAMS;
  return `$argon2id$v=19$m=${memory},t=${passes},p=${parallelism}$${encode(salt)}$${encode(hash)}`;
}

const PHC = /^\$argon2id\$v=19\$m=(\d+),t=(\d+),p=(\d+)\$([A-Za-z0-9+/]+)\$([A-Za-z0-9+/]+)$/;

export interface PasswordCheck {
  readonly valid: boolean;
  /** The password is right but the stored hash uses older parameters: store a fresh hash. */
  readonly needsRehash: boolean;
}

export async function verifyPassword(password: string, stored: string): Promise<PasswordCheck> {
  const failed: PasswordCheck = { valid: false, needsRehash: false };
  const match = PHC.exec(stored);
  if (!match) return failed;
  const memory = Number(match[1]);
  const passes = Number(match[2]);
  const parallelism = Number(match[3]);
  const salt = Buffer.from(match[4] ?? '', 'base64');
  const expected = Buffer.from(match[5] ?? '', 'base64');
  if (
    memory > MAX_MEMORY_KIB ||
    passes > MAX_PASSES ||
    parallelism > MAX_PARALLELISM ||
    memory < 8 * parallelism ||
    salt.length < 8 ||
    expected.length < 16
  ) {
    return failed;
  }
  let actual: Buffer;
  try {
    actual = await derive(password, salt, {
      memory,
      passes,
      parallelism,
      tagLength: expected.length,
    });
  } catch {
    return failed;
  }
  if (actual.length !== expected.length || !timingSafeEqual(actual, expected)) return failed;
  const current =
    memory === ARGON2_PARAMS.memory &&
    passes === ARGON2_PARAMS.passes &&
    parallelism === ARGON2_PARAMS.parallelism &&
    expected.length === ARGON2_PARAMS.tagLength;
  return { valid: true, needsRehash: !current };
}

let dummyHash: Promise<string> | undefined;

/**
 * A hash to check against when the user does not exist, so an unknown name costs the same time as a
 * wrong password and the two cannot be told apart (FR-AUTH-05, TC-AUTH-10).
 */
export function dummyPasswordHash(): Promise<string> {
  dummyHash ??= hashPassword(randomBytes(16).toString('hex'));
  return dummyHash;
}

export type PasswordProblem =
  'too_short' | 'too_long' | 'too_common' | 'same_as_username' | 'same_as_current';

export const MIN_PASSWORD_LENGTH = 12;
export const MAX_PASSWORD_LENGTH = 128;

export function checkPassword(
  password: string,
  context: { username: string; currentPassword?: string },
): PasswordProblem[] {
  const problems: PasswordProblem[] = [];
  const length = [...password].length; // code points, so one emoji counts as one
  if (length < MIN_PASSWORD_LENGTH) problems.push('too_short');
  if (length > MAX_PASSWORD_LENGTH) problems.push('too_long');
  const lower = password.toLowerCase();
  if (COMMON_PASSWORDS.has(lower)) problems.push('too_common');
  if (lower === context.username.toLowerCase()) problems.push('same_as_username');
  if (context.currentPassword !== undefined && password === context.currentPassword) {
    problems.push('same_as_current');
  }
  return problems;
}

export const PASSWORD_PROBLEM_MESSAGES: Record<PasswordProblem, string> = {
  too_short: `Use at least ${MIN_PASSWORD_LENGTH} characters.`,
  too_long: `Use at most ${MAX_PASSWORD_LENGTH} characters.`,
  too_common: 'This password is too common. Choose a different one.',
  same_as_username: 'The password must not be the same as the username.',
  same_as_current: 'Choose a password different from the current one.',
};

// No 0/O, 1/l/I: an operator reads this aloud or types it from a terminal.
const ONE_TIME_ALPHABET = 'abcdefghjkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789';

/** 20 random characters (about 114 bits), shown once to the operator and never stored in plain form. */
export function generateOneTimePassword(): string {
  let password = '';
  for (let i = 0; i < 20; i++) password += ONE_TIME_ALPHABET[randomInt(ONE_TIME_ALPHABET.length)];
  return password;
}
