import { sql, type Kysely } from 'kysely';

/**
 * SET: operator-changed settings (docs/modules/SET/design.md section 3). Non-secret values only;
 * constants live in code and secrets in the environment. Rows are never deleted: an unset key
 * means "use the default".
 */
export async function up(db: Kysely<unknown>): Promise<void> {
  await db.schema
    .createTable('setting')
    .addColumn('key', 'text', (col) => col.primaryKey())
    .addColumn('value', 'jsonb', (col) => col.notNull())
    .addColumn('updated_by', 'text', (col) => col.notNull())
    .addColumn('updated_at', 'timestamptz', (col) => col.notNull())
    .execute();

  await sql`GRANT SELECT, INSERT, UPDATE ON setting TO ta_app`.execute(db);
}
