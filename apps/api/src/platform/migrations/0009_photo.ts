import { sql, type Kysely } from 'kysely';

/**
 * CHK: the optional check-in photo (docs/modules/CHK/design.md section 2). One row per visit, the
 * bytes encrypted by the application, deleted after the retention period. `visit` is the parent:
 * a photo only ever exists for a visit that exists.
 */
export async function up(db: Kysely<unknown>): Promise<void> {
  await sql`
    CREATE TABLE photo (
      visit_id uuid PRIMARY KEY REFERENCES visit (id),
      content_type text NOT NULL,
      ciphertext bytea NOT NULL,
      nonce bytea NOT NULL,
      key_id text NOT NULL,
      size_bytes integer NOT NULL,
      created_by uuid NOT NULL REFERENCES app_user (id),
      created_at timestamptz NOT NULL,
      expires_at timestamptz NOT NULL,
      CONSTRAINT photo_content_type CHECK (content_type = 'image/jpeg'),
      CONSTRAINT photo_size CHECK (size_bytes BETWEEN 1 AND 1048576),
      CONSTRAINT photo_nonce_length CHECK (octet_length(nonce) = 12),
      CONSTRAINT photo_expiry CHECK (expires_at > created_at)
    )
  `.execute(db);
  await sql`CREATE INDEX photo_expires_idx ON photo (expires_at)`.execute(db);
  await sql`GRANT SELECT, INSERT, UPDATE, DELETE ON photo TO ta_app`.execute(db);
  await sql`GRANT SELECT, DELETE ON photo TO ta_retention`.execute(db);
}
