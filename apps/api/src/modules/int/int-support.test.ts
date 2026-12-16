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
import { InterviewService, VisitStateReaderPort } from './index.js';

// TC-INT-13, 16, 17, 18, 19 (T-INT-09, T-INT-10; FR-TIME-01, FR-CAND-04, FR-PRIV-03, BR-T-06):
// what other modules need from INT: day lists, locking, the extension end, merge, retention, erasure.

let testDb: TestDb;
let db: Db;
let uow: UnitOfWork;
let candidates: CandidateService;
let service: InterviewService;
let actor: Actor;
const visitStates = new Map<string, 'open' | 'closed'>();

beforeAll(async () => {
  testDb = await createTestDb();
  db = createDb(testDb.appUrl, 6);
  uow = new UnitOfWork(db, new DbClock(), new EventBus(() => undefined));
  const ports = new PortRegistry();
  ports.register(VisitStateReaderPort, {
    hasVisit: async (_trx, interviewId) => visitStates.get(interviewId) ?? 'none',
  });
  candidates = new CandidateService({ db, ports });
  service = new InterviewService({ db, ports, candidates });
  ports.register(CandidateReferenceHandlerPort, service.candidateReferenceHandler());
  const userId = randomUUID();
  const admin = new pg.Client({ connectionString: testDb.adminUrl });
  await admin.connect();
  await admin.query(
    `insert into app_user (id, username, display_name, password_hash, password_changed_at, created_at)
     values ($1, 'ta.one', 'TA One', 'x', now(), now())`,
    [userId],
  );
  await admin.end();
  actor = { userId, username: 'ta.one', csrfToken: 'c', mustChangePassword: false };
});
afterAll(async () => {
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
      fullName: `Support Candidate ${++counter}`,
      email: `support${counter}@example.test`,
      confirm: ['possible_duplicate_candidate'],
    }),
  );
const newInterviewer = () =>
  uow.run((ctx) =>
    service.createInterviewer(ctx, actor, { name: `Support Interviewer ${++counter}` }),
  );
const at = (hhmm: string, day: string) => `${day}T${hhmm}:00+05:30`;

async function book(overrides: Partial<InterviewCreateInput> = {}) {
  const result = await uow.run(async (ctx) =>
    service.createInterview(ctx, actor, {
      candidateId: overrides.candidateId ?? (await newCandidate()).id,
      interviewerId: overrides.interviewerId ?? (await newInterviewer()).id,
      start: at('10:00', '2027-09-01'),
      durationMinutes: 45,
      reason: 'Backfilled for the test',
      ...overrides,
    }),
  );
  return result.interview;
}

describe('listing a day in the office zone (TC-INT-16, BR-T-06)', () => {
  it('puts 23:30 and 00:30 IST on their own office days, though both are the same UTC day', async () => {
    const late = await book({ start: at('23:30', '2027-08-01') });
    const early = await book({ start: at('00:30', '2027-08-02') });
    const first = await service.listForDay('2027-08-01', 'Asia/Kolkata');
    const second = await service.listForDay('2027-08-02', 'Asia/Kolkata');
    expect(first.map((i) => i.id)).toEqual([late.id]);
    expect(second.map((i) => i.id)).toEqual([early.id]);
  });

  it('orders by start and filters by interviewer, candidate and stored status', async () => {
    const interviewerId = (await newInterviewer()).id;
    const a = await book({ interviewerId, start: at('15:00', '2027-08-10') });
    const b = await book({ interviewerId, start: at('09:00', '2027-08-10') });
    const other = await book({ start: at('11:00', '2027-08-10') });
    await uow.run((ctx) => service.cancelInterview(ctx, actor, other.id, 'Withdrew'));
    const all = await service.listForDay('2027-08-10', 'Asia/Kolkata');
    expect(all.map((i) => i.id)).toEqual([b.id, other.id, a.id]);
    expect(
      (await service.listForDay('2027-08-10', 'Asia/Kolkata', { interviewerId })).map((i) => i.id),
    ).toEqual([b.id, a.id]);
    expect(
      (await service.listForDay('2027-08-10', 'Asia/Kolkata', { status: 'cancelled' })).map(
        (i) => i.id,
      ),
    ).toEqual([other.id]);
    expect(
      (await service.listForDay('2027-08-10', 'Asia/Kolkata', { candidateId: a.candidateId })).map(
        (i) => i.id,
      ),
    ).toEqual([a.id]);
  });

  it('refuses a day or a zone it cannot read', async () => {
    await problem(service.listForDay('2027-13-45', 'Asia/Kolkata'), 'validation_failed');
    await problem(service.listForDay('2027-08-10', 'Mars/Olympus'), 'validation_failed');
  });
});

describe('what EXT and others need (TC-INT-13, TC-INT-19)', () => {
  it('locks one interview for update and answers not_found for an unknown id', async () => {
    const interview = await book();
    const view = await uow.run((ctx) => service.getForUpdate(ctx.trx, interview.id));
    expect(view.id).toBe(interview.id);
    await problem(
      uow.run((ctx) => service.getForUpdate(ctx.trx, randomUUID())),
      'not_found',
    );
  });

  it('moves the effective end, bumps the version, and does not audit by itself', async () => {
    const interview = await book();
    const newEnd = new Date(new Date(interview.effectiveEnd).getTime() + 15 * 60_000);
    const view = await uow.run((ctx) => service.setEffectiveEnd(ctx, interview.id, newEnd));
    expect(view).toMatchObject({ effectiveEnd: newEnd.toISOString(), version: 2 });
    expect(view.start).toBe(interview.start);
    expect(view.durationMinutes).toBe(45);
    const admin = new pg.Client({ connectionString: testDb.adminUrl });
    await admin.connect();
    const { rows } = await admin.query('select action from audit_record where target_id = $1', [
      interview.id,
    ]);
    await admin.end();
    expect(rows.map((r: { action: string }) => r.action)).toEqual(['interview.created']);
  });

  it('refuses an end that is not after the start, and a cancelled interview', async () => {
    const interview = await book();
    await problem(
      uow.run((ctx) => service.setEffectiveEnd(ctx, interview.id, new Date(interview.start))),
      'validation_failed',
    );
    await uow.run((ctx) => service.cancelInterview(ctx, actor, interview.id, 'Not needed'));
    await problem(
      uow.run((ctx) =>
        service.setEffectiveEnd(ctx, interview.id, new Date(Date.now() + 3_600_000)),
      ),
      'invalid_state',
    );
  });

  it('lets only one of two simultaneous changes win, with no half state', async () => {
    const interview = await book({ start: at('10:00', '2027-09-05') });
    const results = await Promise.allSettled([
      uow.run((ctx) =>
        service.cancelInterview(ctx, actor, interview.id, 'Cancelled at the same time'),
      ),
      uow.run((ctx) =>
        service.rescheduleInterview(ctx, actor, interview.id, {
          start: at('14:00', '2027-09-05'),
          reason: 'Rescheduled at the same time',
        }),
      ),
    ]);
    expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
    const rejected = results.find((r) => r.status === 'rejected') as PromiseRejectedResult;
    expect((rejected.reason as AppError).code).toBe('invalid_state');
    const stored = await service.get(interview.id);
    expect(['cancelled', 'rescheduled']).toContain(stored?.status);
    const all = await service.list({ candidateId: interview.candidateId });
    expect(all.filter((i) => i.status === 'scheduled').length).toBe(
      stored?.status === 'rescheduled' ? 1 : 0,
    );
  });
});

describe('merging candidates re-points interviews (TC-INT-17)', () => {
  it('moves every interview to the survivor and reports the count', async () => {
    const from = await newCandidate();
    const into = await newCandidate();
    const one = await book({ candidateId: from.id, start: at('10:00', '2027-10-01') });
    const two = await book({ candidateId: from.id, start: at('10:00', '2027-10-02') });
    const result = await uow.run((ctx) =>
      candidates.merge(ctx, actor, from.id, into.id, 'Entered twice'),
    );
    expect(result.moved.interviews).toBe(2);
    expect((await service.get(one.id))?.candidateId).toBe(into.id);
    expect((await service.get(two.id))?.candidateId).toBe(into.id);
  });

  it('refuses a merge that would leave the identical booking twice, and changes nothing', async () => {
    const from = await newCandidate();
    const into = await newCandidate();
    const interviewerId = (await newInterviewer()).id;
    await book({ candidateId: from.id, interviewerId, start: at('10:00', '2027-10-05') });
    await book({
      candidateId: into.id,
      interviewerId,
      start: at('10:00', '2027-10-05'),
      confirm: ['interview_overlap'],
    });
    await problem(
      uow.run((ctx) => candidates.merge(ctx, actor, from.id, into.id, 'Entered twice')),
      'duplicate_interview',
    );
    expect((await candidates.get(from.id))?.mergedInto).toBeNull();
  });
});

describe('retention and erasure (TC-INT-18, FR-PRIV-03)', () => {
  it('lists old interviews without an open visit, and keeps recent ones and open ones', async () => {
    const old = await book({ start: at('10:00', '2020-02-01') });
    const open = await book({ start: at('10:00', '2020-02-02') });
    const recent = await book({ start: at('10:00', '2027-11-01') });
    visitStates.set(open.id, 'open');
    const cutoff = new Date('2021-01-01T00:00:00Z');
    const ids = await uow.run((ctx) => service.listPurgeable(ctx.trx, cutoff, 100));
    expect(ids).toContain(old.id);
    expect(ids).not.toContain(open.id);
    expect(ids).not.toContain(recent.id);
    visitStates.delete(open.id);
  });

  it('purges as the retention role, including a rescheduled chain, and leaves the rest', async () => {
    const first = await book({ start: at('10:00', '2020-03-01') });
    const moved = await uow.run((ctx) =>
      service.rescheduleInterview(ctx, actor, first.id, {
        start: at('10:00', '2020-03-02'),
        reason: 'Moved',
      }),
    );
    const keep = await book({ start: at('10:00', '2027-11-02') });
    const retention = createDb(testDb.retentionUrl, 2);
    try {
      const cutoff = new Date('2021-01-01T00:00:00Z');
      const ids = await uow.run((ctx) => service.listPurgeable(ctx.trx, cutoff, 100));
      expect(ids).toEqual(expect.arrayContaining([first.id, moved.new.id]));
      const result = await service.purge(retention, ids);
      expect(result.deleted).toBeGreaterThanOrEqual(2);
      expect(await service.get(first.id)).toBeNull();
      expect(await service.get(moved.new.id)).toBeNull();
      expect(await service.get(keep.id)).not.toBeNull();
    } finally {
      await retention.destroy();
    }
  });

  it('does not list an old interview that a newer one still points at', async () => {
    const first = await book({ start: at('10:00', '2020-04-01') });
    const moved = await uow.run((ctx) =>
      service.rescheduleInterview(ctx, actor, first.id, {
        start: at('10:00', '2027-12-01'),
        reason: 'Moved far',
      }),
    );
    const ids = await uow.run((ctx) =>
      service.listPurgeable(ctx.trx, new Date('2021-01-01T00:00:00Z'), 100),
    );
    expect(ids).not.toContain(first.id);
    expect(moved.new.rescheduledFromId).toBe(first.id);
  });

  it('clears the free-text notes of one candidate and nobody else', async () => {
    const candidate = await newCandidate();
    const other = await newCandidate();
    const mine = await book({
      candidateId: candidate.id,
      notes: 'Has a health condition',
      start: at('10:00', '2027-12-10'),
    });
    const theirs = await book({
      candidateId: other.id,
      notes: 'Bring portfolio',
      start: at('10:00', '2027-12-11'),
    });
    const count = await uow.run((ctx) => service.scrubNotes(ctx.trx, candidate.id));
    expect(count).toBe(1);
    expect((await service.get(mine.id))?.notes).toBeNull();
    expect((await service.get(theirs.id))?.notes).toBe('Bring portfolio');
  });
});
