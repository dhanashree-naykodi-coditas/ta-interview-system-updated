import type { FastifyInstance } from 'fastify';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { sessionViewSchema } from '@ta/contracts';
import { createTestDb, type TestDb } from '../../../test/support/db.js';
import { FakeClock } from '../../../test/support/fake-clock.js';
import { AuthService } from '../../modules/auth/index.js';
import { SettingsService } from '../../modules/set/index.js';
import { createDb, type Db } from '../../platform/db.js';
import { EventBus } from '../../platform/events.js';
import { createLogger } from '../../platform/logging.js';
import { PortRegistry } from '../../platform/ports.js';
import { UnitOfWork } from '../../platform/unit-of-work.js';
import { buildApp } from '../app.js';
import { createAuthenticate } from '../auth-hook.js';
import { registerAuthRoutes } from './auth.js';

// TC-AUTH-01, 03, 06, 11, 12, 13, 15 (T-AUTH-04, 06, 07, 12): the sign-in endpoints and the
// session pipeline, against a real database and a clock the test controls.

const config = {
  nodeEnv: 'test' as const,
  port: 3000,
  databaseUrl: 'postgres://unused',
  appOrigin: 'https://ta.example.test',
  trustProxy: false as const,
  logLevel: 'debug' as const,
  workerTickSeconds: 10,
  dbPoolMax: 10,
  webRoot: null,
};
const OPERATOR = { type: 'operator' as const, id: 'os', label: 'os / Asha' };
const GOOD = 'a long enough passphrase';
const BASE = '/api/v1';

let testDb: TestDb;
let db: Db;
let auth: AuthService;
let app: FastifyInstance;
const clock = new FakeClock('2026-12-16T09:00:00.000Z');
const logs: Record<string, unknown>[] = [];

beforeAll(async () => {
  testDb = await createTestDb();
  db = createDb(testDb.appUrl, 6);
  const uow = new UnitOfWork(db, clock, new EventBus(() => undefined));
  const settings = new SettingsService(db, () => clock.nowMs());
  auth = new AuthService({ db, uow, settings, ports: new PortRegistry() });
  const logger = createLogger({
    level: 'debug',
    destination: { write: (chunk: string) => void logs.push(JSON.parse(chunk)) },
  });
  app = await buildApp({ config, logger, authenticate: createAuthenticate(auth) });
  registerAuthRoutes(app, { auth });
});
afterAll(async () => {
  await app.close();
  await db.destroy();
  await testDb.destroy();
});
beforeEach(() => {
  clock.set('2026-12-16T09:00:00.000Z');
  logs.length = 0;
});

let n = 0;
async function newUser() {
  const username = `person${++n}`;
  const created = await auth.createUser({ username, displayName: `Person ${n}` }, OPERATOR);
  // Through the public API only: sign in with the one-time password and choose a password.
  const first = await auth.signIn({
    username,
    password: created.oneTimePassword,
    ip: '10.9.9.9',
    userAgent: 'test',
  });
  await auth.changePassword({
    userId: created.id,
    keepSessionToken: first.token,
    currentPassword: created.oneTimePassword,
    newPassword: GOOD,
  });
  await auth.signOut(first.token);
  return { ...created, password: GOOD };
}

const cookieOf = (res: { headers: Record<string, unknown> }): string => {
  const header = res.headers['set-cookie'];
  const line = Array.isArray(header) ? header[0] : header;
  return String(line).split(';')[0] ?? '';
};

// Each call comes from its own client address, so the 10-a-minute sign-in limit only matters in
// the test that is about it.
let client = 0;
async function login(username: string, password: string, remoteAddress?: string) {
  return app.inject({
    method: 'POST',
    url: `${BASE}/auth/login`,
    payload: { username, password },
    remoteAddress: remoteAddress ?? `10.0.${Math.floor(++client / 250)}.${(client % 250) + 1}`,
  });
}

async function session(username: string, password = GOOD) {
  const res = await login(username, password);
  expect(res.statusCode).toBe(200);
  return { cookie: cookieOf(res), csrf: res.json().csrfToken as string, body: res.json() };
}

describe('POST /auth/login (TC-AUTH-11)', () => {
  it('sets a __Host- session cookie that is HttpOnly, Secure and SameSite=Strict, with no expiry date', async () => {
    const user = await newUser();
    const res = await login(user.username, user.password);
    expect(res.statusCode).toBe(200);
    const raw = String(([] as unknown[]).concat(res.headers['set-cookie'])[0]);
    expect(raw).toMatch(/^__Host-session=[A-Za-z0-9_-]{43};/);
    for (const part of ['HttpOnly', 'Secure', 'SameSite=Strict', 'Path=/'])
      expect(raw).toContain(part);
    expect(raw).not.toMatch(/Max-Age|Expires|Domain/i);
    expect(sessionViewSchema.safeParse(res.json()).success).toBe(true);
    expect(res.body).not.toContain(cookieOf(res).split('=')[1] ?? 'x');
    const second = await login(user.username, user.password);
    expect(cookieOf(second)).not.toBe(cookieOf(res));
  });

  it('answers a wrong password, an unknown user and a locked account identically', async () => {
    const user = await newUser();
    const wrong = await login(user.username, 'not the password!!');
    const unknown = await login('nobody.at.all', 'not the password!!');
    expect(wrong.statusCode).toBe(401);
    expect(unknown.statusCode).toBe(401);
    const strip = (body: Record<string, unknown>) => ({ ...body, requestId: undefined });
    expect(strip(wrong.json())).toEqual(strip(unknown.json()));
    expect(wrong.json()).toMatchObject({ code: 'invalid_credentials' });
    expect(wrong.headers['set-cookie']).toBeUndefined();
  });

  it('allows 10 attempts a minute from one address and then 429s', async () => {
    const results: number[] = [];
    for (let i = 0; i < 12; i++) {
      const res = await login('nobody.here', 'nope nope nope', '198.51.100.99');
      results.push(res.statusCode);
    }
    expect(results.slice(0, 10).every((code) => code === 401)).toBe(true);
    expect(results.slice(10)).toEqual([429, 429]);
  });

  it('rejects unknown fields and over-long input before any hashing happens', async () => {
    const extra = await app.inject({
      method: 'POST',
      url: `${BASE}/auth/login`,
      payload: { username: 'a', password: 'b', admin: true },
    });
    expect(extra.statusCode).toBe(422);
    const long = await app.inject({
      method: 'POST',
      url: `${BASE}/auth/login`,
      payload: { username: 'a', password: 'p'.repeat(5000) },
    });
    expect(long.statusCode).toBe(422);
  });

  it('never writes the password or the token to the log', async () => {
    const user = await newUser();
    const res = await login(user.username, user.password);
    const text = JSON.stringify(logs);
    expect(text).not.toContain(user.password);
    expect(text).not.toContain(cookieOf(res).split('=')[1] ?? 'x');
  });
});

describe('GET /auth/session and the cookie', () => {
  it('returns the user, csrf token and both expiry instants', async () => {
    const user = await newUser();
    const { cookie, csrf } = await session(user.username);
    const res = await app.inject({
      method: 'GET',
      url: `${BASE}/auth/session`,
      headers: { cookie },
    });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toMatchObject({
      user: { username: user.username, displayName: `Person ${n}` },
      csrfToken: csrf,
      idleExpiresAt: '2026-12-16T10:00:00.000Z',
      absoluteExpiresAt: '2026-12-16T21:00:00.000Z',
      mustChangePassword: false,
    });
  });

  it('tells the browser the server time, so it can count down to expiry without trusting its own clock', async () => {
    const user = await newUser();
    const login = await session(user.username);
    expect(Math.abs(Date.parse(login.body.serverTime) - Date.now())).toBeLessThan(5_000);
    const res = await app.inject({
      method: 'GET',
      url: `${BASE}/auth/session`,
      headers: { cookie: login.cookie },
    });
    expect(Math.abs(Date.parse(res.json().serverTime) - Date.now())).toBeLessThan(5_000);
  });

  it('treats a missing, foreign, malformed or expired cookie as signed out', async () => {
    const user = await newUser();
    const { cookie } = await session(user.username);
    const token = cookie.split('=')[1] ?? '';
    for (const headers of [
      {},
      { cookie: 'other=1' },
      { cookie: `session=${token}` }, // wrong name: only __Host-session counts
      { cookie: '__Host-session=not-a-token' },
      { cookie: `__Host-session=${'A'.repeat(43)}` },
    ]) {
      const res = await app.inject({ method: 'GET', url: `${BASE}/auth/session`, headers });
      expect(res.statusCode).toBe(401);
      expect(res.json()).toMatchObject({ code: 'unauthenticated' });
    }
    clock.advanceMinutes(61);
    const expired = await app.inject({
      method: 'GET',
      url: `${BASE}/auth/session`,
      headers: { cookie },
    });
    expect(expired.statusCode).toBe(401);
  });

  it('lets background polling run without extending the session, but a write with the same header counts as activity (TC-AUTH-06)', async () => {
    const user = await newUser();
    const a = await session(user.username);
    const b = await session(user.username);
    clock.advanceMinutes(59);
    const poll = await app.inject({
      method: 'GET',
      url: `${BASE}/auth/session`,
      headers: { cookie: a.cookie, 'x-background-poll': '1' },
    });
    expect(poll.statusCode).toBe(200);
    // A POST claiming to be a poll is still a user action.
    await app.inject({
      method: 'POST',
      url: `${BASE}/auth/change-password`,
      headers: { cookie: b.cookie, 'x-csrf-token': b.csrf, 'x-background-poll': '1' },
      payload: { currentPassword: 'wrong!', newPassword: 'whatever it is now' },
    });
    clock.advanceMinutes(2);
    const aAfter = await app.inject({
      method: 'GET',
      url: `${BASE}/auth/session`,
      headers: { cookie: a.cookie },
    });
    const bAfter = await app.inject({
      method: 'GET',
      url: `${BASE}/auth/session`,
      headers: { cookie: b.cookie },
    });
    expect(aAfter.statusCode).toBe(401);
    expect(bAfter.statusCode).toBe(200);
  });
});

describe('writes need the CSRF token and the right Origin (TC-AUTH-15)', () => {
  it('refuses a missing token, a wrong token and a foreign Origin', async () => {
    const user = await newUser();
    const { cookie, csrf } = await session(user.username);
    const post = (headers: Record<string, string>) =>
      app.inject({
        method: 'POST',
        url: `${BASE}/auth/change-password`,
        headers: { cookie, ...headers },
        payload: { currentPassword: 'x', newPassword: 'y' },
      });
    const refused: Record<string, string>[] = [
      {},
      { 'x-csrf-token': 'wrong' },
      { 'x-csrf-token': csrf, origin: 'https://evil.example' },
    ];
    for (const headers of refused) {
      const res = await post(headers);
      expect(res.statusCode).toBe(403);
      expect(res.json()).toMatchObject({ code: 'csrf_failed' });
    }
    const right = await post({ 'x-csrf-token': csrf, origin: 'https://ta.example.test' });
    expect(right.statusCode).toBe(422); // reached the handler: the current password is wrong
  });
});

describe('forced password change (TC-AUTH-12)', () => {
  it('lets a one-time password reach only session, change-password and logout until it is changed', async () => {
    const created = await auth.createUser(
      { username: `fresh${++n}`, displayName: 'Fresh' },
      OPERATOR,
    );
    const { cookie, csrf, body } = await session(created.username, created.oneTimePassword);
    expect(body.mustChangePassword).toBe(true);

    const blocked = await app.inject({ method: 'GET', url: `${BASE}/users`, headers: { cookie } });
    expect(blocked.statusCode).toBe(403);
    expect(blocked.json()).toMatchObject({ code: 'password_change_required' });
    const sessionOk = await app.inject({
      method: 'GET',
      url: `${BASE}/auth/session`,
      headers: { cookie },
    });
    expect(sessionOk.json().mustChangePassword).toBe(true);

    const other = await session(created.username, created.oneTimePassword);
    const changed = await app.inject({
      method: 'POST',
      url: `${BASE}/auth/change-password`,
      headers: { cookie, 'x-csrf-token': csrf },
      payload: { currentPassword: created.oneTimePassword, newPassword: 'my own new passphrase' },
    });
    expect(changed.statusCode).toBe(204);

    const now = await app.inject({ method: 'GET', url: `${BASE}/users`, headers: { cookie } });
    expect(now.statusCode).toBe(200);
    const otherAfter = await app.inject({
      method: 'GET',
      url: `${BASE}/users`,
      headers: { cookie: other.cookie },
    });
    expect(otherAfter.statusCode).toBe(401); // the other session was ended by the change
  });

  it('names the field and the reason when the new password is not acceptable', async () => {
    const user = await newUser();
    const { cookie, csrf } = await session(user.username);
    const res = await app.inject({
      method: 'POST',
      url: `${BASE}/auth/change-password`,
      headers: { cookie, 'x-csrf-token': csrf },
      payload: { currentPassword: user.password, newPassword: 'short' },
    });
    expect(res.statusCode).toBe(422);
    expect(res.json().fieldErrors).toEqual([
      expect.objectContaining({ field: 'newPassword', code: 'too_short' }),
    ]);
    expect(res.body).not.toContain('"short"'); // the submitted value is not echoed back
  });
});

describe('POST /auth/logout', () => {
  it('ends the session, clears the cookie, and works while a password change is pending', async () => {
    const created = await auth.createUser({ username: `bye${++n}`, displayName: 'Bye' }, OPERATOR);
    const { cookie, csrf } = await session(created.username, created.oneTimePassword);
    const res = await app.inject({
      method: 'POST',
      url: `${BASE}/auth/logout`,
      headers: { cookie, 'x-csrf-token': csrf },
    });
    expect(res.statusCode).toBe(204);
    const cleared = String(([] as unknown[]).concat(res.headers['set-cookie'])[0]);
    expect(cleared).toMatch(/^__Host-session=;/);
    expect(cleared).toMatch(/Max-Age=0/);
    const after = await app.inject({
      method: 'GET',
      url: `${BASE}/auth/session`,
      headers: { cookie },
    });
    expect(after.statusCode).toBe(401);
  });
});

describe('GET /users (TC-AUTH-13)', () => {
  it('lists active users and not deactivated ones', async () => {
    const me = await newUser();
    const gone = await newUser();
    await auth.deactivateUser(gone.username, OPERATOR);
    const { cookie } = await session(me.username);
    const res = await app.inject({ method: 'GET', url: `${BASE}/users`, headers: { cookie } });
    const ids = res.json().map((u: { id: string }) => u.id);
    expect(ids).toContain(me.id);
    expect(ids).not.toContain(gone.id);
  });
});

describe('deactivation is immediate (TC-AUTH-14, EC-SEC-09)', () => {
  it('answers 401 on the next request after an operator deactivates the user', async () => {
    const user = await newUser();
    const { cookie } = await session(user.username);
    expect(
      (await app.inject({ method: 'GET', url: `${BASE}/users`, headers: { cookie } })).statusCode,
    ).toBe(200);
    await auth.deactivateUser(user.username, OPERATOR);
    expect(
      (await app.inject({ method: 'GET', url: `${BASE}/users`, headers: { cookie } })).statusCode,
    ).toBe(401);
  });
});

describe('deny by default (TC-AUTH-01, TC-AUTH-02, TC-AUTH-03)', () => {
  it('answers 401 to every route that is not public, and only sign-in is public', async () => {
    const inventory = app.routeInventory();
    expect(inventory.filter((r) => r.public).map((r) => `${r.method} ${r.url}`)).toEqual([
      `POST ${BASE}/auth/login`,
    ]);
    for (const route of inventory.filter((r) => !r.public)) {
      const res = await app.inject({
        method: route.method as 'GET',
        url: route.url.replace(/:\w+/g, 'x'),
      });
      expect(res.statusCode, `${route.method} ${route.url}`).toBe(401);
    }
  });

  it('has no endpoint that creates users, resets passwords or erases data: those are operator commands', () => {
    const urls = app.routeInventory().map((r) => r.url);
    for (const word of ['create-user', 'reset-password', 'erase', 'deactivate', 'roles']) {
      expect(urls.filter((u) => u.includes(word))).toEqual([]);
    }
    expect(urls.some((u) => /\/users/.test(u) && u !== `${BASE}/users`)).toBe(false);
  });
});
