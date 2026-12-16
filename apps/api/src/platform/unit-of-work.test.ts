import { sql } from 'kysely';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { FakeClock } from '../../test/support/fake-clock.js';
import { createTestDb, type TestDb } from '../../test/support/db.js';
import { createDb, type Db } from './db.js';
import { EventBus } from './events.js';
import { UnitOfWork } from './unit-of-work.js';

let testDb: TestDb;
let db: Db;
const clock = new FakeClock('2026-12-16T09:00:00.000Z');
const failures: unknown[] = [];
const bus = new EventBus((error) => failures.push(error));
const uow = () => new UnitOfWork(db, clock, bus);

beforeAll(async () => {
  testDb = await createTestDb();
  db = createDb(testDb.appUrl, 4);
});
afterAll(async () => {
  await db.destroy();
  await testDb.destroy();
});

const USER = '00000000-0000-4000-8000-000000000001';
const key = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;

async function countRecords(k: string): Promise<number> {
  const { rows } = await sql<{ n: string }>`
    select count(*) as n from idempotency_record where key = ${k}`.execute(db);
  return Number(rows[0]?.n);
}

describe('UnitOfWork', () => {
  it('passes the clock time into the transaction and commits on success', async () => {
    const result = await uow().run(async ({ trx, now }) => {
      await trx
        .insertInto('idempotency_record')
        .values({
          user_id: USER,
          key: key(1),
          endpoint: 'POST /x',
          request_hash: 'h',
          created_at: now,
        })
        .execute();
      return now.toISOString();
    });
    expect(result).toBe('2026-12-16T09:00:00.000Z');
    expect(await countRecords(key(1))).toBe(1);
    const { rows } = await sql<{ created_at: Date }>`
      select created_at from idempotency_record where key = ${key(1)}`.execute(db);
    expect(rows[0]?.created_at.toISOString()).toBe('2026-12-16T09:00:00.000Z');
  });

  it('rolls everything back when the work throws, and rethrows the same error', async () => {
    const boom = new Error('boom');
    await expect(
      uow().run(async ({ trx, now }) => {
        await trx
          .insertInto('idempotency_record')
          .values({
            user_id: USER,
            key: key(2),
            endpoint: 'POST /x',
            request_hash: 'h',
            created_at: now,
          })
          .execute();
        throw boom;
      }),
    ).rejects.toBe(boom);
    expect(await countRecords(key(2))).toBe(0);
  });

  it('publishes collected events only after the commit', async () => {
    const seen = vi.fn(async () => {
      expect(await countRecords(key(3))).toBe(1);
    });
    bus.subscribe('test.committed', seen);
    await uow().run(async ({ trx, now, events }) => {
      await trx
        .insertInto('idempotency_record')
        .values({
          user_id: USER,
          key: key(3),
          endpoint: 'POST /x',
          request_hash: 'h',
          created_at: now,
        })
        .execute();
      events.add({ type: 'test.committed', ids: { key: key(3) } });
      expect(seen).not.toHaveBeenCalled();
    });
    expect(seen).toHaveBeenCalledTimes(1);
    expect(failures).toEqual([]);
  });

  it('drops collected events when the transaction rolls back', async () => {
    const seen = vi.fn();
    bus.subscribe('test.rolled-back', seen);
    await expect(
      uow().run(async ({ events }) => {
        events.add({ type: 'test.rolled-back', ids: {} });
        throw new Error('nope');
      }),
    ).rejects.toThrow('nope');
    expect(seen).not.toHaveBeenCalled();
  });

  it('does not fail a committed action when an event subscriber throws', async () => {
    bus.subscribe('test.bad-subscriber', () => {
      throw new Error('subscriber failed');
    });
    const result = await uow().run(async ({ events }) => {
      events.add({ type: 'test.bad-subscriber', ids: {} });
      return 'committed';
    });
    expect(result).toBe('committed');
    expect(failures).toHaveLength(1);
  });
});

describe('createDb', () => {
  it('limits the pool to the configured size (RV-G4-12)', async () => {
    const small = createDb(testDb.appUrl, 2);
    try {
      // Three one-second sleeps through a pool of two take at least two seconds.
      const started = Date.now();
      await Promise.all([1, 2, 3].map(() => sql`select pg_sleep(0.4)`.execute(small)));
      expect(Date.now() - started).toBeGreaterThanOrEqual(750);
    } finally {
      await small.destroy();
    }
  });
});
