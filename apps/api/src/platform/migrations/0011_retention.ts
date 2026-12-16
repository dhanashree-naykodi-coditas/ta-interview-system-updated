import { sql, type Kysely } from 'kysely';

/**
 * PRIV: one row per daily retention run (docs/modules/PRIV/design.md section 2). It holds counts and
 * short step names only, never personal data. The application role writes it; the retention role
 * deletes other modules' rows and has no need to touch this table.
 */
export async function up(db: Kysely<unknown>): Promise<void> {
  await sql`
    CREATE TABLE retention_run (
      id uuid PRIMARY KEY,
      started_at timestamptz NOT NULL,
      finished_at timestamptz,
      outcome text NOT NULL,
      counts jsonb NOT NULL DEFAULT '{}'::jsonb,
      error text,
      CONSTRAINT retention_run_outcome CHECK (outcome IN ('running', 'ok', 'partial', 'failed'))
    )
  `.execute(db);
  await sql`CREATE INDEX retention_run_started_idx ON retention_run (started_at DESC)`.execute(db);
  await sql`GRANT SELECT, INSERT, UPDATE ON retention_run TO ta_app`.execute(db);
}
