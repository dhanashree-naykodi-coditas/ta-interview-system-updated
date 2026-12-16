import { randomUUID } from 'node:crypto';
import pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { CandidateView, InterviewCreateInput } from '@ta/contracts';
import { createTestDb, type TestDb } from '../../../test/support/db.js';
import { DbClock } from '../../platform/clock.js';
import { createDb, type Db } from '../../platform/db.js';
import { AppError } from '../../platform/errors.js';
import { EventBus } from '../../platform/events.js';
import { PortRegistry } from '../../platform/ports.js';
import type { Actor } from '../../platform/request-context.js';
import { UnitOfWork } from '../../platform/unit-of-work.js';
import { CandidateService } from '../cand/index.js';
import { InterviewService, VisitStateReaderPort } from './index.js';

// TC-INT-01, 03 to 16 (T-INT-02 to 09; FR-INT-01 to 06, FR-INT-09, FR-TIME-01, BR-I-01 to 07): booking,
// overlap warnings, editing, cancelling, rescheduling and delaying. Synthetic data only.

let testDb: TestDb;
let db: Db;
let uow: UnitOfWork;
let candidates: CandidateService;
let service: InterviewService;
let actor: Actor;
let otherUserId: string;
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
  const admin = new pg.Client({ connectionString: testDb.adminUrl });
  await admin.connect();
  const make = async (username: string) => {
    const id = randomUUID();
    await admin.query(
      `insert into app_user (id, username, display_name, password_hash, password_changed_at, created_at)
       values ($1, $2, $2, 'x', now(), now())`,
      [id, username],
    );
    return id;
  };
  const userId = await make('ta.one');
  otherUserId = await make('ta.two');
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
const newCandidate = (): Promise<CandidateView> =>
  uow.run((ctx) =>
    candidates.create(ctx, actor, {
      fullName: `Candidate ${++counter}`,
      email: `candidate${counter}@example.test`,
    }),
  );
const newInterviewer = (name = `Interviewer ${++counter}`) =>
  uow.run((ctx) => service.createInterviewer(ctx, actor, { name }));

const at = (hhmm: string, day = '2027-03-10') => `${day}T${hhmm}:00+05:30`;

async function book(
  overrides: Partial<InterviewCreateInput> & { candidateId?: string; interviewerId?: string } = {},
) {
  const candidateId = overrides.candidateId ?? (await newCandidate()).id;
  const interviewerId = overrides.interviewerId ?? (await newInterviewer()).id;
  const result = await uow.run((ctx) =>
    service.createInterview(ctx, actor, {
      candidateId,
      interviewerId,
      start: at('10:00'),
      durationMinutes: 45,
      ...overrides,
    }),
  );
  return result.interview;
}

async function audit(targetId: string) {
  const admin = new pg.Client({ connectionString: testDb.adminUrl });
  await admin.connect();
  try {
    const { rows } = await admin.query(
      `select action, before, after, reason from audit_record where target_id = $1 order by id`,
      [targetId],
    );
    return rows as {
      action: string;
      before: Record<string, unknown>;
      after: Record<string, unknown>;
      reason: string | null;
    }[];
  } finally {
    await admin.end();
  }
}

describe('interviewers (TC-INT-14, TC-INT-15)', () => {
  it('creates, renames and lists them; names are unique among active ones, ignoring case', async () => {
    const created = await newInterviewer('Dev Patel');
    expect(created).toMatchObject({ name: 'Dev Patel', active: true, version: 1 });
    await problem(
      uow.run((ctx) => service.createInterviewer(ctx, actor, { name: 'dev PATEL' })),
      'name_in_use',
    );
    const renamed = await uow.run((ctx) =>
      service.updateInterviewer(ctx, actor, created.id, { name: 'Dev K Patel', version: 1 }),
    );
    expect(renamed).toMatchObject({ name: 'Dev K Patel', version: 2 });
    expect((await service.listInterviewers({ activeOnly: true })).map((i) => i.name)).toContain(
      'Dev K Patel',
    );
    await problem(
      uow.run((ctx) =>
        service.updateInterviewer(ctx, actor, created.id, { name: 'X', version: 1 }),
      ),
      'version_conflict',
    );
  });

  it('deactivates: not selectable for new interviews, old interviews keep the name, future ones are listed', async () => {
    const interviewer = await newInterviewer();
    const future = await book({ interviewerId: interviewer.id, start: at('10:00', '2027-06-01') });
    const result = await uow.run((ctx) =>
      service.updateInterviewer(ctx, actor, interviewer.id, { active: false, version: 1 }),
    );
    expect(result.active).toBe(false);
    expect(result.futureInterviews?.map((i) => i.id)).toEqual([future.id]);
    const candidate = await newCandidate();
    const refused = await problem(
      uow.run((ctx) =>
        service.createInterview(ctx, actor, {
          candidateId: candidate.id,
          interviewerId: interviewer.id,
          start: at('11:00', '2027-06-02'),
          durationMinutes: 30,
        }),
      ),
      'validation_failed',
    );
    expect(refused.extras.fieldErrors).toEqual([
      expect.objectContaining({ field: 'interviewerId', code: 'interviewer_inactive' }),
    ]);
    expect(await service.get(future.id)).toMatchObject({ interviewerId: interviewer.id });
    // Nothing was changed silently:
    expect((await service.get(future.id))?.status).toBe('scheduled');
  });
});

describe('booking (TC-INT-01, 03, 04, 05, 13)', () => {
  it('stores every field and computes the effective end = start + duration', async () => {
    const interview = await book({
      start: at('10:00'),
      durationMinutes: 45,
      round: 'Technical',
      location: 'Room 2',
      notes: 'Bring laptop',
    });
    expect(interview).toMatchObject({
      status: 'scheduled',
      durationMinutes: 45,
      round: 'Technical',
      location: 'Room 2',
      notes: 'Bring laptop',
      version: 1,
      assignedTaId: actor.userId,
    });
    expect(interview.start).toBe('2027-03-10T04:30:00.000Z');
    expect(interview.effectiveEnd).toBe('2027-03-10T05:15:00.000Z');
    const rows = await audit(interview.id);
    expect(rows[0]).toMatchObject({ action: 'interview.created' });
    expect(JSON.stringify(rows[0]?.after)).not.toContain('Bring laptop');
  });

  it('defaults the assigned TA to the person booking, allows another, and allows none (TC-INT-03)', async () => {
    expect((await book()).assignedTaId).toBe(actor.userId);
    expect((await book({ assignedTaId: otherUserId })).assignedTaId).toBe(otherUserId);
    expect((await book({ assignedTaId: null })).assignedTaId).toBeNull();
    const refused = await problem(book({ assignedTaId: randomUUID() }), 'validation_failed');
    expect(refused.extras.fieldErrors?.[0]).toMatchObject({ field: 'assignedTaId' });
  });

  it('returns the existing record for an exact duplicate instead of a second one (TC-INT-04)', async () => {
    const candidateId = (await newCandidate()).id;
    const interviewerId = (await newInterviewer()).id;
    const first = await uow.run((ctx) =>
      service.createInterview(ctx, actor, {
        candidateId,
        interviewerId,
        start: at('14:00'),
        durationMinutes: 30,
      }),
    );
    const again = await uow.run((ctx) =>
      service.createInterview(ctx, actor, {
        candidateId,
        interviewerId,
        start: at('14:00'),
        durationMinutes: 30,
      }),
    );
    expect(first.existing).toBe(false);
    expect(again).toMatchObject({ existing: true, interview: { id: first.interview.id } });
    expect(await service.list({ candidateId })).toHaveLength(1);
  });

  it('needs a reason for a start in the past, and records it (TC-INT-05)', async () => {
    const refused = await problem(
      book({ start: '2020-01-01T10:00:00+05:30' }),
      'validation_failed',
    );
    expect(refused.extras.fieldErrors).toEqual([
      expect.objectContaining({ field: 'reason', code: 'past_reason_required' }),
    ]);
    const saved = await book({
      start: '2020-01-01T10:00:00+05:30',
      reason: 'Walked in without a booking',
    });
    expect(saved.pastReason).toBe('Walked in without a booking');
    expect((await audit(saved.id))[0]).toMatchObject({ reason: 'Walked in without a booking' });
  });

  it('refuses a merged or erased candidate and an unknown one (candidate_unavailable)', async () => {
    const interviewerId = (await newInterviewer()).id;
    const a = await newCandidate();
    const b = await newCandidate();
    await uow.run((ctx) => candidates.merge(ctx, actor, a.id, b.id, 'Entered twice'));
    const refused = await problem(book({ candidateId: a.id, interviewerId }), 'validation_failed');
    expect(refused.extras.fieldErrors?.[0]).toMatchObject({
      field: 'candidateId',
      code: 'candidate_unavailable',
    });
    await problem(book({ candidateId: randomUUID(), interviewerId }), 'validation_failed');
  });
});

describe('overlap warnings (TC-INT-06, TC-INT-07)', () => {
  it('warns for the same interviewer, names the conflict, and saves once acknowledged', async () => {
    const interviewerId = (await newInterviewer()).id;
    const existing = await book({
      interviewerId,
      start: at('10:00', '2027-04-01'),
      durationMinutes: 60,
    });
    const candidateId = (await newCandidate()).id;
    const input = {
      candidateId,
      interviewerId,
      start: at('10:30', '2027-04-01'),
      durationMinutes: 30,
    };
    const warned = await problem(
      uow.run((ctx) => service.createInterview(ctx, actor, input)),
      'confirmation_required',
    );
    expect(warned.extras.warnings).toEqual([
      {
        code: 'interview_overlap',
        matches: [expect.objectContaining({ interviewId: existing.id, with: 'interviewer' })],
      },
    ]);
    const dryRun = await service.findConflicts(input);
    expect(dryRun).toHaveLength(1);
    const saved = await uow.run((ctx) =>
      service.createInterview(ctx, actor, { ...input, confirm: ['interview_overlap'] }),
    );
    expect(saved.interview.status).toBe('scheduled');
  });

  it("warns for the same candidate, and an interview starting at the other one's end does not conflict", async () => {
    const candidateId = (await newCandidate()).id;
    await book({ candidateId, start: at('10:00', '2027-04-02'), durationMinutes: 60 });
    const warned = await problem(
      book({ candidateId, start: at('10:30', '2027-04-02') }),
      'confirmation_required',
    );
    expect((warned.extras.warnings?.[0] as { matches: { with: string }[] }).matches[0]?.with).toBe(
      'candidate',
    );
    const edge = await book({ candidateId, start: at('11:00', '2027-04-02') });
    expect(edge.status).toBe('scheduled');
  });

  it('ignores cancelled interviews', async () => {
    const interviewerId = (await newInterviewer()).id;
    const first = await book({ interviewerId, start: at('10:00', '2027-04-03') });
    await uow.run((ctx) => service.cancelInterview(ctx, actor, first.id, 'Candidate withdrew'));
    expect(await book({ interviewerId, start: at('10:15', '2027-04-03') })).toMatchObject({
      status: 'scheduled',
    });
  });
});

describe('editing (TC-INT-08, TC-INT-09, TC-INT-13)', () => {
  it('changes the time before check-in, recomputes the effective end and audits old and new', async () => {
    const interview = await book({ start: at('10:00', '2027-05-01'), durationMinutes: 45 });
    const longer = await uow.run((ctx) =>
      service.updateInterview(ctx, actor, interview.id, { durationMinutes: 60, version: 1 }),
    );
    expect(longer.effectiveEnd).toBe('2027-05-01T05:30:00.000Z');
    const moved = await uow.run((ctx) =>
      service.updateInterview(ctx, actor, interview.id, {
        start: at('10:30', '2027-05-01'),
        version: 2,
      }),
    );
    expect(moved).toMatchObject({
      start: '2027-05-01T05:00:00.000Z',
      effectiveEnd: '2027-05-01T06:00:00.000Z',
      version: 3,
    });
    const change = (await audit(interview.id))
      .filter((r) => r.action === 'interview.updated')
      .at(-1);
    expect(change?.before).toMatchObject({ start: '2027-05-01T04:30:00.000Z' });
    expect(change?.after).toMatchObject({ start: '2027-05-01T05:00:00.000Z' });
  });

  it('after a visit exists only notes, location, round and the assigned TA can change', async () => {
    const interview = await book({ start: at('10:00', '2027-05-02') });
    visitStates.set(interview.id, 'open');
    const refused = await problem(
      uow.run((ctx) =>
        service.updateInterview(ctx, actor, interview.id, { durationMinutes: 90, version: 1 }),
      ),
      'invalid_state',
    );
    expect(refused.message).toMatch(/delay|reschedule/i);
    await problem(
      uow.run((ctx) =>
        service.updateInterview(ctx, actor, interview.id, {
          interviewerId: randomUUID(),
          version: 1,
        }),
      ),
      'invalid_state',
    );
    const ok = await uow.run((ctx) =>
      service.updateInterview(ctx, actor, interview.id, {
        location: 'Room 9',
        notes: 'Running late',
        version: 1,
      }),
    );
    expect(ok).toMatchObject({ location: 'Room 9', notes: 'Running late' });
    visitStates.delete(interview.id);
  });

  it('warns when the new time overlaps another interview, and refuses a stale version', async () => {
    const interviewerId = (await newInterviewer()).id;
    await book({ interviewerId, start: at('09:00', '2027-05-03'), durationMinutes: 60 });
    const mine = await book({
      interviewerId,
      start: at('11:00', '2027-05-03'),
      durationMinutes: 30,
    });
    await problem(
      uow.run((ctx) =>
        service.updateInterview(ctx, actor, mine.id, {
          start: at('09:30', '2027-05-03'),
          version: 1,
        }),
      ),
      'confirmation_required',
    );
    await problem(
      uow.run((ctx) => service.updateInterview(ctx, actor, mine.id, { round: 'HR', version: 7 })),
      'version_conflict',
    );
  });

  it('refuses to edit a cancelled interview and answers not_found for an unknown one', async () => {
    const interview = await book({ start: at('10:00', '2027-05-04') });
    await uow.run((ctx) =>
      service.cancelInterview(ctx, actor, interview.id, 'Not needed any more'),
    );
    await problem(
      uow.run((ctx) =>
        service.updateInterview(ctx, actor, interview.id, { round: 'HR', version: 2 }),
      ),
      'invalid_state',
    );
    await problem(
      uow.run((ctx) =>
        service.updateInterview(ctx, actor, randomUUID(), { round: 'HR', version: 1 }),
      ),
      'not_found',
    );
  });
});

describe('cancelling (TC-INT-10)', () => {
  it('cancels an interview with no visit, with the reason, and audits it', async () => {
    const interview = await book({ start: at('10:00', '2027-05-10') });
    const cancelled = await uow.run((ctx) =>
      service.cancelInterview(ctx, actor, interview.id, 'Candidate withdrew'),
    );
    expect(cancelled).toMatchObject({ status: 'cancelled', cancelReason: 'Candidate withdrew' });
    expect((await audit(interview.id)).at(-1)).toMatchObject({
      action: 'interview.cancelled',
      reason: 'Candidate withdrew',
    });
    await problem(
      uow.run((ctx) => service.cancelInterview(ctx, actor, interview.id, 'Again')),
      'invalid_state',
    );
  });

  it('refuses while the candidate is IN or after the visit, but allows it when the visit was voided', async () => {
    const live = await book({ start: at('10:00', '2027-05-11') });
    visitStates.set(live.id, 'open');
    const refused = await problem(
      uow.run((ctx) => service.cancelInterview(ctx, actor, live.id, 'Mistake')),
      'invalid_state',
    );
    expect(refused.message).toMatch(/check/i);
    visitStates.set(live.id, 'closed');
    await problem(
      uow.run((ctx) => service.cancelInterview(ctx, actor, live.id, 'Mistake')),
      'invalid_state',
    );
    visitStates.delete(live.id); // a voided check-in counts as no visit
    expect(
      (await uow.run((ctx) => service.cancelInterview(ctx, actor, live.id, 'Mistake'))).status,
    ).toBe('cancelled');
  });
});

describe('rescheduling (TC-INT-11)', () => {
  it('creates a linked new interview, marks the old one rescheduled and audits both', async () => {
    const old = await book({
      start: at('10:00', '2027-06-10'),
      round: 'Panel',
      location: 'Room 1',
      notes: 'VIP',
    });
    const result = await uow.run((ctx) =>
      service.rescheduleInterview(ctx, actor, old.id, {
        start: at('15:00', '2027-06-11'),
        reason: 'Interviewer unwell',
      }),
    );
    expect(result.old).toMatchObject({
      status: 'rescheduled',
      rescheduledToId: result.new.id,
      rescheduleReason: 'Interviewer unwell',
    });
    expect(result.new).toMatchObject({
      status: 'scheduled',
      rescheduledFromId: old.id,
      candidateId: old.candidateId,
      interviewerId: old.interviewerId,
      durationMinutes: 45,
      round: 'Panel',
      location: 'Room 1',
      notes: 'VIP',
      effectiveEnd: '2027-06-11T10:15:00.000Z',
    });
    expect((await audit(old.id)).map((r) => r.action)).toContain('interview.rescheduled');
    expect((await audit(result.new.id)).map((r) => r.action)).toContain('interview.created');
  });

  it('can change the duration, can move to the same start, and needs no visit', async () => {
    const old = await book({ start: at('10:00', '2027-06-12') });
    const result = await uow.run((ctx) =>
      service.rescheduleInterview(ctx, actor, old.id, {
        start: at('10:00', '2027-06-12'),
        durationMinutes: 90,
        reason: 'Longer slot needed',
      }),
    );
    expect(result.new.durationMinutes).toBe(90);
    visitStates.set(result.new.id, 'open');
    await problem(
      uow.run((ctx) =>
        service.rescheduleInterview(ctx, actor, result.new.id, {
          start: at('12:00', '2027-06-12'),
          reason: 'Too late now',
        }),
      ),
      'invalid_state',
    );
    visitStates.delete(result.new.id);
  });

  it('warns about overlaps on the new time, and refuses an interview that was already rescheduled', async () => {
    const interviewerId = (await newInterviewer()).id;
    await book({ interviewerId, start: at('15:00', '2027-06-13'), durationMinutes: 60 });
    const old = await book({ interviewerId, start: at('10:00', '2027-06-13') });
    await problem(
      uow.run((ctx) =>
        service.rescheduleInterview(ctx, actor, old.id, {
          start: at('15:30', '2027-06-13'),
          reason: 'Moving it',
        }),
      ),
      'confirmation_required',
    );
    await uow.run((ctx) =>
      service.rescheduleInterview(ctx, actor, old.id, {
        start: at('15:30', '2027-06-13'),
        reason: 'Moving it',
        confirm: ['interview_overlap'],
      }),
    );
    await problem(
      uow.run((ctx) =>
        service.rescheduleInterview(ctx, actor, old.id, {
          start: at('17:00', '2027-06-13'),
          reason: 'Again',
        }),
      ),
      'invalid_state',
    );
  });
});

describe('delaying (TC-INT-12)', () => {
  it('moves the start and the effective end forward while the candidate is IN, with the reason', async () => {
    const interview = await book({ start: at('10:00', '2027-07-01'), durationMinutes: 45 });
    visitStates.set(interview.id, 'open');
    const delayed = await uow.run((ctx) =>
      service.delayInterview(ctx, actor, interview.id, {
        minutes: 20,
        reason: 'Interviewer joined late',
      }),
    );
    expect(delayed).toMatchObject({
      start: '2027-07-01T04:50:00.000Z',
      effectiveEnd: '2027-07-01T05:35:00.000Z',
      durationMinutes: 45,
      version: 2,
    });
    const row = (await audit(interview.id)).at(-1);
    expect(row).toMatchObject({ action: 'interview.delayed', reason: 'Interviewer joined late' });
    expect(row?.before).toMatchObject({ start: '2027-07-01T04:30:00.000Z' });
    visitStates.delete(interview.id);
  });

  it('is refused when the candidate is not IN (Expected or OUT)', async () => {
    const interview = await book({ start: at('10:00', '2027-07-02') });
    await problem(
      uow.run((ctx) =>
        service.delayInterview(ctx, actor, interview.id, { minutes: 10, reason: 'Late start' }),
      ),
      'invalid_state',
    );
    visitStates.set(interview.id, 'closed');
    await problem(
      uow.run((ctx) =>
        service.delayInterview(ctx, actor, interview.id, { minutes: 10, reason: 'Late start' }),
      ),
      'invalid_state',
    );
    visitStates.delete(interview.id);
  });
});
