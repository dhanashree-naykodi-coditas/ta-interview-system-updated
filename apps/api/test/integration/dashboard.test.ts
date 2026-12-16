import { randomUUID } from 'node:crypto';
import pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { InterviewCreateInput } from '@ta/contracts';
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
import { DashboardService } from '../../src/modules/dash/index.js';

// TC-DASH-01 to 08, 12, 16 (T-DASH-01, 03, 07): the day read model. Lives in test/integration because
// it needs CAND, AUTH and EXT for fixtures. Synthetic data only.

let testDb: TestDb;
let db: Db;
let uow: UnitOfWork;
let admin: pg.Client;
let clock: FakeClock;
let candidates: CandidateService;
let interviews: InterviewService;
let visits: VisitService;
let extensions: ExtensionService;
let dashboard: DashboardService;
let actor: Actor;
let counter = 0;

const DAY = '2027-09-01';
const ist = (hhmm: string, day = DAY) => `${day}T${hhmm}:00+05:30`;
const at = (hhmm: string, day = DAY) => clock.set(new Date(ist(hhmm, day)));

beforeAll(async () => {
  testDb = await createTestDb();
  db = createDb(testDb.appUrl, 8);
  clock = new FakeClock(ist('09:00'));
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
  dashboard = new DashboardService({
    db,
    interviews,
    candidates,
    visits,
    extensions,
    notifications,
    settings,
  });
  admin = new pg.Client({ connectionString: testDb.adminUrl });
  await admin.connect();
  const id = randomUUID();
  await admin.query(
    `insert into app_user (id, username, display_name, password_hash, password_changed_at, created_at)
     values ($1, 'ta.dash', 'TA Dash', 'x', now(), now())`,
    [id],
  );
  actor = { userId: id, username: 'ta.dash', csrfToken: 'c', mustChangePassword: false };
});
afterAll(async () => {
  await admin.end();
  await db.destroy();
  await testDb.destroy();
});

async function newInterviewer(name: string) {
  return uow.run((ctx) => interviews.createInterviewer(ctx, actor, { name }));
}
let defaultInterviewer: { id: string; name: string };

/** One interview on DAY at `start` (IST), `minutes` long. Booking happens at 08:00 that day. */
async function book(
  start: string,
  options: { minutes?: number; interviewerId?: string; name?: string; day?: string } = {},
) {
  at('08:00');
  defaultInterviewer ??= await newInterviewer('Default Interviewer');
  const candidate = await uow.run((ctx) =>
    candidates.create(ctx, actor, {
      fullName: options.name ?? `Dash Candidate ${++counter}`,
      email: `dash${++counter}@example.test`,
      phone: `+9198765${String(counter).padStart(5, '0')}`,
      confirm: ['possible_duplicate_candidate'],
    }),
  );
  const input: InterviewCreateInput = {
    candidateId: candidate.id,
    interviewerId: options.interviewerId ?? defaultInterviewer.id,
    start: ist(start, options.day ?? DAY),
    durationMinutes: options.minutes ?? 45,
    confirm: ['interview_overlap'],
  };
  const { interview } = await uow.run((ctx) => interviews.createInterview(ctx, actor, input));
  return { interview, candidate };
}
const checkIn = (id: string) => uow.run((ctx) => visits.recordCheckIn(ctx, actor, id, {}));
const checkOut = (id: string) => uow.run((ctx) => visits.checkOut(ctx, actor, id));
const extend = (id: string) => uow.run((ctx) => extensions.grantExtension(ctx, actor, id, {}));
const day = (query: object = {}, now = '10:00') => {
  at(now);
  return dashboard.day(actor.userId, { date: DAY, ...query }, new Date(ist(now)));
};
const rowOf = (result: Awaited<ReturnType<typeof day>>, id: string) =>
  result.rows.find((r) => r.interviewId === id)!;

describe('rows and statuses (TC-DASH-01, 02, 03)', () => {
  it('shows Expected, IN and OUT with the candidate, interviewer and times', async () => {
    const waiting = await book('14:00');
    const inside = await book('10:00', { name: 'Asha Rao' });
    const done = await book('09:00');
    at('09:05');
    await checkIn(inside.interview.id);
    await checkIn(done.interview.id);
    at('09:40');
    await checkOut(done.interview.id);

    const result = await day({}, '10:10');
    expect(rowOf(result, waiting.interview.id).status).toBe('Expected');
    const row = rowOf(result, inside.interview.id);
    expect(row.status).toBe('IN');
    expect(row.candidate).toMatchObject({ name: 'Asha Rao' });
    expect(row.candidate.email).toMatch(/@example\.test$/);
    expect(row.candidate.phone).toMatch(/^\+91/);
    expect(row.interviewer.name).toBe('Default Interviewer');
    expect(row.durationMinutes).toBe(45);
    expect(row.visit?.checkedOutAt).toBeNull();
    expect(rowOf(result, done.interview.id).status).toBe('OUT');
    expect(rowOf(result, done.interview.id).visit?.checkedOutAt).not.toBeNull();
    const starts = result.rows.map((r) => r.start);
    expect([...starts].sort()).toEqual(starts);
    expect(result.zone).toBe('Asia/Kolkata');
  });
});

describe('overrun (TC-DASH-07, 08)', () => {
  it('flags an IN candidate past the effective end, with the minutes over, and not before', async () => {
    const { interview } = await book('11:00', { minutes: 30 });
    at('11:02');
    await checkIn(interview.id);
    const before = await day({}, '11:29');
    expect(rowOf(before, interview.id).flags.overrun).toBe(false);
    const after = await day({}, '11:37');
    const row = rowOf(after, interview.id);
    expect(row.flags).toMatchObject({ overrun: true, minutesOver: 7 });
    expect(after.summary.overrun).toBeGreaterThanOrEqual(1);
  });

  it('counts an extension: the end moves and the flag clears', async () => {
    const { interview } = await book('12:00', { minutes: 30 });
    at('12:01');
    await checkIn(interview.id);
    at('12:40');
    await extend(interview.id); // end becomes 12:55
    const result = await day({}, '12:41');
    const row = rowOf(result, interview.id);
    expect(row.flags.overrun).toBe(false);
    expect(row.extensionsUsed).toBe(1);
    expect(row.extensionsRemaining).toBe(1);
  });

  it('flags a late arrival as late, and a missed one as no check-in', async () => {
    const late = await book('13:00');
    at('13:12');
    await checkIn(late.interview.id);
    const missed = await book('13:00');
    const result = await day({}, '13:30');
    expect(rowOf(result, late.interview.id).flags.late).toBe(true);
    expect(rowOf(result, missed.interview.id).flags.noCheckIn).toBe(true);
  });
});

describe('filters and summary (TC-DASH-04, 05)', () => {
  it('filters by interviewer and status, and the summary ignores the status filter', async () => {
    const other = await newInterviewer('Filter Interviewer');
    const mine = await book('15:00', { interviewerId: other.id });
    const mine2 = await book('15:30', { interviewerId: other.id });
    at('15:05');
    await checkIn(mine.interview.id);
    const only = await day({ interviewerId: other.id }, '15:10');
    expect(only.rows.map((r) => r.interviewId).sort()).toEqual(
      [mine.interview.id, mine2.interview.id].sort(),
    );
    expect(only.summary).toMatchObject({ in: 1, expected: 1 });
    const expectedOnly = await day({ interviewerId: other.id, status: 'expected' }, '15:10');
    expect(expectedOnly.rows.map((r) => r.interviewId)).toEqual([mine2.interview.id]);
    expect(expectedOnly.summary).toMatchObject({ in: 1, expected: 1 });
  });

  it('hides cancelled interviews by default, counts them, and shows them on request', async () => {
    const { interview } = await book('16:00');
    await uow.run((ctx) =>
      interviews.cancelInterview(ctx, actor, interview.id, 'Candidate withdrew'),
    );
    const normal = await day({}, '09:00');
    expect(normal.rows.some((r) => r.interviewId === interview.id)).toBe(false);
    expect(normal.summary.cancelled).toBeGreaterThanOrEqual(1);
    const cancelled = await day({ status: 'cancelled' }, '09:00');
    expect(rowOf(cancelled, interview.id)).toMatchObject({
      status: 'Cancelled',
      actions: { checkIn: false, extend: false, checkOut: false },
    });
  });

  it('shows another day when asked and defaults to today in office time', async () => {
    const tomorrow = await book('10:00', { day: '2027-09-02' });
    const result = await dashboard.day(
      actor.userId,
      { date: '2027-09-02' },
      new Date(ist('09:00')),
    );
    expect(result.date).toBe('2027-09-02');
    expect(result.rows.map((r) => r.interviewId)).toContain(tomorrow.interview.id);
    const late = await dashboard.day(actor.userId, {}, new Date('2027-09-01T20:00:00Z')); // 01:30 IST on the 2nd
    expect(late.date).toBe('2027-09-02');
  });
});

describe('actions (TC-DASH-12)', () => {
  it('offers only what the server would accept', async () => {
    const { interview } = await book('17:00', { minutes: 30 });
    const before = await day({}, '16:50');
    expect(rowOf(before, interview.id).actions).toMatchObject({
      checkIn: true,
      extend: false,
      checkOut: false,
      cancel: true,
    });
    at('17:01');
    await checkIn(interview.id);
    const inside = await day({}, '17:05');
    expect(rowOf(inside, interview.id).actions).toMatchObject({
      checkIn: false,
      extend: true,
      checkOut: true,
      cancel: false,
    });
    at('17:20');
    await extend(interview.id);
    at('17:40');
    await extend(interview.id);
    const used = await day({}, '17:41');
    expect(rowOf(used, interview.id).extensionsRemaining).toBe(0);
    expect(rowOf(used, interview.id).actions.extend).toBe(false);
    expect(rowOf(used, interview.id).actions.checkOut).toBe(true);
  });
});

describe('alerts on the dashboard (TC-DASH-16)', () => {
  it('lists open alerts with names, and says whether this user has alerts on', async () => {
    const { interview } = await book('18:00', { minutes: 30, name: 'Meera Nair' });
    at('18:01');
    await checkIn(interview.id);
    const [{ id: visitId }] = (
      await admin.query('select id from visit where interview_id = $1', [interview.id])
    ).rows;
    await admin.query(
      `insert into alert (interview_id, visit_id, effective_end, state, recipient_mode, created_at)
       values ($1, $2, $3, 'no_subscribers', 'all', now())`,
      [interview.id, visitId, interview.effectiveEnd],
    );
    const result = await day({}, '18:40');
    const banner = result.banners.openAlerts.find((a) => a.interviewId === interview.id)!;
    expect(banner).toMatchObject({
      candidateName: 'Meera Nair',
      interviewer: 'Default Interviewer',
      state: 'no_subscribers',
      minutesOver: 10,
    });
    expect(rowOf(result, interview.id).alert).toMatchObject({
      state: 'no_subscribers',
      acknowledged: false,
    });
    expect(result.banners.myPushActive).toBe(false);
  });
});
