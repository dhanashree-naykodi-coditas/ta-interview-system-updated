import { Kysely, PostgresDialect } from 'kysely';
import { Migrator } from 'kysely/migration';
import pg from 'pg';
import { migrations } from './migrations/index.js';

/**
 * Applies all pending migrations as ta_migrator and returns the names applied. Run as a separate
 * deploy step before the new application version starts (docs/architecture.md section 14); the
 * API and worker never run it themselves and never hold schema rights.
 */
export async function runMigrations(migratorUrl: string): Promise<string[]> {
  const db = new Kysely<unknown>({
    dialect: new PostgresDialect({ pool: new pg.Pool({ connectionString: migratorUrl, max: 1 }) }),
  });
  try {
    const migrator = new Migrator({ db, provider: { getMigrations: async () => migrations } });
    const { error, results } = await migrator.migrateToLatest();
    const failed = results?.find((r) => r.status === 'Error');
    if (error || failed) {
      const name = failed?.migrationName ?? 'unknown';
      throw new Error(`Migration ${name} failed`, { cause: error });
    }
    return (results ?? []).filter((r) => r.status === 'Success').map((r) => r.migrationName);
  } finally {
    await db.destroy();
  }
}
