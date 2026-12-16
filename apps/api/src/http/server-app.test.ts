import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createContainer, type Container } from '../composition.js';
import { createTestDb, type TestDb } from '../../test/support/db.js';
import { createServerApp } from './server-app.js';

// TC-AUTH-01, TC-AUTH-03, TC-AUD-09 (T-AUTH-12): the real wiring, as the server starts it. This is
// the route-inventory check that CI runs: every route that is not public refuses an anonymous call.

let testDb: TestDb;
let container: Container;
let app: Awaited<ReturnType<typeof createServerApp>>;

beforeAll(async () => {
  testDb = await createTestDb();
  container = createContainer({
    NODE_ENV: 'test',
    DATABASE_URL: testDb.appUrl,
    APP_ORIGIN: 'https://ta.example.test',
    LOG_LEVEL: 'fatal',
  });
  app = await createServerApp(container);
});
afterAll(async () => {
  await app.close();
  await container.shutdown();
  await testDb.destroy();
});

describe('the assembled server', () => {
  it('has exactly three public routes: sign-in and the two health checks', () => {
    const publicRoutes = app
      .routeInventory()
      .filter((route) => route.public)
      .map((route) => `${route.method} ${route.url}`)
      .sort();
    expect(publicRoutes).toEqual(['GET /healthz', 'GET /readyz', 'POST /api/v1/auth/login']);
  });

  it('answers 401 to every other route when called without a session, and discloses nothing', async () => {
    const protectedRoutes = app.routeInventory().filter((route) => !route.public);
    expect(protectedRoutes.map((r) => `${r.method} ${r.url}`).sort()).toEqual(
      [
        'DELETE /api/v1/push/subscriptions/:id',
        'GET /api/v1/alerts',
        'GET /api/v1/push/public-key',
        'GET /api/v1/push/subscriptions/mine',
        'POST /api/v1/alerts/:id/acknowledge',
        'POST /api/v1/push/subscriptions',
        'POST /api/v1/push/test',
        'GET /api/v1/audit',
        'GET /api/v1/dashboard/day',
        'GET /api/v1/check-in/expected',
        'GET /api/v1/check-in/search',
        'GET /api/v1/auth/session',
        'GET /api/v1/candidates',
        'GET /api/v1/candidates/:id',
        'GET /api/v1/interviewers',
        'GET /api/v1/interviews',
        'GET /api/v1/interviews/:id',
        'GET /api/v1/settings/public',
        'GET /api/v1/users',
        'GET /api/v1/visits',
        'GET /api/v1/visits/:id/photo',
        'GET /api/v1/visits/export.csv',
        'GET /api/v1/candidates/:id/visits',
        'PATCH /api/v1/candidates/:id',
        'PATCH /api/v1/interviewers/:id',
        'PATCH /api/v1/interviews/:id',
        'POST /api/v1/auth/change-password',
        'POST /api/v1/auth/logout',
        'POST /api/v1/candidates',
        'POST /api/v1/candidates/:id/merge',
        'POST /api/v1/interviews/:id/check-in',
        'POST /api/v1/interviews/:id/check-out',
        'POST /api/v1/interviews/:id/extensions',
        'POST /api/v1/visits/:id/corrections',
        'PUT /api/v1/visits/:id/photo',
        'POST /api/v1/interviewers',
        'POST /api/v1/interviews',
        'POST /api/v1/interviews/:id/cancel',
        'POST /api/v1/interviews/:id/delay',
        'POST /api/v1/interviews/:id/reschedule',
        'POST /api/v1/interviews/conflicts',
      ].sort(),
    );
    for (const route of protectedRoutes) {
      const res = await app.inject({
        method: route.method as 'GET' | 'POST' | 'PATCH',
        url: route.url,
        payload: route.method === 'GET' ? undefined : {},
      });
      expect(res.statusCode, `${route.method} ${route.url}`).toBe(401);
      expect(res.json()).toMatchObject({ code: 'unauthenticated' });
    }
  });

  it('exposes no endpoint for the operator tasks', () => {
    const urls = app.routeInventory().map((route) => route.url);
    for (const word of ['create', 'reset', 'erase', 'deactivate']) {
      expect(urls.filter((url) => url.includes(word))).toEqual([]);
    }
  });

  it('gives the container the services the modules need', () => {
    expect(container.auth).toBeDefined();
    expect(container.settings).toBeDefined();
  });
});

describe('the assembled server with a web build (T-PLAT-16)', () => {
  it('serves the app from the same origin when WEB_ROOT is set, and the API as before', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'ta-webroot-'));
    await writeFile(join(dir, 'index.html'), '<!doctype html><title>TA Interviews</title>');
    const db = await createTestDb();
    const withWeb = createContainer({
      NODE_ENV: 'test',
      DATABASE_URL: db.appUrl,
      APP_ORIGIN: 'https://ta.example.test',
      LOG_LEVEL: 'fatal',
      WEB_ROOT: dir,
    });
    const served = await createServerApp(withWeb);
    try {
      const page = await served.inject({ method: 'GET', url: '/audit' });
      expect(page.statusCode).toBe(200);
      expect(page.body).toContain('TA Interviews');
      expect((await served.inject({ method: 'GET', url: '/healthz' })).statusCode).toBe(200);
      expect((await served.inject({ method: 'GET', url: '/api/v1/users' })).statusCode).toBe(401);
      // The route inventory is still the API only: the page routes are not in it.
      expect(served.routeInventory().some((r) => r.url === '/*' || r.url === '/assets/*')).toBe(
        false,
      );
    } finally {
      await served.close();
      await withWeb.shutdown();
      await db.destroy();
      await rm(dir, { recursive: true, force: true });
    }
  });
});
