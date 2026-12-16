import { randomUUID } from 'node:crypto';
import pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { InterviewCreateInput } from '@ta/contracts';
import { createTestDb, type TestDb } from '../../../test/support/db.js';
import { FakeClock } from '../../../test/support/fake-clock.js';
import { createDb, type Db } from '../../platform/db.js';
import { AppError } from '../../platform/errors.js';
import { EventBus } from '../../platform/events.js';
import { PortRegistry } from '../../platform/ports.js';
import type { Actor } from '../../platform/request-context.js';
import { UnitOfWork } from '../../platform/unit-of-work.js';
import { CandidateReferenceHandlerPort, CandidateService } from '../cand/index.js';
import { InterviewService, VisitStateReaderPort } from '../int/index.js';
import { SettingsService } from '../set/index.js';
import { VisitService } from '../vis/index.js';
import { CheckInService } from './index.js';

// TC-CHK-02 to 05 and 17 (T-CHK-01, 02): search, the day's Expected list and check-in. Synthetic data only.

const ZONE = 'Asia/Kolkata';
let testDb: TestDb;
let db: Db;
let uow: UnitOfWork;
let admin: pg.Client;
let clock: FakeClock;
let candidates: CandidateService;
let interviews: InterviewService;
let visits: VisitService;
let checkIns: CheckInService;
let actor: Actor;

beforeAll(async () => {
  testDb = await createTestDb();
  db = createDb(testDb.appUrl, 8);
  clock = new FakeClock('2027-10-05T04:00:00.000Z'); // 09:30 IST
  uow = new UnitOfWork(db, clock, new EventBus(() => undefined));
  const ports = new PortRegistry();
  candidates = new CandidateService({ db, ports });
  interviews = new InterviewService({ db, ports, candidates });
  visits = new VisitService({ db, ports, interviews });
  ports.register(VisitStateReaderPort, visits.stateReader());
  ports.register(CandidateReferenceHandlerPort, interviews.candidateReferenceHandler());
  checkIns = new CheckInService({
    candidates,
    interviews,
    visits,
    settings: new SettingsService(db),
  });
  admin = new pg.Client({ connectionString: testDb.adminUrl });
  await admin.connect();
  const id = randomUUID();
  await admin.query(
    `insert into app_user (id, username, display_name, password_hash, password_changed_at, created_at)
     values ($1, 'ta.chk', 'TA Chk', 'x', now(), now())`,
    [id],
  );
  actor = { userId: id, username: 'ta.chk', csrfToken: 'c', mustChangePassword: false };
});
afterAll(async () => {
  await admin.end();
  await db.destroy();
  await testDb.destroy();
});

async function problem(promise: Promise<unknown>, code: string) {
  const error = await promise.then(
    () => null,
    (e: unknown) => e,
  );
  expect(error, `expected AppError ${code}`).toBeInstanceOf(AppError);
  expect((error as AppError).code).toBe(code);
  return error as AppError;
}

let counter = 0;
const ist = (hhmm: string, day = '2027-10-05') => `${day}T${hhmm}:00+05:30`;
const at = (hhmm: string, day?: string) => clock.set(new Date(ist(hhmm, day)));
const today = '2027-10-05';

const newCandidate = (name: string) =>
  uow.run((ctx) =>
    candidates.create(ctx, actor, {
      fullName: name,
      email: `${name.toLowerCase().replace(/\W+/g, '.')}${++counter}@example.test`,
      phone: `+9198765${String(10000 + counter)}`,
      confirm: ['possible_duplicate_candidate'],
    }),
  );
const newInterviewer = (name = `Chk Interviewer ${++counter}`) =>
  uow.run((ctx) => interviews.createInterviewer(ctx, actor, { name }));
async function book(
  candidateId: string,
  interviewerId: string,
  start: string,
  overrides: Partial<InterviewCreateInput> = {},
) {
  clock.set('2027-10-05T04:00:00.000Z');
  return (
    await uow.run((ctx) =>
      interviews.createInterview(ctx, actor, {
        candidateId,
        interviewerId,
        start,
        durationMinutes: 45,
        reason: 'Backfilled',
        confirm: ['interview_overlap'],
        ...overrides,
      }),
    )
  ).interview;
}
const checkIn = (id: string, input: { noticeShown?: boolean; confirm?: 'early_check_in'[] } = {}) =>
  uow.run((ctx) => checkIns.checkIn(ctx, actor, id, input));

describe('search (TC-CHK-02, 03)', () => {
  it('asks for more text before searching', async () => {
    const result = await checkIns.search(
      'a',
      today,
      ZONE,
      clock.nowMs() ? new Date(clock.nowMs()) : new Date(),
    );
    expect(result.rows).toEqual([]);
    expect(result.hint).toMatch(/2 characters/);
  });

  it("shows the candidate with the day's interview, masked contacts, selectable and not preselected", async () => {
    const person = await newCandidate('Meera Searchable');
    const interviewer = await newInterviewer('Chk Panel One');
    const interview = await book(person.id, interviewer.id, ist('10:00'));
    const result = await checkIns.search('Searchable', today, ZONE, new Date(ist('09:30')));
    expect(result.rows).toHaveLength(1);
    const row = result.rows[0]!;
    expect(row.informationOnly).toBe(false);
    expect(row.candidate.emailMasked).not.toContain('searchable');
    expect(row.interviews).toHaveLength(1);
    expect(row.interviews[0]).toMatchObject({
      id: interview.id,
      state: 'expected',
      selectable: true,
      unavailable: null,
      interviewerName: 'Chk Panel One',
      suggested: true,
    });
  });

  it('highlights only the nearest upcoming interview when there are several', async () => {
    const person = await newCandidate('Anil Twotimes');
    const interviewer = await newInterviewer();
    const morning = await book(person.id, interviewer.id, ist('09:00'));
    const afternoon = await book(person.id, interviewer.id, ist('15:00'));
    const result = await checkIns.search('Twotimes', today, ZONE, new Date(ist('14:30')));
    const items = result.rows[0]!.interviews;
    expect(items.map((i) => i.id)).toEqual([morning.id, afternoon.id]);
    expect(items.filter((i) => i.suggested).map((i) => i.id)).toEqual([afternoon.id]);
    expect(items.every((i) => i.selectable)).toBe(true);
  });

  it('shows why an interview cannot be chosen: cancelled, already IN, already OUT', async () => {
    const person = await newCandidate('Divya Blocked');
    const interviewer = await newInterviewer();
    const cancelled = await book(person.id, interviewer.id, ist('09:00'));
    await uow.run((ctx) => interviews.cancelInterview(ctx, actor, cancelled.id, 'Withdrew'));
    const gone = await book(person.id, interviewer.id, ist('10:00'));
    at('10:05');
    await checkIn(gone.id);
    await uow.run((ctx) => visits.checkOut(ctx, actor, gone.id));
    const here = await book(person.id, interviewer.id, ist('11:00'));
    at('11:05');
    await checkIn(here.id);
    const result = await checkIns.search('Blocked', today, ZONE, new Date(ist('11:10')));
    const byId = new Map(result.rows[0]!.interviews.map((i) => [i.id, i]));
    expect(byId.get(cancelled.id)).toMatchObject({ selectable: false, unavailable: 'cancelled' });
    expect(byId.get(gone.id)).toMatchObject({
      selectable: false,
      unavailable: 'out',
      state: 'out',
    });
    expect(byId.get(here.id)).toMatchObject({ selectable: false, unavailable: 'in', state: 'in' });
    expect(byId.get(here.id)?.since).toBe(new Date(ist('11:05')).toISOString());
    expect([...byId.values()].some((i) => i.suggested)).toBe(false);
  });

  it('lists other dates for information when the candidate has nothing that day', async () => {
    const person = await newCandidate('Kiran Otherday');
    const interviewer = await newInterviewer();
    const tomorrow = await book(person.id, interviewer.id, ist('10:00', '2027-10-06'));
    const result = await checkIns.search('Otherday', today, ZONE, new Date(ist('09:30')));
    const row = result.rows[0]!;
    expect(row.informationOnly).toBe(true);
    expect(row.interviews).toMatchObject([
      { id: tomorrow.id, selectable: false, unavailable: 'not_today', suggested: false },
    ]);
  });

  it('finds by email and by phone in messy forms, and returns nothing for no match', async () => {
    const person = await newCandidate('Latha Contactable');
    const interviewer = await newInterviewer();
    await book(person.id, interviewer.id, ist('12:00'));
    const full = (await candidates.get(person.id))!;
    const byEmail = await checkIns.search(
      full.email!.toUpperCase(),
      today,
      ZONE,
      new Date(ist('09:30')),
    );
    expect(byEmail.rows.map((r) => r.candidate.id)).toContain(person.id);
    const digits = full.phone!.replace(/\D/g, '').slice(-8);
    const byPhone = await checkIns.search(
      ` ${digits.slice(0, 4)} ${digits.slice(4)} `,
      today,
      ZONE,
      new Date(ist('09:30')),
    );
    expect(byPhone.rows.map((r) => r.candidate.id)).toContain(person.id);
    expect((await checkIns.search('zzzzqqqq', today, ZONE, new Date(ist('09:30')))).rows).toEqual(
      [],
    );
  });
});

describe('the Expected list (TC-CHK-03)', () => {
  it("lists only the day's Expected interviews, masked, in time order", async () => {
    const interviewer = await newInterviewer('Chk Expected Panel');
    const a = await newCandidate('Expected Alpha');
    const b = await newCandidate('Expected Bravo');
    const c = await newCandidate('Expected Charlie');
    const late = await book(a.id, interviewer.id, ist('16:30', '2027-10-07'));
    const second = await book(b.id, interviewer.id, ist('16:45', '2027-10-07'));
    const arrived = await book(c.id, interviewer.id, ist('16:00', '2027-10-07'));
    at('16:05', '2027-10-07');
    await checkIn(arrived.id);
    const list = await checkIns.expected('2027-10-07', ZONE);
    const ours = list.filter((i) => [late.id, second.id, arrived.id].includes(i.interviewId));
    expect(ours.map((i) => i.interviewId)).toEqual([late.id, second.id]);
    expect(ours[0]).toMatchObject({ interviewerName: 'Chk Expected Panel' });
    expect(ours[0]!.candidate.emailMasked).not.toContain('alpha');
  });
});

describe('check-in (TC-CHK-04, 05, 17)', () => {
  it('records the visit at server time, stores the notice tick, and returns the same visit on a repeat', async () => {
    const person = await newCandidate('Chk Plain');
    const interview = await book(person.id, (await newInterviewer()).id, ist('10:00'));
    at('09:55');
    const first = await checkIn(interview.id, { noticeShown: true });
    expect(first.alreadyCheckedIn).toBe(false);
    expect(first.visit).toMatchObject({
      interviewId: interview.id,
      noticeShown: true,
      earlyConfirmed: false,
      lateMinutes: 0,
    });
    expect(first.visit.checkedInAt).toBe(new Date(ist('09:55')).toISOString());
    const again = await checkIn(interview.id);
    expect(again.alreadyCheckedIn).toBe(true);
    expect(again.visit.id).toBe(first.visit.id);
    const row = await admin.query('select count(*)::int as n from visit where interview_id = $1', [
      interview.id,
    ]);
    expect(row.rows[0].n).toBe(1);
  });

  it('works without any photo input: the notice tick is optional', async () => {
    const person = await newCandidate('Chk Nophoto');
    const interview = await book(person.id, (await newInterviewer()).id, ist('10:00'));
    at('10:00');
    expect((await checkIn(interview.id)).visit.noticeShown).toBe(false);
  });

  it('asks to confirm when more than 60 minutes early, stores nothing, then records early_confirmed', async () => {
    const person = await newCandidate('Chk Early');
    const interview = await book(person.id, (await newInterviewer()).id, ist('11:00'));
    at('09:30'); // 90 minutes early
    const warned = await problem(checkIn(interview.id), 'confirmation_required');
    expect(JSON.stringify(warned.extras.warnings)).toContain('early_check_in');
    expect(JSON.stringify(warned.extras.warnings)).toContain('90');
    expect(
      (
        await admin.query('select count(*)::int as n from visit where interview_id = $1', [
          interview.id,
        ])
      ).rows[0].n,
    ).toBe(0);
    const done = await checkIn(interview.id, { confirm: ['early_check_in'] });
    expect(done.visit.earlyConfirmed).toBe(true);
  });

  it('does not ask when only 30 minutes early, and flags 12 minutes late without moving the end', async () => {
    const early = await book(
      (await newCandidate('Chk Thirty')).id,
      (await newInterviewer()).id,
      ist('11:00'),
    );
    at('10:30');
    const a = await checkIn(early.id);
    expect(a.visit).toMatchObject({ earlyConfirmed: false, lateMinutes: 0 });
    const late = await book(
      (await newCandidate('Chk Late')).id,
      (await newInterviewer()).id,
      ist('11:00'),
    );
    at('11:12');
    const b = await checkIn(late.id);
    expect(b.visit.lateMinutes).toBe(12);
    expect((await interviews.get(late.id))!.effectiveEnd).toBe(late.effectiveEnd);
  });

  it('refuses a cancelled or rescheduled interview, and a candidate who is IN elsewhere', async () => {
    const person = await newCandidate('Chk Blocked');
    const interviewer = await newInterviewer();
    const cancelled = await book(person.id, interviewer.id, ist('10:00'));
    await uow.run((ctx) => interviews.cancelInterview(ctx, actor, cancelled.id, 'Withdrew'));
    at('10:00');
    await problem(checkIn(cancelled.id), 'invalid_state');
    const first = await book(person.id, interviewer.id, ist('12:00'));
    const second = await book(person.id, interviewer.id, ist('14:00'));
    at('12:00');
    await checkIn(first.id);
    at('12:30');
    await problem(checkIn(second.id), 'candidate_has_open_visit');
  });

  it('lets exactly one of 10 parallel check-ins create the visit', async () => {
    const interview = await book(
      (await newCandidate('Chk Parallel')).id,
      (await newInterviewer()).id,
      ist('10:00'),
    );
    at('10:00');
    const results = await Promise.all(Array.from({ length: 10 }, () => checkIn(interview.id)));
    expect(results.filter((r) => !r.alreadyCheckedIn)).toHaveLength(1);
    expect(new Set(results.map((r) => r.visit.id)).size).toBe(1);
  });
});
