import { sql, type Kysely } from 'kysely';

/**
 * VIS: the visit record and its corrections (docs/modules/VIS/design.md section 2). IN and OUT are
 * derived from these rows (ADR-0005). The constraints are the last line of defence for "one live
 * visit per interview" and "one open visit per candidate" (FR-CHK-09, BR-C-02).
 */
export async function up(db: Kysely<unknown>): Promise<void> {
  await sql`
    CREATE TABLE visit (
      id uuid PRIMARY KEY,
      interview_id uuid NOT NULL REFERENCES interview (id),
      candidate_id uuid NOT NULL,
      checked_in_at timestamptz NOT NULL,
      checked_in_by uuid NOT NULL REFERENCES app_user (id),
      checked_out_at timestamptz,
      checked_out_by uuid REFERENCES app_user (id),
      notice_shown boolean NOT NULL DEFAULT false,
      early_confirmed boolean NOT NULL DEFAULT false,
      late_minutes integer NOT NULL DEFAULT 0,
      voided_at timestamptz,
      voided_by uuid REFERENCES app_user (id),
      void_reason text,
      created_at timestamptz NOT NULL,
      version integer NOT NULL DEFAULT 1,
      CONSTRAINT visit_out_after_in CHECK (checked_out_at IS NULL OR checked_out_at >= checked_in_at),
      CONSTRAINT visit_out_by CHECK ((checked_out_at IS NULL) = (checked_out_by IS NULL)),
      CONSTRAINT visit_void_fields CHECK (
        (voided_at IS NULL) = (voided_by IS NULL) AND (voided_at IS NULL) = (void_reason IS NULL)
      ),
      CONSTRAINT visit_late_minutes CHECK (late_minutes >= 0),
      -- The denormalised candidate must be the interview's candidate (RV-G4-10). Deferred so a merge
      -- can repoint the interview and the visit in one transaction.
      CONSTRAINT visit_interview_candidate_fk FOREIGN KEY (interview_id, candidate_id)
        REFERENCES interview (id, candidate_id) DEFERRABLE INITIALLY DEFERRED
    )
  `.execute(db);
  await sql`CREATE UNIQUE INDEX visit_one_live_per_interview_uq ON visit (interview_id) WHERE voided_at IS NULL`.execute(
    db,
  );
  await sql`
    CREATE UNIQUE INDEX visit_one_open_per_candidate_uq
      ON visit (candidate_id) WHERE checked_out_at IS NULL AND voided_at IS NULL
  `.execute(db);
  await sql`CREATE INDEX visit_checked_in_idx ON visit (checked_in_at DESC, id DESC)`.execute(db);
  await sql`CREATE INDEX visit_candidate_idx ON visit (candidate_id, checked_in_at DESC)`.execute(
    db,
  );

  await sql`
    CREATE TABLE visit_correction (
      id uuid PRIMARY KEY,
      visit_id uuid NOT NULL REFERENCES visit (id),
      corrected_by uuid NOT NULL REFERENCES app_user (id),
      corrected_at timestamptz NOT NULL,
      kind text NOT NULL,
      reason text NOT NULL,
      before jsonb NOT NULL,
      after jsonb NOT NULL,
      CONSTRAINT visit_correction_kind CHECK (kind IN ('check_in_time', 'check_out_time', 'reopen', 'void')),
      CONSTRAINT visit_correction_reason CHECK (char_length(reason) BETWEEN 3 AND 500)
    )
  `.execute(db);
  await sql`CREATE INDEX visit_correction_visit_idx ON visit_correction (visit_id)`.execute(db);

  // No DELETE for the application: history cannot be removed through it (FR-HIST-03).
  await sql`GRANT SELECT, INSERT, UPDATE ON visit TO ta_app`.execute(db);
  await sql`GRANT SELECT, INSERT ON visit_correction TO ta_app`.execute(db);
  await sql`GRANT SELECT, DELETE ON visit, visit_correction TO ta_retention`.execute(db);
}
