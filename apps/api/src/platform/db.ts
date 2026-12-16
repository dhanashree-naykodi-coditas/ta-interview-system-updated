import { Kysely, PostgresDialect } from 'kysely';
import pg from 'pg';
import type { Database } from './schema.js';

export type Db = Kysely<Database>;

// timestamptz arrives as a JavaScript Date; numeric ids and counts stay strings or numbers as typed.
// `pg` already parses timestamptz to Date, so no extra type parser is needed.

/**
 * Creates the connection pool for one process. The pool is bounded (DB_POOL_MAX: API 10, worker 5)
 * so the app and worker together stay inside the database's connection limit (RV-G4-12).
 */
export function createDb(connectionString: string, poolMax: number): Db {
  return new Kysely<Database>({
    dialect: new PostgresDialect({
      pool: new pg.Pool({
        connectionString,
        max: poolMax,
        idleTimeoutMillis: 30_000,
        connectionTimeoutMillis: 5_000,
      }),
    }),
  });
}
