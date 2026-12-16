import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { FakeClock } from '../../test/support/fake-clock.js';
import { createTestDb, type TestDb } from '../../test/support/db.js';
import { createDb, type Db } from './db.js';
import { AppError } from './errors.js';
import { EventBus } from './events.js';
import {
  hashRequest,
  parseIdempotencyKey,
  purgeExpiredIdempotency,
  runIdempotent,
} from './idempotency.js';
import { UnitOfWork } from './unit-of-work.js';

// TC-PLAT-05 (T-PLAT-04, SC-5): a retried action runs once and a duplicate gets the stored response.

let testDb: TestDb;
let db: Db;
let retentionDb: Db;
const clock = new FakeClock('2026-12-16T09:00:00.000Z');
let uow: UnitOfWork;

beforeAll(async () => {
  testDb = await createTestDb();
  db = createDb(testDb.appUrl, 6);
  retentionDb = createDb(testDb.retentionUrl, 2);
  uow = new UnitOfWork(db, clock, new EventBus(() => {}));
});
afterAll(async () => {
  await db.destroy();
  await retentionDb.destroy();
  await testDb.destroy();
});

const USER_A = '00000000-0000-4000-8000-0000000000a1';
const USER_B = '00000000-0000-4000-8000-0000000000b2';
const key = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const ok = (body: unknown) => ({ status: 201, body });

describe('parseIdempotencyKey', () => {
  it('accepts a UUID', () => {
    expect(parseIdempotencyKey(key(1))).toBe(key(1));
  });

  it('rejects a missing header with idempotency_key_required', () => {
    expect(() => parseIdempotencyKey(undefined)).toThrowError(AppError);
    try {
      parseIdempotencyKey(undefined);
    } catch (error) {
      expect((error as AppError).code).toBe('idempotency_key_required');
      expect((error as AppError).status).toBe(400);
    }
  });

  it('rejects a value that is not a UUID', () => {
    expect(() => parseIdempotencyKey('not-a-uuid')).toThrowError(/UUID/);
  });
});

describe('hashRequest', () => {
  it('ignores the order of object keys', () => {
    expect(hashRequest('POST', '/a', { x: 1, y: { b: 2, a: 1 } })).toBe(
      hashRequest('POST', '/a', { y: { a: 1, b: 2 }, x: 1 }),
    );
  });

  it('changes when the path, method or body changes', () => {
    const base = hashRequest('POST', '/a', { x: 1 });
    expect(hashRequest('POST', '/b', { x: 1 })).not.toBe(base);
    expect(hashRequest('PATCH', '/a', { x: 1 })).not.toBe(base);
    expect(hashRequest('POST', '/a', { x: 2 })).not.toBe(base);
  });
});

describe('runIdempotent', () => {
  it('runs the handler once and replays the stored response on a retry', async () => {
    const handler = vi.fn(async () => ok({ id: 'x1' }));
    const input = { userId: USER_A, key: key(1), endpoint: 'POST /x', requestHash: 'h1' };
    const first = await runIdempotent(uow, input, handler);
    const second = await runIdempotent(uow, input, handler);
    expect(handler).toHaveBeenCalledTimes(1);
    expect(first).toEqual({ result: ok({ id: 'x1' }), replayed: false });
    expect(second).toEqual({ result: ok({ id: 'x1' }), replayed: true });
  });

  it('rejects the same key used with a different request (idempotency_key_reused, 422)', async () => {
    const handler = vi.fn(async () => ok({ id: 'x2' }));
    await runIdempotent(
      uow,
      { userId: USER_A, key: key(2), endpoint: 'POST /x', requestHash: 'h-a' },
      handler,
    );
    const attempt = runIdempotent(
      uow,
      { userId: USER_A, key: key(2), endpoint: 'POST /x', requestHash: 'h-b' },
      handler,
    );
    await expect(attempt).rejects.toMatchObject({ code: 'idempotency_key_reused', status: 422 });
    expect(handler).toHaveBeenCalledTimes(1);
  });

  it('keeps keys separate per user', async () => {
    const handler = vi.fn(async () => ok({ n: 1 }));
    const base = { key: key(3), endpoint: 'POST /x', requestHash: 'h' };
    await runIdempotent(uow, { ...base, userId: USER_A }, handler);
    const other = await runIdempotent(uow, { ...base, userId: USER_B }, handler);
    expect(handler).toHaveBeenCalledTimes(2);
    expect(other.replayed).toBe(false);
  });

  it('runs the handler once when two identical requests arrive at the same moment', async () => {
    const handler = vi.fn(async () => {
      await new Promise((resolve) => setTimeout(resolve, 200));
      return ok({ id: 'only-once' });
    });
    const input = { userId: USER_A, key: key(4), endpoint: 'POST /x', requestHash: 'h4' };
    const [a, b] = await Promise.all([
      runIdempotent(uow, input, handler),
      runIdempotent(uow, input, handler),
    ]);
    expect(handler).toHaveBeenCalledTimes(1);
    expect(a.result).toEqual(b.result);
    expect([a.replayed, b.replayed].sort()).toEqual([false, true]);
  });

  it('does not store a failed attempt, so the client can retry the same key', async () => {
    let attempts = 0;
    const handler = vi.fn(async () => {
      attempts += 1;
      if (attempts === 1) throw new AppError('invalid_state', 'Not allowed right now.');
      return ok({ id: 'second-time' });
    });
    const input = { userId: USER_A, key: key(5), endpoint: 'POST /x', requestHash: 'h5' };
    await expect(runIdempotent(uow, input, handler)).rejects.toMatchObject({
      code: 'invalid_state',
    });
    const retry = await runIdempotent(uow, input, handler);
    expect(retry).toEqual({ result: ok({ id: 'second-time' }), replayed: false });
  });

  it('commits the handler work and the stored response together', async () => {
    const handler = async ({ trx, now }: Parameters<Parameters<typeof runIdempotent>[2]>[0]) => {
      await trx
        .insertInto('worker_heartbeat')
        .values({ name: 'from-handler', last_seen_at: now })
        .execute();
      return ok({ done: true });
    };
    await runIdempotent(
      uow,
      { userId: USER_A, key: key(6), endpoint: 'POST /x', requestHash: 'h6' },
      handler,
    );
    const row = await db
      .selectFrom('worker_heartbeat')
      .select('name')
      .where('name', '=', 'from-handler')
      .executeTakeFirst();
    expect(row?.name).toBe('from-handler');
  });
});

describe('purgeExpiredIdempotency (retention role)', () => {
  it('deletes records older than 24 hours and keeps newer ones', async () => {
    const old = new Date('2026-12-14T09:00:00.000Z');
    const recent = new Date('2026-12-16T08:00:00.000Z');
    await db
      .insertInto('idempotency_record')
      .values([
        { user_id: USER_B, key: key(90), endpoint: 'POST /x', request_hash: 'h', created_at: old },
        {
          user_id: USER_B,
          key: key(91),
          endpoint: 'POST /x',
          request_hash: 'h',
          created_at: recent,
        },
      ])
      .execute();
    const removed = await purgeExpiredIdempotency(
      retentionDb,
      new Date('2026-12-16T09:00:00.000Z'),
    );
    expect(removed).toBeGreaterThanOrEqual(1);
    const remaining = await db
      .selectFrom('idempotency_record')
      .select('key')
      .where('key', 'in', [key(90), key(91)])
      .execute();
    expect(remaining.map((r) => r.key)).toEqual([key(91)]);
  });
});
