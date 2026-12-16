import { sql, type Kysely } from 'kysely';

/**
 * NOT: push subscriptions, alerts and their deliveries (docs/modules/NOT/design.md section 2). The
 * unique alert key (visit, effective end) is what makes the worker safe to run twice and to restart:
 * the same overrun can never create two alerts, while a new end after an extension can.
 */
export async function up(db: Kysely<unknown>): Promise<void> {
  await sql`
    CREATE TABLE push_subscription (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      user_id uuid NOT NULL REFERENCES app_user (id),
      endpoint text NOT NULL UNIQUE,
      p256dh text NOT NULL,
      auth text NOT NULL,
      label text NOT NULL,
      status text NOT NULL DEFAULT 'active',
      created_at timestamptz NOT NULL,
      last_success_at timestamptz,
      last_failure_at timestamptz,
      CONSTRAINT push_subscription_status CHECK (status IN ('active', 'expired', 'revoked')),
      CONSTRAINT push_subscription_endpoint_length CHECK (char_length(endpoint) <= 2048)
    )
  `.execute(db);
  await sql`CREATE INDEX push_subscription_user_idx ON push_subscription (user_id, status)`.execute(
    db,
  );

  await sql`
    CREATE TABLE alert (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      interview_id uuid NOT NULL REFERENCES interview (id),
      visit_id uuid NOT NULL REFERENCES visit (id),
      effective_end timestamptz NOT NULL,
      state text NOT NULL,
      recipient_mode text NOT NULL,
      created_at timestamptz NOT NULL,
      resolved_at timestamptz,
      acknowledged_by uuid REFERENCES app_user (id),
      acknowledged_at timestamptz,
      CONSTRAINT alert_unique_per_end UNIQUE (visit_id, effective_end),
      CONSTRAINT alert_state CHECK (state IN ('pending', 'sent', 'failed', 'no_subscribers', 'suppressed')),
      CONSTRAINT alert_mode CHECK (recipient_mode IN ('assigned', 'all', 'fallback'))
    )
  `.execute(db);
  await sql`CREATE INDEX alert_state_idx ON alert (state)`.execute(db);
  await sql`CREATE INDEX alert_open_idx ON alert (resolved_at, acknowledged_at)`.execute(db);
  await sql`CREATE INDEX alert_interview_idx ON alert (interview_id)`.execute(db);

  await sql`
    CREATE TABLE alert_delivery (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      alert_id uuid NOT NULL REFERENCES alert (id),
      subscription_id uuid REFERENCES push_subscription (id) ON DELETE SET NULL,
      user_id uuid NOT NULL REFERENCES app_user (id),
      state text NOT NULL DEFAULT 'pending',
      attempts integer NOT NULL DEFAULT 0,
      next_attempt_at timestamptz NOT NULL,
      lease_until timestamptz,
      last_status integer,
      last_error text,
      sent_at timestamptz,
      created_at timestamptz NOT NULL,
      CONSTRAINT alert_delivery_state CHECK (state IN ('pending', 'sending', 'sent', 'failed', 'gone', 'cancelled'))
    )
  `.execute(db);
  await sql`CREATE INDEX alert_delivery_due_idx ON alert_delivery (next_attempt_at) WHERE state = 'pending'`.execute(
    db,
  );
  await sql`CREATE INDEX alert_delivery_alert_idx ON alert_delivery (alert_id)`.execute(db);

  await sql`GRANT SELECT, INSERT, UPDATE, DELETE ON push_subscription TO ta_app`.execute(db);
  await sql`GRANT SELECT, INSERT, UPDATE ON alert, alert_delivery TO ta_app`.execute(db);
  await sql`GRANT SELECT, DELETE ON alert, alert_delivery TO ta_retention`.execute(db);
}
