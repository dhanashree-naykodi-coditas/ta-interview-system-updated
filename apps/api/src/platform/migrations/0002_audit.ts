import { sql, type Kysely } from 'kysely';

/**
 * AUD: the append-only audit trail (docs/database-design.md section 5, docs/modules/AUD/design.md).
 *
 * Append-only is enforced by grants, not by code: the application role can insert and read but
 * never update or delete. The retention role is the only one that removes rows, and it may change
 * only the personal values (before, after) and the scrubbed_at marker, so an erasure cannot rewrite
 * who did what.
 */
export async function up(db: Kysely<unknown>): Promise<void> {
  await db.schema
    .createTable('audit_record')
    .addColumn('id', 'bigint', (col) => col.generatedAlwaysAsIdentity().primaryKey())
    .addColumn('occurred_at', 'timestamptz', (col) => col.notNull())
    .addColumn('actor_type', 'text', (col) =>
      col.notNull().check(sql`actor_type in ('user', 'operator', 'system')`),
    )
    .addColumn('actor_id', 'text')
    .addColumn('actor_label', 'text', (col) => col.notNull())
    .addColumn('action', 'text', (col) => col.notNull())
    .addColumn('target_type', 'text', (col) => col.notNull())
    .addColumn('target_id', 'text', (col) => col.notNull())
    .addColumn('before', 'jsonb')
    .addColumn('after', 'jsonb')
    .addColumn('reason', 'text')
    .addColumn('request_id', 'text')
    .addColumn('ip', sql`inet`)
    .addColumn('scrubbed_at', 'timestamptz')
    .execute();

  await db.schema
    .createIndex('audit_record_occurred_at_idx')
    .on('audit_record')
    .column('occurred_at')
    .execute();
  await db.schema
    .createIndex('audit_record_target_idx')
    .on('audit_record')
    .columns(['target_type', 'target_id'])
    .execute();
  await db.schema
    .createIndex('audit_record_actor_idx')
    .on('audit_record')
    .columns(['actor_id', 'occurred_at'])
    .execute();

  await sql`GRANT SELECT, INSERT ON audit_record TO ta_app`.execute(db);
  await sql`GRANT USAGE ON SEQUENCE audit_record_id_seq TO ta_app, ta_retention`.execute(db);
  await sql`GRANT SELECT, INSERT, DELETE ON audit_record TO ta_retention`.execute(db);
  await sql`GRANT UPDATE (before, after, scrubbed_at) ON audit_record TO ta_retention`.execute(db);
}
