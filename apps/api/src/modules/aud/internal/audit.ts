import { sql, type Transaction } from 'kysely';
import {
  AUDIT_ACTIONS,
  type AuditAction,
  type AuditPage,
  type AuditQuery,
  type AuditRecordView,
} from '@ta/contracts';
import type { Db } from '../../../platform/db.js';
import { getRequestContext } from '../../../platform/request-context.js';
import type { Database } from '../../../platform/schema.js';
import { limitValues, scrubValues } from './limits.js';

/** The part of a unit of work that `record` needs: the transaction and its one clock reading. */
export interface AuditContext {
  readonly trx: Transaction<Database>;
  readonly now: Date;
}

/** Who acted, when it is not the signed-in user of the current request (operator tool, worker). */
export interface AuditActor {
  readonly type: 'user' | 'operator' | 'system';
  readonly id?: string | null;
  readonly label: string;
}

export interface AuditEvent {
  readonly action: AuditAction;
  readonly targetType: string;
  readonly targetId: string;
  readonly before?: Record<string, unknown>;
  readonly after?: Record<string, unknown>;
  readonly reason?: string;
  readonly actor?: AuditActor;
}

const KNOWN_ACTIONS: ReadonlySet<string> = new Set(AUDIT_ACTIONS);

function actorFor(event: AuditEvent): AuditActor {
  if (event.actor) return event.actor;
  const signedIn = getRequestContext()?.actor;
  if (signedIn) return { type: 'user', id: signedIn.userId, label: signedIn.username };
  throw new Error(
    `Audit "${event.action}": no actor. Name one (operator or system) when no user is signed in.`,
  );
}

/**
 * Writes one audit row inside the caller's transaction, so the change and its record commit or
 * roll back together (FR-AUD-01). It does not decide whether something should be audited; callers
 * do, from the catalogue.
 */
export async function record(context: AuditContext, event: AuditEvent): Promise<void> {
  if (!KNOWN_ACTIONS.has(event.action)) {
    throw new Error(`Audit action "${event.action}" is not in the catalogue.`);
  }
  const actor = actorFor(event);
  const request = getRequestContext();
  const json = (value: unknown) =>
    value === undefined ? null : JSON.stringify(limitValues(value));
  await context.trx
    .insertInto('audit_record')
    .values({
      occurred_at: context.now,
      actor_type: actor.type,
      actor_id: actor.id ?? null,
      actor_label: actor.label,
      action: event.action,
      target_type: event.targetType,
      target_id: event.targetId,
      before: json(event.before),
      after: json(event.after),
      reason: event.reason ?? null,
      request_id: request?.requestId ?? null,
      ip: request?.ip ?? null,
      scrubbed_at: null,
    })
    .execute();
}

/** Browse the trail, newest first, filtered and paged by cursor (FR-AUD-04). */
export async function searchAudit(db: Db, query: AuditQuery): Promise<AuditPage> {
  let select = db.selectFrom('audit_record').selectAll();
  if (query.actorId) select = select.where('actor_id', '=', query.actorId);
  if (query.action) select = select.where('action', '=', query.action);
  if (query.targetType) select = select.where('target_type', '=', query.targetType);
  if (query.targetId) select = select.where('target_id', '=', query.targetId);
  if (query.from) select = select.where('occurred_at', '>=', query.from);
  if (query.to) select = select.where('occurred_at', '<=', query.to);
  if (query.cursor) select = select.where('id', '<', query.cursor);

  // One extra row says whether another page exists without a second count query.
  const found = await select
    .orderBy('id', 'desc')
    .limit(query.limit + 1)
    .execute();
  const page = found.slice(0, query.limit);
  const items: AuditRecordView[] = page.map((row) => ({
    id: row.id,
    occurredAt: row.occurred_at.toISOString(),
    actorType: row.actor_type,
    actorLabel: row.actor_label,
    action: row.action,
    targetType: row.target_type,
    targetId: row.target_id,
    before: row.before ?? null,
    after: row.after ?? null,
    reason: row.reason,
    requestId: row.request_id,
  }));
  const last = page.at(-1);
  return { items, nextCursor: found.length > query.limit && last ? last.id : null };
}

/** Deletes rows older than the retention cutoff. Called only through the retention role (BR-P-03). */
export async function purgeOlderThan(retentionDb: Db, cutoff: Date): Promise<number> {
  const result = await retentionDb
    .deleteFrom('audit_record')
    .where('occurred_at', '<', cutoff)
    .executeTakeFirst();
  return Number(result.numDeletedRows);
}

/**
 * Replaces personal values in one target's before/after documents and marks the rows. The row
 * itself stays, so the trail still says that something happened and who did it. Returns how many
 * rows changed. Called only through the retention role (erasure, FR-PRIV-03).
 */
export async function scrubPersonalValues(
  retentionDb: Db,
  targetType: string,
  targetId: string,
): Promise<number> {
  return retentionDb.transaction().execute(async (trx) => {
    const rows = await trx
      .selectFrom('audit_record')
      .select(['id', 'before', 'after'])
      .where('target_type', '=', targetType)
      .where('target_id', '=', targetId)
      .where('scrubbed_at', 'is', null)
      .forUpdate()
      .execute();
    for (const row of rows) {
      await trx
        .updateTable('audit_record')
        .set({
          before: row.before === null ? null : JSON.stringify(scrubValues(row.before)),
          after: row.after === null ? null : JSON.stringify(scrubValues(row.after)),
          scrubbed_at: sql<Date>`now()`,
        })
        .where('id', '=', row.id)
        .execute();
    }
    return rows.length;
  });
}
