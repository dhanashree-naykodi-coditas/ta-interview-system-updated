import { sql, type Kysely } from 'kysely';

/**
 * INT: interviewers and interviews (docs/modules/INT/design.md section 2, docs/database-design.md
 * section 4). The stored status is only scheduled, cancelled or rescheduled: Expected, IN and OUT are
 * derived from the visit (ADR-0005).
 */
export async function up(db: Kysely<unknown>): Promise<void> {
  await sql`
    CREATE TABLE interviewer (
      id uuid PRIMARY KEY,
      name text NOT NULL,
      email text,
      active boolean NOT NULL DEFAULT true,
      created_at timestamptz NOT NULL,
      updated_at timestamptz NOT NULL,
      version integer NOT NULL DEFAULT 1,
      CONSTRAINT interviewer_name_length CHECK (char_length(name) BETWEEN 1 AND 100)
    )
  `.execute(db);
  await sql`
    CREATE UNIQUE INDEX interviewer_active_name_uq ON interviewer (lower(name)) WHERE active
  `.execute(db);

  await sql`
    CREATE TABLE interview (
      id uuid PRIMARY KEY,
      candidate_id uuid NOT NULL REFERENCES candidate (id),
      interviewer_id uuid NOT NULL REFERENCES interviewer (id),
      assigned_ta_id uuid REFERENCES app_user (id) ON DELETE SET NULL,
      scheduled_start timestamptz NOT NULL,
      scheduled_duration_min integer NOT NULL,
      effective_end timestamptz NOT NULL,
      status text NOT NULL DEFAULT 'scheduled',
      cancel_reason text,
      reschedule_reason text,
      rescheduled_from_id uuid REFERENCES interview (id),
      rescheduled_to_id uuid REFERENCES interview (id),
      round text,
      location text,
      notes text,
      past_reason text,
      created_by uuid NOT NULL REFERENCES app_user (id),
      created_at timestamptz NOT NULL,
      updated_at timestamptz NOT NULL,
      version integer NOT NULL DEFAULT 1,
      CONSTRAINT interview_duration_range CHECK (scheduled_duration_min BETWEEN 5 AND 480),
      CONSTRAINT interview_end_after_start CHECK (effective_end > scheduled_start),
      CONSTRAINT interview_status_values CHECK (status IN ('scheduled', 'cancelled', 'rescheduled')),
      CONSTRAINT interview_cancel_reason CHECK ((status = 'cancelled') = (cancel_reason IS NOT NULL)),
      CONSTRAINT interview_rescheduled_to_status CHECK (
        rescheduled_to_id IS NULL OR status = 'rescheduled'
      ),
      CONSTRAINT interview_text_lengths CHECK (
        (round IS NULL OR char_length(round) <= 100)
        AND (location IS NULL OR char_length(location) <= 100)
        AND (notes IS NULL OR char_length(notes) <= 1000)
      ),
      -- Visits reference (id, candidate_id) so a visit can never name another candidate (RV-G4-10).
      CONSTRAINT interview_id_candidate_uq UNIQUE (id, candidate_id)
    )
  `.execute(db);

  // BR-I-05: the exact same booking twice is one booking.
  await sql`
    CREATE UNIQUE INDEX interview_exact_duplicate_uq
      ON interview (candidate_id, interviewer_id, scheduled_start) WHERE status = 'scheduled'
  `.execute(db);
  await sql`CREATE INDEX interview_start_idx ON interview (scheduled_start)`.execute(db);
  await sql`
    CREATE INDEX interview_interviewer_start_idx ON interview (interviewer_id, scheduled_start)
  `.execute(db);
  await sql`
    CREATE INDEX interview_candidate_start_idx ON interview (candidate_id, scheduled_start)
  `.execute(db);

  await sql`GRANT SELECT, INSERT, UPDATE ON interviewer TO ta_app`.execute(db);
  await sql`GRANT SELECT, INSERT, UPDATE ON interview TO ta_app`.execute(db);
  await sql`GRANT SELECT, DELETE ON interview TO ta_retention`.execute(db);
}
