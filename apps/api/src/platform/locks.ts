import { sql } from 'kysely';
import type { TxContext, UnitOfWork } from './unit-of-work.js';

/**
 * Advisory locks make scheduled work safe if two worker processes ever overlap (ADR-0006). The lock
 * is held for one transaction and released automatically on commit, rollback or a crash, so a dead
 * worker can never leave a lock behind.
 */
export const LOCKS = {
  overrunScan: 1001,
  retention: 1002,
} as const;

export type LockResult<T> = { acquired: true; value: T } | { acquired: false };

/** Runs `work` only if no one else holds the lock; otherwise returns `{ acquired: false }` at once. */
export async function withAdvisoryLock<T>(
  uow: UnitOfWork,
  lockId: number,
  work: (context: TxContext) => Promise<T>,
): Promise<LockResult<T>> {
  return uow.run(async (context) => {
    const { rows } = await sql<{ locked: boolean }>`
      select pg_try_advisory_xact_lock(${lockId}) as locked`.execute(context.trx);
    if (!rows[0]?.locked) return { acquired: false } as const;
    return { acquired: true, value: await work(context) } as const;
  });
}
