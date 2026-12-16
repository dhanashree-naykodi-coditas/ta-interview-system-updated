import type { Db } from '../../../platform/db.js';
import { AppError } from '../../../platform/errors.js';
import { getRequestContext, type Actor } from '../../../platform/request-context.js';
import type { TxContext } from '../../../platform/unit-of-work.js';
import { record } from '../../aud/index.js';
import type { SettingsService } from '../../set/index.js';
import type { VisitLifecycleHandler, VisitService } from '../../vis/index.js';
import { MAX_PHOTO_BYTES, validateJpeg } from './jpeg.js';
import { open, seal } from './photo-crypto.js';
import type { PhotoKey } from './photo-keys.js';

const DAY_MS = 86_400_000;

export interface PhotoServiceDeps {
  readonly db: Db;
  readonly visits: VisitService;
  readonly settings: SettingsService;
  /** First key encrypts; all keys decrypt. Empty switches photos off (check-in never depends on them). */
  readonly keys: readonly PhotoKey[];
}

const userActor = (actor: Actor) => ({
  type: 'user' as const,
  id: actor.userId,
  label: actor.username,
});

/**
 * The optional check-in photo (docs/modules/CHK/design.md sections 2, 3 and 5). It is a visual aid
 * for the TA, kept 7 days, encrypted at rest, never matched or analysed. Every failure here leaves the
 * check-in untouched because the photo is a separate step after the check-in exists (ADR-0010).
 */
export class PhotoService {
  constructor(private readonly deps: PhotoServiceDeps) {}

  get enabled(): boolean {
    return this.deps.keys.length > 0;
  }

  async putPhoto(ctx: TxContext, actor: Actor, visitId: string, bytes: Buffer): Promise<void> {
    if (!this.enabled) throw new AppError('not_ready', 'Photos are not set up on this server.');
    if (bytes.length > MAX_PHOTO_BYTES) {
      throw new AppError('payload_too_large', 'The photo is larger than 1 MB.');
    }
    const visit = await this.deps.visits.getVisitForUpdate(ctx.trx, visitId);
    if (!visit) throw new AppError('not_found', 'There is no such visit.');
    if (visit.voidedAt || visit.checkedOutAt) {
      throw new AppError('invalid_state', 'A photo can only be added while the candidate is IN.');
    }
    if (!visit.noticeShown) {
      throw new AppError(
        'notice_not_shown',
        'The photo notice was not shown at check-in, so no photo can be added.',
      );
    }
    validateJpeg(bytes);
    const days = await this.deps.settings.get('retention_photo_days');
    const sealed = seal(bytes, visitId, this.deps.keys);
    const values = {
      content_type: 'image/jpeg',
      ciphertext: sealed.ciphertext,
      nonce: sealed.nonce,
      key_id: sealed.keyId,
      size_bytes: bytes.length,
      created_by: actor.userId,
      created_at: ctx.now,
      expires_at: new Date(ctx.now.getTime() + days * DAY_MS),
    };
    await ctx.trx
      .insertInto('photo')
      .values({ visit_id: visitId, ...values })
      .onConflict((oc) => oc.column('visit_id').doUpdateSet(values))
      .execute();
    await record(ctx, {
      action: 'photo.uploaded',
      targetType: 'visit',
      targetId: visitId,
      after: { sizeBytes: bytes.length, expiresAt: values.expires_at.toISOString() },
      actor: userActor(actor),
    });
  }

  /** The photo bytes; every view is audited, and an expired or missing photo is a plain 404. */
  async getPhoto(ctx: TxContext, actor: Actor, visitId: string): Promise<Buffer> {
    const row = await ctx.trx
      .selectFrom('photo')
      .selectAll()
      .where('visit_id', '=', visitId)
      .executeTakeFirst();
    if (!row || row.expires_at <= ctx.now) {
      throw new AppError('not_found', 'There is no photo for this visit.');
    }
    const bytes = open(row, visitId, this.deps.keys);
    await record(ctx, {
      action: 'photo.viewed',
      targetType: 'visit',
      targetId: visitId,
      actor: userActor(actor),
    });
    return bytes;
  }

  /** Removes the photo if there is one; returns whether it did. */
  async deletePhoto(
    ctx: TxContext,
    actor: { type: 'user' | 'operator' | 'system'; id?: string | null; label: string },
    visitId: string,
    reason: string,
  ): Promise<boolean> {
    const removed = await ctx.trx
      .deleteFrom('photo')
      .where('visit_id', '=', visitId)
      .executeTakeFirst();
    if (Number(removed.numDeletedRows) === 0) return false;
    await record(ctx, {
      action: 'photo.deleted',
      targetType: 'visit',
      targetId: visitId,
      reason,
      actor,
    });
    return true;
  }

  /** The VIS port: a voided check-in loses its photo in the same transaction (EC-CHK-08). */
  lifecycleHandler(): VisitLifecycleHandler {
    return {
      onVoided: async (ctx, visit) => {
        const actor = getRequestContext()?.actor;
        await this.deletePhoto(
          ctx,
          actor
            ? { type: 'user', id: actor.userId, label: actor.username }
            : { type: 'system', label: 'void' },
          visit.id,
          'Check-in voided',
        );
      },
    };
  }

  /** Which of these visits have a photo, for the access export (the bytes are never exported). */
  async existsFor(visitIds: readonly string[]): Promise<Set<string>> {
    if (visitIds.length === 0) return new Set();
    const rows = await this.deps.db
      .selectFrom('photo')
      .select('visit_id')
      .where('visit_id', 'in', [...visitIds])
      .execute();
    return new Set(rows.map((r) => r.visit_id));
  }

  /** Erasure: every photo of the candidate's visits. */
  async deleteForCandidate(
    ctx: TxContext,
    actor: Actor,
    candidateId: string,
    reason: string,
  ): Promise<number> {
    const ids = await this.deps.visits.visitIdsForCandidate(ctx.trx, candidateId);
    let removed = 0;
    for (const id of ids) {
      if (await this.deletePhoto(ctx, userActor(actor), id, reason)) removed += 1;
    }
    return removed;
  }

  /**
   * Retention (run by PRIV with the retention role): expired photos go, except one whose visit is
   * still open, which is kept until the candidate leaves (EC-PRV-02). Each deletion is audited.
   */
  async purgeExpired(retentionDb: Db, now: Date): Promise<{ deleted: number }> {
    const due = await retentionDb
      .selectFrom('photo')
      .select('visit_id')
      .where('expires_at', '<=', now)
      .execute();
    if (due.length === 0) return { deleted: 0 };
    const closed = await this.deps.visits.closedAmong(due.map((d) => d.visit_id));
    const doomed = due.map((d) => d.visit_id).filter((id) => closed.has(id));
    if (doomed.length === 0) return { deleted: 0 };
    return retentionDb.transaction().execute(async (trx) => {
      await trx.deleteFrom('photo').where('visit_id', 'in', doomed).execute();
      for (const id of doomed) {
        await record(
          { trx, now },
          {
            action: 'photo.expired',
            targetType: 'visit',
            targetId: id,
            actor: { type: 'system', label: 'retention' },
          },
        );
      }
      return { deleted: doomed.length };
    });
  }
}
