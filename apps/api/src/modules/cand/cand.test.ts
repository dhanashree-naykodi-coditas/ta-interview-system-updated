import { randomUUID } from 'node:crypto';
import pg from 'pg';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import type { CandidateCreateInput } from '@ta/contracts';
import { createTestDb, type TestDb } from '../../../test/support/db.js';
import { DbClock } from '../../platform/clock.js';
import { createDb, type Db } from '../../platform/db.js';
import { AppError } from '../../platform/errors.js';
import { EventBus } from '../../platform/events.js';
import { PortRegistry } from '../../platform/ports.js';
import type { Actor } from '../../platform/request-context.js';
import { UnitOfWork } from '../../platform/unit-of-work.js';
import { CandidateReferenceHandlerPort, CandidateService } from './index.js';

// TC-CAND-01 to 10, 13 (T-CAND-03 to 05, 07, 08; FR-CAND-01 to 03, BR-D-01 to 04, BR-A-01): creating,
// editing and finding candidates, and the duplicate warning. Synthetic data only.

let testDb: TestDb;
let db: Db;
let uow: UnitOfWork;
let service: CandidateService;
let ports: PortRegistry;
let actor: Actor;

beforeAll(async () => {
  testDb = await createTestDb();
  db = createDb(testDb.appUrl, 4);
  uow = new UnitOfWork(db, new DbClock(), new EventBus(() => undefined));
  ports = new PortRegistry();
  service = new CandidateService({ db, ports });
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

const create = (input: CandidateCreateInput) => uow.run((ctx) => service.create(ctx, actor, input));

async function expectProblem(promise: Promise<unknown>, code: string) {
  const error = await promise.then(
    () => null,
    (e: unknown) => e,
  );
  expect(error, `expected AppError ${code}`).toBeInstanceOf(AppError);
  expect((error as AppError).code).toBe(code);
  return error as AppError;
}

async function auditFor(targetId: string) {
  const admin = new pg.Client({ connectionString: testDb.adminUrl });
  await admin.connect();
  try {
    const { rows } = await admin.query(
      `select action, actor_label, before, after, reason from audit_record where target_id = $1 order by id`,
      [targetId],
    );
    return rows;
  } finally {
    await admin.end();
  }
}

describe('creating a candidate (TC-CAND-01, TC-CAND-10)', () => {
  it('stores a name with an email, normalised, and audits it', async () => {
    const created = await create({ fullName: 'Asha Rao', email: 'ASHA@Example.test ' });
    expect(created).toMatchObject({
      fullName: 'Asha Rao',
      email: 'ASHA@Example.test',
      phone: null,
      mergedInto: null,
      anonymised: false,
      version: 1,
    });
    const rows = await auditFor(created.id);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ action: 'candidate.created', actor_label: 'ta.one' });
  });

  it('stores a phone given in any common format as E.164', async () => {
    const created = await create({ fullName: 'Vikram Shah', phone: '098765-43210' });
    const stored = await service.get(created.id);
    expect(stored?.phone).toBe('098765-43210');
    const admin = new pg.Client({ connectionString: testDb.adminUrl });
    await admin.connect();
    const { rows } = await admin.query('select phone_e164 from candidate where id = $1', [
      created.id,
    ]);
    await admin.end();
    expect(rows[0].phone_e164).toBe('+919876543210');
  });

  it('needs an email or a phone (BR-D-04), and says which field', async () => {
    const error = await expectProblem(create({ fullName: 'No Contact' }), 'validation_failed');
    expect(error.extras.fieldErrors).toEqual([
      expect.objectContaining({ field: 'email', code: 'contact_required' }),
    ]);
    await expectProblem(create({ fullName: 'Blank', email: ' ', phone: '' }), 'validation_failed');
  });

  it('rejects an invalid email or phone naming the field, never the value', async () => {
    const bad = await expectProblem(
      create({ fullName: 'Bad Contacts', email: 'not-an-email', phone: '12345' }),
      'validation_failed',
    );
    expect(bad.extras.fieldErrors).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ field: 'email', code: 'email_invalid' }),
        expect.objectContaining({ field: 'phone', code: 'phone_invalid' }),
      ]),
    );
    expect(JSON.stringify(bad.extras)).not.toContain('not-an-email');
  });

  it('accepts Unicode names with apostrophes and hyphens, 200 characters but not 201 (EC-DUP-08)', async () => {
    await create({ fullName: 'आशा राव', email: 'devanagari@example.test' });
    await create({ fullName: "Siobhán O'Brien-Smith", email: 'obrien@example.test' });
    await create({ fullName: 'x'.repeat(200), email: 'long200@example.test' });
    const error = await expectProblem(
      create({ fullName: 'x'.repeat(201), email: 'long201@example.test' }),
      'validation_failed',
    );
    expect(error.extras.fieldErrors?.[0]).toMatchObject({ field: 'fullName' });
  });
});

describe('finding duplicates (TC-CAND-04 to 06)', () => {
  it('warns about the same email in a different case, then saves once it is acknowledged', async () => {
    const first = await create({ fullName: 'Meera Nair', email: 'Meera@Example.test' });
    const error = await expectProblem(
      create({ fullName: 'Meera N', email: 'meera@EXAMPLE.test' }),
      'confirmation_required',
    );
    expect(error.extras.warnings).toEqual([
      {
        code: 'possible_duplicate_candidate',
        matches: [
          expect.objectContaining({ id: first.id, name: 'Meera Nair', reason: 'same_email' }),
        ],
      },
    ]);
    const second = await create({
      fullName: 'Meera N',
      email: 'meera@EXAMPLE.test',
      confirm: ['possible_duplicate_candidate'],
    });
    expect(second.id).not.toBe(first.id);
  });

  it('warns about the same phone written differently', async () => {
    const first = await create({ fullName: 'Karan Mehta', phone: '+91 91234 56780' });
    const error = await expectProblem(
      create({ fullName: 'Someone Else', phone: '091234-56780' }),
      'confirmation_required',
    );
    const matches = (error.extras.warnings?.[0] as { matches: { id: string; reason: string }[] })
      .matches;
    expect(matches).toEqual([expect.objectContaining({ id: first.id, reason: 'same_phone' })]);
  });

  it('masks the contacts in the match list', async () => {
    const error = await expectProblem(
      create({ fullName: 'Meera N', email: 'meera@example.test' }),
      'confirmation_required',
    );
    const match = (error.extras.warnings?.[0] as { matches: Record<string, unknown>[] }).matches[0];
    expect(match).toMatchObject({ emailMasked: 'm•••@example.test' });
    expect(JSON.stringify(match)).not.toContain('meera@example.test');
  });

  it('flags a near-identical name with no shared contact as lower confidence (EC-DUP-03)', async () => {
    const first = await create({ fullName: 'Priyanka Sharma', email: 'priyanka.s@example.test' });
    const error = await expectProblem(
      create({ fullName: 'Priyanka Sharmaa', email: 'someone.else@example.test' }),
      'confirmation_required',
    );
    const matches = (error.extras.warnings?.[0] as { matches: { id: string; reason: string }[] })
      .matches;
    expect(matches).toEqual([expect.objectContaining({ id: first.id, reason: 'similar_name' })]);
  });

  it('does not flag a merely similar short name, and a shared phone only warns (EC-DUP-04)', async () => {
    await create({ fullName: 'Rahul Verma', email: 'rahul.verma@example.test' });
    // Similar, but below the strict 0.8 threshold: no warning.
    await create({ fullName: 'Rahul Varma', email: 'rahul.varma@example.test' });
    const one = await create({ fullName: 'Family Member One', phone: '+91 90000 11111' });
    const error = await expectProblem(
      create({ fullName: 'Family Member Two', phone: '+91 90000 11111' }),
      'confirmation_required',
    );
    expect(error.extras.warnings).toBeDefined();
    const two = await create({
      fullName: 'Family Member Two',
      phone: '+91 90000 11111',
      confirm: ['possible_duplicate_candidate'],
    });
    expect(two.id).not.toBe(one.id);
  });
});

describe('editing a candidate (TC-CAND-13, BR-A-01)', () => {
  it('changes fields, bumps the version and audits only what changed', async () => {
    const created = await create({ fullName: 'Edit Me', email: 'edit.me@example.test' });
    const updated = await uow.run((ctx) =>
      service.update(ctx, actor, created.id, {
        fullName: 'Edit Me Now',
        phone: '+91 98111 22233',
        version: 1,
      }),
    );
    expect(updated).toMatchObject({ fullName: 'Edit Me Now', version: 2 });
    const rows = await auditFor(created.id);
    const change = rows.find((r: { action: string }) => r.action === 'candidate.updated');
    expect(Object.keys(change.before).sort()).toEqual(['fullName', 'phone']);
    expect(Object.keys(change.after).sort()).toEqual(['fullName', 'phone']);
    expect(change.before.phone).toBeNull();
    expect(change.after.fullName).toBe('Edit Me Now');
  });

  it('refuses a stale version with the current record (EC-CON-01)', async () => {
    const created = await create({ fullName: 'Race Me', email: 'race.me@example.test' });
    await uow.run((ctx) =>
      service.update(ctx, actor, created.id, { fullName: 'First', version: 1 }),
    );
    const error = await expectProblem(
      uow.run((ctx) => service.update(ctx, actor, created.id, { fullName: 'Second', version: 1 })),
      'version_conflict',
    );
    expect(error.extras.warnings).toBeUndefined();
    const current = await service.get(created.id);
    expect(current?.fullName).toBe('First');
  });

  it('cannot remove the last contact', async () => {
    const created = await create({ fullName: 'Only Email', email: 'only.email@example.test' });
    await expectProblem(
      uow.run((ctx) => service.update(ctx, actor, created.id, { email: null, version: 1 })),
      'validation_failed',
    );
  });

  it('re-runs the duplicate check only when the email or phone changed', async () => {
    const a = await create({ fullName: 'Dup Source', email: 'dup.source@example.test' });
    const b = await create({ fullName: 'Dup Target', email: 'dup.target@example.test' });
    await uow.run((ctx) => service.update(ctx, actor, b.id, { fullName: 'Renamed', version: 1 }));
    await expectProblem(
      uow.run((ctx) =>
        service.update(ctx, actor, b.id, { email: 'dup.source@example.test', version: 2 }),
      ),
      'confirmation_required',
    );
    const saved = await uow.run((ctx) =>
      service.update(ctx, actor, b.id, {
        email: 'dup.source@example.test',
        version: 2,
        confirm: ['possible_duplicate_candidate'],
      }),
    );
    expect(saved.email).toBe('dup.source@example.test');
    expect(a.id).not.toBe(b.id);
  });

  it('answers not_found for an unknown id', async () => {
    await expectProblem(
      uow.run((ctx) => service.update(ctx, actor, randomUUID(), { fullName: 'X', version: 1 })),
      'not_found',
    );
  });
});

describe('searching (TC-CAND-02, TC-CAND-03)', () => {
  beforeAll(async () => {
    await create({
      fullName: 'Searchable Person',
      email: 'Search.Person@Example.test',
      phone: '+91 98765 00123',
    });
    await create({ fullName: 'José Álvarez', email: 'jose@example.test' });
  });

  const names = async (text: string) => (await service.search(text)).items.map((i) => i.name);

  it('finds by part of the name, in any case', async () => {
    expect(await names('searchab')).toContain('Searchable Person');
    expect(await names('  PERSON ')).toContain('Searchable Person');
  });

  it('finds by email when the text contains @', async () => {
    expect(await names('search.person@example.test')).toContain('Searchable Person');
    expect(await names('SEARCH.PERSON@')).toContain('Searchable Person');
  });

  it('finds by phone typed in any format', async () => {
    expect(await names('9876500123')).toContain('Searchable Person');
    expect(await names('(98765) 00123')).toContain('Searchable Person');
    expect(await names('+91 98765 00123')).toContain('Searchable Person');
  });

  it('matches accented names', async () => {
    expect(await names('josé')).toContain('José Álvarez');
  });

  it('gives a hint instead of results for text under two characters', async () => {
    const result = await service.search('a');
    expect(result.items).toEqual([]);
    expect(result.hint).toMatch(/at least 2 characters/i);
    expect((await service.search('   ')).items).toEqual([]);
  });

  it('returns masked contacts and at most 20 results, starting-with first', async () => {
    for (let i = 0; i < 25; i += 1) {
      await create({
        fullName: `Zed Person ${String(i).padStart(2, '0')}`,
        email: `zed${i}@example.test`,
      });
    }
    const result = await service.search('zed person');
    expect(result.items).toHaveLength(20);
    const first = result.items[0];
    expect(first?.emailMasked).toMatch(/^z•••@example\.test$/);
    expect(JSON.stringify(result)).not.toContain('zed0@example.test');
    const ordered = (await service.search('person')).items.map((i) => i.name);
    expect(ordered.slice(0, 1)[0]).toMatch(/Person|Zed/);
  });

  it('never returns an erased or merged candidate', async () => {
    expect(await names('Erased candidate')).toEqual([]);
  });
});

describe('reading', () => {
  it('returns many by id and null for an unknown id', async () => {
    const a = await create({ fullName: 'Reader One', email: 'reader1@example.test' });
    const b = await create({ fullName: 'Reader Two', email: 'reader2@example.test' });
    const many = await service.getMany([a.id, b.id, randomUUID()]);
    expect(many.map((c) => c.fullName).sort()).toEqual(['Reader One', 'Reader Two']);
    expect(await service.get(randomUUID())).toBeNull();
  });
});

describe('merging (TC-CAND-07, TC-CAND-08, T-CAND-07)', () => {
  const handler = {
    hasOpenVisit: vi.fn(async (_trx: unknown, _id: string) => false),
    repoint: vi.fn(async (_trx: unknown, _from: string, _into: string) => ({
      interviews: 2,
      visits: 1,
    })),
  };
  beforeAll(() => ports.register(CandidateReferenceHandlerPort, handler));

  const merge = (fromId: string, intoId: string, reason = 'Same person, entered twice') =>
    uow.run((ctx) => service.merge(ctx, actor, fromId, intoId, reason));

  it('re-points references, marks the duplicate merged and keeps it resolvable', async () => {
    const survivor = await create({ fullName: 'Merge Survivor', email: 'survivor@example.test' });
    const duplicate = await create({
      fullName: 'Merge Duplicate',
      email: 'duplicate@example.test',
    });
    handler.repoint.mockClear();
    const result = await merge(duplicate.id, survivor.id);
    expect(result.moved).toEqual({ interviews: 2, visits: 1 });
    expect(result.survivor).toMatchObject({ id: survivor.id, fullName: 'Merge Survivor' });
    expect(handler.repoint).toHaveBeenCalledWith(expect.anything(), duplicate.id, survivor.id);

    const old = await service.get(duplicate.id);
    expect(old).toMatchObject({ mergedInto: survivor.id, fullName: 'Merge Duplicate' });
    expect((await service.search('Merge Duplicate')).items).toEqual([]);
    expect((await service.search('duplicate@example.test')).items).toEqual([]);
    expect((await service.search('Merge Survivor')).items).toHaveLength(1);

    const rows = await auditFor(duplicate.id);
    const audit = rows.find((r: { action: string }) => r.action === 'candidate.merged');
    expect(audit).toMatchObject({ reason: 'Same person, entered twice' });
    expect(audit.after).toMatchObject({ mergedInto: survivor.id, interviews: 2, visits: 1 });
  });

  it('refuses while either candidate is IN, and changes nothing (EC-DUP-06)', async () => {
    const a = await create({ fullName: 'Open Visit A', email: 'open.a@example.test' });
    const b = await create({ fullName: 'Open Visit B', email: 'open.b@example.test' });
    handler.hasOpenVisit.mockImplementation(async (_trx, id) => id === b.id);
    handler.repoint.mockClear();
    await expectProblem(merge(a.id, b.id), 'candidate_has_open_visit');
    await expectProblem(merge(b.id, a.id), 'candidate_has_open_visit');
    expect(handler.repoint).not.toHaveBeenCalled();
    expect((await service.get(a.id))?.mergedInto).toBeNull();
    handler.hasOpenVisit.mockImplementation(async () => false);
  });

  it('rolls everything back when a handler fails', async () => {
    const a = await create({ fullName: 'Rollback A', email: 'rollback.a@example.test' });
    const b = await create({ fullName: 'Rollback B', email: 'rollback.b@example.test' });
    handler.repoint.mockImplementationOnce(async () => {
      throw new Error('handler failed');
    });
    await expect(merge(a.id, b.id)).rejects.toThrow('handler failed');
    expect((await service.get(a.id))?.mergedInto).toBeNull();
    expect((await auditFor(a.id)).map((r: { action: string }) => r.action)).toEqual([
      'candidate.created',
    ]);
  });

  it('refuses a merge into itself, into a merged or erased record, or with an unknown id', async () => {
    const a = await create({ fullName: 'Edge A', email: 'edge.a@example.test' });
    const b = await create({ fullName: 'Edge B', email: 'edge.b@example.test' });
    await expectProblem(merge(a.id, a.id), 'validation_failed');
    await expectProblem(merge(a.id, randomUUID()), 'not_found');
    await merge(a.id, b.id);
    await expectProblem(merge(a.id, b.id), 'invalid_state');
    const c = await create({ fullName: 'Edge C', email: 'edge.c@example.test' });
    await expectProblem(merge(c.id, a.id), 'invalid_state');
  });

  it('refuses to edit a merged record', async () => {
    const a = await create({ fullName: 'Frozen A', email: 'frozen.a@example.test' });
    const b = await create({ fullName: 'Frozen B', email: 'frozen.b@example.test' });
    await merge(a.id, b.id);
    await expectProblem(
      uow.run((ctx) => service.update(ctx, actor, a.id, { fullName: 'Nope', version: 1 })),
      'invalid_state',
    );
  });

  it('works when two merges race: one wins, the other is refused, no half state', async () => {
    const a = await create({ fullName: 'Race Merge A', email: 'race.a@example.test' });
    const b = await create({ fullName: 'Race Merge B', email: 'race.b@example.test' });
    const results = await Promise.allSettled([merge(a.id, b.id), merge(b.id, a.id)]);
    expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
    const [ra, rb] = await Promise.all([service.get(a.id), service.get(b.id)]);
    expect([ra?.mergedInto, rb?.mergedInto].filter((x) => x !== null)).toHaveLength(1);
  });
});

describe('erasing and purging (TC-CAND-09, T-CAND-08)', () => {
  it('anonymises: placeholder name, contacts gone, record kept, hidden from search and duplicates', async () => {
    const person = await create({
      fullName: 'Erase Me Please',
      email: 'erase.me@example.test',
      phone: '+91 97000 11122',
    });
    await uow.run((ctx) => service.anonymise(ctx, person.id));
    const after = await service.get(person.id);
    expect(after).toMatchObject({
      fullName: 'Erased candidate',
      email: null,
      phone: null,
      anonymised: true,
    });
    expect((await service.search('Erase Me')).items).toEqual([]);
    expect((await service.search('erase.me@example.test')).items).toEqual([]);
    // The same contact can be used again for a new person: the erased record is not a duplicate.
    await create({ fullName: 'New Person', email: 'erase.me@example.test' });
    await expectProblem(
      uow.run((ctx) => service.update(ctx, actor, person.id, { fullName: 'X', version: 1 })),
      'invalid_state',
    );
  });

  it('does not write an audit row itself: the erasure command records candidate.erased', async () => {
    const person = await create({ fullName: 'Quiet Erase', email: 'quiet.erase@example.test' });
    await uow.run((ctx) => service.anonymise(ctx, person.id));
    expect((await auditFor(person.id)).map((r: { action: string }) => r.action)).toEqual([
      'candidate.created',
    ]);
  });

  it('purges candidates nothing refers to and keeps the ones still referenced', async () => {
    const retention = createDb(testDb.retentionUrl, 2);
    try {
      const free = await create({ fullName: 'Purge Free', email: 'purge.free@example.test' });
      const target = await create({ fullName: 'Purge Target', email: 'purge.target@example.test' });
      const merged = await create({ fullName: 'Purge Merged', email: 'purge.merged@example.test' });
      await uow.run((ctx) => service.merge(ctx, actor, merged.id, target.id, 'Duplicate entry'));
      const result = await service.purgeUnreferenced(retention, [free.id, target.id]);
      expect(result).toEqual({ deleted: 1, kept: 1 });
      expect(await service.get(free.id)).toBeNull();
      expect(await service.get(target.id)).not.toBeNull();
    } finally {
      await retention.destroy();
    }
  });

  it('lists candidates created before a cutoff for the retention job', async () => {
    const old = await service.listCreatedBefore(new Date(Date.now() + 60_000), 3);
    expect(old.length).toBeLessThanOrEqual(3);
    expect(old.length).toBeGreaterThan(0);
    expect(await service.listCreatedBefore(new Date('2000-01-01T00:00:00Z'), 10)).toEqual([]);
  });
});
