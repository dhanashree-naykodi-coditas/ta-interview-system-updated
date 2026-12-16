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

export interface RetentionRunTable {
  id: string;
  started_at: Timestamp;
  finished_at: Timestamp | null;
  outcome: 'running' | 'ok' | 'partial' | 'failed';
  counts: Generated<Record<string, number>>;
  error: string | null;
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

type Nullable<T> = ColumnType<T | null, T | null | undefined, T | null>;

export interface CandidateTable {
  id: string;
  full_name: string;
  email: string | null;
  email_norm: string | null;
  phone: string | null;
  phone_e164: string | null;
  merged_into_id: Nullable<string>;
  anonymised_at: Nullable<Date>;
  created_by: string;
  created_at: Timestamp;
  updated_at: Timestamp;
  version: Generated<number>;
}

export interface InterviewerTable {
  id: string;
  name: string;
  email: string | null;
  active: Generated<boolean>;
  created_at: Timestamp;
  updated_at: Timestamp;
  version: Generated<number>;
}

export interface InterviewTable {
  id: string;
  candidate_id: string;
  interviewer_id: string;
  assigned_ta_id: string | null;
  scheduled_start: Timestamp;
  scheduled_duration_min: number;
  effective_end: Timestamp;
  status: Generated<'scheduled' | 'cancelled' | 'rescheduled'>;
  cancel_reason: Nullable<string>;
  reschedule_reason: Nullable<string>;
  rescheduled_from_id: Nullable<string>;
  rescheduled_to_id: Nullable<string>;
  round: string | null;
  location: string | null;
  notes: string | null;
  past_reason: string | null;
  created_by: string;
  created_at: Timestamp;
  updated_at: Timestamp;
  version: Generated<number>;
}

export interface VisitTable {
  id: string;
  interview_id: string;
  candidate_id: string;
  checked_in_at: Timestamp;
  checked_in_by: string;
  checked_out_at: Nullable<Date>;
  checked_out_by: Nullable<string>;
  notice_shown: Generated<boolean>;
  early_confirmed: Generated<boolean>;
  late_minutes: Generated<number>;
  voided_at: Nullable<Date>;
  voided_by: Nullable<string>;
  void_reason: Nullable<string>;
  created_at: Timestamp;
  version: Generated<number>;
}

export interface VisitCorrectionTable {
  id: string;
  visit_id: string;
  corrected_by: string;
  corrected_at: Timestamp;
  kind: string;
  reason: string;
  before: unknown;
  after: unknown;
}

export interface ExtensionTable {
  id: string;
  interview_id: string;
  seq: number;
  extended_by: string;
  extended_at: Timestamp;
  old_end: Timestamp;
  new_end: Timestamp;
  reason: string | null;
}

export interface PhotoTable {
  visit_id: string;
  content_type: string;
  ciphertext: Buffer;
  nonce: Buffer;
  key_id: string;
  size_bytes: number;
  created_by: string;
  created_at: Timestamp;
  expires_at: Timestamp;
}

export interface PushSubscriptionTable {
  id: Generated<string>;
  user_id: string;
  endpoint: string;
  p256dh: string;
  auth: string;
  label: string;
  status: string;
  created_at: Timestamp;
  last_success_at: Timestamp | null;
  last_failure_at: Timestamp | null;
}

export interface AlertTable {
  id: Generated<string>;
  interview_id: string;
  visit_id: string;
  effective_end: Timestamp;
  state: string;
  recipient_mode: string;
  created_at: Timestamp;
  resolved_at: Timestamp | null;
  acknowledged_by: string | null;
  acknowledged_at: Timestamp | null;
}

export interface AlertDeliveryTable {
  id: Generated<string>;
  alert_id: string;
  subscription_id: string | null;
  user_id: string;
  state: string;
  attempts: number;
  next_attempt_at: Timestamp;
  lease_until: Timestamp | null;
  last_status: number | null;
  last_error: string | null;
  sent_at: Timestamp | null;
  created_at: Timestamp;
}

export interface Database {
  app_user: AppUserTable;
  session: SessionTable;
  setting: SettingTable;
  audit_record: AuditRecordTable;
  idempotency_record: IdempotencyRecordTable;
  worker_heartbeat: WorkerHeartbeatTable;
  retention_run: RetentionRunTable;
  candidate: CandidateTable;
  interviewer: InterviewerTable;
  interview: InterviewTable;
  visit: VisitTable;
  visit_correction: VisitCorrectionTable;
  extension: ExtensionTable;
  photo: PhotoTable;
  push_subscription: PushSubscriptionTable;
  alert: AlertTable;
  alert_delivery: AlertDeliveryTable;
}
