import { sql, type Kysely } from 'kysely';

/**
 * CAND: candidates (docs/modules/CAND/design.md section 2, docs/database-design.md section 4).
 *
 * - A candidate needs an email or a phone unless it has been anonymised (BR-D-04).
 * - Emails are stored as typed and normalised; phones as typed and as E.164, so two spellings of one
 *   contact compare equal.
 * - A merged candidate stays (so old links resolve) and points at the survivor.
 * - The trigram index makes partial, case-insensitive name search an index scan.
 * - Only the retention role may delete (BR-P-03).
 */
export async function up(db: Kysely<unknown>): Promise<void> {
  await sql`CREATE EXTENSION IF NOT EXISTS pg_trgm`.execute(db);

  await sql`
    CREATE TABLE candidate (
      id uuid PRIMARY KEY,
      full_name text NOT NULL,
      email text,
      email_norm text,
      phone text,
      phone_e164 text,
      merged_into_id uuid REFERENCES candidate (id),
      anonymised_at timestamptz,
      created_by uuid NOT NULL REFERENCES app_user (id),
      created_at timestamptz NOT NULL,
      updated_at timestamptz NOT NULL,
      version integer NOT NULL DEFAULT 1,
      CONSTRAINT candidate_name_length CHECK (char_length(full_name) BETWEEN 1 AND 200),
      CONSTRAINT candidate_has_contact CHECK (
        anonymised_at IS NOT NULL OR email_norm IS NOT NULL OR phone_e164 IS NOT NULL
      ),
      CONSTRAINT candidate_not_merged_into_self CHECK (
        merged_into_id IS NULL OR merged_into_id <> id
      )
    )
  `.execute(db);

  await sql`CREATE INDEX candidate_email_norm_idx ON candidate (email_norm)`.execute(db);
  await sql`CREATE INDEX candidate_phone_e164_idx ON candidate (phone_e164)`.execute(db);
  await sql`
    CREATE INDEX candidate_name_trgm_idx ON candidate USING gin (lower(full_name) gin_trgm_ops)
  `.execute(db);
  await sql`CREATE INDEX candidate_merged_into_idx ON candidate (merged_into_id)
    WHERE merged_into_id IS NOT NULL`.execute(db);

  await sql`GRANT SELECT, INSERT, UPDATE ON candidate TO ta_app`.execute(db);
  await sql`GRANT SELECT, DELETE ON candidate TO ta_retention`.execute(db);
}
