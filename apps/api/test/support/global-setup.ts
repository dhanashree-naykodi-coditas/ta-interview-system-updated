import pg from 'pg';
import { runMigrations } from '../../src/platform/migrate.js';
import { adminUrl, adminUrlFor, TEMPLATE_DB, urlFor } from './db.js';

/**
 * Builds the migrated template database once per test run. It repeats the statements of
 * db/roles.sql (which uses psql meta-commands and so cannot run from here) so the suite also works
 * against a bare PostgreSQL service container in CI.
 */
export default async function setup(): Promise<void> {
  const admin = new pg.Client({ connectionString: adminUrl() });
  await admin.connect();
  try {
    for (const [role, password] of [
      ['ta_migrator', 'ta_dev_migrator'],
      ['ta_app', 'ta_dev_app'],
      ['ta_retention', 'ta_dev_retention'],
    ] as const) {
      const exists = await admin.query('select 1 from pg_roles where rolname = $1', [role]);
      if (exists.rowCount === 0) {
        await admin.query(`CREATE ROLE ${role} LOGIN PASSWORD '${password}'`);
      }
    }
    await admin.query(`DROP DATABASE IF EXISTS "${TEMPLATE_DB}" WITH (FORCE)`);
    await admin.query(`CREATE DATABASE "${TEMPLATE_DB}" OWNER ta_migrator`);
  } finally {
    await admin.end();
  }

  const template = new pg.Client({ connectionString: adminUrlFor(TEMPLATE_DB) });
  await template.connect();
  try {
    await template.query(`REVOKE ALL ON DATABASE "${TEMPLATE_DB}" FROM PUBLIC`);
    await template.query(
      `GRANT CONNECT ON DATABASE "${TEMPLATE_DB}" TO ta_app, ta_retention, ta_migrator`,
    );
    await template.query('CREATE EXTENSION IF NOT EXISTS pg_trgm');
    await template.query('REVOKE ALL ON SCHEMA public FROM PUBLIC');
    await template.query('ALTER SCHEMA public OWNER TO ta_migrator');
    await template.query('GRANT USAGE ON SCHEMA public TO ta_app, ta_retention');
  } finally {
    await template.end();
  }

  await runMigrations(urlFor('ta_migrator', TEMPLATE_DB));
}
