import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { FakeClock } from '../../test/support/fake-clock.js';
import { createTestDb, type TestDb } from '../../test/support/db.js';
import { createDb, type Db } from './db.js';
import { EventBus } from './events.js';
import { LOCKS, withAdvisoryLock } from './locks.js';
import { UnitOfWork } from './unit-of-work.js';

let testDb: TestDb;
let db: Db;
let uow: UnitOfWork;
beforeAll(async () => {
  testDb = await createTestDb();
  db = createDb(testDb.appUrl, 4);
  uow = new UnitOfWork(db, new FakeClock(), new EventBus(() => {}));
});
afterAll(async () => {
  await db.destroy();
  await testDb.destroy();
});

describe('withAdvisoryLock (ADR-0006: one scheduler run at a time)', () => {
  it('runs the work and returns its value when the lock is free', async () => {
    const outcome = await withAdvisoryLock(uow, LOCKS.overrunScan, async () => 42);
    expect(outcome).toEqual({ acquired: true, value: 42 });
  });

  it('lets only one of two simultaneous callers run, and the other skips', async () => {
    let running = 0;
    let maxRunning = 0;
    const work = async () => {
      running += 1;
      maxRunning = Math.max(maxRunning, running);
      await new Promise((resolve) => setTimeout(resolve, 250));
      running -= 1;
    };
    const [a, b] = await Promise.all([
      withAdvisoryLock(uow, LOCKS.retention, work),
      withAdvisoryLock(uow, LOCKS.retention, work),
    ]);
    expect([a.acquired, b.acquired].sort()).toEqual([false, true]);
    expect(maxRunning).toBe(1);
  });

  it('frees the lock when the work fails', async () => {
    await expect(
      withAdvisoryLock(uow, LOCKS.retention, async () => {
        throw new Error('task failed');
      }),
    ).rejects.toThrow('task failed');
    const again = await withAdvisoryLock(uow, LOCKS.retention, async () => 'ok');
    expect(again).toEqual({ acquired: true, value: 'ok' });
  });

  it('keeps different locks independent', async () => {
    const outer = await withAdvisoryLock(uow, LOCKS.overrunScan, async () =>
      withAdvisoryLock(uow, LOCKS.retention, async () => 'inner'),
    );
    expect(outer).toMatchObject({ acquired: true, value: { acquired: true, value: 'inner' } });
  });

  it('uses a distinct number for every named lock', () => {
    const values = Object.values(LOCKS);
    expect(new Set(values).size).toBe(values.length);
  });
});
