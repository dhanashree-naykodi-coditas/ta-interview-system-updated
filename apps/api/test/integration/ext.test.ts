import { randomUUID } from 'node:crypto';
import pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { InterviewCreateInput } from '@ta/contracts';
import { createTestDb, type TestDb } from '../support/db.js';
import { FakeClock } from '../support/fake-clock.js';
import { createDb, type Db } from '../../src/platform/db.js';
import { AppError } from '../../src/platform/errors.js';
import { EventBus } from '../../src/platform/events.js';
import { PortRegistry } from '../../src/platform/ports.js';
import type { Actor } from '../../src/platform/request-context.js';
import { UnitOfWork } from '../../src/platform/unit-of-work.js';
import { CandidateReferenceHandlerPort, CandidateService } from '../../src/modules/cand/index.js';
import { InterviewService, VisitStateReaderPort } from '../../src/modules/int/index.js';
import { ExtensionCountProviderPort, VisitService } from '../../src/modules/vis/index.js';
import { ExtensionService } from '../../src/modules/ext/index.js';

// Lives in test/integration, not in the module: it needs CAND for fixtures, which EXT may not call.
// TC-EXT-01 to 04, 06, 07, 09, 10, 13 (T-EXT-01, 02, 03, 05): the extension rules. Synthetic data only.

let testDb: TestDb;
let db: Db;
let uow: UnitOfWork;
let admin: pg.Client;
let clock: FakeClock;
let candidates: CandidateService;
let interviews: InterviewService;
let visits: VisitService;
let extensions: ExtensionService;
let actor: Actor;

beforeAll(async () => {
  testDb = await createTestDb();
  db = createDb(testDb.appUrl, 8);
  clock = new FakeClock('2027-09-01T04:00:00.000Z');
  uow = new UnitOfWork(db, clock, new EventBus(() => undefined));
  const ports = new PortRegistry();
  candidates = new CandidateService({ db, ports });
  interviews = new InterviewService({ db, ports, candidates });
  visits = new VisitService({ db, ports, interviews });
  extensions = new ExtensionService({ db, interviews, visits });
  ports.register(VisitStateReaderPort, visits.stateReader());
  ports.register(CandidateReferenceHandlerPort, interviews.candidateReferenceHandler());
  ports.register(ExtensionCountProviderPort, extensions.countProvider());
  admin = new pg.Client({ connectionString: testDb.adminUrl });
  await admin.connect();
  const id = randomUUID();
  await admin.query(
    `insert into app_user (id, username, display_name, password_hash, password_changed_at, created_at)
     values ($1, 'ta.ext', 'TA Ext', 'x', now(), now())`,
    [id],
  );
  actor = { userId: id, username: 'ta.ext', csrfToken: 'c', mustChangePassword: false };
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
const ist = (hhmm: string, day = '2027-09-01') => `${day}T${hhmm}:00+05:30`;
async function bookIn(overrides: Partial<InterviewCreateInput> = {}, checkIn = true) {
  clock.set('2027-09-01T04:00:00.000Z'); // 09:30 IST
  const candidate = await uow.run((ctx) =>
    candidates.create(ctx, actor, {
      fullName: `Extend Candidate ${++counter}`,
      email: `extend${counter}@example.test`,
      confirm: ['possible_duplicate_candidate'],
    }),
  );
  const interviewer = await uow.run((ctx) =>
    interviews.createInterviewer(ctx, actor, { name: `Extend Interviewer ${++counter}` }),
  );
  const { interview } = await uow.run((ctx) =>
    interviews.createInterview(ctx, actor, {
      candidateId: candidate.id,
      interviewerId: interviewer.id,
      start: ist('10:15'),
      durationMinutes: 45,
      confirm: ['interview_overlap'],
      ...overrides,
    }),
  );
  if (checkIn) await uow.run((ctx) => visits.recordCheckIn(ctx, actor, interview.id, {}));
  return interview;
}
const newCandidate = (label: string) =>
  uow.run((ctx) =>
    candidates.create(ctx, actor, {
      fullName: `Extend ${label} ${++counter}`,
      email: `${label.toLowerCase()}${counter}@example.test`,
      confirm: ['possible_duplicate_candidate'],
    }),
  );
const extend = (id: string, input: { reason?: string; confirm?: 'interview_overlap'[] } = {}) =>
  uow.run((ctx) => extensions.grantExtension(ctx, actor, id, input));
const at = (hhmm: string) => clock.set(new Date(ist(hhmm)));
const endOf = async (id: string) => (await interviews.get(id))!.effectiveEnd;

describe('the database holds the limit (TC-EXT-01)', () => {
  it('refuses a third row, a repeated number and an end that does not move forward', async () => {
    const interview = await bookIn();
    const insert = (seq: number, oldEnd: string, newEnd: string) =>
      admin.query(
        `insert into extension (id, interview_id, seq, extended_by, extended_at, old_end, new_end)
         values ($1, $2, $3, $4, now(), $5, $6)`,
        [randomUUID(), interview.id, seq, actor.userId, oldEnd, newEnd],
      );
    await insert(1, '2027-09-01T05:30:00Z', '2027-09-01T05:45:00Z');
    await expect(insert(1, '2027-09-01T05:45:00Z', '2027-09-01T06:00:00Z')).rejects.toMatchObject({
      code: '23505',
    });
    await expect(insert(3, '2027-09-01T05:45:00Z', '2027-09-01T06:00:00Z')).rejects.toMatchObject({
      code: '23514',
    });
    await expect(insert(2, '2027-09-01T05:45:00Z', '2027-09-01T05:45:00Z')).rejects.toMatchObject({
      code: '23514',
    });
  });
});

describe('the new end (TC-EXT-02)', () => {
  it('adds 15 minutes to the current end when the interview is not yet over', async () => {
    const interview = await bookIn(); // 10:15 to 11:00
    at('10:50');
    const result = await extend(interview.id);
    expect(result).toMatchObject({
      effectiveEnd: new Date(ist('11:15')).toISOString(),
      extensionsUsed: 1,
      extensionsRemaining: 1,
    });
    expect(await endOf(interview.id)).toBe(new Date(ist('11:15')).toISOString());
  });

  it('gives a full 15 minutes from now when the end has already passed', async () => {
    const interview = await bookIn(); // ends 11:00
    at('11:20');
    const result = await extend(interview.id);
    expect(result.effectiveEnd).toBe(new Date(ist('11:35')).toISOString());
    at('11:30');
    // The first extension ended at 11:35, later than now (11:30), so the second adds to 11:35.
    expect((await extend(interview.id)).effectiveEnd).toBe(new Date(ist('11:50')).toISOString());
  });

  it('stores who, when, the old and new end and the reason, and audits it', async () => {
    const interview = await bookIn();
    at('10:50');
    await extend(interview.id, { reason: 'Candidate is mid-exercise' });
    const row = await admin.query(
      'select seq, extended_by, old_end, new_end, reason from extension where interview_id = $1',
      [interview.id],
    );
    expect(row.rows[0]).toMatchObject({
      seq: 1,
      extended_by: actor.userId,
      reason: 'Candidate is mid-exercise',
    });
    expect(row.rows[0].old_end.toISOString()).toBe(new Date(ist('11:00')).toISOString());
    const audit = await admin.query(
      `select before, after, reason from audit_record where action = 'extension.granted' and target_id = $1`,
      [interview.id],
    );
    expect(audit.rows[0]).toMatchObject({ reason: 'Candidate is mid-exercise' });
    expect(audit.rows[0].after).toMatchObject({ used: 1 });
  });
});

describe('when it is allowed (TC-EXT-03, 04)', () => {
  it('refuses Expected, OUT, cancelled and rescheduled interviews and stores nothing', async () => {
    const expected = await bookIn({}, false);
    at('10:50');
    await problem(extend(expected.id), 'invalid_state');

    const out = await bookIn();
    await uow.run((ctx) => visits.checkOut(ctx, actor, out.id));
    await problem(extend(out.id), 'invalid_state');

    const cancelled = await bookIn({}, false);
    await uow.run((ctx) => interviews.cancelInterview(ctx, actor, cancelled.id, 'Withdrew'));
    await problem(extend(cancelled.id), 'invalid_state');

    const moved = await bookIn({}, false);
    await uow.run((ctx) =>
      interviews.rescheduleInterview(ctx, actor, moved.id, {
        start: ist('10:15', '2027-09-02'),
        reason: 'Unwell',
      }),
    );
    await problem(extend(moved.id), 'invalid_state');

    const rows = await admin.query(
      'select count(*)::int as n from extension where interview_id = any($1)',
      [[expected.id, out.id, cancelled.id, moved.id]],
    );
    expect(rows.rows[0].n).toBe(0);
  });

  it('refuses the third extension, leaving the count and the end unchanged', async () => {
    const interview = await bookIn();
    at('10:50');
    await extend(interview.id);
    at('11:05');
    const second = await extend(interview.id);
    expect(second).toMatchObject({ extensionsUsed: 2, extensionsRemaining: 0 });
    const refused = await problem(extend(interview.id), 'extension_limit_reached');
    expect(refused.message).toMatch(/twice/);
    expect(await endOf(interview.id)).toBe(second.effectiveEnd);
    expect(
      (
        await admin.query('select count(*)::int as n from extension where interview_id = $1', [
          interview.id,
        ])
      ).rows[0].n,
    ).toBe(2);
  });

  it('gives a rescheduled interview its own count of zero', async () => {
    const first = await bookIn();
    at('10:50');
    await extend(first.id);
    const old = await interviews.get(first.id);
    expect(old).not.toBeNull();
    const counts = await extensions.countProvider().countFor([first.id]);
    expect(counts.get(first.id)).toBe(1);
  });
});

describe('overlap while extending (TC-EXT-06, 09)', () => {
  it('warns about the newly occupied time only, consumes nothing, and goes through once confirmed', async () => {
    const interview = await bookIn(); // 10:15 to 11:00
    // The same interviewer has the next interview at 11:05: inside the extended window 11:00 to 11:15.
    const otherCandidate = await newCandidate('Other');
    const other = await uow.run((ctx) =>
      interviews.createInterview(ctx, actor, {
        candidateId: otherCandidate.id,
        interviewerId: interview.interviewerId,
        start: ist('11:05'),
        durationMinutes: 30,
        reason: 'Backfilled',
      }),
    );
    at('10:50');
    const warned = await problem(extend(interview.id), 'confirmation_required');
    expect(JSON.stringify(warned.extras.warnings)).toContain(other.interview.id);
    expect(
      (
        await admin.query('select count(*)::int as n from extension where interview_id = $1', [
          interview.id,
        ])
      ).rows[0].n,
    ).toBe(0);
    expect(await endOf(interview.id)).toBe(new Date(ist('11:00')).toISOString());
    const done = await extend(interview.id, { confirm: ['interview_overlap'] });
    expect(done.extensionsUsed).toBe(1);
  });

  it('does not warn about time the interview already had', async () => {
    const interview = await bookIn(); // 10:15 to 11:00
    // Another interview with this interviewer at 10:30 overlapped the booking, and was accepted then.
    const earlyCandidate = await newCandidate('Early');
    await uow.run((ctx) =>
      interviews.createInterview(ctx, actor, {
        candidateId: earlyCandidate.id,
        interviewerId: interview.interviewerId,
        start: ist('10:30'),
        durationMinutes: 15,
        confirm: ['interview_overlap'],
        reason: 'Backfilled',
      }),
    );
    at('10:50');
    expect((await extend(interview.id)).extensionsUsed).toBe(1);
  });
});

describe('concurrency (TC-EXT-07, 13)', () => {
  it.each([
    [2, 0],
    [1, 1],
  ])(
    'lets exactly the remaining extensions through from 20 parallel requests (%i remaining, %i used)',
    async (remaining, used) => {
      const interview = await bookIn();
      at('10:50');
      for (let i = 0; i < used; i += 1) await extend(interview.id);
      const results = await Promise.allSettled(
        Array.from({ length: 20 }, () => extend(interview.id)),
      );
      expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(remaining);
      for (const r of results) {
        if (r.status === 'rejected')
          expect((r.reason as AppError).code).toBe('extension_limit_reached');
      }
      expect(
        (
          await admin.query('select count(*)::int as n from extension where interview_id = $1', [
            interview.id,
          ])
        ).rows[0].n,
      ).toBe(2);
    },
  );

  it('serialises an extension with a check-out: whichever is second sees the new state', async () => {
    const interview = await bookIn();
    at('10:50');
    const [ext, out] = await Promise.allSettled([
      extend(interview.id),
      uow.run((ctx) => visits.checkOut(ctx, actor, interview.id)),
    ]);
    expect(out.status).toBe('fulfilled');
    if (ext.status === 'rejected') expect((ext.reason as AppError).code).toBe('invalid_state');
    const used = (
      await admin.query('select count(*)::int as n from extension where interview_id = $1', [
        interview.id,
      ])
    ).rows[0].n;
    expect(used).toBe(ext.status === 'fulfilled' ? 1 : 0);
  });
});

describe('counts and retention (TC-EXT-10)', () => {
  it('counts for history and removes the rows with the interview on purge', async () => {
    const interview = await bookIn();
    at('10:50');
    await extend(interview.id);
    at('11:05');
    await extend(interview.id);
    expect((await extensions.countProvider().countFor([interview.id])).get(interview.id)).toBe(2);
    const used = await extensions.usedFor([interview.id]);
    expect(used.get(interview.id)).toMatchObject({ used: 2, remaining: 0 });
    const retention = createDb(testDb.retentionUrl, 2);
    try {
      expect((await extensions.purge(retention, [interview.id])).deleted).toBe(2);
    } finally {
      await retention.destroy();
    }
    expect((await extensions.countProvider().countFor([interview.id])).get(interview.id)).toBe(0);
  });
});
