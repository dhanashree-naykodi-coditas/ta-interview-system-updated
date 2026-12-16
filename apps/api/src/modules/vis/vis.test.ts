import { randomUUID } from 'node:crypto';
import pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { InterviewCreateInput } from '@ta/contracts';
import { createTestDb, type TestDb } from '../../../test/support/db.js';
import { DbClock } from '../../platform/clock.js';
import { createDb, type Db } from '../../platform/db.js';
import { AppError } from '../../platform/errors.js';
import { EventBus } from '../../platform/events.js';
import { PortRegistry } from '../../platform/ports.js';
import type { Actor } from '../../platform/request-context.js';
import { UnitOfWork } from '../../platform/unit-of-work.js';
import { CandidateReferenceHandlerPort, CandidateService } from '../cand/index.js';
import { InterviewService, VisitStateReaderPort } from '../int/index.js';
import {
  ExtensionCountProviderPort,
  VisitLifecycleHandlerPort,
  VisitService,
  type VisitLifecycleHandler,
} from './index.js';

// TC-VIS-01 to 07, 08 to 14, 15, 16, 19, 20 (T-VIS-01 to 07, 10): the visit record, check-out,
// corrections, history, merge and retention. Synthetic data only.

let testDb: TestDb;
let db: Db;
let uow: UnitOfWork;
let admin: pg.Client;
let candidates: CandidateService;
let interviews: InterviewService;
let visits: VisitService;
let actor: Actor;
let other: Actor;
const voided: string[] = [];
const extensionCounts = new Map<string, number>();

beforeAll(async () => {
  testDb = await createTestDb();
  db = createDb(testDb.appUrl, 8);
  uow = new UnitOfWork(db, new DbClock(), new EventBus(() => undefined));
  const ports = new PortRegistry();
  candidates = new CandidateService({ db, ports });
  interviews = new InterviewService({ db, ports, candidates });
  visits = new VisitService({ db, ports, interviews });
  ports.register(VisitStateReaderPort, visits.stateReader());
  ports.register(CandidateReferenceHandlerPort, interviews.candidateReferenceHandler());
  ports.register(CandidateReferenceHandlerPort, visits.candidateReferenceHandler());
  ports.register(ExtensionCountProviderPort, {
    countFor: async (ids) => new Map(ids.map((id) => [id, extensionCounts.get(id) ?? 0])),
  });
  const handler: VisitLifecycleHandler = {
    onVoided: async (_trx, visit) => {
      voided.push(visit.id);
    },
  };
  ports.register(VisitLifecycleHandlerPort, handler);
  admin = new pg.Client({ connectionString: testDb.adminUrl });
  await admin.connect();
  const ids = [randomUUID(), randomUUID()];
  for (const [i, id] of ids.entries()) {
    await admin.query(
      `insert into app_user (id, username, display_name, password_hash, password_changed_at, created_at)
       values ($1, $2, $3, 'x', now(), now())`,
      [id, `ta.${i}`, `TA ${i}`],
    );
  }
  actor = { userId: ids[0]!, username: 'ta.0', csrfToken: 'c', mustChangePassword: false };
  other = { userId: ids[1]!, username: 'ta.1', csrfToken: 'c', mustChangePassword: false };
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
const newCandidate = () =>
  uow.run((ctx) =>
    candidates.create(ctx, actor, {
      fullName: `Visit Candidate ${++counter}`,
      email: `visit${counter}@example.test`,
      confirm: ['possible_duplicate_candidate'],
    }),
  );
const newInterviewer = () =>
  uow.run((ctx) =>
    interviews.createInterviewer(ctx, actor, { name: `Visit Interviewer ${++counter}` }),
  );

async function book(overrides: Partial<InterviewCreateInput> = {}) {
  const result = await uow.run(async (ctx) =>
    interviews.createInterview(ctx, actor, {
      candidateId: overrides.candidateId ?? (await newCandidate()).id,
      interviewerId: overrides.interviewerId ?? (await newInterviewer()).id,
      start: '2027-09-01T10:00:00+05:30',
      durationMinutes: 45,
      reason: 'Backfilled for the test',
      confirm: ['interview_overlap'],
      ...overrides,
    }),
  );
  return result.interview;
}
const checkIn = (interviewId: string, as: Actor = actor) =>
  uow.run((ctx) => visits.recordCheckIn(ctx, as, interviewId, {}));
const checkOut = (interviewId: string, as: Actor = actor) =>
  uow.run((ctx) => visits.checkOut(ctx, as, interviewId));
const correct = (visitId: string, input: Parameters<VisitService['correct']>[3]) =>
  uow.run((ctx) => visits.correct(ctx, actor, visitId, input));
const minutesAgo = (m: number) => new Date(Date.now() - m * 60_000).toISOString();

describe('the database holds the visit rules (TC-VIS-01, 02)', () => {
  async function insert(interviewId: string, candidateId: string, extra = '') {
    return admin.query(
      `insert into visit (id, interview_id, candidate_id, checked_in_at, checked_in_by, created_at ${extra ? ', ' + extra.split('=')[0] : ''})
       values ($1, $2, $3, now(), $4, now() ${extra ? ', ' + extra.split('=')[1] : ''})`,
      [randomUUID(), interviewId, candidateId, actor.userId],
    );
  }

  it('refuses two live visits for one interview and two open visits for one candidate', async () => {
    const first = await book();
    await insert(first.id, first.candidateId);
    await expect(insert(first.id, first.candidateId)).rejects.toMatchObject({ code: '23505' });
    const second = await book({ candidateId: first.candidateId });
    await expect(insert(second.id, first.candidateId)).rejects.toMatchObject({ code: '23505' });
  });

  it('refuses a check-out before the check-in and a visit naming another candidate than the interview', async () => {
    const interview = await book();
    await expect(
      admin.query(
        `insert into visit (id, interview_id, candidate_id, checked_in_at, checked_in_by, checked_out_at, created_at)
         values ($1, $2, $3, now(), $4, now() - interval '1 hour', now())`,
        [randomUUID(), interview.id, interview.candidateId, actor.userId],
      ),
    ).rejects.toMatchObject({ code: '23514' });
    const stranger = await newCandidate();
    await expect(insert(interview.id, stranger.id)).rejects.toMatchObject({ code: '23503' });
  });

  it('lets a new visit follow a voided one', async () => {
    const interview = await book();
    const { visit } = await checkIn(interview.id);
    await correct(visit.id, { kind: 'void', reason: 'Wrong person' });
    const again = await checkIn(interview.id);
    expect(again.alreadyCheckedIn).toBe(false);
    expect(again.visit.id).not.toBe(visit.id);
  });
});

describe('recording a check-in (TC-VIS-03 to 07)', () => {
  it('uses the database time and records the TA, with no late minutes for a future start', async () => {
    const interview = await book();
    const before = Date.now();
    const { visit, alreadyCheckedIn } = await checkIn(interview.id);
    expect(alreadyCheckedIn).toBe(false);
    expect(Math.abs(Date.parse(visit.checkedInAt) - before)).toBeLessThan(5_000);
    expect(visit).toMatchObject({ checkedInBy: actor.userId, checkedOutAt: null, lateMinutes: 0 });
  });

  it('counts whole minutes late from the scheduled start', async () => {
    const interview = await book({ start: minutesAgo(30), durationMinutes: 60 });
    const { visit } = await checkIn(interview.id);
    expect(visit.lateMinutes).toBeGreaterThanOrEqual(30);
    expect(visit.lateMinutes).toBeLessThanOrEqual(31);
  });

  it('returns the existing visit, who and when, for a repeat check-in by anyone', async () => {
    const interview = await book();
    const first = await checkIn(interview.id);
    const again = await checkIn(interview.id, other);
    expect(again.alreadyCheckedIn).toBe(true);
    expect(again.visit).toMatchObject({ id: first.visit.id, checkedInBy: actor.userId });
  });

  it('makes one visit from ten parallel check-ins', async () => {
    const interview = await book();
    const results = await Promise.all(Array.from({ length: 10 }, () => checkIn(interview.id)));
    expect(new Set(results.map((r) => r.visit.id)).size).toBe(1);
    expect(results.filter((r) => !r.alreadyCheckedIn)).toHaveLength(1);
    const rows = await admin.query('select count(*)::int as n from visit where interview_id = $1', [
      interview.id,
    ]);
    expect(rows.rows[0].n).toBe(1);
  });

  it('refuses a cancelled interview and a rescheduled one', async () => {
    const cancelled = await book();
    await uow.run((ctx) => interviews.cancelInterview(ctx, actor, cancelled.id, 'Withdrew'));
    await problem(checkIn(cancelled.id), 'invalid_state');
    const moved = await book();
    await uow.run((ctx) =>
      interviews.rescheduleInterview(ctx, actor, moved.id, {
        start: '2027-09-02T10:00:00+05:30',
        reason: 'Interviewer unwell',
      }),
    );
    await problem(checkIn(moved.id), 'invalid_state');
  });

  it('refuses a second interview while the candidate is IN, naming the first, until they check out', async () => {
    const first = await book();
    await checkIn(first.id);
    const second = await book({
      candidateId: first.candidateId,
      start: '2027-09-01T14:00:00+05:30',
    });
    const refused = await problem(checkIn(second.id), 'candidate_has_open_visit');
    expect(refused.message).toContain('interview');
    await checkOut(first.id);
    expect((await checkIn(second.id)).alreadyCheckedIn).toBe(false);
  });

  it('answers the state questions other modules ask', async () => {
    const interview = await book();
    expect(await visits.statesFor([interview.id])).toEqual(new Map([[interview.id, 'expected']]));
    const { visit } = await checkIn(interview.id);
    expect((await visits.statesFor([interview.id])).get(interview.id)).toBe('in');
    expect(await visits.hasOpenVisit(db, interview.candidateId)).toBe(true);
    expect((await visits.listOpen()).map((v) => v.id)).toContain(visit.id);
    await checkOut(interview.id);
    expect((await visits.statesFor([interview.id])).get(interview.id)).toBe('out');
    expect(await visits.hasOpenVisit(db, interview.candidateId)).toBe(false);
    expect([...(await visits.closedAmong([visit.id]))]).toEqual([visit.id]);
  });

  it('answers the interview module through the visit-state port, ignoring voided visits', async () => {
    const interview = await book();
    const read = () =>
      db.transaction().execute((trx) => visits.stateReader().hasVisit(trx, interview.id));
    expect(await read()).toBe('none');
    const { visit } = await checkIn(interview.id);
    expect(await read()).toBe('open');
    await checkOut(interview.id);
    expect(await read()).toBe('closed');
    await correct(visit.id, { kind: 'void', reason: 'Wrong person' });
    expect(await read()).toBe('none');
  });
});

describe('checking out (TC-VIS-08 to 10)', () => {
  it('closes the visit with the database time and the TA', async () => {
    const interview = await book();
    await checkIn(interview.id);
    const out = await checkOut(interview.id, other);
    expect(out).toMatchObject({ checkedOutBy: other.userId });
    expect(Math.abs(Date.parse(out.checkedOutAt!) - Date.now())).toBeLessThan(5_000);
  });

  it('is allowed after the effective end, during an overrun', async () => {
    const interview = await book({ start: minutesAgo(90), durationMinutes: 30 });
    await checkIn(interview.id);
    expect((await checkOut(interview.id)).checkedOutAt).not.toBeNull();
    const history = await visits.history({}, 'Asia/Kolkata');
    const row = history.items.find((i) => i.interviewId === interview.id);
    expect(row?.overrunMinutes).toBeGreaterThanOrEqual(59);
  });

  it('returns the same record for a repeat and refuses an interview that was never checked in', async () => {
    const interview = await book();
    await problem(checkOut(interview.id), 'invalid_state');
    await checkIn(interview.id);
    const first = await checkOut(interview.id);
    const again = await checkOut(interview.id, other);
    expect(again).toEqual(first);
    const audits = await admin.query(
      `select count(*)::int as n from audit_record where action = 'visit.checked_out' and target_id = $1`,
      [first.id],
    );
    expect(audits.rows[0].n).toBe(1);
  });

  it('serialises a race of two check-outs into one close', async () => {
    const interview = await book();
    await checkIn(interview.id);
    const [a, b] = await Promise.all([checkOut(interview.id), checkOut(interview.id, other)]);
    expect(a.checkedOutAt).toBe(b.checkedOutAt);
  });
});

describe('corrections (TC-VIS-11 to 14)', () => {
  it('corrects the check-in and check-out times with a reason, keeping before and after', async () => {
    const interview = await book();
    const { visit } = await checkIn(interview.id);
    await checkOut(interview.id);
    const t1 = minutesAgo(50);
    const done = await correct(visit.id, {
      kind: 'check_in_time',
      checkedInAt: t1,
      reason: 'Arrived earlier',
    });
    expect(done.visit.checkedInAt).toBe(t1);
    expect(done.correction).toMatchObject({ kind: 'check_in_time', reason: 'Arrived earlier' });
    const t2 = minutesAgo(10);
    const second = await correct(visit.id, {
      kind: 'check_out_time',
      checkedOutAt: t2,
      reason: 'Left later',
    });
    expect(second.visit.checkedOutAt).toBe(t2);
    const rows = await admin.query(
      'select kind, before, after from visit_correction where visit_id = $1 order by corrected_at',
      [visit.id],
    );
    expect(rows.rows).toHaveLength(2);
    expect(rows.rows[0].before.checkedInAt).toBeDefined();
    expect(rows.rows[0].after.checkedInAt).toBe(t1);
    const audits = await admin.query(
      `select reason from audit_record where action = 'visit.corrected' and target_id = $1`,
      [visit.id],
    );
    expect(audits.rows).toHaveLength(2);
  });

  it('refuses a missing reason, a future time, a check-out before the check-in and a time that is not needed', async () => {
    const interview = await book();
    const { visit } = await checkIn(interview.id);
    await checkOut(interview.id);
    const fields = async (input: Parameters<VisitService['correct']>[3]) =>
      (await problem(correct(visit.id, input), 'validation_failed')).extras.fieldErrors?.map(
        (f) => f.field,
      );
    expect(
      await fields({ kind: 'check_out_time', checkedOutAt: minutesAgo(1), reason: 'no' }),
    ).toContain('reason');
    expect(
      await fields({
        kind: 'check_out_time',
        checkedOutAt: new Date(Date.now() + 3_600_000).toISOString(),
        reason: 'Typo fix',
      }),
    ).toContain('checkedOutAt');
    expect(
      await fields({ kind: 'check_out_time', checkedOutAt: minutesAgo(600), reason: 'Typo fix' }),
    ).toContain('checkedOutAt');
    expect(await fields({ kind: 'check_in_time', reason: 'Typo fix' })).toContain('checkedInAt');
  });

  it('reopens a mistaken check-out, unless the candidate is IN elsewhere', async () => {
    const first = await book();
    const { visit } = await checkIn(first.id);
    await checkOut(first.id);
    const reopened = await correct(visit.id, { kind: 'reopen', reason: 'Clicked out by mistake' });
    expect(reopened.visit.checkedOutAt).toBeNull();
    expect((await visits.statesFor([first.id])).get(first.id)).toBe('in');
    await checkOut(first.id);
    const second = await book({
      candidateId: first.candidateId,
      start: '2027-09-01T14:00:00+05:30',
    });
    await checkIn(second.id);
    await problem(
      correct(visit.id, { kind: 'reopen', reason: 'Clicked out by mistake' }),
      'candidate_has_open_visit',
    );
  });

  it('voids a wrong check-in: Expected again, handlers run, shown as voided, can be checked in again', async () => {
    const interview = await book();
    const { visit } = await checkIn(interview.id);
    voided.length = 0;
    const done = await correct(visit.id, { kind: 'void', reason: 'Wrong person' });
    expect(done.visit).toMatchObject({ voidReason: 'Wrong person' });
    expect(done.visit.voidedAt).not.toBeNull();
    expect(voided).toEqual([visit.id]);
    expect((await visits.statesFor([interview.id])).get(interview.id)).toBe('expected');
    const history = await visits.history({ candidateId: interview.candidateId }, 'Asia/Kolkata');
    expect(history.items[0]).toMatchObject({ status: 'voided', voidReason: 'Wrong person' });
    await problem(
      correct(visit.id, { kind: 'check_in_time', checkedInAt: minutesAgo(5), reason: 'Typo fix' }),
      'invalid_state',
    );
    expect((await checkIn(interview.id)).alreadyCheckedIn).toBe(false);
  });

  it('rolls the void back if a handler fails', async () => {
    const interview = await book();
    const { visit } = await checkIn(interview.id);
    const failing = {
      onVoided: async () => {
        throw new Error('boom');
      },
    };
    const ports = new PortRegistry();
    const strict = new VisitService({ db, ports, interviews });
    ports.register(VisitLifecycleHandlerPort, failing);
    await expect(
      uow.run((ctx) =>
        strict.correct(ctx, actor, visit.id, { kind: 'void', reason: 'Wrong person' }),
      ),
    ).rejects.toThrow('boom');
    expect((await visits.statesFor([interview.id])).get(interview.id)).toBe('in');
  });
});

describe('history (TC-VIS-15, 16)', () => {
  it('shows scheduled and actual duration and the extensions together, newest first', async () => {
    const candidate = await newCandidate();
    const a = await book({
      candidateId: candidate.id,
      start: minutesAgo(600),
      durationMinutes: 30,
    });
    const b = await book({
      candidateId: candidate.id,
      start: minutesAgo(300),
      durationMinutes: 45,
    });
    await checkIn(a.id);
    await checkOut(a.id);
    await checkIn(b.id);
    extensionCounts.set(b.id, 2);
    const history = await visits.history({ candidateId: candidate.id }, 'Asia/Kolkata');
    expect(history.items.map((i) => i.interviewId)).toEqual([b.id, a.id]);
    expect(history.items[0]).toMatchObject({
      status: 'in',
      scheduledMinutes: 45,
      extensionsUsed: 2,
      candidateName: candidate.fullName,
    });
    expect(history.items[1]).toMatchObject({
      status: 'out',
      scheduledMinutes: 30,
      extensionsUsed: 0,
    });
    expect(history.items[1]!.actualMinutes).toBeGreaterThanOrEqual(0);
  });

  it('filters by office day and interviewer and pages without duplicates', async () => {
    const interviewer = await newInterviewer();
    const ids: string[] = [];
    for (let i = 0; i < 7; i += 1) {
      const interview = await book({
        interviewerId: interviewer.id,
        start: `2026-03-10T${String(9 + i).padStart(2, '0')}:00:00+05:30`,
        durationMinutes: 30,
      });
      await checkIn(interview.id);
      ids.push(interview.id);
    }
    const filters = {
      interviewerId: interviewer.id,
      from: '2026-03-10',
      to: '2026-03-10',
      limit: 3,
    };
    const seen: string[] = [];
    let cursor: string | undefined;
    for (let page = 0; page < 5; page += 1) {
      const result = await visits.history(
        { ...filters, ...(cursor ? { cursor } : {}) },
        'Asia/Kolkata',
      );
      seen.push(...result.items.map((i) => i.interviewId));
      if (!result.nextCursor) break;
      cursor = result.nextCursor;
    }
    expect(seen).toHaveLength(7);
    expect(new Set(seen)).toEqual(new Set(ids));
    const none = await visits.history(
      { interviewerId: interviewer.id, from: '2026-03-11', to: '2026-03-11' },
      'Asia/Kolkata',
    );
    expect(none.items).toHaveLength(0);
  });
});

describe('merge and retention (TC-VIS-19, 20)', () => {
  it('moves visits to the surviving candidate and reports an open visit', async () => {
    const from = await newCandidate();
    const into = await newCandidate();
    const interview = await book({ candidateId: from.id });
    await checkIn(interview.id);
    const handler = visits.candidateReferenceHandler();
    expect(await db.transaction().execute((t) => handler.hasOpenVisit(t, from.id))).toBe(true);
    await checkOut(interview.id);
    await uow.run(async (ctx) => {
      await interviews.candidateReferenceHandler().repoint(ctx.trx, from.id, into.id);
      await handler.repoint(ctx.trx, from.id, into.id);
    });
    const rows = await admin.query('select candidate_id from visit where interview_id = $1', [
      interview.id,
    ]);
    expect(rows.rows[0].candidate_id).toBe(into.id);
  });

  it('purges old closed visits with their corrections and never an open one', async () => {
    const closed = await book();
    const open = await book();
    const { visit } = await checkIn(closed.id);
    await checkOut(closed.id);
    await correct(visit.id, {
      kind: 'check_in_time',
      checkedInAt: minutesAgo(3),
      reason: 'Typo fix',
    });
    await checkIn(open.id);
    const retention = createDb(testDb.retentionUrl, 2);
    try {
      const removed = await visits.purge(retention, [closed.id, open.id]);
      expect(removed.deleted).toBe(1);
    } finally {
      await retention.destroy();
    }
    const left = await admin.query('select interview_id from visit where interview_id = any($1)', [
      [closed.id, open.id],
    ]);
    expect(left.rows.map((r) => r.interview_id)).toEqual([open.id]);
    const corrections = await admin.query(
      'select count(*)::int as n from visit_correction where visit_id = $1',
      [visit.id],
    );
    expect(corrections.rows[0].n).toBe(0);
  });
});
