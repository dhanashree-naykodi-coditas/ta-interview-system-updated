import type { ColumnType, Generated } from 'kysely';

/**
 * Typed view of the tables the platform owns. Each module adds its own tables here as it is built
 * (a table is read and written only by its owning module, docs/architecture.md section 3).
 */

type Timestamp = ColumnType<Date, Date, Date>;

export interface IdempotencyRecordTable {
  user_id: string;
  key: string;
  endpoint: string;
  request_hash: string;
  status_code: number | null;
  response: unknown;
  created_at: Timestamp;
}

export interface WorkerHeartbeatTable {
  name: string;
  last_seen_at: Timestamp;
}

export interface AuditRecordTable {
  id: Generated<string>;
  occurred_at: Timestamp;
  actor_type: 'user' | 'operator' | 'system';
  actor_id: string | null;
  actor_label: string;
  action: string;
  target_type: string;
  target_id: string;
  before: unknown;
  after: unknown;
  reason: string | null;
  request_id: string | null;
  ip: string | null;
  scrubbed_at: ColumnType<Date | null, Date | null | undefined, Date | null>;
}

export interface SettingTable {
  key: string;
  value: unknown;
  updated_by: string;
  updated_at: Timestamp;
}

export interface AppUserTable {
  id: string;
  username: string;
  display_name: string;
  password_hash: string;
  must_change_password: boolean;
  active: boolean;
  failed_attempts: number;
  locked_until: Date | null;
  last_login_at: Date | null;
  password_changed_at: Timestamp;
  created_at: Timestamp;
  deactivated_at: Date | null;
  version: number;
}

export interface SessionTable {
  id: Buffer;
  user_id: string;
  csrf_token: string;
  created_at: Timestamp;
  last_activity_at: Timestamp;
  idle_expires_at: Timestamp;
  absolute_expires_at: Timestamp;
  revoked_at: ColumnType<Date | null, Date | null | undefined, Date | null>;
  ip: string | null;
  user_agent: string | null;
}

export interface Database {
  app_user: AppUserTable;
  session: SessionTable;
  setting: SettingTable;
  audit_record: AuditRecordTable;
  idempotency_record: IdempotencyRecordTable;
  worker_heartbeat: WorkerHeartbeatTable;
}
