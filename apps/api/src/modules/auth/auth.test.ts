import { createHash } from 'node:crypto';
import pg from 'pg';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { FakeClock } from '../../../test/support/fake-clock.js';
import { createTestDb, type TestDb } from '../../../test/support/db.js';
import { createDb, type Db } from '../../platform/db.js';
import { EventBus } from '../../platform/events.js';
import { PortRegistry } from '../../platform/ports.js';
import { UnitOfWork } from '../../platform/unit-of-work.js';
import { SettingsService } from '../set/index.js';
import {
  AuthService,
  UserLifecycleHandlerPort,
  type SignInResult,
  type UserLifecycleHandler,
} from './index.js';
import { hashPassword } from './internal/password.js';

// TC-AUTH-04, 05, 06, 09, 10, 11, 12, 13, 14, 17 (T-AUTH-01, 03, 05, 08, 10): accounts, sessions,
// sign-in and lockout, with a clock the test controls.

let testDb: TestDb;
let db: Db;
let retentionDb: Db;
const clock = new FakeClock('2026-12-16T09:00:00.000Z');
const events: { type: string; ids: Record<string, string> }[] = [];
const removed: string[] = [];
let auth: AuthService;
let settings: SettingsService;

const OPERATOR = { type: 'operator' as const, id: 'os-user', label: 'os-user / Asha Rao' };
const GOOD_PASSWORD = 'a long enough passphrase';
const IP = '203.0.113.7';

async function admin<T extends pg.QueryResultRow = pg.QueryResultRow>(
  text: string,
  params: unknown[] = [],
) {
  const client = new pg.Client({ connectionString: testDb.adminUrl });
  await client.connect();
  try {
    return await client.query<T>(text, params);
  } finally {
    await client.end();
  }
}

beforeAll(async () => {
  testDb = await createTestDb();
  db = createDb(testDb.appUrl, 6);
  retentionDb = createDb(testDb.retentionUrl, 2);
  const bus = new EventBus(() => undefined);
  bus.subscribe('user.deactivated', (event) => void events.push(event));
  const uow = new UnitOfWork(db, clock, bus);
  settings = new SettingsService(db, () => clock.nowMs());
  const ports = new PortRegistry();
  const handler: UserLifecycleHandler = {
    onDeactivated: async (_trx, userId) => void removed.push(userId),
  };
  ports.register(UserLifecycleHandlerPort, handler);
  auth = new AuthService({ db, uow, settings, ports });
});
afterAll(async () => {
  await db.destroy();
  await retentionDb.destroy();
  await testDb.destroy();
});
beforeEach(() => {
  clock.set('2026-12-16T09:00:00.000Z');
  events.length = 0;
  removed.length = 0;
});

let counter = 0;
/** Creates a user with a known password and no forced change (as if they had already changed it). */
async function newUser(name = `user${++counter}`, password = GOOD_PASSWORD) {
  const created = await auth.createUser({ username: name, displayName: `User ${name}` }, OPERATOR);
  await admin(
    `update app_user set password_hash = $1, must_change_password = false where id = $2`,
    [await hashPassword(password), created.id],
  );
  return { ...created, username: name, password };
}

const signIn = (username: string, password: string): Promise<SignInResult> =>
  auth.signIn({ username, password, ip: IP, userAgent: 'vitest' });

describe('accounts (FR-AUTH-04, TC-AUTH-04, TC-AUTH-17)', () => {
  it('stores usernames in lower case and refuses a second one that differs only by case', async () => {
    const created = await auth.createUser(
      { username: 'Asha.Rao', displayName: 'Asha Rao' },
      OPERATOR,
    );
    expect(created.oneTimePassword).toHaveLength(20);
    const { rows } = await admin(
      `select username, must_change_password, active from app_user where id = $1`,
      [created.id],
    );
    expect(rows[0]).toEqual({ username: 'asha.rao', must_change_password: true, active: true });
    await expect(
      auth.createUser({ username: 'ASHA.RAO', displayName: 'Someone else' }, OPERATOR),
    ).rejects.toMatchObject({ code: 'validation_failed' });
    await expect(
      admin(
        `insert into app_user (id, username, display_name, password_hash, created_at, password_changed_at)
         values (gen_random_uuid(), 'Asha.RAO', 'x', 'x', now(), now())`,
      ),
    ).rejects.toMatchObject({ code: '23505' });
  });

  it.each([['ab'], ['x'.repeat(65)], ['has space'], ['semi;colon'], ['ünïcode'], ['']])(
    'rejects the username %j',
    async (username) => {
      await expect(
        auth.createUser({ username, displayName: 'Name' }, OPERATOR),
      ).rejects.toMatchObject({ code: 'validation_failed' });
    },
  );

  it('rejects an empty or over-long display name', async () => {
    for (const displayName of ['', 'x'.repeat(101)]) {
      await expect(
        auth.createUser({ username: `valid${++counter}`, displayName }, OPERATOR),
      ).rejects.toMatchObject({ code: 'validation_failed' });
    }
  });

  it('never stores the one-time password in plain form and audits the creation without it', async () => {
    const created = await auth.createUser(
      { username: `plain${++counter}`, displayName: 'P' },
      OPERATOR,
    );
    const { rows } = await admin(`select password_hash from app_user where id = $1`, [created.id]);
    expect(rows[0]?.password_hash).toMatch(/^\$argon2id\$/);
    expect(JSON.stringify(rows)).not.toContain(created.oneTimePassword);
    const audit = await admin(
      `select * from audit_record where action = 'user.created' and target_id = $1`,
      [created.id],
    );
    expect(audit.rows).toHaveLength(1);
    expect(JSON.stringify(audit.rows)).not.toContain(created.oneTimePassword);
    expect(audit.rows[0]).toMatchObject({ actor_type: 'operator', actor_label: OPERATOR.label });
  });

  it('lists only active users, by display name (TC-AUTH-13)', async () => {
    const keep = await newUser();
    const gone = await newUser();
    await auth.deactivateUser(gone.username, OPERATOR);
    const list = await auth.listActiveUsers();
    expect(list.map((u) => u.id)).toContain(keep.id);
    expect(list.map((u) => u.id)).not.toContain(gone.id);
    expect(Object.keys(list[0] ?? {}).sort()).toEqual(['displayName', 'id']);
  });
});

describe('sign in (FR-AUTH-03, TC-AUTH-11)', () => {
  it('returns a fresh random token each time and stores only its SHA-256', async () => {
    const user = await newUser();
    const first = await signIn(user.username, user.password);
    const second = await signIn(user.username.toUpperCase(), user.password);
    expect(first.token).not.toBe(second.token);
    expect(first.token).toMatch(/^[A-Za-z0-9_-]{43}$/);
    const { rows } = await admin(
      `select id, csrf_token, host(ip) as ip, user_agent from session where user_id = $1`,
      [user.id],
    );
    expect(rows).toHaveLength(2);
    const hashes = rows.map((r) => (r.id as Buffer).toString('hex'));
    expect(hashes).toContain(createHash('sha256').update(first.token).digest('hex'));
    expect(JSON.stringify(rows)).not.toContain(first.token);
    expect(first.csrfToken).not.toBe(second.csrfToken);
    expect(rows[0]).toMatchObject({ ip: IP, user_agent: 'vitest' });
  });

  it('gives the session its two expiry instants from the settings (60 minutes idle, 12 hours)', async () => {
    const user = await newUser();
    const result = await signIn(user.username, user.password);
    expect(result.idleExpiresAt.toISOString()).toBe('2026-12-16T10:00:00.000Z');
    expect(result.absoluteExpiresAt.toISOString()).toBe('2026-12-16T21:00:00.000Z');
    expect(result.mustChangePassword).toBe(false);
  });

  it('truncates a very long user agent to 200 characters', async () => {
    const user = await newUser();
    await auth.signIn({
      username: user.username,
      password: user.password,
      ip: IP,
      userAgent: 'u'.repeat(900),
    });
    const { rows } = await admin(`select length(user_agent) as n from session where user_id = $1`, [
      user.id,
    ]);
    expect(rows[0]?.n).toBe(200);
  });

  it('audits success and failure, naming the attempted user and never the password', async () => {
    const user = await newUser();
    await signIn(user.username, user.password);
    await expect(signIn(user.username, 'wrong password here')).rejects.toMatchObject({
      code: 'invalid_credentials',
    });
    const { rows } = await admin(
      `select action, actor_label, after from audit_record where actor_label = $1 order by id`,
      [user.username],
    );
    const actions = rows.map((r) => r.action);
    expect(actions).toEqual(expect.arrayContaining(['auth.login_succeeded', 'auth.login_failed']));
    expect(JSON.stringify(rows)).not.toContain('wrong password here');
    expect(JSON.stringify(rows)).not.toContain(user.password);
  });

  it('upgrades an older password hash after a successful sign-in', async () => {
    const user = await newUser();
    const { argon2 } = await import('node:crypto');
    const { promisify } = await import('node:util');
    const salt = Buffer.alloc(16, 3);
    const weak = await promisify(argon2)('argon2id', {
      message: user.password,
      nonce: salt,
      parallelism: 1,
      tagLength: 32,
      memory: 8192,
      passes: 1,
    });
    const b64 = (b: Buffer) => b.toString('base64').split('=').join('');
    const old = `$argon2id$v=19$m=8192,t=1,p=1$${b64(salt)}$${b64(weak)}`;
    await admin(`update app_user set password_hash = $1 where id = $2`, [old, user.id]);
    await signIn(user.username, user.password);
    const { rows } = await admin(`select password_hash from app_user where id = $1`, [user.id]);
    expect(rows[0]?.password_hash).toContain('m=19456,t=2,p=1');
  });
});

describe('the same failure for every credential problem (FR-AUTH-05, TC-AUTH-10)', () => {
  it('gives wrong password, unknown user, locked and deactivated accounts the same error', async () => {
    const wrong = await newUser();
    const locked = await newUser();
    const inactive = await newUser();
    await auth.deactivateUser(inactive.username, OPERATOR);
    await admin(`update app_user set locked_until = '2026-12-16T09:10:00Z' where id = $1`, [
      locked.id,
    ]);

    const errors = [];
    for (const [name, pw] of [
      [wrong.username, 'not the password!!'],
      ['no.such.user', GOOD_PASSWORD],
      [locked.username, locked.password],
      [inactive.username, inactive.password],
    ] as const) {
      errors.push(await signIn(name, pw).catch((error: unknown) => error));
    }
    for (const error of errors) {
      expect(error).toMatchObject({ code: 'invalid_credentials', status: 401 });
    }
    expect(new Set(errors.map((e) => (e as Error).message)).size).toBe(1);
  });

  it('takes about as long for an unknown user as for a wrong password', async () => {
    const user = await newUser();
    const time = async (fn: () => Promise<unknown>) => {
      const start = performance.now();
      await fn().catch(() => undefined);
      return performance.now() - start;
    };
    const wrong: number[] = [];
    const unknown: number[] = [];
    for (let i = 0; i < 4; i++) {
      wrong.push(await time(() => signIn(user.username, 'wrong password here')));
      unknown.push(await time(() => signIn('nobody.here', 'wrong password here')));
    }
    const median = (xs: number[]) => [...xs].sort((a, b) => a - b)[Math.floor(xs.length / 2)] ?? 0;
    const ratio = median(unknown) / median(wrong);
    expect(ratio).toBeGreaterThan(0.5);
    expect(ratio).toBeLessThan(2);
  });
});

describe('lockout (TC-AUTH-09, EC-SEC-03)', () => {
  it('locks at five failures, refuses even the right password, does not extend the lock, and opens after 15 minutes', async () => {
    const user = await newUser();
    for (let i = 0; i < 5; i++) {
      await expect(signIn(user.username, `wrong password ${i}!!`)).rejects.toMatchObject({
        code: 'invalid_credentials',
      });
    }
    const afterFive = await admin(
      `select failed_attempts, locked_until from app_user where id = $1`,
      [user.id],
    );
    expect(afterFive.rows[0]?.locked_until?.toISOString()).toBe('2026-12-16T09:15:00.000Z');

    clock.advanceMinutes(5);
    await expect(signIn(user.username, user.password)).rejects.toMatchObject({
      code: 'invalid_credentials',
    });
    await expect(signIn(user.username, 'still wrong!!!!')).rejects.toMatchObject({
      code: 'invalid_credentials',
    });
    const during = await admin(`select failed_attempts, locked_until from app_user where id = $1`, [
      user.id,
    ]);
    expect(during.rows[0]?.locked_until?.toISOString()).toBe('2026-12-16T09:15:00.000Z');
    expect(during.rows[0]?.failed_attempts).toBe(5);

    clock.advanceMinutes(10); // 15 minutes after the lock began
    const ok = await signIn(user.username, user.password);
    expect(ok.token).toBeTruthy();
    const reset = await admin(`select failed_attempts, locked_until from app_user where id = $1`, [
      user.id,
    ]);
    expect(reset.rows[0]).toEqual({ failed_attempts: 0, locked_until: null });

    const locks = await admin(
      `select count(*)::int as n from audit_record where action = 'auth.locked' and target_id = $1`,
      [user.id],
    );
    expect(locks.rows[0]?.n).toBe(1);
  });

  it('counts failures from zero again after a lock has expired', async () => {
    const user = await newUser();
    for (let i = 0; i < 5; i++)
      await signIn(user.username, `wrong password ${i}!!`).catch(() => undefined);
    clock.advanceMinutes(16);
    await signIn(user.username, 'wrong again!!!!').catch(() => undefined);
    const { rows } = await admin(
      `select failed_attempts, locked_until from app_user where id = $1`,
      [user.id],
    );
    expect(rows[0]).toEqual({ failed_attempts: 1, locked_until: null });
  });

  it('resets the failure counter on success', async () => {
    const user = await newUser();
    for (let i = 0; i < 3; i++)
      await signIn(user.username, `wrong password ${i}!!`).catch(() => undefined);
    await signIn(user.username, user.password);
    const { rows } = await admin(`select failed_attempts from app_user where id = $1`, [user.id]);
    expect(rows[0]?.failed_attempts).toBe(0);
  });

  it('uses the lockout values from the settings', async () => {
    const user = await newUser();
    await admin(
      `insert into setting (key, value, updated_by, updated_at) values ('lockout_failures', '3', 't', now()), ('lockout_minutes', '30', 't', now())
       on conflict (key) do update set value = excluded.value`,
    );
    const fresh = new SettingsService(db);
    const local = new AuthService({
      db,
      uow: new UnitOfWork(db, clock, new EventBus(() => undefined)),
      settings: fresh,
      ports: new PortRegistry(),
    });
    for (let i = 0; i < 3; i++) {
      await local
        .signIn({ username: user.username, password: 'wrong password!!', ip: IP, userAgent: 'v' })
        .catch(() => undefined);
    }
    const { rows } = await admin(`select locked_until from app_user where id = $1`, [user.id]);
    expect(rows[0]?.locked_until?.toISOString()).toBe('2026-12-16T09:30:00.000Z');
    await admin(`delete from setting where key in ('lockout_failures', 'lockout_minutes')`).catch(
      () => undefined,
    );
  });
});

describe('sessions: expiry and activity (TC-AUTH-05, TC-AUTH-06)', () => {
  it('expires after 60 minutes without a user request, but not before', async () => {
    const user = await newUser();
    const { token } = await signIn(user.username, user.password);
    clock.advanceMinutes(59);
    expect(await auth.authenticate({ token, backgroundPoll: false })).not.toBeNull();
    // that request counted as activity, so the clock restarts from it
    clock.advanceMinutes(59);
    expect(await auth.authenticate({ token, backgroundPoll: false })).not.toBeNull();
    clock.advanceMinutes(61);
    expect(await auth.authenticate({ token, backgroundPoll: false })).toBeNull();
  });

  it('ends at 12 hours however active the user has been', async () => {
    const user = await newUser();
    const { token } = await signIn(user.username, user.password);
    for (let step = 1; step <= 14; step++) {
      clock.advanceMinutes(50); // busy: a request every 50 minutes, so never idle
      expect(await auth.authenticate({ token, backgroundPoll: false })).not.toBeNull();
    }
    clock.advanceMinutes(19); // 11 hours 59 minutes after sign-in
    expect(await auth.authenticate({ token, backgroundPoll: false })).not.toBeNull();
    clock.advanceMinutes(2); // past 12 hours
    expect(await auth.authenticate({ token, backgroundPoll: false })).toBeNull();
  });

  it('does not let background polling keep a session alive, while a user request does', async () => {
    const user = await newUser();
    const polled = await signIn(user.username, user.password);
    const used = await signIn(user.username, user.password);
    for (let minute = 10; minute <= 50; minute += 10) {
      clock.set(new Date(Date.parse('2026-12-16T09:00:00.000Z') + minute * 60_000));
      expect(await auth.authenticate({ token: polled.token, backgroundPoll: true })).not.toBeNull();
    }
    clock.set('2026-12-16T09:50:00.000Z');
    await auth.authenticate({ token: used.token, backgroundPoll: false });
    clock.set('2026-12-16T10:05:00.000Z');
    expect(await auth.authenticate({ token: polled.token, backgroundPoll: true })).toBeNull();
    expect(await auth.authenticate({ token: used.token, backgroundPoll: false })).not.toBeNull();
  });

  it('writes the activity time at most once a minute', async () => {
    const user = await newUser();
    const { token } = await signIn(user.username, user.password);
    clock.advance(30_000);
    await auth.authenticate({ token, backgroundPoll: false });
    const half = await admin(`select last_activity_at from session where user_id = $1`, [user.id]);
    expect(half.rows[0]?.last_activity_at.toISOString()).toBe('2026-12-16T09:00:00.000Z');
    clock.advance(31_000);
    await auth.authenticate({ token, backgroundPoll: false });
    const full = await admin(`select last_activity_at from session where user_id = $1`, [user.id]);
    expect(full.rows[0]?.last_activity_at.toISOString()).toBe('2026-12-16T09:01:01.000Z');
  });

  it('describes the session: the user, the csrf token and both expiry instants', async () => {
    const user = await newUser();
    const signed = await signIn(user.username, user.password);
    const found = await auth.authenticate({ token: signed.token, backgroundPoll: true });
    expect(found).toMatchObject({
      user: { id: user.id, username: user.username, displayName: `User ${user.username}` },
      csrfToken: signed.csrfToken,
      mustChangePassword: false,
    });
    expect(found?.idleExpiresAt.toISOString()).toBe('2026-12-16T10:00:00.000Z');
    expect(found?.absoluteExpiresAt.toISOString()).toBe('2026-12-16T21:00:00.000Z');
  });

  it('treats an unknown, malformed or empty token as no session', async () => {
    for (const token of ['', 'x', 'A'.repeat(43), '../../etc/passwd', 'é'.repeat(43)]) {
      expect(await auth.authenticate({ token, backgroundPoll: false })).toBeNull();
    }
  });
});

describe('sign out', () => {
  it('ends the session at once and audits it; a second sign-out is harmless', async () => {
    const user = await newUser();
    const { token } = await signIn(user.username, user.password);
    await auth.signOut(token);
    expect(await auth.authenticate({ token, backgroundPoll: false })).toBeNull();
    await auth.signOut(token);
    const { rows } = await admin(
      `select count(*)::int as n from audit_record where action = 'auth.logout' and actor_label = $1`,
      [user.username],
    );
    expect(rows[0]?.n).toBe(1);
  });
});

describe('forced change and password change (FR-AUTH-06, TC-AUTH-12)', () => {
  it('shows a one-time password as needing a change, and clears that once it is changed', async () => {
    const created = await auth.createUser(
      { username: `fresh${++counter}`, displayName: 'Fresh' },
      OPERATOR,
    );
    const signed = await signIn(created.username, created.oneTimePassword);
    expect(signed.mustChangePassword).toBe(true);
    const session = await auth.authenticate({ token: signed.token, backgroundPoll: false });
    expect(session?.mustChangePassword).toBe(true);

    await auth.changePassword({
      userId: created.id,
      keepSessionToken: signed.token,
      currentPassword: created.oneTimePassword,
      newPassword: 'my own new passphrase',
    });
    const after = await auth.authenticate({ token: signed.token, backgroundPoll: false });
    expect(after?.mustChangePassword).toBe(false);
    await signIn(created.username, 'my own new passphrase');
  });

  it("ends the user's other sessions when the password changes, and keeps the current one", async () => {
    const user = await newUser();
    const here = await signIn(user.username, user.password);
    const elsewhere = await signIn(user.username, user.password);
    await auth.changePassword({
      userId: user.id,
      keepSessionToken: here.token,
      currentPassword: user.password,
      newPassword: 'a brand new passphrase',
    });
    expect(await auth.authenticate({ token: here.token, backgroundPoll: false })).not.toBeNull();
    expect(await auth.authenticate({ token: elsewhere.token, backgroundPoll: false })).toBeNull();
    const { rows } = await admin(
      `select action from audit_record where action = 'auth.password_changed' and target_id = $1`,
      [user.id],
    );
    expect(rows).toHaveLength(1);
  });

  it('refuses a wrong current password and a password that breaks the policy, naming the field', async () => {
    const user = await newUser();
    const here = await signIn(user.username, user.password);
    const attempt = (currentPassword: string, newPassword: string) =>
      auth.changePassword({
        userId: user.id,
        keepSessionToken: here.token,
        currentPassword,
        newPassword,
      });
    await expect(attempt('not my password!!', 'a brand new passphrase')).rejects.toMatchObject({
      code: 'validation_failed',
      extras: { fieldErrors: [{ field: 'currentPassword' }] },
    });
    for (const bad of [
      'short',
      user.password,
      'password1234',
      user.username.padEnd(12, 'x').slice(0, 11),
    ]) {
      await expect(attempt(user.password, bad)).rejects.toMatchObject({
        code: 'validation_failed',
        extras: { fieldErrors: [{ field: 'newPassword' }] },
      });
    }
    await signIn(user.username, user.password); // still the old one
  });
});

describe('deactivation and reset (EC-SEC-09, EC-SEC-08, TC-AUTH-14, TC-AUTH-17)', () => {
  it('ends every session at once, tells the registered handlers inside the transaction, and publishes the event', async () => {
    const user = await newUser();
    const a = await signIn(user.username, user.password);
    const b = await signIn(user.username, user.password);
    await auth.deactivateUser(user.username, OPERATOR);
    expect(await auth.authenticate({ token: a.token, backgroundPoll: false })).toBeNull();
    expect(await auth.authenticate({ token: b.token, backgroundPoll: false })).toBeNull();
    expect(removed).toEqual([user.id]);
    expect(events).toEqual([{ type: 'user.deactivated', ids: { userId: user.id } }]);
    await expect(signIn(user.username, user.password)).rejects.toMatchObject({
      code: 'invalid_credentials',
    });
    const audit = await admin(
      `select actor_type from audit_record where action = 'user.deactivated' and target_id = $1`,
      [user.id],
    );
    expect(audit.rows).toEqual([{ actor_type: 'operator' }]);
  });

  it('rolls the deactivation back if a handler fails', async () => {
    const user = await newUser();
    const signed = await signIn(user.username, user.password);
    const failing = new PortRegistry();
    failing.register(UserLifecycleHandlerPort, {
      onDeactivated: async () => {
        throw new Error('subscriptions could not be removed');
      },
    });
    const strict = new AuthService({
      db,
      uow: new UnitOfWork(db, clock, new EventBus(() => undefined)),
      settings,
      ports: failing,
    });
    await expect(strict.deactivateUser(user.username, OPERATOR)).rejects.toThrow(/subscriptions/);
    expect(await auth.authenticate({ token: signed.token, backgroundPoll: false })).not.toBeNull();
    const { rows } = await admin(`select active from app_user where id = $1`, [user.id]);
    expect(rows[0]?.active).toBe(true);
  });

  it('refuses to deactivate or reset an account that does not exist', async () => {
    await expect(auth.deactivateUser('no.such.user', OPERATOR)).rejects.toMatchObject({
      code: 'not_found',
    });
    await expect(auth.resetPassword('no.such.user', OPERATOR)).rejects.toMatchObject({
      code: 'not_found',
    });
  });

  it('reset issues a new one-time password, clears a lock, and ends all sessions', async () => {
    const user = await newUser();
    const signed = await signIn(user.username, user.password);
    for (let i = 0; i < 5; i++)
      await signIn(user.username, `wrong password ${i}!!`).catch(() => undefined);
    const reset = await auth.resetPassword(user.username, OPERATOR);
    expect(reset.oneTimePassword).toHaveLength(20);
    expect(await auth.authenticate({ token: signed.token, backgroundPoll: false })).toBeNull();
    const state = await admin(
      `select failed_attempts, locked_until, must_change_password from app_user where id = $1`,
      [user.id],
    );
    expect(state.rows[0]).toEqual({
      failed_attempts: 0,
      locked_until: null,
      must_change_password: true,
    });
    const again = await signIn(user.username, reset.oneTimePassword);
    expect(again.mustChangePassword).toBe(true);
    const audit = await admin(
      `select after from audit_record where action = 'user.password_reset' and target_id = $1`,
      [user.id],
    );
    expect(JSON.stringify(audit.rows)).not.toContain(reset.oneTimePassword);
  });
});

describe('cleaning up old sessions (T-AUTH-03)', () => {
  it('removes sessions that ended or expired more than seven days ago, through the retention role only', async () => {
    const user = await newUser();
    const old = await signIn(user.username, user.password);
    const recent = await signIn(user.username, user.password);
    const live = await signIn(user.username, user.password);
    await admin(
      `update session set absolute_expires_at = '2026-12-01T00:00:00Z', idle_expires_at = '2026-12-01T00:00:00Z' where id = $1`,
      [createHash('sha256').update(old.token).digest()],
    );
    await admin(`update session set revoked_at = '2026-12-14T00:00:00Z' where id = $1`, [
      createHash('sha256').update(recent.token).digest(),
    ]);
    const client = new pg.Client({ connectionString: testDb.appUrl });
    await client.connect();
    await expect(client.query(`delete from session`)).rejects.toMatchObject({ code: '42501' });
    await client.end();

    const removedRows = await auth.purgeExpiredSessions(retentionDb, new Date(clock.nowMs()));
    expect(removedRows).toBe(1);
    expect(await auth.authenticate({ token: live.token, backgroundPoll: false })).not.toBeNull();
  });
});
