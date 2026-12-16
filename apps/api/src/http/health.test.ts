import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { sql } from 'kysely';
import { createTestDb, type TestDb } from '../../test/support/db.js';
import { createDb, type Db } from '../platform/db.js';
import { createLogger } from '../platform/logging.js';
import { buildApp } from './app.js';
import { registerHealthRoutes } from './health.js';

// TC-PLAT-08 (T-PLAT-07) and TC-PLAT-09 (T-PLAT-08): liveness, readiness and what they reveal.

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

let testDb: TestDb;
let db: Db;
beforeAll(async () => {
  testDb = await createTestDb();
  db = createDb(testDb.appUrl, 4);
});
async function appFor(database: Db, appNow: () => number = Date.now) {
  const lines: Record<string, unknown>[] = [];
  const logger = createLogger({
    level: 'debug',
    destination: { write: (chunk: string) => void lines.push(JSON.parse(chunk)) },
  });
  const app = await buildApp({ config, logger, authenticate: async () => null });
  registerHealthRoutes(app, { db: database, logger, appNow });
  return { app, lines };
}

async function setHeartbeat(secondsAgo: number | null) {
  await sql`delete from worker_heartbeat`.execute(testDb_admin());
  if (secondsAgo !== null) {
    await sql`insert into worker_heartbeat (name, last_seen_at)
              values ('worker', now() - make_interval(secs => ${secondsAgo}))`.execute(
      testDb_admin(),
    );
  }
}
let adminDb: Db | undefined;
function testDb_admin(): Db {
  adminDb ??= createDb(testDb.adminUrl, 2);
  return adminDb;
}
afterAll(async () => {
  await adminDb?.destroy();
  await db.destroy();
  await testDb.destroy();
});

describe('GET /healthz', () => {
  it('answers without signing in, and says nothing but ok', async () => {
    const { app } = await appFor(db);
    const res = await app.inject({ method: 'GET', url: '/healthz' });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ status: 'ok' });
    await app.close();
  });
});

describe('GET /readyz', () => {
  it('is ready when the database answers and the worker beat in the last 60 seconds', async () => {
    await setHeartbeat(5);
    const { app } = await appFor(db);
    const res = await app.inject({ method: 'GET', url: '/readyz' });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ status: 'ok' });
    await app.close();
  });

  it('is not ready when the worker has not beaten for over a minute', async () => {
    await setHeartbeat(90);
    const { app } = await appFor(db);
    const res = await app.inject({ method: 'GET', url: '/readyz' });
    expect(res.statusCode).toBe(503);
    expect(res.json()).toMatchObject({ code: 'not_ready' });
    await app.close();
  });

  it('is not ready when the worker has never beaten', async () => {
    await setHeartbeat(null);
    const { app } = await appFor(db);
    expect((await app.inject({ method: 'GET', url: '/readyz' })).statusCode).toBe(503);
    await app.close();
  });

  it('is not ready, rather than failing, when the database cannot be reached', async () => {
    await setHeartbeat(1);
    // Nothing listens on port 1, so every connection attempt is refused.
    const dead = createDb('postgres://ta_app:unused@127.0.0.1:1/none', 1);
    const { app, lines } = await appFor(dead);
    const res = await app.inject({ method: 'GET', url: '/readyz' });
    expect(res.statusCode).toBe(503);
    expect(res.json()).toMatchObject({ code: 'not_ready' });
    expect(lines.some((l) => l.event === 'health.not_ready')).toBe(true);
    await app.close();
    await dead.destroy();
  });

  it('reveals no detail about which check failed', async () => {
    await setHeartbeat(300);
    const { app } = await appFor(db);
    const res = await app.inject({ method: 'GET', url: '/readyz' });
    expect(res.body).not.toMatch(/heartbeat|worker|database|postgres|stale/i);
    await app.close();
  });

  it('warns about clock drift over 5 seconds but stays ready', async () => {
    await setHeartbeat(1);
    const { app, lines } = await appFor(db, () => Date.now() + 12_000);
    const res = await app.inject({ method: 'GET', url: '/readyz' });
    expect(res.statusCode).toBe(200);
    expect(lines.find((l) => l.event === 'health.clock_drift')).toMatchObject({ level: 'warn' });
    await app.close();
  });

  it('does not warn when the clocks agree', async () => {
    await setHeartbeat(1);
    const { app, lines } = await appFor(db);
    await app.inject({ method: 'GET', url: '/readyz' });
    expect(lines.some((l) => l.event === 'health.clock_drift')).toBe(false);
    await app.close();
  });
});
