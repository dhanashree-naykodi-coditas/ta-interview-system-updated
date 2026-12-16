import { sql, type Kysely } from 'kysely';

/**
 * EXT: one row per granted extension (docs/modules/EXT/design.md section 2). The number of rows is
 * the count, and the constraints stop a third extension even if some code path forgot the lock
 * (FR-EXT-03, BR-E-02).
 */
export async function up(db: Kysely<unknown>): Promise<void> {
  await sql`
    CREATE TABLE extension (
      id uuid PRIMARY KEY,
      interview_id uuid NOT NULL REFERENCES interview (id),
      seq smallint NOT NULL,
      extended_by uuid NOT NULL REFERENCES app_user (id),
      extended_at timestamptz NOT NULL,
      old_end timestamptz NOT NULL,
      new_end timestamptz NOT NULL,
      reason text,
      CONSTRAINT extension_seq_range CHECK (seq IN (1, 2)),
      CONSTRAINT extension_end_moves_forward CHECK (new_end > old_end),
      CONSTRAINT extension_reason_length CHECK (reason IS NULL OR char_length(reason) <= 200),
      CONSTRAINT extension_interview_seq_uq UNIQUE (interview_id, seq)
    )
  `.execute(db);
  await sql`CREATE INDEX extension_interview_idx ON extension (interview_id)`.execute(db);
  // Rows are only ever added; the retention role removes them with the interview.
  await sql`GRANT SELECT, INSERT ON extension TO ta_app`.execute(db);
  await sql`GRANT SELECT, DELETE ON extension TO ta_retention`.execute(db);
}
