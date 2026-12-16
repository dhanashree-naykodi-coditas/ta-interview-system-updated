import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { FakeClock } from '../../test/support/fake-clock.js';
import { createTestDb, type TestDb } from '../../test/support/db.js';
import { DbClock } from './clock.js';
import { createDb, type Db } from './db.js';

// TC-PLAT-06 (T-PLAT-05, RV-G4-09): one clock, the database's, read once per transaction.

let testDb: TestDb;
let db: Db;
beforeAll(async () => {
  testDb = await createTestDb();
  db = createDb(testDb.appUrl, 2);
});
afterAll(async () => {
  await db.destroy();
  await testDb.destroy();
});

describe('DbClock', () => {
  it('returns the database time, close to this machine in a development setup', async () => {
    const clock = new DbClock();
    const now = await db.transaction().execute((trx) => clock.transactionTime(trx));
    expect(Math.abs(now.getTime() - Date.now())).toBeLessThan(5_000);
  });

  it('returns the same instant for every read inside one transaction', async () => {
    const clock = new DbClock();
    const [first, second] = await db.transaction().execute(async (trx) => {
      const a = await clock.transactionTime(trx);
      await new Promise((resolve) => setTimeout(resolve, 30));
      const b = await clock.transactionTime(trx);
      return [a, b] as const;
    });
    expect(second.getTime()).toBe(first.getTime());
  });

  it('moves forward between transactions', async () => {
    const clock = new DbClock();
    const first = await db.transaction().execute((trx) => clock.transactionTime(trx));
    await new Promise((resolve) => setTimeout(resolve, 30));
    const second = await db.transaction().execute((trx) => clock.transactionTime(trx));
    expect(second.getTime()).toBeGreaterThan(first.getTime());
  });
});

describe('FakeClock (test support)', () => {
  it('stands still until advanced', async () => {
    const clock = new FakeClock('2026-12-16T09:00:00.000Z');
    expect((await clock.transactionTime()).toISOString()).toBe('2026-12-16T09:00:00.000Z');
    clock.advanceMinutes(15);
    expect((await clock.transactionTime()).toISOString()).toBe('2026-12-16T09:15:00.000Z');
  });

  it('hands out copies so callers cannot move it', async () => {
    const clock = new FakeClock('2026-12-16T09:00:00.000Z');
    const t = await clock.transactionTime();
    t.setUTCFullYear(1999);
    expect((await clock.transactionTime()).getUTCFullYear()).toBe(2026);
  });
});
