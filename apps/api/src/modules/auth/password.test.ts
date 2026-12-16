import { argon2 } from 'node:crypto';
import { promisify } from 'node:util';
import { describe, expect, it } from 'vitest';
import { COMMON_PASSWORDS } from './internal/common-passwords.js';
import {
  ARGON2_PARAMS,
  checkPassword,
  generateOneTimePassword,
  hashPassword,
  verifyPassword,
} from './internal/password.js';

// TC-AUTH-07, TC-AUTH-08, TC-AUTH-17 (T-AUTH-02): the password module.

const noPadding = (buffer: Buffer): string => buffer.toString('base64').split('=').join('');

describe('hashPassword and verifyPassword (TC-AUTH-08)', () => {
  it('produces a PHC string with the documented Argon2id parameters and a fresh salt each time', async () => {
    const a = await hashPassword('correct horse battery');
    const b = await hashPassword('correct horse battery');
    expect(a).toMatch(/^\$argon2id\$v=19\$m=19456,t=2,p=1\$[A-Za-z0-9+/]{22}\$[A-Za-z0-9+/]{43}$/);
    expect(a).not.toBe(b);
    expect(a).not.toContain('correct horse');
  });

  it('accepts the right password and refuses a wrong one', async () => {
    const hash = await hashPassword('correct horse battery');
    expect(await verifyPassword('correct horse battery', hash)).toEqual({
      valid: true,
      needsRehash: false,
    });
    expect((await verifyPassword('correct horse batterz', hash)).valid).toBe(false);
    expect((await verifyPassword('', hash)).valid).toBe(false);
  });

  it('says a hash made with older parameters should be upgraded after a successful check', async () => {
    const salt = Buffer.alloc(16, 7);
    const weak = await promisify(argon2)('argon2id', {
      message: 'correct horse battery',
      nonce: salt,
      parallelism: 1,
      tagLength: 32,
      memory: 8192,
      passes: 1,
    });
    const phc = `$argon2id$v=19$m=8192,t=1,p=1$${noPadding(salt)}$${noPadding(weak)}`;
    expect(await verifyPassword('correct horse battery', phc)).toEqual({
      valid: true,
      needsRehash: true,
    });
    expect((await verifyPassword('wrong password here', phc)).needsRehash).toBe(false);
  });

  it('treats a malformed stored hash as a failed check, not a crash', async () => {
    for (const bad of ['', 'plain', '$argon2id$garbage', '$bcrypt$x$y']) {
      expect(await verifyPassword('anything at all', bad)).toEqual({
        valid: false,
        needsRehash: false,
      });
    }
  });

  it('records the parameters it uses', () => {
    expect(ARGON2_PARAMS).toEqual({ memory: 19456, passes: 2, parallelism: 1, tagLength: 32 });
  });
});

describe('checkPassword (TC-AUTH-07)', () => {
  const user = { username: 'asha.rao' };

  it('accepts a 12-character password with no composition rules', () => {
    expect(checkPassword('twelve words', user)).toEqual([]);
    expect(checkPassword('aaaaaaaaaaab', user)).toEqual([]);
  });

  it('rejects 11 characters and more than 128', () => {
    expect(checkPassword('elevenchars', user)).toEqual(['too_short']);
    expect(checkPassword('x'.repeat(129), user)).toEqual(['too_long']);
    expect(checkPassword('x'.repeat(128), user)).toEqual([]);
  });

  it('counts Unicode code points, so 12 emoji pass and a pair is not counted twice', () => {
    expect(checkPassword('🔑'.repeat(12), user)).toEqual([]);
    expect(checkPassword('🔑'.repeat(11), user)).toEqual(['too_short']);
  });

  it('rejects a password on the common list, whatever its case', () => {
    expect(checkPassword('Password1234', user)).toEqual(['too_common']);
    expect(checkPassword('QWERTYUIOP12', user)).toEqual(['too_common']);
  });

  it('rejects the username, whatever its case, once it is long enough to be a password', () => {
    expect(checkPassword('Asha.Rao.Asha', { username: 'asha.rao.asha' })).toEqual([
      'same_as_username',
    ]);
  });

  it('rejects the current password', () => {
    expect(checkPassword('twelve words', { ...user, currentPassword: 'twelve words' })).toEqual([
      'same_as_current',
    ]);
  });

  it('reports every reason that applies, in a stable order', () => {
    expect(
      checkPassword('password1234', { username: 'password1234', currentPassword: 'password1234' }),
    ).toEqual(['too_common', 'same_as_username', 'same_as_current']);
  });
});

describe('the common-password list (T-AUTH-02)', () => {
  it('holds at least 1000 entries, all lower-case and long enough to matter', () => {
    expect(COMMON_PASSWORDS.size).toBeGreaterThanOrEqual(1000);
    for (const entry of COMMON_PASSWORDS) {
      expect(entry).toBe(entry.toLowerCase());
      expect([...entry].length).toBeGreaterThanOrEqual(12);
    }
  });
});

describe('generateOneTimePassword (TC-AUTH-17)', () => {
  it('is 20 characters from an alphabet without look-alikes, and different every time', () => {
    const seen = new Set<string>();
    for (let i = 0; i < 200; i++) {
      const password = generateOneTimePassword();
      expect(password).toHaveLength(20);
      expect(password).toMatch(/^[abcdefghjkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789]{20}$/);
      seen.add(password);
    }
    expect(seen.size).toBe(200);
  });

  it('passes the password policy it is issued under', () => {
    for (let i = 0; i < 50; i++) {
      expect(checkPassword(generateOneTimePassword(), { username: 'asha.rao' })).toEqual([]);
    }
  });
});
