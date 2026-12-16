import type { ColumnType } from 'kysely';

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

export interface Database {
  idempotency_record: IdempotencyRecordTable;
  worker_heartbeat: WorkerHeartbeatTable;
}
