import { randomBytes } from 'node:crypto';
import pg from 'pg';

/**
 * Test database support. One migrated template database is built once per run (global-setup.ts);
 * each test file clones it, so files run in parallel against clean schemas. Integration tests use a
 * real PostgreSQL, never a mock (docs/testing-strategy.md section 1).
 */

export const TEMPLATE_DB = 'ta_test_template';

// Local development passwords from db/roles.sql's dev bootstrap (db/init/01-roles.sh). Test-only values.
const ROLE_PASSWORDS = {
  ta_migrator: 'ta_dev_migrator',
  ta_app: 'ta_dev_app',
  ta_retention: 'ta_dev_retention',
} as const;

export type TestRole = keyof typeof ROLE_PASSWORDS;

export function adminUrl(): string {
  return (
    process.env.TEST_ADMIN_URL ?? 'postgres://postgres:ta_dev_admin_only@127.0.0.1:55432/postgres'
  );
}

export function urlFor(role: TestRole, database: string): string {
  const url = new URL(adminUrl());
  url.username = role;
  url.password = ROLE_PASSWORDS[role];
  url.pathname = `/${database}`;
  return url.toString();
}

export function adminUrlFor(database: string): string {
  const url = new URL(adminUrl());
  url.pathname = `/${database}`;
  return url.toString();
}

export interface TestDb {
  readonly name: string;
  readonly appUrl: string;
  readonly migratorUrl: string;
  readonly retentionUrl: string;
  readonly adminUrl: string;
  destroy(): Promise<void>;
}

/** Creates a throw-away database cloned from the migrated template. */
export async function createTestDb(): Promise<TestDb> {
  const name = `ta_test_${process.pid}_${randomBytes(4).toString('hex')}`;
  const admin = new pg.Client({ connectionString: adminUrl() });
  await admin.connect();
  try {
    await admin.query(`CREATE DATABASE "${name}" TEMPLATE "${TEMPLATE_DB}" OWNER ta_migrator`);
  } finally {
    await admin.end();
  }
  return {
    name,
    appUrl: urlFor('ta_app', name),
    migratorUrl: urlFor('ta_migrator', name),
    retentionUrl: urlFor('ta_retention', name),
    adminUrl: adminUrlFor(name),
    async destroy() {
      const client = new pg.Client({ connectionString: adminUrl() });
      await client.connect();
      try {
        await client.query(`DROP DATABASE IF EXISTS "${name}" WITH (FORCE)`);
      } finally {
        await client.end();
      }
    },
  };
}
