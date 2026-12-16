import { sql, type Transaction } from 'kysely';
import type { Database } from './schema.js';

/**
 * The single source of business time (RV-G4-09, docs/architecture.md section 6).
 *
 * Time comes from the database, read once at the start of a transaction, and the application passes
 * that value into every statement. Business times are never taken from a SQL `DEFAULT now()` or from
 * the application server's own clock, so every action in a transaction agrees on "now" and tests can
 * replace the clock.
 */
export interface Clock {
  transactionTime(trx: Transaction<Database>): Promise<Date>;
}

export class DbClock implements Clock {
  async transactionTime(trx: Transaction<Database>): Promise<Date> {
    // now() is the transaction's start time, so repeated reads in one transaction are identical.
    const { rows } = await sql<{ now: Date }>`select now() as now`.execute(trx);
    const row = rows[0];
    if (!row) throw new Error('The database returned no time');
    return row.now;
  }
}
