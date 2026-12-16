import { randomUUID } from 'node:crypto';
import {
  EXTENSION_MINUTES,
  INTERVIEW_OVERLAP_WARNING,
  MAX_EXTENSIONS,
  type ExtensionGrantInput,
  type ExtensionResult,
} from '@ta/contracts';
import type { Db } from '../../../platform/db.js';
import { AppError } from '../../../platform/errors.js';
import type { Actor } from '../../../platform/request-context.js';
import type { TxContext } from '../../../platform/unit-of-work.js';
import { record } from '../../aud/index.js';
import type { InterviewService } from '../../int/index.js';
import type { ExtensionCountProvider, VisitService } from '../../vis/index.js';

const MINUTE_MS = 60_000;

export interface ExtensionServiceDeps {
  readonly db: Db;
  readonly interviews: InterviewService;
  readonly visits: VisitService;
}

export interface ExtensionUsage {
  readonly used: number;
  readonly remaining: number;
  readonly lastExtendedAt: string | null;
}

/**
 * Extensions (docs/modules/EXT/design.md): at most two 15-minute extensions per interview, granted
 * only while the candidate is IN. The rule lives here and in the database, never in the screen
 * (BR-E-02, FR-EXT-03): the interview row is locked, the rows are counted, and a unique constraint
 * and a check back that up.
 */
export class ExtensionService {
  constructor(private readonly deps: ExtensionServiceDeps) {}

  async grantExtension(
    ctx: TxContext,
    actor: Actor,
    interviewId: string,
    input: ExtensionGrantInput,
  ): Promise<ExtensionResult> {
    const interview = await this.deps.interviews.getForUpdate(ctx.trx, interviewId);
    if (interview.status !== 'scheduled') {
      throw new AppError(
        'invalid_state',
        `This interview is ${interview.status} and cannot be extended.`,
      );
    }
    if (!(await this.deps.visits.getOpenVisit(ctx.trx, interviewId))) {
      throw new AppError('invalid_state', 'Only a candidate who is IN can be given more time.');
    }
    const used = await this.countOf(ctx, interviewId);
    if (used >= MAX_EXTENSIONS) {
      throw new AppError(
        'extension_limit_reached',
        'This interview has already been extended twice.',
      );
    }

    const oldEnd = new Date(interview.effectiveEnd);
    const from = new Date(Math.max(oldEnd.getTime(), ctx.now.getTime()));
    const newEnd = new Date(from.getTime() + EXTENSION_MINUTES * MINUTE_MS);

    // Only the time this extension newly occupies can clash; time the interview already had was
    // accepted when it was booked.
    const overlaps = await this.deps.interviews.findOverlaps(ctx.trx, {
      candidateId: interview.candidateId,
      interviewerId: interview.interviewerId,
      start: from,
      end: newEnd,
      excludeId: interviewId,
    });
    if (overlaps.length > 0 && !input.confirm?.includes(INTERVIEW_OVERLAP_WARNING)) {
      throw new AppError(
        'confirmation_required',
        'The extra time overlaps another interview. Check the conflicts, or confirm to extend anyway.',
        { warnings: [{ code: INTERVIEW_OVERLAP_WARNING, matches: overlaps }] },
      );
    }

    const reason = input.reason?.trim() || null;
    await ctx.trx
      .insertInto('extension')
      .values({
        id: randomUUID(),
        interview_id: interviewId,
        seq: used + 1,
        extended_by: actor.userId,
        extended_at: ctx.now,
        old_end: oldEnd,
        new_end: newEnd,
        reason,
      })
      .execute();
    await this.deps.interviews.setEffectiveEnd(ctx, interviewId, newEnd);
    await record(ctx, {
      action: 'extension.granted',
      targetType: 'interview',
      targetId: interviewId,
      before: { effectiveEnd: oldEnd.toISOString(), used },
      after: { effectiveEnd: newEnd.toISOString(), used: used + 1 },
      ...(reason ? { reason } : {}),
      actor: { type: 'user', id: actor.userId, label: actor.username },
    });
    ctx.events.add({ type: 'extension.granted', ids: { interviewId } });
    return {
      interviewId,
      effectiveEnd: newEnd.toISOString(),
      extensionsUsed: used + 1,
      extensionsRemaining: MAX_EXTENSIONS - used - 1,
    };
  }

  private async countOf(ctx: TxContext, interviewId: string): Promise<number> {
    const row = await ctx.trx
      .selectFrom('extension')
      .select((eb) => eb.fn.countAll<string>().as('n'))
      .where('interview_id', '=', interviewId)
      .executeTakeFirstOrThrow();
    return Number(row.n);
  }

  /** The port VIS history reads: extensions used per interview. */
  countProvider(): ExtensionCountProvider {
    return {
      countFor: async (interviewIds) => {
        const result = new Map<string, number>(interviewIds.map((id) => [id, 0]));
        for (const [id, usage] of await this.usedFor(interviewIds)) result.set(id, usage.used);
        return result;
      },
    };
  }

  /** Used, remaining and when the last one was granted, for the interviews that have any. */
  async usedFor(interviewIds: readonly string[]): Promise<Map<string, ExtensionUsage>> {
    if (interviewIds.length === 0) return new Map();
    const rows = await this.deps.db
      .selectFrom('extension')
      .select((eb) => [
        'interview_id',
        eb.fn.countAll<string>().as('n'),
        eb.fn.max('extended_at').as('last'),
      ])
      .where('interview_id', 'in', [...interviewIds])
      .groupBy('interview_id')
      .execute();
    return new Map(
      rows.map((r) => [
        r.interview_id,
        {
          used: Number(r.n),
          remaining: Math.max(0, MAX_EXTENSIONS - Number(r.n)),
          lastExtendedAt: r.last ? new Date(r.last).toISOString() : null,
        },
      ]),
    );
  }

  /** Retention: the extensions of interviews being deleted. */
  async purge(retentionDb: Db, interviewIds: readonly string[]): Promise<{ deleted: number }> {
    if (interviewIds.length === 0) return { deleted: 0 };
    const result = await retentionDb
      .deleteFrom('extension')
      .where('interview_id', 'in', [...interviewIds])
      .executeTakeFirst();
    return { deleted: Number(result.numDeletedRows) };
  }
}
