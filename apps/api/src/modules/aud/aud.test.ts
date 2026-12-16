import pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createTestDb, type TestDb } from '../../../test/support/db.js';
import { DbClock } from '../../platform/clock.js';
import { createDb, type Db } from '../../platform/db.js';
import { EventBus } from '../../platform/events.js';
import { runWithRequestContext } from '../../platform/request-context.js';
import { UnitOfWork } from '../../platform/unit-of-work.js';
import { purgeOlderThan, record, scrubPersonalValues, searchAudit } from './index.js';

// TC-AUD-01, 02, 03, 06, 08 (T-AUD-02 to T-AUD-05): the append-only audit trail.

let testDb: TestDb;
let db: Db;
let retentionDb: Db;
let uow: UnitOfWork;

beforeAll(async () => {
  testDb = await createTestDb();
  db = createDb(testDb.appUrl, 4);
  retentionDb = createDb(testDb.retentionUrl, 2);
  uow = new UnitOfWork(db, new DbClock(), new EventBus(() => undefined));
});
afterAll(async () => {
  await db.destroy();
  await retentionDb.destroy();
  await testDb.destroy();
});

const USER = {
  userId: '11111111-1111-4111-8111-111111111111',
  username: 'ta.one',
  csrfToken: 'x',
  mustChangePassword: false,
};

function asUser<T>(fn: () => Promise<T>, requestId = 'req-1'): Promise<T> {
  return runWithRequestContext({ requestId, actor: USER, ip: '203.0.113.5' }, fn);
}

async function sqlAs(url: string, text: string, params: unknown[] = []) {
  const client = new pg.Client({ connectionString: url });
  await client.connect();
  try {
    return await client.query(text, params);
  } finally {
    await client.end();
  }
}

async function rows(where = 'true') {
  const { rows: found } = await sqlAs(
    testDb.adminUrl,
    `select * from audit_record where ${where} order by id`,
  );
  return found;
}

describe('record (FR-AUD-01)', () => {
  it('writes who, what, on what, before and after, request id and address, in one transaction', async () => {
    await asUser(() =>
      uow.run((ctx) =>
        record(ctx, {
          action: 'candidate.updated',
          targetType: 'candidate',
          targetId: 'c-1',
          before: { phone: '111' },
          after: { phone: '222' },
          reason: 'typo',
        }),
      ),
    );
    const [row] = await rows(`target_id = 'c-1'`);
    expect(row).toMatchObject({
      actor_type: 'user',
      actor_id: USER.userId,
      actor_label: 'ta.one',
      action: 'candidate.updated',
      target_type: 'candidate',
      before: { phone: '111' },
      after: { phone: '222' },
      reason: 'typo',
      request_id: 'req-1',
      ip: '203.0.113.5',
      scrubbed_at: null,
    });
    expect(row.occurred_at).toBeInstanceOf(Date);
  });

  it('uses the one clock reading of the transaction as the time', async () => {
    let seen: Date | undefined;
    await asUser(() =>
      uow.run(async (ctx) => {
        seen = ctx.now;
        await record(ctx, { action: 'setting.changed', targetType: 'setting', targetId: 'clock' });
      }),
    );
    const [row] = await rows(`target_id = 'clock'`);
    expect(row.occurred_at.getTime()).toBe(seen?.getTime());
  });

  it('takes an operator or system actor when the caller names one (no request exists)', async () => {
    await uow.run((ctx) =>
      record(ctx, {
        action: 'operator.command',
        targetType: 'command',
        targetId: 'user create',
        actor: { type: 'operator', id: 'os-user', label: 'os-user / Asha Rao' },
      }),
    );
    const [row] = await rows(`target_id = 'user create'`);
    expect(row).toMatchObject({
      actor_type: 'operator',
      actor_id: 'os-user',
      actor_label: 'os-user / Asha Rao',
      request_id: null,
      ip: null,
    });
  });

  it('refuses to record when nobody is named and no user is signed in', async () => {
    await expect(
      uow.run((ctx) => record(ctx, { action: 'setting.changed', targetType: 's', targetId: 'x' })),
    ).rejects.toThrow(/actor/i);
  });

  it('refuses an action that is not in the catalogue', async () => {
    await expect(
      asUser(() =>
        uow.run((ctx) =>
          record(ctx, { action: 'made.up' as never, targetType: 's', targetId: 'x' }),
        ),
      ),
    ).rejects.toThrow(/catalogue/i);
  });

  it('shortens text longer than 500 characters and says so', async () => {
    await asUser(() =>
      uow.run((ctx) =>
        record(ctx, {
          action: 'interview.updated',
          targetType: 'interview',
          targetId: 'long',
          after: { notes: 'n'.repeat(800), nested: { more: 'm'.repeat(600) } },
        }),
      ),
    );
    const [row] = await rows(`target_id = 'long'`);
    expect(row.after.notes).toHaveLength(500 + '…[truncated]'.length);
    expect(row.after.notes.endsWith('…[truncated]')).toBe(true);
    expect(row.after.nested.more.endsWith('…[truncated]')).toBe(true);
  });

  it('rolls the audit row back with the business change, and fails the action when it cannot write (TC-AUD-03)', async () => {
    await expect(
      asUser(() =>
        uow.run(async (ctx) => {
          await ctx.trx
            .insertInto('worker_heartbeat')
            .values({ name: 'audit-test', last_seen_at: ctx.now })
            .execute();
          await record(ctx, {
            action: 'candidate.created',
            targetType: 'candidate',
            targetId: 'rolled-back',
          });
          throw new Error('business step failed after the audit write');
        }),
      ),
    ).rejects.toThrow(/business step failed/);
    expect(await rows(`target_id = 'rolled-back'`)).toHaveLength(0);

    // The audit write itself fails (the table is made unavailable to the application role).
    await sqlAs(testDb.adminUrl, 'revoke insert on audit_record from ta_app');
    try {
      await expect(
        asUser(() =>
          uow.run(async (ctx) => {
            await ctx.trx
              .insertInto('worker_heartbeat')
              .values({ name: 'audit-test-2', last_seen_at: ctx.now })
              .execute();
            await record(ctx, { action: 'candidate.created', targetType: 'c', targetId: 'x' });
          }),
        ),
      ).rejects.toThrow();
    } finally {
      await sqlAs(testDb.adminUrl, 'grant insert on audit_record to ta_app');
    }
    const { rows: beats } = await sqlAs(
      testDb.adminUrl,
      `select name from worker_heartbeat where name like 'audit-test%'`,
    );
    expect(beats).toHaveLength(0);
  });
});

describe('append-only by permission (TC-AUD-02, FR-AUD-02)', () => {
  it('lets the application role insert and read, and nothing else', async () => {
    await sqlAs(
      testDb.appUrl,
      `insert into audit_record (occurred_at, actor_type, actor_label, action, target_type, target_id)
       values (now(), 'system', 'test', 'retention.run', 'retention', 'perm')`,
    );
    const read = await sqlAs(testDb.appUrl, `select count(*)::int as n from audit_record`);
    expect(read.rows[0].n).toBeGreaterThan(0);
    await expect(
      sqlAs(testDb.appUrl, `update audit_record set reason = 'x' where target_id = 'perm'`),
    ).rejects.toMatchObject({ code: '42501' });
    await expect(sqlAs(testDb.appUrl, `delete from audit_record`)).rejects.toMatchObject({
      code: '42501',
    });
    await expect(sqlAs(testDb.appUrl, `truncate audit_record`)).rejects.toMatchObject({
      code: '42501',
    });
  });

  it('gives the retention role delete, and update only of before, after and scrubbed_at', async () => {
    await expect(
      sqlAs(testDb.retentionUrl, `update audit_record set reason = 'x' where target_id = 'perm'`),
    ).rejects.toMatchObject({ code: '42501' });
    await expect(
      sqlAs(testDb.retentionUrl, `update audit_record set action = 'x' where target_id = 'perm'`),
    ).rejects.toMatchObject({ code: '42501' });
    await sqlAs(
      testDb.retentionUrl,
      `update audit_record set scrubbed_at = now() where target_id = 'perm'`,
    );
  });

  it('allows only known actor types', async () => {
    await expect(
      sqlAs(
        testDb.appUrl,
        `insert into audit_record (occurred_at, actor_type, actor_label, action, target_type, target_id)
         values (now(), 'robot', 't', 'retention.run', 'r', 'r')`,
      ),
    ).rejects.toMatchObject({ code: '23514' });
  });
});

describe('searchAudit (FR-AUD-04, TC-AUD-06)', () => {
  const stamp = async (n: number, actor: string, action: string, target: string, at: string) => {
    await sqlAs(
      testDb.adminUrl,
      `insert into audit_record (occurred_at, actor_type, actor_id, actor_label, action, target_type, target_id, request_id, ip)
       values ($1, 'user', $2, $2, $3, 'thing', $4, 'r-' || $5::text, '10.0.0.1')`,
      [at, actor, action, target, n],
    );
  };

  beforeAll(async () => {
    for (let i = 1; i <= 7; i++) {
      await stamp(
        i,
        i % 2 ? 'alice' : 'bob',
        i % 3 ? 'visit.checked_in' : 'visit.checked_out',
        `s-${i}`,
        `2026-11-0${i}T10:00:00Z`,
      );
    }
  });

  it('returns newest first, with a cursor that continues without overlap', async () => {
    const first = await searchAudit(db, { targetType: 'thing', limit: 3 });
    const second = await searchAudit(db, {
      targetType: 'thing',
      limit: 3,
      cursor: first.nextCursor ?? '',
    });
    const third = await searchAudit(db, {
      targetType: 'thing',
      limit: 3,
      cursor: second.nextCursor ?? '',
    });
    const ids = [...first.items, ...second.items, ...third.items].map((i) => i.targetId);
    expect(ids).toEqual(['s-7', 's-6', 's-5', 's-4', 's-3', 's-2', 's-1']);
    expect(first.nextCursor).not.toBeNull();
    expect(third.nextCursor).toBeNull();
  });

  it('filters by actor, action, target and time range', async () => {
    const byActor = await searchAudit(db, { actorId: 'alice', targetType: 'thing', limit: 50 });
    expect(byActor.items.every((i) => i.actorLabel === 'alice')).toBe(true);
    expect(byActor.items).toHaveLength(4);

    const byAction = await searchAudit(db, {
      action: 'visit.checked_out',
      targetType: 'thing',
      limit: 50,
    });
    expect(byAction.items.map((i) => i.targetId)).toEqual(['s-6', 's-3']);

    const byTarget = await searchAudit(db, { targetType: 'thing', targetId: 's-4', limit: 50 });
    expect(byTarget.items).toHaveLength(1);

    const byRange = await searchAudit(db, {
      targetType: 'thing',
      from: new Date('2026-11-03T00:00:00Z'),
      to: new Date('2026-11-05T23:59:59Z'),
      limit: 50,
    });
    expect(byRange.items.map((i) => i.targetId)).toEqual(['s-5', 's-4', 's-3']);
  });

  it('returns nothing, not an error, when no row matches', async () => {
    const none = await searchAudit(db, { actorId: 'nobody', limit: 50 });
    expect(none).toEqual({ items: [], nextCursor: null });
  });

  it('shows the fields the screen needs and never the client address', async () => {
    const { items } = await searchAudit(db, { targetId: 's-1', limit: 1 });
    expect(Object.keys(items[0] ?? {}).sort()).toEqual(
      [
        'action',
        'actorLabel',
        'actorType',
        'after',
        'before',
        'id',
        'occurredAt',
        'reason',
        'requestId',
        'targetId',
        'targetType',
      ].sort(),
    );
    expect(typeof items[0]?.id).toBe('string');
    expect(JSON.stringify(items)).not.toContain('10.0.0.1');
  });
});

describe('retention and erasure through the retention role (TC-AUD-08, BR-P-03)', () => {
  it('purges only rows older than the cutoff', async () => {
    await sqlAs(
      testDb.adminUrl,
      `insert into audit_record (occurred_at, actor_type, actor_label, action, target_type, target_id)
       values ('2020-01-01T00:00:00Z', 'system', 't', 'retention.run', 'purge', 'old'),
              (now(), 'system', 't', 'retention.run', 'purge', 'new')`,
    );
    const removed = await purgeOlderThan(retentionDb, new Date('2021-01-01T00:00:00Z'));
    expect(removed).toBeGreaterThanOrEqual(1);
    expect(await rows(`target_id = 'old'`)).toHaveLength(0);
    expect(await rows(`target_id = 'new'`)).toHaveLength(1);
  });

  it('replaces personal values in before and after, marks the row, and leaves the rest', async () => {
    await sqlAs(
      testDb.adminUrl,
      `insert into audit_record (occurred_at, actor_type, actor_label, action, target_type, target_id, before, after)
       values (now(), 'user', 'ta.one', 'candidate.updated', 'candidate', 'scrub-me',
               '{"email":"a@example.test","phone":"111","status":"x"}',
               '{"email":"b@example.test","fullName":"Asha Rao","notes":"n","status":"y"}'),
              (now(), 'user', 'ta.one', 'candidate.updated', 'candidate', 'keep-me',
               '{"email":"keep@example.test"}', null)`,
    );
    const changed = await scrubPersonalValues(retentionDb, 'candidate', 'scrub-me');
    expect(changed).toBe(1);
    const [row] = await rows(`target_id = 'scrub-me'`);
    expect(row.before).toEqual({ email: '[erased]', phone: '[erased]', status: 'x' });
    expect(row.after).toEqual({
      email: '[erased]',
      fullName: '[erased]',
      notes: '[erased]',
      status: 'y',
    });
    expect(row.scrubbed_at).toBeInstanceOf(Date);
    const [other] = await rows(`target_id = 'keep-me'`);
    expect(other.before).toEqual({ email: 'keep@example.test' });
    expect(other.scrubbed_at).toBeNull();
  });

  it('can itself be audited: the retention role may insert the erasure row', async () => {
    await sqlAs(
      testDb.retentionUrl,
      `insert into audit_record (occurred_at, actor_type, actor_label, action, target_type, target_id)
       values (now(), 'operator', 'os / Asha', 'candidate.erased', 'candidate', 'scrub-me')`,
    );
    expect(await rows(`action = 'candidate.erased'`)).toHaveLength(1);
  });
});
