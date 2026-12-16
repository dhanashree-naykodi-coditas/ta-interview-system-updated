import { sql, type Kysely } from 'kysely';

/**
 * RV-M5-02: the retention role needs to delete candidates, not to read their contact details.
 * Migration 0005 gave it table-level SELECT; this narrows it to the columns a delete and its
 * checks use (the id, and the dates and links that say whether a record may go).
 */
export async function up(db: Kysely<unknown>): Promise<void> {
  await sql`REVOKE SELECT ON candidate FROM ta_retention`.execute(db);
  await sql`
    GRANT SELECT (id, created_at, merged_into_id, anonymised_at) ON candidate TO ta_retention
  `.execute(db);
}
