import { runMigrations } from '../platform/migrate.js';

// Deploy step: applies pending migrations as ta_migrator, then exits. The API and the worker never
// hold schema rights, so this is the only process that uses DATABASE_URL_MIGRATOR.
const url = process.env.DATABASE_URL_MIGRATOR;
if (!url) {
  console.error('DATABASE_URL_MIGRATOR is required');
  process.exit(1);
}

try {
  const applied = await runMigrations(url);
  console.log(applied.length ? `Applied: ${applied.join(', ')}` : 'Database is up to date');
} catch (error) {
  // The message of a failed migration can quote SQL; print the name and let the operator inspect the database.
  console.error(error instanceof Error ? error.message : 'Migration failed');
  process.exit(1);
}
