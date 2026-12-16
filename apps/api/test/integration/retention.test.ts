import { randomUUID } from 'node:crypto';
import pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createTestDb, type TestDb } from '../support/db.js';
import { FakeClock } from '../support/fake-clock.js';
import { createDb, type Db } from '../../src/platform/db.js';
import { EventBus } from '../../src/platform/events.js';
import { PortRegistry } from '../../src/platform/ports.js';
import type { Actor } from '../../src/platform/request-context.js';
import { UnitOfWork } from '../../src/platform/unit-of-work.js';
import { SettingsService } from '../../src/modules/set/index.js';
import { AuthService } from '../../src/modules/auth/index.js';
import { CandidateReferenceHandlerPort, CandidateService } from '../../src/modules/cand/index.js';
import { InterviewService, VisitStateReaderPort } from '../../src/modules/int/index.js';
import { ExtensionCountProviderPort, VisitService } from '../../src/modules/vis/index.js';
import { ExtensionService } from '../../src/modules/ext/index.js';
import { TimeService } from '../../src/modules/time/index.js';
import { NotificationService } from '../../src/modules/not/index.js';
import { PhotoService, generatePhotoKey, loadPhotoKeys } from '../../src/modules/chk/index.js';
import { RetentionService } from '../../src/modules/priv/index.js';

// TC-PRIV-01 to 06 (T-PRIV-01 to 03, 06): the daily retention run, on a database holding old and
// recent data. Synthetic data only.

let testDb: TestDb;
let db: Db;
let retentionDb: Db;
let uow: UnitOfWork;
let admin: pg.Client;
let clock: FakeClock;
let candidates: CandidateService;
let interviews: InterviewService;
let visits: VisitService;
let extensions: ExtensionService;
let retention: RetentionService;
let actor: Actor;
let interviewerId: string;
let counter = 0;

const ist = (day: string, hhmm = '10:00') => `${day}T${hhmm}:00+05:30`;
const NOW = new Date(ist('2027-09-01', '03:00')); // after the 02:00 run hour, office time

beforeAll(async () => {
  testDb = await createTestDb();
  db = createDb(testDb.appUrl, 8);
  retentionDb = createDb(testDb.retentionUrl, 3);
  clock = new FakeClock(ist('2026-01-10', '08:00'));
  uow = new UnitOfWork(db, clock, new EventBus(() => undefined));
  const ports = new PortRegistry();
  const settings = new SettingsService(db);
  const auth = new AuthService({ db, uow, settings, ports });
  candidates = new CandidateService({ db, ports });
  interviews = new InterviewService({ db, ports, candidates });
  visits = new VisitService({ db, ports, interviews });
  extensions = new ExtensionService({ db, interviews, visits });
  ports.register(VisitStateReaderPort, visits.stateReader());
  ports.register(CandidateReferenceHandlerPort, interviews.candidateReferenceHandler());
  ports.register(ExtensionCountProviderPort, extensions.countProvider());
  const notifications = new NotificationService({
    db,
    time: new TimeService({ interviews, visits }),
    interviews,
    visits,
    candidates,
    auth,
    settings,
    sender: null,
    policy: { hosts: ['push.example.test'], allowInsecureLoopback: false },
  });
  const photos = new PhotoService({
    db,
    visits,
    settings,
    keys: loadPhotoKeys({ PHOTO_KEYS: generatePhotoKey('k1') }),
  });
  retention = new RetentionService({
    db,
    retentionDb,
    uow,
    settings,
    interviews,
    visits,
    extensions,
    notifications,
    candidates,
    photos,
    auth,
  });
  admin = new pg.Client({ connectionString: testDb.adminUrl });
  await admin.connect();
  const userId = randomUUID();
  await admin.query(
    `insert into app_user (id, username, display_name, password_hash, password_changed_at, created_at)
     values ($1, 'ta.ret', 'TA Retention', 'x', now(), now())`,
    [userId],
  );
  actor = { userId, username: 'ta.ret', csrfToken: 'c', mustChangePassword: false };
  interviewerId = (
    await uow.run((ctx) => interviews.createInterviewer(ctx, actor, { name: 'Ret Interviewer' }))
  ).id;
});
afterAll(async () => {
  await admin.end();
  await retentionDb.destroy();
  await db.destroy();
  await testDb.destroy();
});

async function candidate(name: string) {
  return uow.run((ctx) =>
    candidates.create(ctx, actor, {
      fullName: name,
      email: `ret${++counter}@example.test`,
      phone: `+9198760${String(counter).padStart(5, '0')}`,
      confirm: ['possible_duplicate_candidate'],
    }),
  );
}
/** Books on the clock's day at 08:00, for `startDay` at 10:00 IST. */
async function interview(candidateId: string, startDay: string) {
  const { interview: created } = await uow.run((ctx) =>
    interviews.createInterview(ctx, actor, {
      candidateId,
      interviewerId,
      start: ist(startDay),
      durationMinutes: 30,
      confirm: ['interview_overlap'],
    }),
  );
  return created;
}
const count = async (table: string, where = 'true') =>
  Number((await admin.query(`select count(*) n from ${table} where ${where}`)).rows[0].n);

/** Old: starts 2026-01-12 and is closed. Recent: 2027-08-30. Old but open: still IN. */
const world: Record<string, string> = {};
beforeAll(async () => {
  clock.set(new Date(ist('2026-01-10', '08:00')));
  const old = await candidate('Old Closed');
  const oldInterview = await interview(old.id, '2026-01-12');
  world.oldInterview = oldInterview.id;
  world.oldCandidate = old.id;
  clock.set(new Date(ist('2026-01-12', '10:00')));
  await uow.run((ctx) => visits.recordCheckIn(ctx, actor, oldInterview.id, {}));
  clock.set(new Date(ist('2026-01-12', '10:20')));
  await uow.run((ctx) => extensions.grantExtension(ctx, actor, oldInterview.id, {}));
  clock.set(new Date(ist('2026-01-12', '10:50')));
  await uow.run((ctx) => visits.checkOut(ctx, actor, oldInterview.id));
  const [{ id: visitId }] = (
    await admin.query('select id from visit where interview_id = $1', [oldInterview.id])
  ).rows;
  await admin.query(
    `insert into alert (interview_id, visit_id, effective_end, state, recipient_mode, created_at)
     values ($1, $2, $3, 'sent', 'assigned', now())`,
    [oldInterview.id, visitId, oldInterview.effectiveEnd],
  );

  clock.set(new Date(ist('2026-01-10', '08:00')));
  const stuck = await candidate('Old Still In');
  const stuckInterview = await interview(stuck.id, '2026-01-13');
  world.stuckInterview = stuckInterview.id;
  clock.set(new Date(ist('2026-01-13', '10:00')));
  await uow.run((ctx) => visits.recordCheckIn(ctx, actor, stuckInterview.id, {}));

  clock.set(new Date(ist('2027-08-29', '08:00')));
  const recent = await candidate('Recent One');
  world.recentCandidate = recent.id;
  world.recentInterview = (await interview(recent.id, '2027-08-30')).id;

  clock.set(new Date(ist('2026-01-10', '08:00')));
  world.loneCandidate = (await candidate('Old Unreferenced')).id;

  await admin.query(
    `insert into session (id, user_id, csrf_token, created_at, last_activity_at, idle_expires_at, absolute_expires_at, revoked_at)
     values (sha256(gen_random_uuid()::text::bytea), $1, 'c', '2026-01-01', '2026-01-01', '2026-01-01', '2026-01-02', '2026-01-01')`,
    [actor.userId],
  );
  await admin.query(
    `insert into audit_record (occurred_at, actor_type, actor_label, action, target_type, target_id)
     values ('2026-01-01T00:00:00Z', 'system', 't', 'retention.run', 'retention', 'ancient')`,
  );
});

describe('the daily run (TC-PRIV-01, 03, 04)', () => {
  it('removes old closed interviews with everything that refers to them, and keeps the rest', async () => {
    const result = await retention.run(NOW);
    expect(result.outcome).toBe('ok');

    expect(await count('interview', `id = '${world.oldInterview}'`)).toBe(0);
    expect(await count('visit', `interview_id = '${world.oldInterview}'`)).toBe(0);
    expect(await count('extension', `interview_id = '${world.oldInterview}'`)).toBe(0);
    expect(await count('alert', `interview_id = '${world.oldInterview}'`)).toBe(0);

    // Recent data is untouched.
    expect(await count('interview', `id = '${world.recentInterview}'`)).toBe(1);
    expect(await count('candidate', `id = '${world.recentCandidate}'`)).toBe(1);

    // Old data is removed only when nothing refers to it: the unreferenced candidate goes, and
    // the candidate of a removed interview goes with it (EC-PRV-02 below keeps the other one).
    expect(await count('candidate', `id = '${world.loneCandidate}'`)).toBe(0);
    expect(await count('candidate', `id = '${world.oldCandidate}'`)).toBe(0);

    expect(await count('audit_record', `target_id = 'ancient'`)).toBe(0);
    expect(await count('session', `revoked_at = '2026-01-01'`)).toBe(0);
    expect(result.counts.interviews).toBe(1);
  });

  it('keeps an old interview whose candidate is still IN (EC-PRV-02)', async () => {
    expect(await count('interview', `id = '${world.stuckInterview}'`)).toBe(1);
    expect(await count('visit', `interview_id = '${world.stuckInterview}'`)).toBe(1);
  });

  it('records the run and audits it, with counts and no personal data (TC-PRIV-05)', async () => {
    const rows = (await admin.query('select * from retention_run order by started_at')).rows;
    expect(rows).toHaveLength(1);
    expect(rows[0].outcome).toBe('ok');
    expect(rows[0].finished_at).not.toBeNull();
    expect(JSON.stringify(rows[0].counts)).not.toMatch(/example\.test|Old Closed/);
    expect(
      await count('audit_record', `action = 'retention.run' and target_id <> 'ancient'`),
    ).toBeGreaterThanOrEqual(1);
  });

  it('is safe to run again: nothing more to delete (TC-PRIV-02)', async () => {
    const again = await retention.run(NOW);
    expect(again.outcome).toBe('ok');
    expect(again.counts.interviews).toBe(0);
  });
});

describe('dry run and the schedule (TC-PRIV-02, 05)', () => {
  it('a dry run changes nothing and reports what it would remove', async () => {
    clock.set(new Date(ist('2026-01-10', '08:00')));
    const c = await candidate('Dry Old');
    const i = await interview(c.id, '2026-01-14');
    clock.set(new Date(ist('2026-01-14', '10:00')));
    await uow.run((ctx) => visits.recordCheckIn(ctx, actor, i.id, {}));
    clock.set(new Date(ist('2026-01-14', '10:30')));
    await uow.run((ctx) => visits.checkOut(ctx, actor, i.id));
    const before = await count('interview');
    const dry = await retention.run(NOW, { dryRun: true });
    expect(dry.counts.interviews).toBe(1);
    expect(await count('interview')).toBe(before);
  });

  it('tick runs once a day after the run hour, and not before it', async () => {
    await admin.query('delete from retention_run');
    const early = await retention.tick(new Date(ist('2027-09-02', '01:00')));
    expect(early).toBe('not_due');
    const first = await retention.tick(new Date(ist('2027-09-02', '02:30')));
    expect(first).toBe('ran');
    const second = await retention.tick(new Date(ist('2027-09-02', '09:00')));
    expect(second).toBe('already_ran_today');
    const next = await retention.tick(new Date(ist('2027-09-03', '02:05')));
    expect(next).toBe('ran');
  });

  it('does not start while another run is in progress', async () => {
    await admin.query('delete from retention_run');
    await admin.query(
      `insert into retention_run (id, started_at, outcome) values (gen_random_uuid(), $1, 'running')`,
      [new Date(ist('2027-09-04', '02:10'))],
    );
    expect(await retention.tick(new Date(ist('2027-09-04', '02:20')))).toBe('already_running');
  });
});

describe('the retention role (TC-PRIV-06, RV-M5-02)', () => {
  it('cannot read candidate contact details or names', async () => {
    for (const column of ['email', 'phone', 'full_name']) {
      await expect(
        retentionDb
          .selectFrom('candidate')
          .select(column as 'email')
          .limit(1)
          .execute(),
      ).rejects.toThrow(/permission denied/i);
    }
  });

  it('cannot create or change a candidate', async () => {
    await expect(
      retentionDb
        .updateTable('candidate')
        .set({ full_name: 'x' } as never)
        .execute(),
    ).rejects.toThrow(/permission denied/i);
    await expect(
      retentionDb
        .insertInto('candidate')
        .values({ full_name: 'x' } as never)
        .execute(),
    ).rejects.toThrow(/permission denied/i);
  });
});
