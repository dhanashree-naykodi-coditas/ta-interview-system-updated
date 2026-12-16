import { randomUUID } from 'node:crypto';
import pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createTestDb, type TestDb } from '../support/db.js';
import { FakeClock } from '../support/fake-clock.js';
import { makeJpeg } from '../support/jpeg.js';
import { createDb, type Db } from '../../src/platform/db.js';
import { EventBus } from '../../src/platform/events.js';
import { PortRegistry } from '../../src/platform/ports.js';
import type { Actor } from '../../src/platform/request-context.js';
import { UnitOfWork } from '../../src/platform/unit-of-work.js';
import { SettingsService } from '../../src/modules/set/index.js';
import { CandidateReferenceHandlerPort, CandidateService } from '../../src/modules/cand/index.js';
import { InterviewService, VisitStateReaderPort } from '../../src/modules/int/index.js';
import { ExtensionCountProviderPort, VisitService } from '../../src/modules/vis/index.js';
import { ExtensionService } from '../../src/modules/ext/index.js';
import { PhotoService, generatePhotoKey, loadPhotoKeys } from '../../src/modules/chk/index.js';
import { PrivacyService } from '../../src/modules/priv/index.js';

// TC-PRIV-07 to 09 (T-PRIV-04, 05): erasure and access export, through the operator tool's
// service. Synthetic data only.

let testDb: TestDb;
let db: Db;
let retentionDb: Db;
let uow: UnitOfWork;
let admin: pg.Client;
let clock: FakeClock;
let candidates: CandidateService;
let interviews: InterviewService;
let visits: VisitService;
let photos: PhotoService;
let privacy: PrivacyService;
let actor: Actor;
let interviewerId: string;
let counter = 0;

const operator = { type: 'operator' as const, id: 'ops', label: 'Operator Test' };
const ist = (day: string, hhmm = '10:00') => `${day}T${hhmm}:00+05:30`;
const SECRET_NOTE = 'Prefers mornings, knows Priya Sharma';

beforeAll(async () => {
  testDb = await createTestDb();
  db = createDb(testDb.appUrl, 8);
  retentionDb = createDb(testDb.retentionUrl, 3);
  clock = new FakeClock(ist('2027-09-01', '08:00'));
  uow = new UnitOfWork(db, clock, new EventBus(() => undefined));
  const ports = new PortRegistry();
  const settings = new SettingsService(db);
  candidates = new CandidateService({ db, ports });
  interviews = new InterviewService({ db, ports, candidates });
  visits = new VisitService({ db, ports, interviews });
  const extensions = new ExtensionService({ db, interviews, visits });
  ports.register(VisitStateReaderPort, visits.stateReader());
  ports.register(CandidateReferenceHandlerPort, interviews.candidateReferenceHandler());
  ports.register(ExtensionCountProviderPort, extensions.countProvider());
  photos = new PhotoService({
    db,
    visits,
    settings,
    keys: loadPhotoKeys({ PHOTO_KEYS: generatePhotoKey('k1') }),
  });
  privacy = new PrivacyService({
    db,
    retentionDb,
    uow,
    candidates,
    interviews,
    visits,
    extensions,
    photos,
  });
  admin = new pg.Client({ connectionString: testDb.adminUrl });
  await admin.connect();
  const userId = randomUUID();
  await admin.query(
    `insert into app_user (id, username, display_name, password_hash, password_changed_at, created_at)
     values ($1, 'ta.priv', 'TA Privacy', 'x', now(), now())`,
    [userId],
  );
  actor = { userId, username: 'ta.priv', csrfToken: 'c', mustChangePassword: false };
  interviewerId = (
    await uow.run((ctx) => interviews.createInterviewer(ctx, actor, { name: 'Priv Interviewer' }))
  ).id;
});
afterAll(async () => {
  await admin.end();
  await retentionDb.destroy();
  await db.destroy();
  await testDb.destroy();
});

const count = async (table: string, where = 'true') =>
  Number((await admin.query(`select count(*) n from ${table} where ${where}`)).rows[0].n);

async function newCandidate(name: string) {
  return uow.run((ctx) =>
    candidates.create(ctx, actor, {
      fullName: name,
      email: `priv${++counter}@example.test`,
      phone: `+9198761${String(counter).padStart(5, '0')}`,
      confirm: ['possible_duplicate_candidate'],
    }),
  );
}

/** A candidate with one finished interview (with notes, a photo and an extension). */
async function visited(name: string, day: string, open = false) {
  clock.set(new Date(ist(day, '08:00')));
  const c = await newCandidate(name);
  const { interview } = await uow.run((ctx) =>
    interviews.createInterview(ctx, actor, {
      candidateId: c.id,
      interviewerId,
      start: ist(day),
      durationMinutes: 30,
      notes: SECRET_NOTE,
      confirm: ['interview_overlap'],
    }),
  );
  clock.set(new Date(ist(day, '10:00')));
  const { visit } = await uow.run((ctx) =>
    visits.recordCheckIn(ctx, actor, interview.id, { noticeShown: true }),
  );
  await uow.run((ctx) => photos.putPhoto(ctx, actor, visit.id, makeJpeg()));
  if (!open) {
    clock.set(new Date(ist(day, '10:20')));
    await uow.run((ctx) => visits.checkOut(ctx, actor, interview.id));
  }
  return { candidate: c, interview, visit };
}

describe('erasure (TC-PRIV-07)', () => {
  it('clears the candidate, notes and photo, scrubs the audit trail and records who did it', async () => {
    const { candidate, interview, visit } = await visited('Erase Me', '2027-09-02');
    expect(await count('photo', `visit_id = '${visit.id}'`)).toBe(1);

    const summary = await privacy.erase(operator, {
      candidateId: candidate.id,
      reason: 'Request received 2027-09-10',
    });
    expect(summary).toMatchObject({
      photosDeleted: 1,
      interviewsScrubbed: 1,
      auditRowsScrubbed: expect.any(Number),
    });

    const row = (await admin.query('select * from candidate where id = $1', [candidate.id]))
      .rows[0];
    expect(row.email).toBeNull();
    expect(row.phone).toBeNull();
    expect(row.full_name).not.toContain('Erase Me');
    expect(row.anonymised_at).not.toBeNull();
    expect(await count('interview', `id = '${interview.id}' and notes is null`)).toBe(1);
    expect(await count('photo', `visit_id = '${visit.id}'`)).toBe(0);

    // The history keeps its shape: the interview and visit remain.
    expect(await count('visit', `id = '${visit.id}'`)).toBe(1);

    // No personal value is left in the audit trail for this candidate or their interviews.
    const trail = (
      await admin.query(
        `select before::text b, after::text a, scrubbed_at from audit_record
         where (target_type = 'candidate' and target_id = $1)
            or (target_type = 'interview' and target_id = $2)`,
        [candidate.id, interview.id],
      )
    ).rows;
    expect(trail.length).toBeGreaterThan(0);
    for (const r of trail) {
      expect(`${r.b} ${r.a}`).not.toMatch(/priv\d+@example\.test|Erase Me|\+9198761/);
    }

    const erased = (
      await admin.query(
        `select actor_type, actor_label, reason, after::text a from audit_record
         where action = 'candidate.erased' and target_id = $1`,
        [candidate.id],
      )
    ).rows;
    expect(erased).toHaveLength(1);
    expect(erased[0]).toMatchObject({ actor_type: 'operator', actor_label: 'Operator Test' });
    expect(erased[0].reason).toBe('Request received 2027-09-10');
    expect(erased[0].a).not.toMatch(/example\.test|Erase Me/);
  });

  it('refuses while the candidate is still IN, and for an unknown id', async () => {
    const { candidate } = await visited('Still Inside', '2027-09-03', true);
    await expect(
      privacy.erase(operator, { candidateId: candidate.id, reason: 'Request' }),
    ).rejects.toMatchObject({ code: 'candidate_has_open_visit' });
    expect(
      (await admin.query('select email from candidate where id = $1', [candidate.id])).rows[0]
        .email,
    ).not.toBeNull();
    await expect(
      privacy.erase(operator, { candidateId: randomUUID(), reason: 'Request' }),
    ).rejects.toMatchObject({ code: 'not_found' });
  });

  it('a dry run changes nothing and says what would go', async () => {
    const { candidate, visit } = await visited('Dry Run Person', '2027-09-04');
    const dry = await privacy.erase(operator, {
      candidateId: candidate.id,
      reason: 'Check',
      dryRun: true,
    });
    expect(dry).toMatchObject({ dryRun: true, photosDeleted: 1, interviewsScrubbed: 1 });
    expect(
      (await admin.query('select email from candidate where id = $1', [candidate.id])).rows[0]
        .email,
    ).not.toBeNull();
    expect(await count('photo', `visit_id = '${visit.id}'`)).toBe(1);
    expect(
      await count('audit_record', `action = 'candidate.erased' and target_id = '${candidate.id}'`),
    ).toBe(0);
  });

  it('erases records merged into the candidate too, and is safe to run twice', async () => {
    clock.set(new Date(ist('2027-09-05', '08:00')));
    const keep = await newCandidate('Merge Keep');
    const dup = await newCandidate('Merge Dup');
    await uow.run((ctx) => candidates.merge(ctx, actor, dup.id, keep.id, 'Duplicate record'));
    await privacy.erase(operator, { candidateId: keep.id, reason: 'Request' });
    expect(
      (await admin.query('select email, anonymised_at from candidate where id = $1', [dup.id]))
        .rows[0],
    ).toMatchObject({
      email: null,
    });
    const again = await privacy.erase(operator, { candidateId: keep.id, reason: 'Request' });
    expect(again.alreadyErased).toBe(true);
    expect(
      await count('audit_record', `action = 'candidate.erased' and target_id = '${keep.id}'`),
    ).toBe(1);
  });
});

describe('access export (TC-PRIV-09)', () => {
  it('lists what is held, without photo bytes', async () => {
    const { candidate, interview } = await visited('Export Me', '2027-09-06');
    const data = await privacy.exportCandidate(candidate.id);
    expect(data.candidate).toMatchObject({
      fullName: 'Export Me',
      email: expect.stringMatching(/@example\.test$/),
    });
    expect(data.interviews).toHaveLength(1);
    expect(data.interviews[0]).toMatchObject({
      id: interview.id,
      interviewer: 'Priv Interviewer',
      notes: SECRET_NOTE,
      visit: { checkedInAt: expect.any(String), checkedOutAt: expect.any(String), hasPhoto: true },
    });
    expect(JSON.stringify(data)).not.toMatch(/JFIF|base64/i);
    await expect(privacy.exportCandidate(randomUUID())).rejects.toMatchObject({
      code: 'not_found',
    });
  });
});
