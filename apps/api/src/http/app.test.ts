import { afterEach, describe, expect, it } from 'vitest';
import { z } from 'zod';
import { problemSchema } from '@ta/contracts';
import { AppError } from '../platform/errors.js';
import { createLogger } from '../platform/logging.js';
import { getRequestContext } from '../platform/request-context.js';
import { buildApp, type Actor } from './app.js';
import { defineRoute } from './routes.js';

const config = {
  nodeEnv: 'test' as const,
  port: 3000,
  databaseUrl: 'postgres://unused',
  appOrigin: 'http://localhost:3000',
  trustProxy: false as const,
  logLevel: 'debug' as const,
  workerTickSeconds: 10,
  dbPoolMax: 10,
  webRoot: null,
};

const SESSION: Actor = {
  userId: 'user-1',
  username: 'ta.one',
  csrfToken: 'csrf-secret-1',
  mustChangePassword: false,
};
const MUST_CHANGE: Actor = { ...SESSION, mustChangePassword: true };
const signedIn = (req: { headers: Record<string, unknown> }) =>
  Promise.resolve(
    req.headers['x-test-user'] === 'must-change'
      ? MUST_CHANGE
      : req.headers['x-test-user']
        ? SESSION
        : null,
  );

async function setup(options: { ipLimit?: number; userLimit?: number } = {}) {
  const logs: Record<string, unknown>[] = [];
  const logger = createLogger({
    level: 'debug',
    destination: { write: (chunk: string) => void logs.push(JSON.parse(chunk)) },
  });
  const app = await buildApp({
    config,
    logger,
    authenticate: signedIn,
    ...(options.ipLimit ? { ipRateLimit: { max: options.ipLimit, timeWindowMs: 60_000 } } : {}),
    ...(options.userLimit
      ? { userRateLimit: { max: options.userLimit, timeWindowMs: 60_000 } }
      : {}),
  });

  defineRoute(app, {
    method: 'GET',
    url: '/api/v1/ping',
    handler: async () => ({ body: { pong: true } }),
  });
  defineRoute(app, {
    method: 'GET',
    url: '/api/v1/context',
    handler: async (_req, { actor }) => ({
      body: { requestId: getRequestContext()?.requestId, userId: actor?.userId },
    }),
  });
  defineRoute(app, {
    method: 'POST',
    url: '/api/v1/things',
    body: z.strictObject({ name: z.string().min(1).max(20) }),
    handler: async (_req, { body }) => ({ status: 201, body: { created: body.name } }),
  });
  defineRoute(app, {
    method: 'GET',
    url: '/api/v1/boom',
    handler: async () => {
      throw new Error('database password=hunter2 refused at 10.0.0.5');
    },
  });
  defineRoute(app, {
    method: 'GET',
    url: '/api/v1/limit-reached',
    handler: async () => {
      throw new AppError('extension_limit_reached', 'Already extended twice.');
    },
  });
  defineRoute(app, {
    method: 'POST',
    url: '/api/v1/open',
    public: true,
    body: z.strictObject({ x: z.string() }),
    handler: async () => ({ status: 204 }),
  });
  defineRoute(app, {
    method: 'POST',
    url: '/api/v1/change-password-like',
    allowDuringPasswordChange: true,
    handler: async () => ({ status: 204 }),
  });
  defineRoute(app, {
    method: 'GET',
    url: '/api/v1/where-from',
    handler: async () => ({ body: { ip: getRequestContext()?.ip } }),
  });
  defineRoute(app, {
    method: 'GET',
    url: '/api/v1/export',
    userRateLimit: { max: 2 },
    handler: async () => ({ body: { rows: 0 } }),
  });
  return { app, logs };
}

let current: Awaited<ReturnType<typeof setup>> | undefined;
afterEach(async () => {
  await current?.app.close();
  current = undefined;
});
const get = async (options: Parameters<typeof setup>[0] = {}) => (current ??= await setup(options));
const AS_USER = { 'x-test-user': '1' };

describe('security headers (TC-PLAT-04, SC-2)', () => {
  it('sends the strict content-security policy and the hardening headers', async () => {
    const res = await (
      await get()
    ).app.inject({ method: 'GET', url: '/api/v1/ping', headers: AS_USER });
    expect(res.statusCode).toBe(200);
    const directives = String(res.headers['content-security-policy'])
      .split(';')
      .map((part) => part.trim());
    expect(directives).toEqual([
      "default-src 'self'",
      "script-src 'self'",
      "style-src 'self'",
      "img-src 'self' blob:",
      "connect-src 'self'",
      "worker-src 'self'",
      "object-src 'none'",
      "frame-ancestors 'none'",
      "base-uri 'self'",
      "form-action 'self'",
    ]);
    expect(res.headers['strict-transport-security']).toBe('max-age=31536000; includeSubDomains');
    expect(res.headers['x-content-type-options']).toBe('nosniff');
    expect(res.headers['referrer-policy']).toBe('no-referrer');
    expect(res.headers['permissions-policy']).toBe('camera=(self), microphone=(), geolocation=()');
    expect(res.headers['cross-origin-opener-policy']).toBe('same-origin');
    expect(res.headers['cache-control']).toBe('no-store');
    expect(res.headers['x-powered-by']).toBeUndefined();
  });

  it('also protects error responses', async () => {
    const res = await (await get()).app.inject({ method: 'GET', url: '/api/v1/ping' });
    expect(res.statusCode).toBe(401);
    expect(res.headers['content-security-policy']).toBeDefined();
    expect(res.headers['cache-control']).toBe('no-store');
  });
});

describe('errors (SC-6)', () => {
  it('returns problem+json with a request id that matches the header', async () => {
    const res = await (
      await get()
    ).app.inject({ method: 'GET', url: '/api/v1/limit-reached', headers: AS_USER });
    expect(res.statusCode).toBe(409);
    expect(res.headers['content-type']).toMatch(/^application\/problem\+json/);
    const problem = res.json();
    expect(problemSchema.safeParse(problem).success).toBe(true);
    expect(problem).toMatchObject({
      code: 'extension_limit_reached',
      detail: 'Already extended twice.',
    });
    expect(problem.requestId).toBe(res.headers['x-request-id']);
  });

  it('hides the cause of an unexpected failure but logs it with the request id', async () => {
    const { app, logs } = await get();
    const res = await app.inject({ method: 'GET', url: '/api/v1/boom', headers: AS_USER });
    expect(res.statusCode).toBe(500);
    expect(res.json()).toMatchObject({ code: 'internal_error' });
    expect(res.body).not.toMatch(/hunter2|10\.0\.0\.5/);
    const logged = logs.find((l) => l.event === 'http.unhandled_error');
    expect(logged).toMatchObject({ requestId: res.headers['x-request-id'], level: 'error' });
  });

  it('answers an unknown path with 404 not_found when signed in', async () => {
    const res = await (
      await get()
    ).app.inject({ method: 'GET', url: '/api/v1/nope', headers: AS_USER });
    expect(res.statusCode).toBe(404);
    expect(res.json()).toMatchObject({ code: 'not_found' });
  });

  it('generates its own request id and ignores one sent by the client', async () => {
    const res = await (
      await get()
    ).app.inject({
      method: 'GET',
      url: '/api/v1/ping',
      headers: { ...AS_USER, 'x-request-id': 'attacker\nforged-log-line' },
    });
    expect(res.headers['x-request-id']).toMatch(/^[0-9a-f-]{36}$/);
  });
});

describe('authentication and CSRF order (TC-PLAT-03)', () => {
  it('rejects a protected route without a session as unauthenticated, before anything else', async () => {
    const res = await (
      await get()
    ).app.inject({ method: 'POST', url: '/api/v1/things', payload: { bogus: 1 } });
    expect(res.statusCode).toBe(401);
    expect(res.json()).toMatchObject({ code: 'unauthenticated' });
  });

  it('rejects a write without the CSRF header, before validating the body', async () => {
    const res = await (
      await get()
    ).app.inject({
      method: 'POST',
      url: '/api/v1/things',
      headers: AS_USER,
      payload: { bogus: 1 },
    });
    expect(res.statusCode).toBe(403);
    expect(res.json()).toMatchObject({ code: 'csrf_failed' });
  });

  it('rejects a wrong CSRF token', async () => {
    const res = await (
      await get()
    ).app.inject({
      method: 'POST',
      url: '/api/v1/things',
      headers: { ...AS_USER, 'x-csrf-token': 'csrf-secret-X' },
      payload: { name: 'ok' },
    });
    expect(res.statusCode).toBe(403);
  });

  it('accepts a write with the right CSRF token', async () => {
    const res = await (
      await get()
    ).app.inject({
      method: 'POST',
      url: '/api/v1/things',
      headers: { ...AS_USER, 'x-csrf-token': SESSION.csrfToken },
      payload: { name: 'ok' },
    });
    expect(res.statusCode).toBe(201);
    expect(res.json()).toEqual({ created: 'ok' });
  });

  it('does not ask for CSRF on a read', async () => {
    const res = await (
      await get()
    ).app.inject({ method: 'GET', url: '/api/v1/ping', headers: AS_USER });
    expect(res.statusCode).toBe(200);
  });

  it('lets an explicitly public route through without a session or CSRF', async () => {
    const res = await (
      await get()
    ).app.inject({ method: 'POST', url: '/api/v1/open', payload: { x: 'y' } });
    expect(res.statusCode).toBe(204);
  });

  it('exposes the actor and request id to the handler and to code it calls', async () => {
    const res = await (
      await get()
    ).app.inject({ method: 'GET', url: '/api/v1/context', headers: AS_USER });
    expect(res.json()).toEqual({ requestId: res.headers['x-request-id'], userId: 'user-1' });
  });
});

describe('Origin check on writes (TC-AUTH-15)', () => {
  const write = (origin?: string) =>
    get().then(({ app }) =>
      app.inject({
        method: 'POST',
        url: '/api/v1/things',
        headers: {
          ...AS_USER,
          'x-csrf-token': SESSION.csrfToken,
          ...(origin ? { origin } : {}),
        },
        payload: { name: 'ok' },
      }),
    );

  it('rejects a write whose Origin is not the site origin', async () => {
    const res = await write('https://evil.example');
    expect(res.statusCode).toBe(403);
    expect(res.json()).toMatchObject({ code: 'csrf_failed' });
  });

  it('accepts a write from the site origin', async () => {
    expect((await write('http://localhost:3000')).statusCode).toBe(201);
  });

  it('relies on the CSRF token when a client sends no Origin at all', async () => {
    expect((await write()).statusCode).toBe(201);
  });
});

describe('forced password change gate (TC-AUTH-12)', () => {
  const MUST = { 'x-test-user': 'must-change' };

  it('refuses every ordinary route while a one-time password is in use', async () => {
    const res = await (
      await get()
    ).app.inject({ method: 'GET', url: '/api/v1/ping', headers: MUST });
    expect(res.statusCode).toBe(403);
    expect(res.json()).toMatchObject({ code: 'password_change_required' });
  });

  it('lets the routes marked for it through', async () => {
    const res = await (
      await get()
    ).app.inject({
      method: 'POST',
      url: '/api/v1/change-password-like',
      headers: { ...MUST, 'x-csrf-token': SESSION.csrfToken },
    });
    expect(res.statusCode).toBe(204);
  });

  it('still checks the CSRF token on the routes it lets through', async () => {
    const res = await (
      await get()
    ).app.inject({ method: 'POST', url: '/api/v1/change-password-like', headers: MUST });
    expect(res.statusCode).toBe(403);
    expect(res.json()).toMatchObject({ code: 'csrf_failed' });
  });
});

describe('client address in the request context (FR-AUD-01)', () => {
  it('gives handlers and the code they call the client address', async () => {
    const res = await (
      await get()
    ).app.inject({
      method: 'GET',
      url: '/api/v1/where-from',
      headers: AS_USER,
      remoteAddress: '203.0.113.9',
    });
    expect(res.json()).toEqual({ ip: '203.0.113.9' });
  });
});

describe('hostile input (TC-PLAT-03, EC-SEC-05)', () => {
  const write = async (payload: unknown, headers: Record<string, string> = {}) =>
    (await get()).app.inject({
      method: 'POST',
      url: '/api/v1/things',
      headers: { ...AS_USER, 'x-csrf-token': SESSION.csrfToken, ...headers },
      payload: payload as never,
    });

  it('rejects an unknown field with 422 and names it', async () => {
    const res = await write({ name: 'ok', isAdmin: true });
    expect(res.statusCode).toBe(422);
    expect(res.json().fieldErrors[0]).toMatchObject({ field: 'isAdmin', code: 'unknown_field' });
  });

  it('rejects a wrong type', async () => {
    const res = await write({ name: 12 });
    expect(res.statusCode).toBe(422);
    expect(res.json().fieldErrors[0]).toMatchObject({ field: 'name', code: 'invalid_type' });
  });

  it('does not echo a script tag back in the error', async () => {
    const res = await write({ name: '<script>alert(1)</script>'.repeat(3) });
    expect(res.statusCode).toBe(422);
    expect(res.body).not.toContain('<script>');
  });

  it('rejects malformed JSON with a problem body', async () => {
    const res = await (
      await get()
    ).app.inject({
      method: 'POST',
      url: '/api/v1/things',
      headers: {
        ...AS_USER,
        'x-csrf-token': SESSION.csrfToken,
        'content-type': 'application/json',
      },
      payload: '{"name": ',
    });
    expect(res.statusCode).toBe(422);
    expect(res.json()).toMatchObject({ code: 'validation_failed' });
    expect(res.json().fieldErrors[0]).toMatchObject({ code: 'malformed_json' });
  });

  it('rejects a body over 64 KB with 413', async () => {
    const res = await write({ name: 'x'.repeat(70_000) });
    expect(res.statusCode).toBe(413);
    expect(res.json()).toMatchObject({ code: 'payload_too_large' });
  });

  it('rejects a non-JSON content type with 415', async () => {
    const res = await (
      await get()
    ).app.inject({
      method: 'POST',
      url: '/api/v1/things',
      headers: { ...AS_USER, 'x-csrf-token': SESSION.csrfToken, 'content-type': 'text/plain' },
      payload: 'name=ok',
    });
    expect(res.statusCode).toBe(415);
    expect(res.json()).toMatchObject({ code: 'unsupported_media_type' });
  });
});

describe('rate limits (SC-7)', () => {
  it('limits a client address and sets Retry-After', async () => {
    const { app } = await get({ ipLimit: 3 });
    for (let i = 0; i < 3; i += 1) {
      expect(
        (await app.inject({ method: 'GET', url: '/api/v1/ping', headers: AS_USER })).statusCode,
      ).toBe(200);
    }
    const res = await app.inject({ method: 'GET', url: '/api/v1/ping', headers: AS_USER });
    expect(res.statusCode).toBe(429);
    expect(res.json()).toMatchObject({ code: 'rate_limited' });
    expect(Number(res.headers['retry-after'])).toBeGreaterThan(0);
  });

  it('limits a signed-in user separately from the address limit', async () => {
    const { app } = await get({ userLimit: 3 });
    for (let i = 0; i < 3; i += 1) {
      expect(
        (await app.inject({ method: 'GET', url: '/api/v1/ping', headers: AS_USER })).statusCode,
      ).toBe(200);
    }
    const res = await app.inject({ method: 'GET', url: '/api/v1/ping', headers: AS_USER });
    expect(res.statusCode).toBe(429);
    expect(Number(res.headers['retry-after'])).toBeGreaterThan(0);
  });

  it('applies a tighter per-route limit, such as the 2 a minute for exports', async () => {
    const { app } = await get();
    expect(
      (await app.inject({ method: 'GET', url: '/api/v1/export', headers: AS_USER })).statusCode,
    ).toBe(200);
    expect(
      (await app.inject({ method: 'GET', url: '/api/v1/export', headers: AS_USER })).statusCode,
    ).toBe(200);
    expect(
      (await app.inject({ method: 'GET', url: '/api/v1/export', headers: AS_USER })).statusCode,
    ).toBe(429);
    expect(
      (await app.inject({ method: 'GET', url: '/api/v1/ping', headers: AS_USER })).statusCode,
    ).toBe(200);
  });
});

describe('access log (TC-AUD-05, TC-PLAT-09, NFR-OBS, SC-8)', () => {
  it('records method, route pattern, status and duration, never query values or bodies', async () => {
    const { app, logs } = await get();
    await app.inject({
      method: 'POST',
      url: '/api/v1/things?token=querysecret99',
      headers: { ...AS_USER, 'x-csrf-token': SESSION.csrfToken },
      payload: { name: 'bodysecret99' },
    });
    const entry = logs.find((l) => l.event === 'http.request');
    expect(entry).toMatchObject({
      method: 'POST',
      route: '/api/v1/things',
      status: 201,
      userId: 'user-1',
    });
    expect(typeof entry?.durationMs).toBe('number');
    const all = JSON.stringify(logs);
    expect(all).not.toContain('querysecret99');
    expect(all).not.toContain('bodysecret99');
  });
});

describe('route inventory (RV-G4, EC-SEC-01)', () => {
  it('lists every route with whether it is public, and every protected one refuses an anonymous call', async () => {
    const { app } = await get();
    await app.ready();
    const inventory = app.routeInventory();
    expect(inventory.length).toBeGreaterThanOrEqual(7);
    expect(inventory.every((r) => typeof r.public === 'boolean')).toBe(true);
    for (const route of inventory.filter((r) => !r.public)) {
      const res = await app.inject({ method: route.method, url: route.url.replace(/:\w+/g, 'x') });
      expect(res.statusCode, `${route.method} ${route.url}`).toBe(401);
    }
  });
});
