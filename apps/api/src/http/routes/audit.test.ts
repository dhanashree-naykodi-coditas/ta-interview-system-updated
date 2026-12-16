import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createTestDb, type TestDb } from '../../../test/support/db.js';
import { createDb, type Db } from '../../platform/db.js';
import { createLogger } from '../../platform/logging.js';
import { buildApp, type Actor } from '../app.js';
import { registerAuditRoutes } from './audit.js';

// TC-AUD-06, TC-AUD-09 (T-AUD-04): the audit browse endpoint.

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
  userId: 'u-1',
  username: 'ta.one',
  csrfToken: 'c',
  mustChangePassword: false,
};

let testDb: TestDb;
let db: Db;
let adminDb: Db;
const logs: Record<string, unknown>[] = [];

beforeAll(async () => {
  testDb = await createTestDb();
  db = createDb(testDb.appUrl, 4);
  adminDb = createDb(testDb.adminUrl, 2);
  for (let i = 1; i <= 3; i++) {
    await adminDb
      .insertInto('audit_record')
      .values({
        occurred_at: new Date(`2026-11-0${i}T10:00:00Z`),
        actor_type: 'user',
        actor_id: 'u-1',
        actor_label: 'ta.one',
        action: 'visit.checked_in',
        target_type: 'visit',
        target_id: `v-${i}`,
        before: null,
        after: JSON.stringify({ lateMinutes: i }),
        reason: null,
        request_id: `r-${i}`,
        ip: '10.9.8.7',
        scrubbed_at: null,
      })
      .execute();
  }
});
afterAll(async () => {
  await adminDb.destroy();
  await db.destroy();
  await testDb.destroy();
});

async function appFor() {
  const logger = createLogger({
    level: 'debug',
    destination: { write: (chunk: string) => void logs.push(JSON.parse(chunk)) },
  });
  const app = await buildApp({
    config,
    logger,
    authenticate: async (req) => (req.headers['x-test-user'] ? SESSION : null),
  });
  registerAuditRoutes(app, { db, logger });
  return app;
}
const AS_USER = { 'x-test-user': '1' };

describe('GET /api/v1/audit', () => {
  it('answers 401 without a session and returns no data (TC-AUD-09)', async () => {
    const app = await appFor();
    const res = await app.inject({ method: 'GET', url: '/api/v1/audit' });
    expect(res.statusCode).toBe(401);
    expect(res.body).not.toContain('v-1');
    await app.close();
  });

  it('returns a page, newest first, and never the client address', async () => {
    const app = await appFor();
    const res = await app.inject({ method: 'GET', url: '/api/v1/audit?limit=2', headers: AS_USER });
    expect(res.statusCode).toBe(200);
    const body = res.json();
    expect(body.items.map((i: { targetId: string }) => i.targetId)).toEqual(['v-3', 'v-2']);
    expect(body.nextCursor).toEqual(expect.any(String));
    expect(res.body).not.toContain('10.9.8.7');
    await app.close();
  });

  it('applies filters from the query string', async () => {
    const app = await appFor();
    const res = await app.inject({
      method: 'GET',
      url: '/api/v1/audit?targetType=visit&targetId=v-1&action=visit.checked_in',
      headers: AS_USER,
    });
    expect(res.json().items).toHaveLength(1);
    await app.close();
  });

  it('rejects an action outside the catalogue and unknown parameters with 422', async () => {
    const app = await appFor();
    const badAction = await app.inject({
      method: 'GET',
      url: '/api/v1/audit?action=made.up',
      headers: AS_USER,
    });
    expect(badAction.statusCode).toBe(422);
    const unknown = await app.inject({
      method: 'GET',
      url: '/api/v1/audit?nope=1',
      headers: AS_USER,
    });
    expect(unknown.statusCode).toBe(422);
    await app.close();
  });

  it('logs the read with the filter names only, and writes nothing to the audit trail itself', async () => {
    const app = await appFor();
    const before = await adminDb
      .selectFrom('audit_record')
      .select((e) => e.fn.countAll<string>().as('n'))
      .executeTakeFirstOrThrow();
    logs.length = 0;
    await app.inject({
      method: 'GET',
      url: '/api/v1/audit?targetId=secret-target-value',
      headers: AS_USER,
    });
    const line = logs.find((l) => l.event === 'audit.read');
    expect(line).toMatchObject({ event: 'audit.read', filters: ['targetId'], userId: 'u-1' });
    expect(JSON.stringify(logs)).not.toContain('secret-target-value');
    const after = await adminDb
      .selectFrom('audit_record')
      .select((e) => e.fn.countAll<string>().as('n'))
      .executeTakeFirstOrThrow();
    expect(after.n).toBe(before.n);
    await app.close();
  });
});
