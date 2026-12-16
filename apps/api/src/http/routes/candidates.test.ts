import { randomUUID } from 'node:crypto';
import pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createTestDb, type TestDb } from '../../../test/support/db.js';
import { CandidateService } from '../../modules/cand/index.js';
import { DbClock } from '../../platform/clock.js';
import { createDb, type Db } from '../../platform/db.js';
import { EventBus } from '../../platform/events.js';
import { createLogger } from '../../platform/logging.js';
import { PortRegistry } from '../../platform/ports.js';
import { UnitOfWork } from '../../platform/unit-of-work.js';
import { buildApp, type Actor } from '../app.js';
import { registerCandidateRoutes } from './candidates.js';

// TC-CAND-11 (T-CAND-06): the candidate endpoints with valid, invalid and missing sessions.

const config = {
  nodeEnv: 'test' as const,
  port: 3000,
  databaseUrl: 'postgres://unused',
  appOrigin: 'http://localhost:3000',
  trustProxy: false as const,
  logLevel: 'fatal' as const,
  workerTickSeconds: 10,
  dbPoolMax: 10,
  webRoot: null,
};

let testDb: TestDb;
let db: Db;
let actor: Actor;
let app: Awaited<ReturnType<typeof buildApp>>;

beforeAll(async () => {
  testDb = await createTestDb();
  db = createDb(testDb.appUrl, 4);
  const userId = randomUUID();
  const admin = new pg.Client({ connectionString: testDb.adminUrl });
  await admin.connect();
  await admin.query(
    `insert into app_user (id, username, display_name, password_hash, password_changed_at, created_at)
     values ($1, 'ta.one', 'TA One', 'x', now(), now())`,
    [userId],
  );
  await admin.end();
  actor = { userId, username: 'ta.one', csrfToken: 'csrf-1', mustChangePassword: false };
  const uow = new UnitOfWork(db, new DbClock(), new EventBus(() => undefined));
  app = await buildApp({
    config,
    logger: createLogger({ level: 'fatal' }),
    authenticate: async (req) => (req.headers['x-test-user'] ? actor : null),
  });
  registerCandidateRoutes(app, {
    candidates: new CandidateService({ db, ports: new PortRegistry() }),
    uow,
  });
});
afterAll(async () => {
  await app.close();
  await db.destroy();
  await testDb.destroy();
});

const signedIn = { 'x-test-user': '1', 'x-csrf-token': 'csrf-1' };
const post = (url: string, payload: unknown, key: string | null = randomUUID()) =>
  app.inject({
    method: 'POST',
    url,
    payload: payload as object,
    headers: { ...signedIn, ...(key ? { 'idempotency-key': key } : {}) },
  });

describe('authentication and shape', () => {
  it('answers 401 to every candidate route without a session', async () => {
    const id = randomUUID();
    for (const [method, url] of [
      ['GET', '/api/v1/candidates?q=asha'],
      ['POST', '/api/v1/candidates'],
      ['GET', `/api/v1/candidates/${id}`],
      ['PATCH', `/api/v1/candidates/${id}`],
      ['POST', `/api/v1/candidates/${id}/merge`],
    ] as const) {
      const res = await app.inject({ method, url, payload: method === 'GET' ? undefined : {} });
      expect(res.statusCode, `${method} ${url}`).toBe(401);
    }
  });
});

describe('POST /candidates', () => {
  it('creates a candidate (201) and returns it', async () => {
    const res = await post('/api/v1/candidates', {
      fullName: 'Route Person',
      email: 'route.person@example.test',
    });
    expect(res.statusCode).toBe(201);
    expect(res.json()).toMatchObject({
      fullName: 'Route Person',
      email: 'route.person@example.test',
      version: 1,
      mergedInto: null,
    });
  });

  it('needs an Idempotency-Key and replays the first answer for a repeat', async () => {
    const body = { fullName: 'Once Only', email: 'once.only@example.test' };
    expect((await post('/api/v1/candidates', body, null)).statusCode).toBe(400);
    const key = randomUUID();
    const first = await post('/api/v1/candidates', body, key);
    const again = await post('/api/v1/candidates', body, key);
    expect(first.statusCode).toBe(201);
    expect(again.statusCode).toBe(201);
    expect(again.headers['idempotent-replay']).toBe('true');
    expect(again.json()).toEqual(first.json());
    const found = await app.inject({
      method: 'GET',
      url: '/api/v1/candidates?q=once.only@example.test',
      headers: signedIn,
    });
    expect(found.json().items).toHaveLength(1);
    const reused = await post('/api/v1/candidates', { ...body, fullName: 'Other' }, key);
    expect(reused.statusCode).toBe(422);
    expect(reused.json().code).toBe('idempotency_key_reused');
  });

  it('answers 409 confirmation_required with the matches, and the same key can be used again once acknowledged', async () => {
    await post('/api/v1/candidates', { fullName: 'Dup Origin', email: 'dup.origin@example.test' });
    const key = randomUUID();
    const body = { fullName: 'Dup Second', email: 'DUP.origin@example.test' };
    const refused = await post('/api/v1/candidates', body, key);
    expect(refused.statusCode).toBe(409);
    expect(refused.headers['content-type']).toMatch(/problem\+json/);
    expect(refused.json()).toMatchObject({
      code: 'confirmation_required',
      warnings: [
        {
          code: 'possible_duplicate_candidate',
          matches: [expect.objectContaining({ name: 'Dup Origin', reason: 'same_email' })],
        },
      ],
    });
    const saved = await post(
      '/api/v1/candidates',
      { ...body, confirm: ['possible_duplicate_candidate'] },
      key,
    );
    expect(saved.statusCode).toBe(201);
  });

  it('answers 422 naming the fields, and rejects an unknown field', async () => {
    const bad = await post('/api/v1/candidates', { fullName: 'No Contact' });
    expect(bad.statusCode).toBe(422);
    expect(bad.json().fieldErrors).toEqual([
      expect.objectContaining({ field: 'email', code: 'contact_required' }),
    ]);
    const unknown = await post('/api/v1/candidates', {
      fullName: 'X',
      email: 'x@example.test',
      isAdmin: true,
    });
    expect(unknown.statusCode).toBe(422);
    expect(unknown.json().fieldErrors[0]).toMatchObject({
      field: 'isAdmin',
      code: 'unknown_field',
    });
  });
});

describe('GET /candidates', () => {
  it('searches, and answers a short query with a hint and no items', async () => {
    await post('/api/v1/candidates', { fullName: 'Quentin Search', email: 'quentin@example.test' });
    const found = await app.inject({
      method: 'GET',
      url: '/api/v1/candidates?q=quentin',
      headers: signedIn,
    });
    expect(found.statusCode).toBe(200);
    expect(found.json().items[0]).toMatchObject({
      name: 'Quentin Search',
      emailMasked: 'q•••@example.test',
    });
    expect(JSON.stringify(found.json())).not.toContain('quentin@example.test');
    const short = await app.inject({
      method: 'GET',
      url: '/api/v1/candidates?q=q',
      headers: signedIn,
    });
    expect(short.json()).toMatchObject({ items: [], hint: expect.any(String) });
  });
});

describe('GET and PATCH /candidates/{id}', () => {
  it('returns the full record, 404 for an unknown id, 422 for a malformed one', async () => {
    const created = (
      await post('/api/v1/candidates', { fullName: 'Get Me', email: 'get.me@example.test' })
    ).json();
    const ok = await app.inject({
      method: 'GET',
      url: `/api/v1/candidates/${created.id}`,
      headers: signedIn,
    });
    expect(ok.statusCode).toBe(200);
    expect(ok.json()).toMatchObject({ id: created.id, email: 'get.me@example.test' });
    expect(
      (
        await app.inject({
          method: 'GET',
          url: `/api/v1/candidates/${randomUUID()}`,
          headers: signedIn,
        })
      ).statusCode,
    ).toBe(404);
    expect(
      (await app.inject({ method: 'GET', url: '/api/v1/candidates/not-a-uuid', headers: signedIn }))
        .statusCode,
    ).toBe(422);
  });

  it('edits with the version, and answers 409 version_conflict for a stale one', async () => {
    const created = (
      await post('/api/v1/candidates', { fullName: 'Patch Me', email: 'patch.me@example.test' })
    ).json();
    const patch = (payload: object) =>
      app.inject({
        method: 'PATCH',
        url: `/api/v1/candidates/${created.id}`,
        payload,
        headers: signedIn,
      });
    const first = await patch({ fullName: 'Patched', version: 1 });
    expect(first.statusCode).toBe(200);
    expect(first.json()).toMatchObject({ fullName: 'Patched', version: 2 });
    const stale = await patch({ fullName: 'Again', version: 1 });
    expect(stale.statusCode).toBe(409);
    expect(stale.json().code).toBe('version_conflict');
    expect((await patch({ fullName: 'No version' })).statusCode).toBe(422);
  });
});

describe('POST /candidates/{id}/merge', () => {
  it('merges and returns the survivor and the counts; needs a reason and a key', async () => {
    const a = (
      await post('/api/v1/candidates', { fullName: 'Merge From', email: 'merge.from@example.test' })
    ).json();
    const b = (
      await post('/api/v1/candidates', { fullName: 'Merge Into', email: 'merge.into@example.test' })
    ).json();
    expect(
      (await post(`/api/v1/candidates/${a.id}/merge`, { intoId: b.id }, randomUUID())).statusCode,
    ).toBe(422);
    expect(
      (await post(`/api/v1/candidates/${a.id}/merge`, { intoId: b.id, reason: 'Duplicate' }, null))
        .statusCode,
    ).toBe(400);
    const res = await post(`/api/v1/candidates/${a.id}/merge`, {
      intoId: b.id,
      reason: 'Entered twice',
    });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toMatchObject({
      survivor: { id: b.id },
      moved: { interviews: 0, visits: 0 },
    });
    const old = await app.inject({
      method: 'GET',
      url: `/api/v1/candidates/${a.id}`,
      headers: signedIn,
    });
    expect(old.json().mergedInto).toBe(b.id);
  });
});
