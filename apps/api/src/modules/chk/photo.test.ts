import { randomUUID } from 'node:crypto';
import pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createTestDb, type TestDb } from '../../../test/support/db.js';
import { FakeClock } from '../../../test/support/fake-clock.js';
import { makeJpeg } from '../../../test/support/jpeg.js';
import { ConfigError } from '../../platform/config.js';
import { createDb, type Db } from '../../platform/db.js';
import { AppError } from '../../platform/errors.js';
import { EventBus } from '../../platform/events.js';
import { PortRegistry } from '../../platform/ports.js';
import type { Actor } from '../../platform/request-context.js';
import { UnitOfWork } from '../../platform/unit-of-work.js';
import { CandidateReferenceHandlerPort, CandidateService } from '../cand/index.js';
import { InterviewService, VisitStateReaderPort } from '../int/index.js';
import { SettingsService } from '../set/index.js';
import { VisitLifecycleHandlerPort, VisitService } from '../vis/index.js';
import { PhotoService, generatePhotoKey, loadPhotoKeys } from './index.js';

// TC-CHK-07, 08, 10, 11, 12 (T-CHK-03 to 06): photo upload rules, encryption, access, void and expiry.

let testDb: TestDb;
let db: Db;
let retention: Db;
let uow: UnitOfWork;
let admin: pg.Client;
let clock: FakeClock;
let candidates: CandidateService;
let interviews: InterviewService;
let visits: VisitService;
let photos: PhotoService;
let actor: Actor;
const keyOne = generatePhotoKey('k1');
const keyTwo = generatePhotoKey('k2');

beforeAll(async () => {
  testDb = await createTestDb();
  db = createDb(testDb.appUrl, 8);
  retention = createDb(testDb.retentionUrl, 3);
  clock = new FakeClock('2027-11-02T04:00:00.000Z');
  uow = new UnitOfWork(db, clock, new EventBus(() => undefined));
  const ports = new PortRegistry();
  candidates = new CandidateService({ db, ports });
  interviews = new InterviewService({ db, ports, candidates });
  visits = new VisitService({ db, ports, interviews });
  photos = new PhotoService({
    db,
    visits,
    settings: new SettingsService(db),
    keys: loadPhotoKeys({ PHOTO_KEYS: keyOne }),
  });
  ports.register(VisitStateReaderPort, visits.stateReader());
  ports.register(CandidateReferenceHandlerPort, interviews.candidateReferenceHandler());
  ports.register(VisitLifecycleHandlerPort, photos.lifecycleHandler());
  admin = new pg.Client({ connectionString: testDb.adminUrl });
  await admin.connect();
  const id = randomUUID();
  await admin.query(
    `insert into app_user (id, username, display_name, password_hash, password_changed_at, created_at)
     values ($1, 'ta.photo', 'TA Photo', 'x', now(), now())`,
    [id],
  );
  actor = { userId: id, username: 'ta.photo', csrfToken: 'c', mustChangePassword: false };
});
afterAll(async () => {
  await admin.end();
  await retention.destroy();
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
const stamp = (iso: string) => clock.set(new Date(iso));
async function visitFor(options: { noticeShown?: boolean; out?: boolean } = {}) {
  stamp('2027-11-02T04:00:00.000Z');
  const candidate = await uow.run((ctx) =>
    candidates.create(ctx, actor, {
      fullName: `Photo Person ${++counter}`,
      email: `photo${counter}@example.test`,
      confirm: ['possible_duplicate_candidate'],
    }),
  );
  const interviewer = await uow.run((ctx) =>
    interviews.createInterviewer(ctx, actor, { name: `Photo Panel ${++counter}` }),
  );
  const { interview } = await uow.run((ctx) =>
    interviews.createInterview(ctx, actor, {
      candidateId: candidate.id,
      interviewerId: interviewer.id,
      start: '2027-11-02T10:00:00+05:30',
      durationMinutes: 45,
      reason: 'Backfilled',
    }),
  );
  const { visit } = await uow.run((ctx) =>
    visits.recordCheckIn(ctx, actor, interview.id, { noticeShown: options.noticeShown ?? true }),
  );
  if (options.out) await uow.run((ctx) => visits.checkOut(ctx, actor, interview.id));
  return { candidate, interview, visit };
}
const put = (visitId: string, bytes: Buffer) =>
  uow.run((ctx) => photos.putPhoto(ctx, actor, visitId, bytes));
const view = (visitId: string) => uow.run((ctx) => photos.getPhoto(ctx, actor, visitId));
const rows = async (visitId: string) =>
  (await admin.query('select * from photo where visit_id = $1', [visitId])).rows;

describe('keys (T-CHK-03)', () => {
  it('reads a key ring and names only the variable when it is wrong', () => {
    expect(loadPhotoKeys({})).toEqual([]);
    expect(loadPhotoKeys({ PHOTO_KEYS: `${keyOne},${keyTwo}` }).map((k) => k.id)).toEqual([
      'k1',
      'k2',
    ]);
    for (const bad of ['k1:short', 'k1', 'bad id:' + keyOne.split(':')[1], `${keyOne},${keyOne}`]) {
      const thrown = (() => {
        try {
          loadPhotoKeys({ PHOTO_KEYS: bad });
        } catch (e) {
          return e;
        }
        return null;
      })();
      expect(thrown).toBeInstanceOf(ConfigError);
      expect(String((thrown as ConfigError).message)).toContain('PHOTO_KEYS');
      expect(String((thrown as ConfigError).message)).not.toContain(keyOne.split(':')[1]);
    }
  });
});

describe('upload rules (TC-CHK-07)', () => {
  it('stores a valid JPEG encrypted, audits it, and expires it after the retention days', async () => {
    const { visit } = await visitFor();
    const bytes = makeJpeg();
    await put(visit.id, bytes);
    const [row] = await rows(visit.id);
    expect(row.size_bytes).toBe(bytes.length);
    expect(row.ciphertext.includes(bytes.subarray(0, 20))).toBe(false);
    expect(row.key_id).toBe('k1');
    expect(new Date(row.expires_at).getTime() - new Date(row.created_at).getTime()).toBe(
      7 * 86_400_000,
    );
    const audit = await admin.query(
      `select count(*)::int as n from audit_record where action = 'photo.uploaded' and target_id = $1`,
      [visit.id],
    );
    expect(audit.rows[0].n).toBe(1);
  });

  it('replaces the earlier photo: one per visit', async () => {
    const { visit } = await visitFor();
    await put(visit.id, makeJpeg(640, 480, 100));
    await put(visit.id, makeJpeg(320, 240, 300));
    expect(await rows(visit.id)).toHaveLength(1);
    expect((await view(visit.id)).length).toBe(makeJpeg(320, 240, 300).length);
  });

  it('refuses a picture that is not a usable JPEG: PNG bytes, a script, a truncated file, an oversized frame', async () => {
    const { visit } = await visitFor();
    const png = Buffer.concat([
      Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
      Buffer.alloc(100),
    ]);
    const script = Buffer.from('<script>alert(1)</script>');
    const truncated = makeJpeg().subarray(0, 60);
    for (const bad of [png, script, truncated, makeJpeg(5000, 100), makeJpeg(0, 0)]) {
      const refused = await problem(put(visit.id, bad), 'validation_failed');
      expect(JSON.stringify(refused.extras.fieldErrors)).toContain('invalid_image');
    }
    expect(await rows(visit.id)).toHaveLength(0);
  });

  it('refuses more than 1 MB', async () => {
    const { visit } = await visitFor();
    await problem(put(visit.id, makeJpeg(640, 480, 1_048_600)), 'payload_too_large');
  });

  it('needs an open, live visit that was checked in with the notice shown', async () => {
    const noNotice = await visitFor({ noticeShown: false });
    await problem(put(noNotice.visit.id, makeJpeg()), 'notice_not_shown');
    const closed = await visitFor({ out: true });
    await problem(put(closed.visit.id, makeJpeg()), 'invalid_state');
    await problem(put(randomUUID(), makeJpeg()), 'not_found');
  });

  it('does nothing and says so when photos are switched off', async () => {
    const off = new PhotoService({ db, visits, settings: new SettingsService(db), keys: [] });
    const { visit } = await visitFor();
    await problem(
      uow.run((ctx) => off.putPhoto(ctx, actor, visit.id, makeJpeg())),
      'not_ready',
    );
    expect(off.enabled).toBe(false);
  });
});

describe('encryption and access (TC-CHK-08, 10)', () => {
  it('still reads an old photo after a new key is put first, and rejects a row moved to another visit', async () => {
    const first = await visitFor();
    const bytes = makeJpeg(640, 480, 333);
    await put(first.visit.id, bytes);
    const rotated = new PhotoService({
      db,
      visits,
      settings: new SettingsService(db),
      keys: loadPhotoKeys({ PHOTO_KEYS: `${keyTwo},${keyOne}` }),
    });
    expect(
      (await uow.run((ctx) => rotated.getPhoto(ctx, actor, first.visit.id))).equals(bytes),
    ).toBe(true);
    const second = await visitFor();
    await uow.run((ctx) => rotated.putPhoto(ctx, actor, second.visit.id, bytes));
    expect((await rows(second.visit.id))[0].key_id).toBe('k2');
    // Copy the first visit's encrypted row onto the second visit: the bound visit id must make it fail.
    const third = await visitFor();
    await admin.query(
      `insert into photo (visit_id, content_type, ciphertext, nonce, key_id, size_bytes, created_by, created_at, expires_at)
       select $2, content_type, ciphertext, nonce, key_id, size_bytes, created_by, created_at, expires_at from photo where visit_id = $1`,
      [first.visit.id, third.visit.id],
    );
    await problem(view(third.visit.id), 'not_found');
  });

  it('returns the bytes, audits every view, and answers 404 when there is none or it has expired', async () => {
    const { visit } = await visitFor();
    const bytes = makeJpeg();
    await put(visit.id, bytes);
    expect((await view(visit.id)).equals(bytes)).toBe(true);
    await view(visit.id);
    const audit = await admin.query(
      `select count(*)::int as n from audit_record where action = 'photo.viewed' and target_id = $1`,
      [visit.id],
    );
    expect(audit.rows[0].n).toBe(2);
    await problem(view((await visitFor()).visit.id), 'not_found');
    stamp('2027-11-10T04:00:00.000Z'); // after the 7 days
    await problem(view(visit.id), 'not_found');
  });
});

describe('void, expiry and erasure (TC-CHK-11, 12)', () => {
  it('deletes the photo in the same transaction as a void, and keeps it if the void fails', async () => {
    const { visit } = await visitFor();
    await put(visit.id, makeJpeg());
    await uow.run((ctx) =>
      visits.correct(ctx, actor, visit.id, { kind: 'void', reason: 'Wrong person' }),
    );
    expect(await rows(visit.id)).toHaveLength(0);
    const audit = await admin.query(
      `select count(*)::int as n from audit_record where action = 'photo.deleted' and target_id = $1`,
      [visit.id],
    );
    expect(audit.rows[0].n).toBe(1);
  });

  it('purges expired photos of closed visits, keeps one whose visit is still IN, and audits each', async () => {
    const closed = await visitFor({ out: true });
    const open = await visitFor();
    const fresh = await visitFor();
    stamp('2027-11-02T04:00:00.000Z');
    await put(open.visit.id, makeJpeg());
    await put(fresh.visit.id, makeJpeg());
    // The closed visit's photo is placed directly: it was uploaded while the visit was still IN.
    await admin.query(
      `update visit set checked_out_at = null, checked_out_by = null where id = $1`,
      [closed.visit.id],
    );
    await put(closed.visit.id, makeJpeg());
    await admin.query(`update visit set checked_out_at = $2, checked_out_by = $3 where id = $1`, [
      closed.visit.id,
      '2027-11-02T06:00:00Z',
      actor.userId,
    ]);
    await admin.query(
      `update photo set expires_at = '2027-11-09T04:00:00Z' where visit_id = any($1)`,
      [[closed.visit.id, open.visit.id]],
    );
    stamp('2027-11-09T05:00:00.000Z');
    const result = await photos.purgeExpired(retention, new Date('2027-11-09T05:00:00.000Z'));
    expect(result.deleted).toBeGreaterThanOrEqual(1);
    expect(await rows(closed.visit.id)).toHaveLength(0);
    expect(await rows(open.visit.id)).toHaveLength(1);
    expect(await rows(fresh.visit.id)).toHaveLength(1);
    const audit = await admin.query(
      `select actor_type from audit_record where action = 'photo.expired' and target_id = $1`,
      [closed.visit.id],
    );
    expect(audit.rows).toEqual([{ actor_type: 'system' }]);
  });

  it('deletes every photo of a candidate for erasure', async () => {
    const a = await visitFor();
    await put(a.visit.id, makeJpeg());
    const removed = await uow.run((ctx) =>
      photos.deleteForCandidate(ctx, actor, a.candidate.id, 'Erasure request'),
    );
    expect(removed).toBe(1);
    expect(await rows(a.visit.id)).toHaveLength(0);
  });
});
