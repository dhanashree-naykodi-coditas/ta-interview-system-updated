import { createHash } from 'node:crypto';
import type { Db } from './db.js';
import { AppError } from './errors.js';
import type { TxContext, UnitOfWork } from './unit-of-work.js';

/**
 * Idempotency for every state-changing request (SC-5, docs/api-specification.md section 1).
 *
 * The key row is inserted in the same transaction as the action. A concurrent duplicate waits on the
 * key's unique index and, once the first transaction commits, replays its stored response; if the
 * first rolls back, the duplicate runs the action itself. Only successful responses are stored, so a
 * failed attempt can be retried with the same key. Keys expire after 24 hours.
 */

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
export const IDEMPOTENCY_TTL_HOURS = 24;

export function parseIdempotencyKey(header: string | undefined): string {
  if (header === undefined || header === '') {
    throw new AppError('idempotency_key_required', 'The Idempotency-Key header is required.');
  }
  if (!UUID.test(header)) {
    throw new AppError('idempotency_key_required', 'The Idempotency-Key header must be a UUID.');
  }
  return header.toLowerCase();
}

function canonical(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonical).join(',')}]`;
  if (value !== null && typeof value === 'object') {
    const entries = Object.entries(value as Record<string, unknown>)
      .filter(([, v]) => v !== undefined)
      .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
    return `{${entries.map(([k, v]) => `${JSON.stringify(k)}:${canonical(v)}`).join(',')}}`;
  }
  return JSON.stringify(value) ?? 'null';
}

/** Fingerprint of a request, so a reused key with a different request can be told apart. */
export function hashRequest(method: string, path: string, body: unknown): string {
  return createHash('sha256')
    .update(`${method}\n${path}\n${canonical(body)}`)
    .digest('hex');
}

export interface IdempotentResult {
  readonly status: number;
  readonly body: unknown;
}

export interface IdempotencyInput {
  readonly userId: string;
  readonly key: string;
  readonly endpoint: string;
  readonly requestHash: string;
}

export async function runIdempotent(
  uow: UnitOfWork,
  input: IdempotencyInput,
  handler: (context: TxContext) => Promise<IdempotentResult>,
): Promise<{ result: IdempotentResult; replayed: boolean }> {
  return uow.run(async (context) => {
    const { trx, now } = context;
    const inserted = await trx
      .insertInto('idempotency_record')
      .values({
        user_id: input.userId,
        key: input.key,
        endpoint: input.endpoint,
        request_hash: input.requestHash,
        created_at: now,
      })
      .onConflict((oc) => oc.columns(['user_id', 'key']).doNothing())
      .returning('key')
      .executeTakeFirst();

    if (inserted) {
      const result = await handler(context);
      await trx
        .updateTable('idempotency_record')
        .set({ status_code: result.status, response: JSON.stringify(result.body) })
        .where('user_id', '=', input.userId)
        .where('key', '=', input.key)
        .execute();
      return { result, replayed: false };
    }

    const existing = await trx
      .selectFrom('idempotency_record')
      .select(['request_hash', 'status_code', 'response'])
      .where('user_id', '=', input.userId)
      .where('key', '=', input.key)
      .executeTakeFirstOrThrow();
    if (existing.request_hash !== input.requestHash) {
      throw new AppError(
        'idempotency_key_reused',
        'This Idempotency-Key was already used for a different request.',
      );
    }
    if (existing.status_code === null) {
      // Unreachable while the key row and its response commit together; fail safe, not silent.
      throw new AppError('internal_error', 'The stored response is missing.');
    }
    return {
      result: { status: existing.status_code, body: existing.response },
      replayed: true,
    };
  });
}

/** Retention job (ta_retention role): removes keys older than 24 hours; returns how many. */
export async function purgeExpiredIdempotency(retentionDb: Db, now: Date): Promise<number> {
  const cutoff = new Date(now.getTime() - IDEMPOTENCY_TTL_HOURS * 3_600_000);
  const result = await retentionDb
    .deleteFrom('idempotency_record')
    .where('created_at', '<', cutoff)
    .executeTakeFirst();
  return Number(result.numDeletedRows);
}
