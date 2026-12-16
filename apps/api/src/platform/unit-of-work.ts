import type { Transaction } from 'kysely';
import type { Clock } from './clock.js';
import type { Db } from './db.js';
import { TransactionEvents, type EventBus } from './events.js';
import type { Database } from './schema.js';

/** What a unit of work gets: the transaction, one agreed "now", and a place to collect events. */
export interface TxContext {
  readonly trx: Transaction<Database>;
  readonly now: Date;
  readonly events: TransactionEvents;
}

/**
 * Runs an action in one database transaction (docs/architecture.md section 7): the action, its
 * audit row and its idempotency record commit or roll back together. Events collected during the
 * work are published after the commit and dropped on rollback.
 */
export class UnitOfWork {
  constructor(
    private readonly db: Db,
    private readonly clock: Clock,
    private readonly bus: EventBus,
  ) {}

  async run<T>(work: (context: TxContext) => Promise<T>): Promise<T> {
    const events = new TransactionEvents();
    let result: T;
    try {
      result = await this.db.transaction().execute(async (trx) => {
        const now = await this.clock.transactionTime(trx);
        return work({ trx, now, events });
      });
    } catch (error) {
      events.discard();
      throw error;
    }
    await events.flushTo(this.bus);
    return result;
  }
}
