import { argon2Sync, createECDH, randomBytes, timingSafeEqual } from 'node:crypto';
import { Kysely, PostgresDialect, sql } from 'kysely';
import pg from 'pg';
import { generateRequestDetails, generateVAPIDKeys } from 'web-push';
import { describe, expect, it } from 'vitest';
import { EXTENSION_MINUTES } from '@ta/contracts';

// TC-PLAT-01 (T-PLAT-01, RV-ARCH-05): prove the pieces the design depends on work together on this
// Node version before any module is built on them.

const adminUrl =
  process.env.TEST_ADMIN_URL ?? 'postgres://postgres:ta_dev_admin_only@127.0.0.1:55432/postgres';

describe('toolchain smoke test', () => {
  it('hashes and verifies a password with the built-in Argon2id (security-design section 3)', () => {
    const params = { parallelism: 1, tagLength: 32, memory: 19456, passes: 2 } as const;
    const nonce = randomBytes(16);
    const hash = argon2Sync('argon2id', {
      message: Buffer.from('correct horse battery staple'),
      nonce,
      ...params,
    });
    const again = argon2Sync('argon2id', {
      message: Buffer.from('correct horse battery staple'),
      nonce,
      ...params,
    });
    const other = argon2Sync('argon2id', {
      message: Buffer.from('wrong password!!'),
      nonce,
      ...params,
    });
    expect(hash).toHaveLength(32);
    expect(timingSafeEqual(hash, again)).toBe(true);
    expect(timingSafeEqual(hash, other)).toBe(false);
  });

  it('runs a typed Kysely query against PostgreSQL 17 through pg', async () => {
    const db = new Kysely<Record<string, never>>({
      dialect: new PostgresDialect({ pool: new pg.Pool({ connectionString: adminUrl, max: 1 }) }),
    });
    try {
      const { rows } = await sql<{ one: number; major: string }>`
        select 1 as one, current_setting('server_version_num')::int / 10000 as major`.execute(db);
      expect(rows[0]?.one).toBe(1);
      expect(Number(rows[0]?.major)).toBeGreaterThanOrEqual(17);
    } finally {
      await db.destroy();
    }
  });

  it('builds an encrypted Web Push request with VAPID headers', async () => {
    const vapid = generateVAPIDKeys();
    const browser = createECDH('prime256v1');
    browser.generateKeys();
    const subscription = {
      endpoint: 'https://push.example.test/send/abc123',
      keys: {
        p256dh: browser.getPublicKey().toString('base64url'),
        auth: randomBytes(16).toString('base64url'),
      },
    };
    const request = await generateRequestDetails(
      subscription,
      JSON.stringify({ title: 'Interview overrun' }),
      {
        vapidDetails: {
          subject: 'mailto:ops@example.test',
          publicKey: vapid.publicKey,
          privateKey: vapid.privateKey,
        },
        TTL: 600,
        topic: 'alert-1',
      },
    );
    expect(request.method).toBe('POST');
    expect(request.endpoint).toBe(subscription.endpoint);
    expect(request.headers['Content-Encoding']).toBe('aes128gcm');
    expect(Number(request.headers['TTL'])).toBe(600);
    expect(request.headers['Topic']).toBe('alert-1');
    expect(String(request.headers['Authorization'])).toMatch(/^vapid t=/);
    expect(Buffer.isBuffer(request.body)).toBe(true);
    expect(request.body.toString('utf8')).not.toContain('Interview overrun');
  });

  it('resolves the shared contracts package from the API workspace', () => {
    expect(EXTENSION_MINUTES).toBe(15);
  });
});
