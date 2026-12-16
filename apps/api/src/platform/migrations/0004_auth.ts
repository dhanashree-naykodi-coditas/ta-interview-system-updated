import { sql, type Kysely } from 'kysely';

/**
 * AUTH: accounts and sessions (docs/modules/AUTH/design.md section 2).
 *
 * - app_user: one row per account. Names are unique ignoring case. Lockout state lives here.
 * - session: keyed by the SHA-256 of the cookie token, so a copy of the database does not yield
 *   usable sessions. Rows are not deleted by the application role; the retention role removes
 *   sessions seven days after they end.
 */
export async function up(db: Kysely<unknown>): Promise<void> {
  await db.schema
    .createTable('app_user')
    .addColumn('id', 'uuid', (col) => col.primaryKey())
    .addColumn('username', 'text', (col) => col.notNull())
    .addColumn('display_name', 'text', (col) => col.notNull())
    .addColumn('password_hash', 'text', (col) => col.notNull())
    .addColumn('must_change_password', 'boolean', (col) => col.notNull().defaultTo(true))
    .addColumn('active', 'boolean', (col) => col.notNull().defaultTo(true))
    .addColumn('failed_attempts', 'integer', (col) => col.notNull().defaultTo(0))
    .addColumn('locked_until', 'timestamptz')
    .addColumn('last_login_at', 'timestamptz')
    .addColumn('password_changed_at', 'timestamptz', (col) => col.notNull())
    .addColumn('created_at', 'timestamptz', (col) => col.notNull())
    .addColumn('deactivated_at', 'timestamptz')
    .addColumn('version', 'integer', (col) => col.notNull().defaultTo(1))
    .execute();

  await sql`CREATE UNIQUE INDEX app_user_username_lower_uq ON app_user (lower(username))`.execute(
    db,
  );

  await db.schema
    .createTable('session')
    .addColumn('id', 'bytea', (col) => col.primaryKey())
    .addColumn('user_id', 'uuid', (col) => col.notNull().references('app_user.id'))
    .addColumn('csrf_token', 'text', (col) => col.notNull())
    .addColumn('created_at', 'timestamptz', (col) => col.notNull())
    .addColumn('last_activity_at', 'timestamptz', (col) => col.notNull())
    .addColumn('idle_expires_at', 'timestamptz', (col) => col.notNull())
    .addColumn('absolute_expires_at', 'timestamptz', (col) => col.notNull())
    .addColumn('revoked_at', 'timestamptz')
    .addColumn('ip', sql`inet`)
    .addColumn('user_agent', 'text')
    .execute();

  await db.schema.createIndex('session_user_idx').on('session').column('user_id').execute();
  await db.schema
    .createIndex('session_absolute_expires_idx')
    .on('session')
    .column('absolute_expires_at')
    .execute();

  await sql`GRANT SELECT, INSERT, UPDATE ON app_user TO ta_app`.execute(db);
  await sql`GRANT SELECT, INSERT, UPDATE ON session TO ta_app`.execute(db);
  await sql`GRANT SELECT, DELETE ON session TO ta_retention`.execute(db);
}
