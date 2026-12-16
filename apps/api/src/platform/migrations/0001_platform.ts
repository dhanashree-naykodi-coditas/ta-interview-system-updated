import { sql, type Kysely } from 'kysely';

/**
 * Platform tables (docs/database-design.md sections 4 and 7).
 *
 * - idempotency_record: one row per (user, Idempotency-Key); the response is replayed on a retry (SC-5).
 * - worker_heartbeat: the worker writes it each tick; /readyz reads it (docs/architecture.md section 9).
 *
 * Rights follow the three-role model: ta_app writes but never deletes; ta_retention is the only
 * role that purges expired rows. Migrations only add (expand, then contract).
 */
export async function up(db: Kysely<unknown>): Promise<void> {
  await db.schema
    .createTable('idempotency_record')
    .addColumn('user_id', 'uuid', (col) => col.notNull())
    .addColumn('key', 'uuid', (col) => col.notNull())
    .addColumn('endpoint', 'text', (col) => col.notNull())
    .addColumn('request_hash', 'text', (col) => col.notNull())
    .addColumn('status_code', 'integer')
    .addColumn('response', 'jsonb')
    .addColumn('created_at', 'timestamptz', (col) => col.notNull())
    .addPrimaryKeyConstraint('idempotency_record_pk', ['user_id', 'key'])
    .execute();

  await db.schema
    .createIndex('idempotency_record_created_at_idx')
    .on('idempotency_record')
    .column('created_at')
    .execute();

  await db.schema
    .createTable('worker_heartbeat')
    .addColumn('name', 'text', (col) => col.primaryKey())
    .addColumn('last_seen_at', 'timestamptz', (col) => col.notNull())
    .execute();

  await sql`GRANT SELECT, INSERT, UPDATE ON idempotency_record TO ta_app`.execute(db);
  await sql`GRANT SELECT, DELETE ON idempotency_record TO ta_retention`.execute(db);
  await sql`GRANT SELECT, INSERT, UPDATE ON worker_heartbeat TO ta_app`.execute(db);
}
