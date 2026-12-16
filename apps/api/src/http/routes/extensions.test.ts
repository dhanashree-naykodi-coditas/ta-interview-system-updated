import { randomUUID } from 'node:crypto';
import pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createTestDb, type TestDb } from '../../../test/support/db.js';
import { CandidateService } from '../../modules/cand/index.js';
import { ExtensionService } from '../../modules/ext/index.js';
import { InterviewService, VisitStateReaderPort } from '../../modules/int/index.js';
import { VisitService } from '../../modules/vis/index.js';
import { DbClock } from '../../platform/clock.js';
import { createDb, type Db } from '../../platform/db.js';
import { EventBus } from '../../platform/events.js';
import { createLogger } from '../../platform/logging.js';
import { PortRegistry } from '../../platform/ports.js';
import { UnitOfWork } from '../../platform/unit-of-work.js';
import { buildApp, type Actor } from '../app.js';
import { registerExtensionRoutes } from './extensions.js';

// TC-EXT-04, 07, 08 at the HTTP layer (T-EXT-04): the extension endpoint and its idempotency.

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
let candidates: CandidateService;
let interviews: InterviewService;
let visits: VisitService;
let uow: UnitOfWork;

beforeAll(async () => {
  testDb = await createTestDb();
  db = createDb(testDb.appUrl, 6);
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
  uow = new UnitOfWork(db, new DbClock(), new EventBus(() => undefined));
  const ports = new PortRegistry();
  candidates = new CandidateService({ db, ports });
  interviews = new InterviewService({ db, ports, candidates });
  visits = new VisitService({ db, ports, interviews });
  ports.register(VisitStateReaderPort, visits.stateReader());
  app = await buildApp({
    config,
    logger: createLogger({ level: 'fatal' }),
    authenticate: async (req) => (req.headers['x-test-user'] ? actor : null),
  });
  registerExtensionRoutes(app, {
    extensions: new ExtensionService({ db, interviews, visits }),
    uow,
  });
});
afterAll(async () => {
  await app.close();
  await db.destroy();
  await testDb.destroy();
});

const signedIn = { 'x-test-user': '1', 'x-csrf-token': 'csrf-1' };
const post = (id: string, payload: unknown = {}, key: string | null = randomUUID()) =>
  app.inject({
    method: 'POST',
    url: `/api/v1/interviews/${id}/extensions`,
    payload: payload as object,
    headers: { ...signedIn, ...(key ? { 'idempotency-key': key } : {}) },
  });

let counter = 0;
async function inProgress() {
  const candidate = await uow.run((ctx) =>
    candidates.create(ctx, actor, {
      fullName: `Ext Route ${++counter}`,
      email: `extroute${counter}@example.test`,
      confirm: ['possible_duplicate_candidate'],
    }),
  );
  const interviewer = await uow.run((ctx) =>
    interviews.createInterviewer(ctx, actor, { name: `Ext Route Interviewer ${++counter}` }),
  );
  const start = new Date(Date.now() - 20 * 60_000).toISOString();
  const { interview } = await uow.run((ctx) =>
    interviews.createInterview(ctx, actor, {
      candidateId: candidate.id,
      interviewerId: interviewer.id,
      start,
      durationMinutes: 60,
      reason: 'Backfilled',
    }),
  );
  await uow.run((ctx) => visits.recordCheckIn(ctx, actor, interview.id, {}));
  return interview;
}

describe('POST /interviews/:id/extensions', () => {
  it('answers 401 without a session', async () => {
    const res = await app.inject({
      method: 'POST',
      url: `/api/v1/interviews/${randomUUID()}/extensions`,
      payload: {},
    });
    expect(res.statusCode).toBe(401);
  });

  it('needs an Idempotency-Key and refuses unknown fields such as a length', async () => {
    const interview = await inProgress();
    const missing = await post(interview.id, {}, null);
    expect(missing.statusCode).toBe(400);
    expect(missing.json().code).toBe('idempotency_key_required');
    expect((await post(interview.id, { minutes: 60 })).statusCode).toBe(422);
    expect((await post(interview.id, { reason: 'x'.repeat(201) })).statusCode).toBe(422);
  });

  it('grants 15 minutes with 201 and counts them', async () => {
    const interview = await inProgress();
    const res = await post(interview.id, { reason: 'Mid-exercise' });
    expect(res.statusCode).toBe(201);
    expect(res.json()).toMatchObject({
      interviewId: interview.id,
      extensionsUsed: 1,
      extensionsRemaining: 1,
    });
    expect(Date.parse(res.json().effectiveEnd)).toBe(
      Date.parse(interview.effectiveEnd) + 15 * 60_000,
    );
  });

  it('replays the first answer for the same key and refuses the same key with another body', async () => {
    const interview = await inProgress();
    const key = randomUUID();
    const first = await post(interview.id, {}, key);
    const again = await post(interview.id, {}, key);
    expect(again.statusCode).toBe(201);
    expect(again.json()).toEqual(first.json());
    expect(again.headers['idempotent-replay']).toBe('true');
    expect((await post(interview.id, { reason: 'Different' }, key)).statusCode).toBe(422);
    expect((await post(interview.id)).json().extensionsUsed).toBe(2);
  });

  it('refuses a third extension with 409 and a plain message, and an unknown interview with 404', async () => {
    const interview = await inProgress();
    await post(interview.id);
    await post(interview.id);
    const third = await post(interview.id);
    expect(third.statusCode).toBe(409);
    expect(third.json()).toMatchObject({ code: 'extension_limit_reached' });
    expect(third.json().detail).toMatch(/twice/);
    expect((await post(randomUUID())).statusCode).toBe(404);
  });

  it('lets only the remaining extensions through from parallel requests with different keys', async () => {
    const interview = await inProgress();
    const results = await Promise.all(Array.from({ length: 12 }, () => post(interview.id)));
    expect(results.filter((r) => r.statusCode === 201)).toHaveLength(2);
    expect(results.filter((r) => r.statusCode === 409)).toHaveLength(10);
  });
});
