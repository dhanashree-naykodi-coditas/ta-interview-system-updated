import { randomUUID } from 'node:crypto';
import { sql, type Selectable, type Transaction } from 'kysely';
import {
  MAX_EXPORT_DAYS,
  type FieldError,
  type VisitCorrectionInput,
  type VisitCorrectionView,
  type VisitHistoryItem,
  type VisitHistoryPage,
  type VisitHistoryQuery,
  type VisitState,
  type VisitView,
} from '@ta/contracts';
import type { Db } from '../../../platform/db.js';
import { AppError } from '../../../platform/errors.js';
import { definePort, type PortRegistry } from '../../../platform/ports.js';
import type { Actor } from '../../../platform/request-context.js';
import type { Database, VisitTable } from '../../../platform/schema.js';
import type { TxContext } from '../../../platform/unit-of-work.js';
import { record } from '../../aud/index.js';
import type { CandidateReferenceHandler } from '../../cand/index.js';
import type { InterviewService, VisitStateReader } from '../../int/index.js';
import { csvLine } from './csv.js';

type VisitRow = Selectable<VisitTable>;
type Executor = Db | Transaction<Database>;

const MINUTE_MS = 60_000;
const DEFAULT_PAGE = 50;

/** Implemented by EXT: how many extensions each interview used. Lets history show them without VIS importing EXT. */
export interface ExtensionCountProvider {
  countFor(interviewIds: readonly string[]): Promise<Map<string, number>>;
}
export const ExtensionCountProviderPort =
  definePort<ExtensionCountProvider>('ExtensionCountProvider');

/** Implemented by CHK (delete the photo) and NOT (suppress alerts); runs inside the voiding transaction. */
export interface VisitLifecycleHandler {
  onVoided(ctx: TxContext, visit: VisitView): Promise<void>;
}
export const VisitLifecycleHandlerPort = definePort<VisitLifecycleHandler>('VisitLifecycleHandler');

export interface VisitServiceDeps {
  readonly db: Db;
  readonly ports: PortRegistry;
  readonly interviews: InterviewService;
}

export interface CheckInResult {
  readonly visit: VisitView;
  readonly alreadyCheckedIn: boolean;
}

export interface CheckInOptions {
  readonly noticeShown?: boolean;
  readonly earlyConfirmed?: boolean;
}

export interface HistoryFilters extends Omit<VisitHistoryQuery, 'limit'> {
  readonly limit?: number | undefined;
}

const iso = (value: Date | null): string | null => (value ? value.toISOString() : null);
const isPgError = (error: unknown, code: string) => (error as { code?: string }).code === code;
const userActor = (actor: Actor) => ({
  type: 'user' as const,
  id: actor.userId,
  label: actor.username,
});

export function toVisitView(row: VisitRow): VisitView {
  return {
    id: row.id,
    interviewId: row.interview_id,
    candidateId: row.candidate_id,
    checkedInAt: row.checked_in_at.toISOString(),
    checkedInBy: row.checked_in_by,
    checkedOutAt: iso(row.checked_out_at),
    checkedOutBy: row.checked_out_by,
    noticeShown: row.notice_shown,
    earlyConfirmed: row.early_confirmed,
    lateMinutes: row.late_minutes,
    voidedAt: iso(row.voided_at),
    voidReason: row.void_reason,
    version: row.version,
  };
}

function fieldProblem(field: string, code: string, message: string): AppError {
  const fieldErrors: FieldError[] = [{ field, code, message }];
  return new AppError('validation_failed', message, { fieldErrors });
}

/**
 * The visit record (docs/modules/VIS/design.md): check-in, check-out, corrections, history and
 * export. IN and OUT are not stored; they come from these rows (ADR-0005). Every write locks the
 * interview first, so two requests for one interview run one after the other.
 */
export class VisitService {
  constructor(private readonly deps: VisitServiceDeps) {}

  // ----- writes ---------------------------------------------------------------------------

  async recordCheckIn(
    ctx: TxContext,
    actor: Actor,
    interviewId: string,
    options: CheckInOptions,
  ): Promise<CheckInResult> {
    const interview = await this.deps.interviews.getForUpdate(ctx.trx, interviewId);
    const existing = await this.liveRow(ctx.trx, interviewId);
    if (existing) return { visit: toVisitView(existing), alreadyCheckedIn: true };
    if (interview.status !== 'scheduled') {
      throw new AppError(
        'invalid_state',
        `This interview is ${interview.status}, so the candidate cannot be checked in to it.`,
      );
    }
    const elsewhere = await ctx.trx
      .selectFrom('visit')
      .select('interview_id')
      .where('candidate_id', '=', interview.candidateId)
      .where('checked_out_at', 'is', null)
      .where('voided_at', 'is', null)
      .executeTakeFirst();
    if (elsewhere) throw this.openElsewhere(elsewhere.interview_id);

    const late = Math.max(
      0,
      Math.floor((ctx.now.getTime() - Date.parse(interview.start)) / MINUTE_MS),
    );
    let row: VisitRow;
    try {
      row = await ctx.trx
        .insertInto('visit')
        .values({
          id: randomUUID(),
          interview_id: interviewId,
          candidate_id: interview.candidateId,
          checked_in_at: ctx.now,
          checked_in_by: actor.userId,
          notice_shown: options.noticeShown ?? false,
          early_confirmed: options.earlyConfirmed ?? false,
          late_minutes: late,
          created_at: ctx.now,
        })
        .returningAll()
        .executeTakeFirstOrThrow();
    } catch (error) {
      // The constraint is the backstop if another path got past the lock.
      if (isPgError(error, '23505')) {
        const racing = await this.liveRow(ctx.trx, interviewId);
        if (racing) return { visit: toVisitView(racing), alreadyCheckedIn: true };
        throw new AppError(
          'candidate_has_open_visit',
          'This candidate is already checked in to another interview.',
        );
      }
      throw error;
    }
    await record(ctx, {
      action: 'visit.checked_in',
      targetType: 'visit',
      targetId: row.id,
      after: { interviewId, lateMinutes: late },
      actor: userActor(actor),
    });
    ctx.events.add({ type: 'visit.checked_in', ids: { visitId: row.id, interviewId } });
    return { visit: toVisitView(row), alreadyCheckedIn: false };
  }

  async checkOut(ctx: TxContext, actor: Actor, interviewId: string): Promise<VisitView> {
    await this.deps.interviews.getForUpdate(ctx.trx, interviewId);
    const current = await this.liveRow(ctx.trx, interviewId);
    if (!current) throw new AppError('invalid_state', 'This candidate is not checked in.');
    if (current.checked_out_at) return toVisitView(current);
    const row = await ctx.trx
      .updateTable('visit')
      .set({ checked_out_at: ctx.now, checked_out_by: actor.userId, version: current.version + 1 })
      .where('id', '=', current.id)
      .returningAll()
      .executeTakeFirstOrThrow();
    await record(ctx, {
      action: 'visit.checked_out',
      targetType: 'visit',
      targetId: row.id,
      after: { interviewId },
      actor: userActor(actor),
    });
    ctx.events.add({ type: 'visit.checked_out', ids: { visitId: row.id, interviewId } });
    return toVisitView(row);
  }

  /** The four corrections of FR-OUT-04. Each needs a reason and leaves a row with before and after. */
  async correct(
    ctx: TxContext,
    actor: Actor,
    visitId: string,
    input: VisitCorrectionInput,
  ): Promise<{ visit: VisitView; correction: VisitCorrectionView }> {
    const found = await ctx.trx
      .selectFrom('visit')
      .select('interview_id')
      .where('id', '=', visitId)
      .executeTakeFirst();
    if (!found) throw new AppError('not_found', 'There is no such visit.');
    await this.deps.interviews.getForUpdate(ctx.trx, found.interview_id);
    const current = await ctx.trx
      .selectFrom('visit')
      .selectAll()
      .where('id', '=', visitId)
      .forUpdate()
      .executeTakeFirstOrThrow();

    const reason = input.reason.trim();
    if (reason.length < 3)
      throw fieldProblem('reason', 'too_short', 'Give a reason of at least 3 characters.');
    if (current.voided_at)
      throw new AppError('invalid_state', 'This check-in was voided and cannot be corrected.');

    const before = {
      checkedInAt: iso(current.checked_in_at),
      checkedOutAt: iso(current.checked_out_at),
    };
    const changes: Partial<{
      checked_in_at: Date;
      checked_out_at: Date | null;
      voided_at: Date;
      voided_by: string;
      void_reason: string;
    }> = {};
    let action: 'visit.corrected' | 'visit.voided' = 'visit.corrected';

    if (input.kind === 'check_in_time') {
      const at = this.pastTime(input.checkedInAt, 'checkedInAt', ctx.now);
      if (current.checked_out_at && at > current.checked_out_at) {
        throw fieldProblem(
          'checkedInAt',
          'after_check_out',
          'The check-in cannot be after the check-out.',
        );
      }
      changes.checked_in_at = at;
    } else if (input.kind === 'check_out_time') {
      if (!current.checked_out_at)
        throw new AppError('invalid_state', 'This candidate has not been checked out.');
      const at = this.pastTime(input.checkedOutAt, 'checkedOutAt', ctx.now);
      if (at < current.checked_in_at) {
        throw fieldProblem(
          'checkedOutAt',
          'before_check_in',
          'The check-out cannot be before the check-in.',
        );
      }
      changes.checked_out_at = at;
    } else if (input.kind === 'reopen') {
      if (!current.checked_out_at)
        throw new AppError('invalid_state', 'This candidate is already IN.');
      const elsewhere = await ctx.trx
        .selectFrom('visit')
        .select('interview_id')
        .where('candidate_id', '=', current.candidate_id)
        .where('checked_out_at', 'is', null)
        .where('voided_at', 'is', null)
        .executeTakeFirst();
      if (elsewhere) throw this.openElsewhere(elsewhere.interview_id);
      changes.checked_out_at = null;
    } else {
      action = 'visit.voided';
      changes.voided_at = ctx.now;
      changes.voided_by = actor.userId;
      changes.void_reason = reason;
    }

    let row: VisitRow;
    try {
      const patch: Record<string, unknown> = { ...changes, version: current.version + 1 };
      if (input.kind === 'reopen') patch.checked_out_by = null;
      if (input.kind === 'check_out_time') patch.checked_out_by = current.checked_out_by;
      row = await ctx.trx
        .updateTable('visit')
        .set(patch)
        .where('id', '=', visitId)
        .returningAll()
        .executeTakeFirstOrThrow();
    } catch (error) {
      if (isPgError(error, '23505'))
        throw new AppError(
          'candidate_has_open_visit',
          'This candidate is already checked in to another interview.',
        );
      throw error;
    }
    const after = {
      checkedInAt: iso(row.checked_in_at),
      checkedOutAt: iso(row.checked_out_at),
      ...(input.kind === 'void' ? { voided: true } : {}),
    };
    const correction = await ctx.trx
      .insertInto('visit_correction')
      .values({
        id: randomUUID(),
        visit_id: visitId,
        corrected_by: actor.userId,
        corrected_at: ctx.now,
        kind: input.kind,
        reason,
        before: JSON.stringify(before),
        after: JSON.stringify(after),
      })
      .returningAll()
      .executeTakeFirstOrThrow();
    await record(ctx, {
      action,
      targetType: 'visit',
      targetId: visitId,
      before,
      after,
      reason,
      actor: userActor(actor),
    });
    const view = toVisitView(row);
    if (input.kind === 'void') {
      for (const handler of this.deps.ports.all(VisitLifecycleHandlerPort))
        await handler.onVoided(ctx, view);
    }
    ctx.events.add({
      type: action === 'visit.voided' ? 'visit.voided' : 'visit.corrected',
      ids: { visitId, interviewId: row.interview_id },
    });
    return {
      visit: view,
      correction: {
        id: correction.id,
        visitId,
        kind: input.kind,
        reason,
        correctedBy: actor.userId,
        correctedAt: correction.corrected_at.toISOString(),
      },
    };
  }

  private pastTime(value: string | undefined, field: string, now: Date): Date {
    if (!value) throw fieldProblem(field, 'required', 'Enter the corrected time.');
    const at = new Date(value);
    if (at.getTime() > now.getTime())
      throw fieldProblem(field, 'in_future', 'The time cannot be in the future.');
    return at;
  }

  private openElsewhere(interviewId: string): AppError {
    return new AppError(
      'candidate_has_open_visit',
      `This candidate is already checked in to another interview (${interviewId}). Check them out of it first.`,
    );
  }

  // ----- reads for other modules ----------------------------------------------------------

  private async liveRow(executor: Executor, interviewId: string): Promise<VisitRow | undefined> {
    return executor
      .selectFrom('visit')
      .selectAll()
      .where('interview_id', '=', interviewId)
      .where('voided_at', 'is', null)
      .executeTakeFirst();
  }

  /** A visit by id, locked until the transaction ends, so CHK can attach a photo without racing a check-out or a void. */
  async getVisitForUpdate(trx: Transaction<Database>, visitId: string): Promise<VisitView | null> {
    const row = await trx
      .selectFrom('visit')
      .selectAll()
      .where('id', '=', visitId)
      .forUpdate()
      .executeTakeFirst();
    return row ? toVisitView(row) : null;
  }

  /** The visits of a candidate, newest first, for erasure and photo clean-up. */
  async visitIdsForCandidate(executor: Executor, candidateId: string): Promise<string[]> {
    const rows = await executor
      .selectFrom('visit')
      .select('id')
      .where('candidate_id', '=', candidateId)
      .execute();
    return rows.map((r) => r.id);
  }

  async getVisitForInterview(executor: Executor, interviewId: string): Promise<VisitView | null> {
    const row = await this.liveRow(executor, interviewId);
    return row ? toVisitView(row) : null;
  }

  async getOpenVisit(executor: Executor, interviewId: string): Promise<VisitView | null> {
    const visit = await this.getVisitForInterview(executor, interviewId);
    return visit && !visit.checkedOutAt ? visit : null;
  }

  async hasOpenVisit(executor: Executor, candidateId: string): Promise<boolean> {
    const row = await executor
      .selectFrom('visit')
      .select('id')
      .where('candidate_id', '=', candidateId)
      .where('checked_out_at', 'is', null)
      .where('voided_at', 'is', null)
      .executeTakeFirst();
    return row !== undefined;
  }

  /** Open visits, oldest check-in first; with `checkedInBefore`, only those that started before it. */
  async listOpen(checkedInBefore?: Date): Promise<VisitView[]> {
    let query = this.deps.db
      .selectFrom('visit')
      .selectAll()
      .where('checked_out_at', 'is', null)
      .where('voided_at', 'is', null);
    if (checkedInBefore) query = query.where('checked_in_at', '<', checkedInBefore);
    return (await query.orderBy('checked_in_at').execute()).map(toVisitView);
  }

  /** The live visit of each interview that has one. */
  async visitsFor(interviewIds: readonly string[]): Promise<Map<string, VisitView>> {
    if (interviewIds.length === 0) return new Map();
    const rows = await this.deps.db
      .selectFrom('visit')
      .selectAll()
      .where('interview_id', 'in', [...interviewIds])
      .where('voided_at', 'is', null)
      .execute();
    return new Map(rows.map((r) => [r.interview_id, toVisitView(r)]));
  }

  /** Expected, IN or OUT for each interview (voided visits count as none). */
  async statesFor(interviewIds: readonly string[]): Promise<Map<string, VisitState>> {
    const found = await this.visitsFor(interviewIds);
    return new Map(
      interviewIds.map((id) => {
        const visit = found.get(id);
        return [id, !visit ? 'expected' : visit.checkedOutAt ? 'out' : 'in'] as const;
      }),
    );
  }

  /** Which of these visits are closed or voided. */
  async closedAmong(visitIds: readonly string[]): Promise<Set<string>> {
    if (visitIds.length === 0) return new Set();
    const rows = await this.deps.db
      .selectFrom('visit')
      .select('id')
      .where('id', 'in', [...visitIds])
      .where((eb) => eb.or([eb('checked_out_at', 'is not', null), eb('voided_at', 'is not', null)]))
      .execute();
    return new Set(rows.map((r) => r.id));
  }

  // ----- ports ----------------------------------------------------------------------------

  /** INT asks whether an interview has a visit, and whether it is still open. */
  stateReader(): VisitStateReader {
    return {
      hasVisit: async (trx, interviewId) => {
        const row = await this.liveRow(trx, interviewId);
        return !row ? 'none' : row.checked_out_at ? 'closed' : 'open';
      },
    };
  }

  /** CAND asks about open visits before a merge and asks us to repoint the visits after it. */
  candidateReferenceHandler(): CandidateReferenceHandler {
    return {
      hasOpenVisit: (trx, candidateId) => this.hasOpenVisit(trx, candidateId),
      repoint: async (trx, fromId, intoId) => {
        const result = await trx
          .updateTable('visit')
          .set({ candidate_id: intoId })
          .where('candidate_id', '=', fromId)
          .executeTakeFirst();
        return { visits: Number(result.numUpdatedRows) };
      },
    };
  }

  // ----- history and export ---------------------------------------------------------------

  async history(filters: HistoryFilters, timeZone: string): Promise<VisitHistoryPage> {
    const limit = Math.min(filters.limit ?? DEFAULT_PAGE, 200);
    const where: ReturnType<typeof sql>[] = [];
    if (filters.candidateId) where.push(sql`v.candidate_id = ${filters.candidateId}`);
    if (filters.interviewerId) where.push(sql`i.interviewer_id = ${filters.interviewerId}`);
    if (filters.from) {
      where.push(
        sql`i.scheduled_start >= (${filters.from}::date::timestamp AT TIME ZONE ${timeZone})`,
      );
    }
    if (filters.to) {
      where.push(
        sql`i.scheduled_start < ((${filters.to}::date + 1)::timestamp AT TIME ZONE ${timeZone})`,
      );
    }
    if (filters.cursor) {
      const [at, id] = decodeCursor(filters.cursor);
      where.push(sql`(v.checked_in_at, v.id) < (${at}::timestamptz, ${id}::uuid)`);
    }
    const condition = where.length > 0 ? sql`WHERE ${sql.join(where, sql` AND `)}` : sql``;
    const result = await sql<{
      visit_id: string;
      interview_id: string;
      candidate_id: string;
      candidate_name: string;
      interviewer_name: string;
      scheduled_start: Date;
      scheduled_minutes: number;
      effective_end: Date;
      checked_in_at: Date;
      checked_out_at: Date | null;
      late_minutes: number;
      voided_at: Date | null;
      void_reason: string | null;
      corrections: number;
      now: Date;
    }>`
      SELECT v.id AS visit_id, v.interview_id, v.candidate_id, c.full_name AS candidate_name, iv.name AS interviewer_name,
             i.scheduled_start, i.scheduled_duration_min AS scheduled_minutes, i.effective_end,
             v.checked_in_at, v.checked_out_at, v.late_minutes, v.voided_at, v.void_reason,
             (SELECT count(*)::int FROM visit_correction vc WHERE vc.visit_id = v.id) AS corrections,
             clock_timestamp() AS now
      FROM visit v
      JOIN interview i ON i.id = v.interview_id
      JOIN interviewer iv ON iv.id = i.interviewer_id
      JOIN candidate c ON c.id = v.candidate_id
      ${condition}
      ORDER BY v.checked_in_at DESC, v.id DESC
      LIMIT ${limit + 1}
    `.execute(this.deps.db);
    const page = result.rows.slice(0, limit);
    const counts = await this.extensionCounts(page.map((r) => r.interview_id));
    const items: VisitHistoryItem[] = page.map((r) => {
      const end = r.checked_out_at ?? r.now;
      return {
        visitId: r.visit_id,
        interviewId: r.interview_id,
        candidateId: r.candidate_id,
        candidateName: r.candidate_name,
        interviewerName: r.interviewer_name,
        scheduledStart: r.scheduled_start.toISOString(),
        scheduledMinutes: r.scheduled_minutes,
        effectiveEnd: r.effective_end.toISOString(),
        checkedInAt: r.checked_in_at.toISOString(),
        checkedOutAt: iso(r.checked_out_at),
        actualMinutes: Math.max(
          0,
          Math.floor((end.getTime() - r.checked_in_at.getTime()) / MINUTE_MS),
        ),
        overrunMinutes: Math.max(
          0,
          Math.floor((end.getTime() - r.effective_end.getTime()) / MINUTE_MS),
        ),
        extensionsUsed: counts.get(r.interview_id) ?? 0,
        lateMinutes: r.late_minutes,
        status: r.voided_at ? 'voided' : r.checked_out_at ? 'out' : 'in',
        voidReason: r.void_reason,
        corrections: r.corrections,
      };
    });
    const last = page.at(-1);
    return {
      items,
      nextCursor:
        result.rows.length > limit && last ? encodeCursor(last.checked_in_at, last.visit_id) : null,
    };
  }

  private async extensionCounts(interviewIds: readonly string[]): Promise<Map<string, number>> {
    const total = new Map<string, number>();
    for (const provider of this.deps.ports.all(ExtensionCountProviderPort)) {
      for (const [id, n] of await provider.countFor(interviewIds))
        total.set(id, (total.get(id) ?? 0) + n);
    }
    return total;
  }

  /** A range of 1 to 366 days; called by the route before the response starts, so a bad range is a 422 and not a broken file. */
  assertExportRange(filters: { from: string; to: string }): void {
    const days =
      (Date.parse(`${filters.to}T00:00:00Z`) - Date.parse(`${filters.from}T00:00:00Z`)) /
        86_400_000 +
      1;
    if (!(days >= 1) || days > MAX_EXPORT_DAYS) {
      throw fieldProblem('to', 'range', `Choose a range of 1 to ${MAX_EXPORT_DAYS} days.`);
    }
  }

  /** The CSV as lines, in constant memory. Names only: no email, phone or notes (data minimisation). */
  async *exportCsv(
    filters: { from: string; to: string; interviewerId?: string | undefined },
    timeZone: string,
    counter: { rows: number },
  ): AsyncGenerator<string> {
    this.assertExportRange(filters);
    yield (
      '\uFEFF' +
      csvLine([
        'Candidate',
        'Interviewer',
        'Interview date',
        'Scheduled start',
        'Scheduled end',
        'Check-in',
        'Check-out',
        'Scheduled minutes',
        'Actual minutes',
        'Extensions used',
        'Late minutes',
        'Status',
        'Voided',
      ])
    );
    let cursor: string | undefined;
    for (;;) {
      const page = await this.history(
        {
          from: filters.from,
          to: filters.to,
          ...(filters.interviewerId ? { interviewerId: filters.interviewerId } : {}),
          ...(cursor ? { cursor } : {}),
          limit: 200,
        },
        timeZone,
      );
      for (const r of page.items) {
        counter.rows += 1;
        yield csvLine([
          r.candidateName,
          r.interviewerName,
          localDay(r.scheduledStart, timeZone),
          r.scheduledStart,
          r.effectiveEnd,
          r.checkedInAt,
          r.checkedOutAt ?? '',
          r.scheduledMinutes,
          r.actualMinutes,
          r.extensionsUsed,
          r.lateMinutes,
          r.status === 'voided' ? 'Voided' : r.status === 'in' ? 'IN' : 'OUT',
          r.status === 'voided' ? 'yes' : 'no',
        ]);
      }
      if (!page.nextCursor) return;
      cursor = page.nextCursor;
    }
  }

  /** Written when an export has finished streaming (design section 3). */
  async auditExport(
    ctx: TxContext,
    actor: Actor,
    filters: Record<string, string | undefined>,
    rows: number,
  ): Promise<void> {
    await record(ctx, {
      action: 'visit.exported',
      targetType: 'visit',
      targetId: 'export',
      after: { ...filters, rows },
      actor: userActor(actor),
    });
  }

  // ----- retention ------------------------------------------------------------------------

  /** Old closed or voided visits and their corrections; an open visit is never removed (EC-PRV-02). */
  async purge(retentionDb: Db, interviewIds: readonly string[]): Promise<{ deleted: number }> {
    if (interviewIds.length === 0) return { deleted: 0 };
    return retentionDb.transaction().execute(async (trx) => {
      const ids = (
        await trx
          .selectFrom('visit')
          .select('id')
          .where('interview_id', 'in', [...interviewIds])
          .where((eb) =>
            eb.or([eb('checked_out_at', 'is not', null), eb('voided_at', 'is not', null)]),
          )
          .execute()
      ).map((r) => r.id);
      if (ids.length === 0) return { deleted: 0 };
      await trx.deleteFrom('visit_correction').where('visit_id', 'in', ids).execute();
      const result = await trx.deleteFrom('visit').where('id', 'in', ids).executeTakeFirst();
      return { deleted: Number(result.numDeletedRows) };
    });
  }
}

const encodeCursor = (at: Date, id: string) =>
  Buffer.from(`${at.toISOString()}|${id}`).toString('base64url');
function decodeCursor(cursor: string): [string, string] {
  const [at, id] = Buffer.from(cursor, 'base64url').toString().split('|');
  if (!at || !id || Number.isNaN(Date.parse(at)) || !/^[0-9a-f-]{36}$/i.test(id)) {
    throw fieldProblem('cursor', 'invalid', 'This page marker is not valid.');
  }
  return [at, id];
}
const localDay = (value: string, timeZone: string) =>
  new Intl.DateTimeFormat('en-CA', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date(value));
