import { randomUUID } from 'node:crypto';
import pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createTestDb, type TestDb } from '../../../test/support/db.js';
import { CandidateService } from '../../modules/cand/index.js';
import { CheckInService } from '../../modules/chk/index.js';
import { InterviewService, VisitStateReaderPort } from '../../modules/int/index.js';
import { SettingsService } from '../../modules/set/index.js';
import { VisitService } from '../../modules/vis/index.js';
import { DbClock } from '../../platform/clock.js';
import { createDb, type Db } from '../../platform/db.js';
import { EventBus } from '../../platform/events.js';
import { createLogger } from '../../platform/logging.js';
import { PortRegistry } from '../../platform/ports.js';
import { UnitOfWork } from '../../platform/unit-of-work.js';
import { buildApp, type Actor } from '../app.js';
import { registerCheckInRoutes } from './check-in.js';

// TC-CHK-01, 02, 04, 05 at the HTTP layer (T-CHK-01, 02): search, Expected list and check-in.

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
  const visits = new VisitService({ db, ports, interviews });
  ports.register(VisitStateReaderPort, visits.stateReader());
  const settings = new SettingsService(db);
  app = await buildApp({
    config,
    logger: createLogger({ level: 'fatal' }),
    authenticate: async (req) => (req.headers['x-test-user'] ? actor : null),
  });
  registerCheckInRoutes(app, {
    checkIns: new CheckInService({ candidates, interviews, visits, settings }),
    settings,
    uow,
  });
});
afterAll(async () => {
  await app.close();
  await db.destroy();
  await testDb.destroy();
});

const signedIn = { 'x-test-user': '1', 'x-csrf-token': 'csrf-1' };
const get = (url: string) => app.inject({ method: 'GET', url, headers: signedIn });
const post = (id: string, payload: unknown = {}, key: string | null = randomUUID()) =>
  app.inject({
    method: 'POST',
    url: `/api/v1/interviews/${id}/check-in`,
    payload: payload as object,
    headers: { ...signedIn, ...(key ? { 'idempotency-key': key } : {}) },
  });

let counter = 0;
async function expectedToday(startsInMinutes = 5) {
  const candidate = await uow.run((ctx) =>
    candidates.create(ctx, actor, {
      fullName: `Route Walker ${++counter}`,
      email: `walker${counter}@example.test`,
      confirm: ['possible_duplicate_candidate'],
    }),
  );
  const interviewer = await uow.run((ctx) =>
    interviews.createInterviewer(ctx, actor, { name: `Route Panel ${++counter}` }),
  );
  const { interview } = await uow.run((ctx) =>
    interviews.createInterview(ctx, actor, {
      candidateId: candidate.id,
      interviewerId: interviewer.id,
      start: new Date(Date.now() + startsInMinutes * 60_000).toISOString(),
      durationMinutes: 45,
      reason: 'Backfilled',
    }),
  );
  return { candidate, interview };
}

describe('authentication', () => {
  it('answers 401 without a session', async () => {
    for (const [method, url] of [
      ['GET', '/api/v1/check-in/search?q=ab'],
      ['GET', '/api/v1/check-in/expected'],
      ['POST', `/api/v1/interviews/${randomUUID()}/check-in`],
    ] as const) {
      const res = await app.inject({ method, url, ...(method === 'POST' ? { payload: {} } : {}) });
      expect(res.statusCode, `${method} ${url}`).toBe(401);
    }
  });
});

describe('search and the Expected list', () => {
  it("finds today's interview by name and marks it selectable; today is the default date", async () => {
    const { candidate, interview } = await expectedToday();
    const res = await get(`/api/v1/check-in/search?q=${encodeURIComponent(candidate.fullName)}`);
    expect(res.statusCode).toBe(200);
    const row = res
      .json()
      .rows.find((r: { candidate: { id: string } }) => r.candidate.id === candidate.id);
    expect(row.interviews[0]).toMatchObject({
      id: interview.id,
      selectable: true,
      suggested: true,
    });
    const list = await get('/api/v1/check-in/expected');
    expect(list.json().map((i: { interviewId: string }) => i.interviewId)).toContain(interview.id);
  });

  it('answers a short query with a hint, and rejects a bad date or an unknown field', async () => {
    const short = await get('/api/v1/check-in/search?q=a');
    expect(short.json()).toMatchObject({ rows: [], hint: expect.stringMatching(/2 characters/) });
    expect((await get('/api/v1/check-in/search?q=ab&date=today')).statusCode).toBe(422);
    expect((await get('/api/v1/check-in/search?q=ab&x=1')).statusCode).toBe(422);
  });
});

describe('POST /interviews/:id/check-in', () => {
  it('answers 201 for the first check-in and 200 with the same visit afterwards', async () => {
    const { interview } = await expectedToday();
    const first = await post(interview.id, { noticeShown: true });
    expect(first.statusCode).toBe(201);
    expect(first.json()).toMatchObject({
      alreadyCheckedIn: false,
      visit: { interviewId: interview.id, noticeShown: true },
    });
    const again = await post(interview.id);
    expect(again.statusCode).toBe(200);
    expect(again.json().alreadyCheckedIn).toBe(true);
    expect(again.json().visit.id).toBe(first.json().visit.id);
  });

  it('needs an Idempotency-Key, and replays the first answer for the same key', async () => {
    const { interview } = await expectedToday();
    expect((await post(interview.id, {}, null)).json().code).toBe('idempotency_key_required');
    const key = randomUUID();
    const first = await post(interview.id, {}, key);
    const replay = await post(interview.id, {}, key);
    expect(replay.statusCode).toBe(201);
    expect(replay.headers['idempotent-replay']).toBe('true');
    expect(replay.json()).toEqual(first.json());
  });

  it('asks the TA to confirm an early arrival, and works after the confirmation with the same key', async () => {
    const { interview } = await expectedToday(180);
    const key = randomUUID();
    const warned = await post(interview.id, {}, key);
    expect(warned.statusCode).toBe(409);
    expect(warned.json()).toMatchObject({
      code: 'confirmation_required',
      warnings: [{ code: 'early_check_in' }],
    });
    const done = await post(interview.id, { confirm: ['early_check_in'] }, key);
    expect(done.statusCode).toBe(201);
    expect(done.json().visit.earlyConfirmed).toBe(true);
  });

  it('refuses unknown fields, and an unknown interview with 404', async () => {
    const { interview } = await expectedToday();
    expect((await post(interview.id, { checkedInAt: '2020-01-01T00:00:00Z' })).statusCode).toBe(
      422,
    );
    expect((await post(randomUUID())).statusCode).toBe(404);
  });
});
