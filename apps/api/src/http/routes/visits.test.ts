import { randomUUID } from 'node:crypto';
import pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createTestDb, type TestDb } from '../../../test/support/db.js';
import { CandidateService } from '../../modules/cand/index.js';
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
import { registerVisitRoutes } from './visits.js';

// TC-VIS-08, 10, 12, 15, 16, 17, 18 at the HTTP layer (T-VIS-04, 06, 07, 08, 09).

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
  registerVisitRoutes(app, { visits, candidates, settings: new SettingsService(db), uow });
});
afterAll(async () => {
  await app.close();
  await db.destroy();
  await testDb.destroy();
});

const signedIn = { 'x-test-user': '1', 'x-csrf-token': 'csrf-1' };
const post = (url: string, payload?: unknown, key: string | null = randomUUID()) =>
  app.inject({
    method: 'POST',
    url,
    ...(payload === undefined ? {} : { payload: payload as object }),
    headers: { ...signedIn, ...(key ? { 'idempotency-key': key } : {}) },
  });
const get = (url: string) => app.inject({ method: 'GET', url, headers: signedIn });

let counter = 0;
async function checkedIn(fullName?: string, start = '2027-03-10T10:00:00+05:30') {
  const candidate = await uow.run((ctx) =>
    candidates.create(ctx, actor, {
      fullName: fullName ?? `Visit Route ${++counter}`,
      email: `vroute${++counter}@example.test`,
      confirm: ['possible_duplicate_candidate'],
    }),
  );
  const interviewer = await uow.run((ctx) =>
    interviews.createInterviewer(ctx, actor, { name: `Visit Route Interviewer ${++counter}` }),
  );
  const { interview } = await uow.run((ctx) =>
    interviews.createInterview(ctx, actor, {
      candidateId: candidate.id,
      interviewerId: interviewer.id,
      start,
      durationMinutes: 45,
      reason: 'Backfilled',
    }),
  );
  const { visit } = await uow.run((ctx) => visits.recordCheckIn(ctx, actor, interview.id, {}));
  return { candidate, interviewer, interview, visit };
}

describe('authentication', () => {
  it('answers 401 to every visit route without a session', async () => {
    const id = randomUUID();
    for (const [method, url] of [
      ['POST', `/api/v1/interviews/${id}/check-out`],
      ['POST', `/api/v1/visits/${id}/corrections`],
      ['GET', '/api/v1/visits'],
      ['GET', `/api/v1/candidates/${id}/visits`],
      ['GET', '/api/v1/visits/export.csv?from=2026-01-01&to=2026-01-02'],
    ] as const) {
      const res = await app.inject({ method, url, ...(method === 'POST' ? { payload: {} } : {}) });
      expect(res.statusCode, `${method} ${url}`).toBe(401);
    }
  });
});

describe('check-out (TC-VIS-08, 10)', () => {
  it('closes the visit with the server time, ignoring nothing: a time in the body is refused', async () => {
    const { interview } = await checkedIn();
    const refused = await post(`/api/v1/interviews/${interview.id}/check-out`, {
      checkedOutAt: '2020-01-01T00:00:00Z',
    });
    expect(refused.statusCode).toBe(422);
    const res = await post(`/api/v1/interviews/${interview.id}/check-out`);
    expect(res.statusCode).toBe(200);
    expect(res.json()).toMatchObject({ interviewId: interview.id, checkedOutBy: actor.userId });
    expect(Math.abs(Date.parse(res.json().checkedOutAt) - Date.now())).toBeLessThan(10_000);
  });

  it('returns the same visit on a repeat, and refuses an interview never checked in', async () => {
    const { interview } = await checkedIn();
    const first = await post(`/api/v1/interviews/${interview.id}/check-out`);
    const again = await post(`/api/v1/interviews/${interview.id}/check-out`);
    expect(again.json()).toEqual(first.json());
    const other = await uow.run(async (ctx) =>
      interviews.createInterview(ctx, actor, {
        candidateId: interview.candidateId,
        interviewerId: interview.interviewerId,
        start: '2027-03-11T10:00:00+05:30',
        durationMinutes: 45,
        reason: 'Backfilled',
      }),
    );
    const refused = await post(`/api/v1/interviews/${other.interview.id}/check-out`);
    expect(refused.statusCode).toBe(409);
    expect(refused.json().code).toBe('invalid_state');
  });
});

describe('corrections (TC-VIS-12)', () => {
  it('needs an idempotency key and a reason, and answers with the visit and the correction', async () => {
    const { visit } = await checkedIn();
    expect(
      (
        await post(
          `/api/v1/visits/${visit.id}/corrections`,
          { kind: 'void', reason: 'Wrong person' },
          null,
        )
      ).statusCode,
    ).toBe(400);
    const short = await post(`/api/v1/visits/${visit.id}/corrections`, {
      kind: 'void',
      reason: 'no',
    });
    expect(short.statusCode).toBe(422);
    expect(short.json().fieldErrors[0].field).toBe('reason');
    const key = randomUUID();
    const done = await post(
      `/api/v1/visits/${visit.id}/corrections`,
      { kind: 'void', reason: 'Wrong person' },
      key,
    );
    expect(done.statusCode).toBe(200);
    expect(done.json()).toMatchObject({
      visit: { id: visit.id, voidReason: 'Wrong person' },
      correction: { kind: 'void' },
    });
    const replay = await post(
      `/api/v1/visits/${visit.id}/corrections`,
      { kind: 'void', reason: 'Wrong person' },
      key,
    );
    expect(replay.headers['idempotent-replay']).toBe('true');
  });

  it('answers 404 for an unknown visit', async () => {
    const res = await post(`/api/v1/visits/${randomUUID()}/corrections`, {
      kind: 'void',
      reason: 'Wrong person',
    });
    expect(res.statusCode).toBe(404);
  });
});

describe('history (TC-VIS-15, 16)', () => {
  it('lists visits for a candidate with 404 for an unknown one, and rejects bad filters', async () => {
    const { candidate, interview } = await checkedIn();
    const res = await get(`/api/v1/candidates/${candidate.id}/visits`);
    expect(res.statusCode).toBe(200);
    expect(res.json().items).toHaveLength(1);
    expect(res.json().items[0]).toMatchObject({
      interviewId: interview.id,
      status: 'in',
      scheduledMinutes: 45,
    });
    expect((await get(`/api/v1/candidates/${randomUUID()}/visits`)).statusCode).toBe(404);
    expect((await get('/api/v1/visits?from=yesterday')).statusCode).toBe(422);
    expect((await get('/api/v1/visits?limit=500')).statusCode).toBe(422);
    const all = await get(`/api/v1/visits?interviewerId=${interview.interviewerId}`);
    expect(all.json().items).toHaveLength(1);
  });
});

describe('export (TC-VIS-17)', () => {
  it('streams a safe, audited CSV, and rejects a range over 366 days', async () => {
    await checkedIn('=HYPERLINK("http://x")', '2027-04-01T10:00:00+05:30');
    await checkedIn('+1 Plus', '2027-04-01T11:00:00+05:30');
    const res = await get('/api/v1/visits/export.csv?from=2027-04-01&to=2027-04-01');
    expect(res.statusCode).toBe(200);
    expect(res.headers['content-type']).toContain('text/csv');
    expect(res.headers['content-disposition']).toContain('attachment');
    const text = res.body;
    expect(text.startsWith('\uFEFF')).toBe(true);
    expect(text).toContain(`"'=HYPERLINK(""http://x"")"`);
    expect(text).toContain(`'+1 Plus`);
    expect(text.toLowerCase()).not.toContain('example.test');
    expect(text.split('\r\n').filter(Boolean)).toHaveLength(3);
    const admin = new pg.Client({ connectionString: testDb.adminUrl });
    await admin.connect();
    const audit = await admin.query(
      `select after from audit_record where action = 'visit.exported' order by occurred_at desc limit 1`,
    );
    await admin.end();
    expect(audit.rows[0].after).toMatchObject({ from: '2027-04-01', to: '2027-04-01', rows: 2 });
    const tooLong = await get('/api/v1/visits/export.csv?from=2026-01-01&to=2027-06-01');
    expect(tooLong.statusCode).toBe(422);
  });
});

describe('history is not editable (TC-VIS-18)', () => {
  it('has no update or delete route for visits', async () => {
    const { visit } = await checkedIn();
    for (const method of ['PUT', 'PATCH', 'DELETE'] as const) {
      const res = await app.inject({
        method,
        url: `/api/v1/visits/${visit.id}`,
        headers: signedIn,
        payload: method === 'DELETE' ? undefined : {},
      });
      expect([404, 405], method).toContain(res.statusCode);
    }
    const writes = app
      .routeInventory()
      .filter((r) => r.url.includes('/visits') && r.method !== 'GET')
      .map((r) => `${r.method} ${r.url}`);
    expect(writes).toEqual(['POST /api/v1/visits/:id/corrections']);
  });
});
