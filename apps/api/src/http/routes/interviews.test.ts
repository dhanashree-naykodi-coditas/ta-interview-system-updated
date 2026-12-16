import { randomUUID } from 'node:crypto';
import pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createTestDb, type TestDb } from '../../../test/support/db.js';
import { CandidateService } from '../../modules/cand/index.js';
import { InterviewService } from '../../modules/int/index.js';
import { DbClock } from '../../platform/clock.js';
import { createDb, type Db } from '../../platform/db.js';
import { EventBus } from '../../platform/events.js';
import { createLogger } from '../../platform/logging.js';
import { PortRegistry } from '../../platform/ports.js';
import { UnitOfWork } from '../../platform/unit-of-work.js';
import { buildApp, type Actor } from '../app.js';
import { registerInterviewRoutes } from './interviews.js';

// TC-INT-01 to 14 at the HTTP layer (T-INT-02 to T-INT-08): the interviewer and interview endpoints.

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
  app = await buildApp({
    config,
    logger: createLogger({ level: 'fatal' }),
    authenticate: async (req) => (req.headers['x-test-user'] ? actor : null),
  });
  registerInterviewRoutes(app, {
    interviews: new InterviewService({ db, ports, candidates }),
    uow,
  });
});
afterAll(async () => {
  await app.close();
  await db.destroy();
  await testDb.destroy();
});

const signedIn = { 'x-test-user': '1', 'x-csrf-token': 'csrf-1' };
const send = (
  method: 'POST' | 'PATCH',
  url: string,
  payload: unknown,
  key: string | null = randomUUID(),
) =>
  app.inject({
    method,
    url,
    payload: payload as object,
    headers: { ...signedIn, ...(key ? { 'idempotency-key': key } : {}) },
  });
const get = (url: string) => app.inject({ method: 'GET', url, headers: signedIn });

let counter = 0;
const newCandidate = async () => {
  const created = await uow.run((ctx) =>
    candidates.create(ctx, actor, {
      fullName: `Route Candidate ${++counter}`,
      email: `route${counter}@example.test`,
      confirm: ['possible_duplicate_candidate'],
    }),
  );
  return created.id;
};
const newInterviewer = async () =>
  (await send('POST', '/api/v1/interviewers', { name: `Route Interviewer ${++counter}` })).json()
    .id as string;

async function booking(overrides: Record<string, unknown> = {}) {
  return {
    candidateId: await newCandidate(),
    interviewerId: await newInterviewer(),
    start: '2027-03-10T10:00:00+05:30',
    durationMinutes: 45,
    reason: 'Backfilled for the test',
    ...overrides,
  };
}

describe('authentication', () => {
  it('answers 401 to every interview route without a session', async () => {
    const id = randomUUID();
    for (const [method, url] of [
      ['GET', '/api/v1/interviewers'],
      ['POST', '/api/v1/interviewers'],
      ['PATCH', `/api/v1/interviewers/${id}`],
      ['GET', '/api/v1/interviews'],
      ['POST', '/api/v1/interviews'],
      ['POST', '/api/v1/interviews/conflicts'],
      ['GET', `/api/v1/interviews/${id}`],
      ['PATCH', `/api/v1/interviews/${id}`],
      ['POST', `/api/v1/interviews/${id}/cancel`],
      ['POST', `/api/v1/interviews/${id}/reschedule`],
      ['POST', `/api/v1/interviews/${id}/delay`],
    ] as const) {
      const res = await app.inject({ method, url, payload: method === 'GET' ? undefined : {} });
      expect(res.statusCode, `${method} ${url}`).toBe(401);
    }
  });
});

describe('interviewers', () => {
  it('creates, refuses a duplicate name, lists active ones, and deactivates with the future interviews', async () => {
    const created = await send('POST', '/api/v1/interviewers', { name: 'Dev Patel' });
    expect(created.statusCode).toBe(201);
    expect(created.json()).toMatchObject({ name: 'Dev Patel', active: true, version: 1 });
    const again = await send('POST', '/api/v1/interviewers', { name: 'dev patel' });
    expect(again.statusCode).toBe(409);
    expect(again.json().code).toBe('name_in_use');

    const future = await send(
      'POST',
      '/api/v1/interviews',
      await booking({ interviewerId: created.json().id, start: '2027-06-01T10:00:00+05:30' }),
    );
    expect(future.statusCode).toBe(201);
    const off = await send('PATCH', `/api/v1/interviewers/${created.json().id}`, {
      active: false,
      version: 1,
    });
    expect(off.statusCode).toBe(200);
    expect(off.json()).toMatchObject({
      active: false,
      futureInterviews: [{ id: future.json().id }],
    });

    const active = (await get('/api/v1/interviewers?active=true')).json();
    expect(active.items.map((i: { name: string }) => i.name)).not.toContain('Dev Patel');
    const all = (await get('/api/v1/interviewers')).json();
    expect(all.items.map((i: { name: string }) => i.name)).toContain('Dev Patel');
  });
});

describe('POST /interviews', () => {
  it('creates an interview (201) with the computed end, and defaults the assigned TA to the caller', async () => {
    const res = await send('POST', '/api/v1/interviews', await booking());
    expect(res.statusCode).toBe(201);
    expect(res.json()).toMatchObject({
      status: 'scheduled',
      durationMinutes: 45,
      start: '2027-03-10T04:30:00.000Z',
      effectiveEnd: '2027-03-10T05:15:00.000Z',
      assignedTaId: actor.userId,
    });
  });

  it('needs an Idempotency-Key, replays the first answer, and refuses the key with a different body', async () => {
    const body = await booking({ start: '2027-03-11T10:00:00+05:30' });
    expect((await send('POST', '/api/v1/interviews', body, null)).statusCode).toBe(400);
    const key = randomUUID();
    const first = await send('POST', '/api/v1/interviews', body, key);
    const again = await send('POST', '/api/v1/interviews', body, key);
    expect(first.statusCode).toBe(201);
    expect(again.headers['idempotent-replay']).toBe('true');
    expect(again.json()).toEqual(first.json());
    expect(
      (await send('POST', '/api/v1/interviews', { ...body, durationMinutes: 60 }, key)).statusCode,
    ).toBe(422);
  });

  it('answers 200 with the existing record for an exact duplicate sent with a new key', async () => {
    const body = await booking({ start: '2027-03-12T10:00:00+05:30' });
    const first = await send('POST', '/api/v1/interviews', body);
    const second = await send('POST', '/api/v1/interviews', body);
    expect(second.statusCode).toBe(200);
    expect(second.json().id).toBe(first.json().id);
  });

  it('answers 409 with the conflicts, then 201 once they are acknowledged', async () => {
    const interviewerId = await newInterviewer();
    const existing = await send(
      'POST',
      '/api/v1/interviews',
      await booking({ interviewerId, start: '2027-04-01T10:00:00+05:30', durationMinutes: 60 }),
    );
    const clash = await booking({
      interviewerId,
      start: '2027-04-01T10:30:00+05:30',
      durationMinutes: 30,
    });
    const refused = await send('POST', '/api/v1/interviews', clash);
    expect(refused.statusCode).toBe(409);
    expect(refused.json()).toMatchObject({
      code: 'confirmation_required',
      warnings: [
        {
          code: 'interview_overlap',
          matches: [{ interviewId: existing.json().id, with: 'interviewer' }],
        },
      ],
    });
    const saved = await send('POST', '/api/v1/interviews', {
      ...clash,
      confirm: ['interview_overlap'],
    });
    expect(saved.statusCode).toBe(201);
  });

  it('answers 422 naming the field for a past start without a reason, a time without an offset, or an unknown field', async () => {
    const pastNoReason = await booking({ start: '2020-01-01T10:00:00+05:30' });
    delete (pastNoReason as Record<string, unknown>).reason;
    const past = await send('POST', '/api/v1/interviews', pastNoReason);
    expect(past.statusCode).toBe(422);
    expect(past.json().fieldErrors[0]).toMatchObject({
      field: 'reason',
      code: 'past_reason_required',
    });
    const noOffset = await send(
      'POST',
      '/api/v1/interviews',
      await booking({ start: '2027-03-10T10:00:00' }),
    );
    expect(noOffset.statusCode).toBe(422);
    expect(noOffset.json().fieldErrors[0]).toMatchObject({ field: 'start' });
    const unknown = await send(
      'POST',
      '/api/v1/interviews',
      await booking({ status: 'checked_in' }),
    );
    expect(unknown.statusCode).toBe(422);
    expect(unknown.json().fieldErrors[0]).toMatchObject({ field: 'status', code: 'unknown_field' });
    const short = await send('POST', '/api/v1/interviews', await booking({ durationMinutes: 2 }));
    expect(short.statusCode).toBe(422);
  });
});

describe('POST /interviews/conflicts', () => {
  it('reports the overlaps without writing anything', async () => {
    const interviewerId = await newInterviewer();
    await send(
      'POST',
      '/api/v1/interviews',
      await booking({ interviewerId, start: '2027-05-01T10:00:00+05:30' }),
    );
    const probe = await booking({ interviewerId, start: '2027-05-01T10:15:00+05:30' });
    const res = await send('POST', '/api/v1/interviews/conflicts', probe, null);
    expect(res.statusCode).toBe(200);
    expect(res.json().warnings[0]).toMatchObject({
      code: 'interview_overlap',
      matches: [{ with: 'interviewer' }],
    });
    const listed = await get(`/api/v1/interviews?candidateId=${probe.candidateId}`);
    expect(listed.json().items).toEqual([]);
    const free = await send(
      'POST',
      '/api/v1/interviews/conflicts',
      await booking({ start: '2027-05-02T10:00:00+05:30' }),
      null,
    );
    expect(free.json()).toEqual({ warnings: [] });
  });
});

describe('reading and changing one interview', () => {
  it('returns one interview, 404 for an unknown id, 422 for a malformed one', async () => {
    const created = (
      await send(
        'POST',
        '/api/v1/interviews',
        await booking({ start: '2027-06-10T10:00:00+05:30' }),
      )
    ).json();
    const ok = await get(`/api/v1/interviews/${created.id}`);
    expect(ok.statusCode).toBe(200);
    expect(ok.json()).toMatchObject({ id: created.id });
    expect((await get(`/api/v1/interviews/${randomUUID()}`)).statusCode).toBe(404);
    expect((await get('/api/v1/interviews/not-a-uuid')).statusCode).toBe(422);
  });

  it('edits with the version, and answers 409 version_conflict for a stale one', async () => {
    const created = (
      await send(
        'POST',
        '/api/v1/interviews',
        await booking({ start: '2027-06-11T10:00:00+05:30' }),
      )
    ).json();
    const edited = await send('PATCH', `/api/v1/interviews/${created.id}`, {
      round: 'HR',
      location: 'Room 4',
      version: 1,
    });
    expect(edited.statusCode).toBe(200);
    expect(edited.json()).toMatchObject({ round: 'HR', location: 'Room 4', version: 2 });
    const stale = await send('PATCH', `/api/v1/interviews/${created.id}`, {
      round: 'Panel',
      version: 1,
    });
    expect(stale.statusCode).toBe(409);
    expect(stale.json().code).toBe('version_conflict');
    expect(
      (await send('PATCH', `/api/v1/interviews/${created.id}`, { round: 'No version' })).statusCode,
    ).toBe(422);
  });

  it('cancels with a reason, refuses a second cancel with 409, and needs a key and a reason', async () => {
    const created = (
      await send(
        'POST',
        '/api/v1/interviews',
        await booking({ start: '2027-06-12T10:00:00+05:30' }),
      )
    ).json();
    expect(
      (await send('POST', `/api/v1/interviews/${created.id}/cancel`, { reason: 'ok' })).statusCode,
    ).toBe(422);
    expect(
      (await send('POST', `/api/v1/interviews/${created.id}/cancel`, { reason: 'Withdrew' }, null))
        .statusCode,
    ).toBe(400);
    const done = await send('POST', `/api/v1/interviews/${created.id}/cancel`, {
      reason: 'Candidate withdrew',
    });
    expect(done.statusCode).toBe(200);
    expect(done.json()).toMatchObject({ status: 'cancelled', cancelReason: 'Candidate withdrew' });
    const second = await send('POST', `/api/v1/interviews/${created.id}/cancel`, {
      reason: 'Candidate withdrew',
    });
    expect(second.statusCode).toBe(409);
    expect(second.json().code).toBe('invalid_state');
  });

  it('reschedules into a linked new interview and returns old and new', async () => {
    const created = (
      await send(
        'POST',
        '/api/v1/interviews',
        await booking({ start: '2027-06-13T10:00:00+05:30' }),
      )
    ).json();
    const res = await send('POST', `/api/v1/interviews/${created.id}/reschedule`, {
      start: '2027-06-14T15:00:00+05:30',
      reason: 'Interviewer unwell',
    });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toMatchObject({
      old: { id: created.id, status: 'rescheduled' },
      new: {
        status: 'scheduled',
        rescheduledFromId: created.id,
        start: '2027-06-14T09:30:00.000Z',
      },
    });
  });

  it('refuses a delay while the candidate is not IN with 409 invalid_state', async () => {
    const created = (
      await send(
        'POST',
        '/api/v1/interviews',
        await booking({ start: '2027-06-15T10:00:00+05:30' }),
      )
    ).json();
    const res = await send('POST', `/api/v1/interviews/${created.id}/delay`, {
      minutes: 10,
      reason: 'Interviewer late',
    });
    expect(res.statusCode).toBe(409);
    expect(res.json().code).toBe('invalid_state');
    expect(
      (
        await send('POST', `/api/v1/interviews/${created.id}/delay`, {
          minutes: 500,
          reason: 'Too long',
        })
      ).statusCode,
    ).toBe(422);
  });
});

describe('GET /interviews', () => {
  it("lists a candidate's interviews, newest first, and limits the count", async () => {
    const candidateId = await newCandidate();
    for (const day of ['20', '21', '22']) {
      await send(
        'POST',
        '/api/v1/interviews',
        await booking({ candidateId, start: `2027-07-${day}T10:00:00+05:30` }),
      );
    }
    const all = (await get(`/api/v1/interviews?candidateId=${candidateId}`)).json();
    expect(all.items.map((i: { start: string }) => i.start.slice(0, 10))).toEqual([
      '2027-07-22',
      '2027-07-21',
      '2027-07-20',
    ]);
    const some = (await get(`/api/v1/interviews?candidateId=${candidateId}&limit=2`)).json();
    expect(some.items).toHaveLength(2);
    const ranged = (
      await get(
        `/api/v1/interviews?candidateId=${candidateId}&from=2027-07-21T00:00:00%2B05:30&to=2027-07-22T00:00:00%2B05:30`,
      )
    ).json();
    expect(ranged.items).toHaveLength(1);
  });
});
