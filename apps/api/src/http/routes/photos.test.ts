import { randomUUID } from 'node:crypto';
import pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createTestDb, type TestDb } from '../../../test/support/db.js';
import { makeJpeg } from '../../../test/support/jpeg.js';
import { CandidateService } from '../../modules/cand/index.js';
import { PhotoService, generatePhotoKey, loadPhotoKeys } from '../../modules/chk/index.js';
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
import { registerPhotoRoutes } from './photos.js';

// TC-CHK-07 and 10 at the HTTP layer (T-CHK-04, 05): upload and view.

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
  const photos = new PhotoService({
    db,
    visits,
    settings: new SettingsService(db),
    keys: loadPhotoKeys({ PHOTO_KEYS: generatePhotoKey('k1') }),
  });
  app = await buildApp({
    config,
    logger: createLogger({ level: 'fatal' }),
    authenticate: async (req) => (req.headers['x-test-user'] ? actor : null),
  });
  registerPhotoRoutes(app, { photos, uow });
});
afterAll(async () => {
  await app.close();
  await db.destroy();
  await testDb.destroy();
});

const signedIn = { 'x-test-user': '1', 'x-csrf-token': 'csrf-1' };
const put = (id: string, body: Buffer | string, type = 'image/jpeg') =>
  app.inject({
    method: 'PUT',
    url: `/api/v1/visits/${id}/photo`,
    payload: body,
    headers: { ...signedIn, 'content-type': type },
  });
const get = (id: string) =>
  app.inject({ method: 'GET', url: `/api/v1/visits/${id}/photo`, headers: signedIn });

let counter = 0;
async function inVisit(noticeShown = true) {
  const candidate = await uow.run((ctx) =>
    candidates.create(ctx, actor, {
      fullName: `Photo Route ${++counter}`,
      email: `photoroute${counter}@example.test`,
      confirm: ['possible_duplicate_candidate'],
    }),
  );
  const interviewer = await uow.run((ctx) =>
    interviews.createInterviewer(ctx, actor, { name: `Photo Route Panel ${++counter}` }),
  );
  const { interview } = await uow.run((ctx) =>
    interviews.createInterview(ctx, actor, {
      candidateId: candidate.id,
      interviewerId: interviewer.id,
      start: new Date(Date.now() + 5 * 60_000).toISOString(),
      durationMinutes: 45,
      reason: 'Backfilled',
    }),
  );
  return (await uow.run((ctx) => visits.recordCheckIn(ctx, actor, interview.id, { noticeShown })))
    .visit;
}

describe('authentication', () => {
  it('answers 401 without a session', async () => {
    const id = randomUUID();
    expect(
      (await app.inject({ method: 'GET', url: `/api/v1/visits/${id}/photo` })).statusCode,
    ).toBe(401);
    expect(
      (
        await app.inject({
          method: 'PUT',
          url: `/api/v1/visits/${id}/photo`,
          payload: makeJpeg(),
          headers: { 'content-type': 'image/jpeg' },
        })
      ).statusCode,
    ).toBe(401);
  });
});

describe('PUT and GET /visits/:id/photo', () => {
  it('stores a JPEG with 204 and serves it back with the privacy headers', async () => {
    const visit = await inVisit();
    const bytes = makeJpeg();
    expect((await put(visit.id, bytes)).statusCode).toBe(204);
    const res = await get(visit.id);
    expect(res.statusCode).toBe(200);
    expect(res.rawPayload.equals(bytes)).toBe(true);
    expect(res.headers['content-type']).toBe('image/jpeg');
    expect(res.headers['cache-control']).toBe('no-store');
    expect(res.headers['x-content-type-options']).toBe('nosniff');
    expect(res.headers['content-disposition']).toBe('inline');
    expect(res.headers['content-security-policy']).toBe('sandbox');
  });

  it('answers each refusal with the documented status', async () => {
    const visit = await inVisit();
    expect((await put(visit.id, makeJpeg(), 'image/png')).statusCode).toBe(415);
    expect((await put(visit.id, JSON.stringify({ a: 1 }), 'application/json')).statusCode).toBe(
      415,
    );
    expect((await put(visit.id, makeJpeg(640, 480, 1_048_600))).statusCode).toBe(413);
    const bad = await put(visit.id, Buffer.from('<script>alert(1)</script>'));
    expect(bad.statusCode).toBe(422);
    expect(bad.json().fieldErrors[0]).toMatchObject({ field: 'photo', code: 'invalid_image' });
    const noNotice = await inVisit(false);
    expect((await put(noNotice.id, makeJpeg())).json().code).toBe('notice_not_shown');
    expect((await put(randomUUID(), makeJpeg())).statusCode).toBe(404);
    expect((await get(visit.id)).statusCode).toBe(404);
  });

  it('limits uploads to 10 a minute per user', async () => {
    const visit = await inVisit();
    const codes: number[] = [];
    for (let i = 0; i < 12; i += 1) codes.push((await put(visit.id, makeJpeg())).statusCode);
    // Earlier tests in this file already used some of the user's 10 a minute.
    const firstLimited = codes.indexOf(429);
    expect(firstLimited).toBeGreaterThan(0);
    expect(codes.slice(0, firstLimited).every((c) => c === 204)).toBe(true);
    expect(codes.slice(firstLimited).every((c) => c === 429)).toBe(true);
  });
});
