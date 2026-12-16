import { randomUUID } from 'node:crypto';
import { sql, type Selectable, type Transaction } from 'kysely';
import {
  INTERVIEW_OVERLAP_WARNING,
  MAX_DURATION_MINUTES,
  MIN_DURATION_MINUTES,
  type FieldError,
  type InterviewCreateInput,
  type InterviewUpdateInput,
  type InterviewView,
  type InterviewerCreateInput,
  type InterviewerUpdateInput,
  type InterviewerView,
  type InterviewerDeactivationResult,
  type OverlapMatch,
  type RescheduleResult,
} from '@ta/contracts';
import type { Db } from '../../../platform/db.js';
import { AppError } from '../../../platform/errors.js';
import { definePort, type PortRegistry } from '../../../platform/ports.js';
import type { Actor } from '../../../platform/request-context.js';
import type { Database, InterviewTable, InterviewerTable } from '../../../platform/schema.js';
import type { TxContext } from '../../../platform/unit-of-work.js';
import { record } from '../../aud/index.js';
import {
  normaliseEmail,
  type CandidateReferenceHandler,
  type CandidateService,
} from '../../cand/index.js';

const MINUTE_MS = 60_000;
const MAX_OVERLAP_MATCHES = 10;

type InterviewRow = Selectable<InterviewTable>;
type InterviewerRow = Selectable<InterviewerTable>;
type Executor = Db | Transaction<Database>;

/**
 * What INT must ask VIS, which sits above it (docs/modules/INT/design.md section 6): does this
 * interview have a non-voided visit, and is it still open? VIS implements it; until then no
 * interview has a visit.
 */
export type VisitState = 'none' | 'open' | 'closed';
export interface VisitStateReader {
  hasVisit(trx: Transaction<Database>, interviewId: string): Promise<VisitState>;
}
export const VisitStateReaderPort = definePort<VisitStateReader>('VisitStateReader');

export interface InterviewServiceDeps {
  readonly db: Db;
  readonly ports: PortRegistry;
  readonly candidates: CandidateService;
}

export interface CreateInterviewResult {
  readonly interview: InterviewView;
  /** True when the exact same booking already existed and is returned instead of a second one. */
  readonly existing: boolean;
}

export interface OverlapQuery {
  readonly candidateId: string;
  readonly interviewerId: string;
  readonly start: Date;
  readonly end: Date;
  readonly excludeId?: string;
}

const iso = (date: Date) => date.toISOString();
const blankToNull = (value: string | null | undefined): string | null => {
  const trimmed = value?.trim();
  return trimmed ? trimmed : null;
};
const fieldProblem = (field: string, code: string, message: string): AppError =>
  new AppError('validation_failed', 'One or more fields are invalid.', {
    fieldErrors: [{ field, code, message }],
  });
const userActor = (actor: Actor) => ({
  type: 'user' as const,
  id: actor.userId,
  label: actor.username,
});
const isPgError = (error: unknown, code: string) => (error as { code?: string }).code === code;

export function toInterviewView(row: InterviewRow): InterviewView {
  return {
    id: row.id,
    candidateId: row.candidate_id,
    interviewerId: row.interviewer_id,
    assignedTaId: row.assigned_ta_id,
    start: iso(row.scheduled_start),
    durationMinutes: row.scheduled_duration_min,
    effectiveEnd: iso(row.effective_end),
    status: row.status,
    cancelReason: row.cancel_reason,
    rescheduleReason: row.reschedule_reason,
    rescheduledFromId: row.rescheduled_from_id,
    rescheduledToId: row.rescheduled_to_id,
    round: row.round,
    location: row.location,
    notes: row.notes,
    pastReason: row.past_reason,
    version: row.version,
    createdAt: iso(row.created_at),
    updatedAt: iso(row.updated_at),
  };
}

export function toInterviewerView(row: InterviewerRow): InterviewerView {
  return { id: row.id, name: row.name, email: row.email, active: row.active, version: row.version };
}

/**
 * Interviewers and interviews (docs/modules/INT/design.md). Every write takes the caller's
 * transaction, so a change and its audit row commit together. The stored status is only scheduled,
 * cancelled or rescheduled; whether a candidate is Expected, IN or OUT comes from the visit (ADR-0005).
 */
export class InterviewService {
  constructor(private readonly deps: InterviewServiceDeps) {}

  // ----- interviewers ---------------------------------------------------------------------

  async listInterviewers(filter: { activeOnly?: boolean } = {}): Promise<InterviewerView[]> {
    let query = this.deps.db.selectFrom('interviewer').selectAll();
    if (filter.activeOnly) query = query.where('active', '=', true);
    const rows = await query.orderBy(sql`lower(name)`).execute();
    return rows.map(toInterviewerView);
  }

  async createInterviewer(
    ctx: TxContext,
    actor: Actor,
    input: InterviewerCreateInput,
  ): Promise<InterviewerView> {
    const name = input.name.trim();
    const email = blankToNull(input.email);
    this.checkInterviewerFields(name, email);
    await this.requireFreeName(ctx.trx, name);
    let row: InterviewerRow;
    try {
      row = await ctx.trx
        .insertInto('interviewer')
        .values({ id: randomUUID(), name, email, created_at: ctx.now, updated_at: ctx.now })
        .returningAll()
        .executeTakeFirstOrThrow();
    } catch (error) {
      if (isPgError(error, '23505')) throw this.nameInUse();
      throw error;
    }
    await record(ctx, {
      action: 'interviewer.created',
      targetType: 'interviewer',
      targetId: row.id,
      after: { name: row.name, hasEmail: row.email !== null },
      actor: userActor(actor),
    });
    return toInterviewerView(row);
  }

  async updateInterviewer(
    ctx: TxContext,
    actor: Actor,
    id: string,
    patch: InterviewerUpdateInput,
  ): Promise<InterviewerDeactivationResult> {
    const current = await ctx.trx
      .selectFrom('interviewer')
      .selectAll()
      .where('id', '=', id)
      .forUpdate()
      .executeTakeFirst();
    if (!current) throw new AppError('not_found', 'There is no such interviewer.');
    if (current.version !== patch.version) {
      throw new AppError(
        'version_conflict',
        'Someone else changed this interviewer. Reload and try again.',
      );
    }
    const name = patch.name === undefined ? current.name : patch.name.trim();
    const email = patch.email === undefined ? current.email : blankToNull(patch.email);
    const active = patch.active ?? current.active;
    this.checkInterviewerFields(name, email);
    const nowActive = active && !current.active;
    if (nowActive || (active && name.toLowerCase() !== current.name.toLowerCase())) {
      await this.requireFreeName(ctx.trx, name, id);
    }

    const before: Record<string, unknown> = {};
    const after: Record<string, unknown> = {};
    const note = (key: string, was: unknown, now: unknown) => {
      if (was !== now) {
        before[key] = was;
        after[key] = now;
      }
    };
    note('name', current.name, name);
    note('email', current.email, email);
    note('active', current.active, active);
    if (Object.keys(after).length === 0) return toInterviewerView(current);

    let row: InterviewerRow;
    try {
      row = await ctx.trx
        .updateTable('interviewer')
        .set({ name, email, active, updated_at: ctx.now, version: current.version + 1 })
        .where('id', '=', id)
        .returningAll()
        .executeTakeFirstOrThrow();
    } catch (error) {
      if (isPgError(error, '23505')) throw this.nameInUse();
      throw error;
    }
    const deactivated = current.active && !active;
    await record(ctx, {
      action: deactivated ? 'interviewer.deactivated' : 'interviewer.updated',
      targetType: 'interviewer',
      targetId: id,
      before,
      after,
      actor: userActor(actor),
    });
    if (!deactivated) return toInterviewerView(row);

    // Interviews that name this person stay as they are; the TA is told which future ones to reassign.
    const future = await ctx.trx
      .selectFrom('interview')
      .selectAll()
      .where('interviewer_id', '=', id)
      .where('status', '=', 'scheduled')
      .where('scheduled_start', '>', ctx.now)
      .orderBy('scheduled_start')
      .limit(100)
      .execute();
    return { ...toInterviewerView(row), futureInterviews: future.map(toInterviewView) };
  }

  private checkInterviewerFields(name: string, email: string | null): void {
    const errors: FieldError[] = [];
    if (name.length < 1 || name.length > 100) {
      errors.push({
        field: 'name',
        code: 'out_of_range',
        message: 'Enter a name of 1 to 100 characters.',
      });
    }
    if (email !== null && normaliseEmail(email) === null) {
      errors.push({
        field: 'email',
        code: 'email_invalid',
        message: 'Enter a valid email address.',
      });
    }
    if (errors.length > 0) {
      throw new AppError('validation_failed', 'One or more fields are invalid.', {
        fieldErrors: errors,
      });
    }
  }

  private nameInUse(): AppError {
    return new AppError('name_in_use', 'An active interviewer already has this name.');
  }

  private async requireFreeName(trx: Transaction<Database>, name: string, exceptId?: string) {
    let query = trx
      .selectFrom('interviewer')
      .select('id')
      .where('active', '=', true)
      .where(sql<boolean>`lower(name) = ${name.toLowerCase()}`);
    if (exceptId) query = query.where('id', '<>', exceptId);
    if (await query.executeTakeFirst()) throw this.nameInUse();
  }

  // ----- reading --------------------------------------------------------------------------

  async get(id: string): Promise<InterviewView | null> {
    const row = await this.deps.db
      .selectFrom('interview')
      .selectAll()
      .where('id', '=', id)
      .executeTakeFirst();
    return row ? toInterviewView(row) : null;
  }

  async getMany(ids: readonly string[]): Promise<InterviewView[]> {
    if (ids.length === 0) return [];
    const rows = await this.deps.db
      .selectFrom('interview')
      .selectAll()
      .where('id', 'in', [...ids])
      .execute();
    return rows.map(toInterviewView);
  }

  async list(filter: {
    candidateId?: string;
    from?: string;
    to?: string;
    limit?: number;
  }): Promise<InterviewView[]> {
    let query = this.deps.db.selectFrom('interview').selectAll();
    if (filter.candidateId) query = query.where('candidate_id', '=', filter.candidateId);
    if (filter.from) query = query.where('scheduled_start', '>=', new Date(filter.from));
    if (filter.to) query = query.where('scheduled_start', '<', new Date(filter.to));
    const rows = await query
      .orderBy('scheduled_start', 'desc')
      .limit(Math.min(filter.limit ?? 50, 200))
      .execute();
    return rows.map(toInterviewView);
  }

  /**
   * Interviews that start on one office-zone calendar day (BR-T-06). The day boundaries are worked
   * out by the database in the office zone, so 23:30 and 00:30 IST are different days even though
   * both fall on one UTC day.
   */
  async listForDay(
    day: string,
    timeZone: string,
    filters: {
      interviewerId?: string;
      candidateId?: string;
      status?: 'scheduled' | 'cancelled' | 'rescheduled';
    } = {},
  ): Promise<InterviewView[]> {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(day) || Number.isNaN(Date.parse(`${day}T00:00:00Z`))) {
      throw fieldProblem('day', 'invalid_day', 'Enter a day as YYYY-MM-DD.');
    }
    const valid = await sql<{ ok: boolean }>`
      SELECT EXISTS (SELECT 1 FROM pg_timezone_names WHERE name = ${timeZone}) AS ok
    `.execute(this.deps.db);
    if (!valid.rows[0]?.ok)
      throw fieldProblem('timeZone', 'invalid_time_zone', 'Unknown time zone.');

    let query = this.deps.db
      .selectFrom('interview')
      .selectAll()
      .where(
        sql<boolean>`scheduled_start >= (${day}::date::timestamp AT TIME ZONE ${timeZone})
          AND scheduled_start < ((${day}::date + 1)::timestamp AT TIME ZONE ${timeZone})`,
      );
    if (filters.interviewerId) query = query.where('interviewer_id', '=', filters.interviewerId);
    if (filters.candidateId) query = query.where('candidate_id', '=', filters.candidateId);
    if (filters.status) query = query.where('status', '=', filters.status);
    const rows = await query.orderBy('scheduled_start').orderBy('id').execute();
    return rows.map(toInterviewView);
  }

  // ----- overlaps -------------------------------------------------------------------------

  /** Scheduled interviews that share the interviewer or the candidate and cross this time range. */
  async findOverlaps(executor: Executor, query: OverlapQuery): Promise<OverlapMatch[]> {
    const result = await sql<{
      id: string;
      scheduled_start: Date;
      effective_end: Date;
      interviewer_id: string;
      candidate_name: string;
      interviewer_name: string;
    }>`
      SELECT i.id, i.scheduled_start, i.effective_end, i.interviewer_id,
             c.full_name AS candidate_name, v.name AS interviewer_name
      FROM interview i
      JOIN candidate c ON c.id = i.candidate_id
      JOIN interviewer v ON v.id = i.interviewer_id
      WHERE i.status = 'scheduled'
        AND i.scheduled_start < ${query.end} AND i.effective_end > ${query.start}
        AND (i.interviewer_id = ${query.interviewerId} OR i.candidate_id = ${query.candidateId})
        AND (${query.excludeId ?? null}::uuid IS NULL OR i.id <> ${query.excludeId ?? null}::uuid)
      ORDER BY i.scheduled_start
      LIMIT ${MAX_OVERLAP_MATCHES}
    `.execute(executor);
    return result.rows.map((row) => ({
      interviewId: row.id,
      with: row.interviewer_id === query.interviewerId ? 'interviewer' : 'candidate',
      start: iso(row.scheduled_start),
      end: iso(row.effective_end),
      candidateName: row.candidate_name,
      interviewerName: row.interviewer_name,
    }));
  }

  /** The dry run the booking form calls before saving: the same check, nothing written. */
  async findConflicts(input: InterviewCreateInput): Promise<OverlapMatch[]> {
    const start = new Date(input.start);
    return this.findOverlaps(this.deps.db, {
      candidateId: input.candidateId,
      interviewerId: input.interviewerId,
      start,
      end: new Date(start.getTime() + input.durationMinutes * MINUTE_MS),
    });
  }

  private requireAcknowledged(matches: OverlapMatch[], confirm: readonly string[] | undefined) {
    if (matches.length === 0 || confirm?.includes(INTERVIEW_OVERLAP_WARNING)) return;
    throw new AppError(
      'confirmation_required',
      'This time overlaps another interview. Check the conflicts, or confirm to save anyway.',
      { warnings: [{ code: INTERVIEW_OVERLAP_WARNING, matches }] },
    );
  }

  // ----- booking --------------------------------------------------------------------------

  private async requireInterviewer(
    trx: Transaction<Database>,
    id: string,
  ): Promise<InterviewerRow> {
    const row = await trx
      .selectFrom('interviewer')
      .selectAll()
      .where('id', '=', id)
      .executeTakeFirst();
    if (!row)
      throw fieldProblem(
        'interviewerId',
        'interviewer_unknown',
        'Choose an interviewer from the list.',
      );
    if (!row.active) {
      throw fieldProblem(
        'interviewerId',
        'interviewer_inactive',
        'This interviewer is no longer active.',
      );
    }
    return row;
  }

  private async requireCandidate(id: string): Promise<void> {
    const candidate = await this.deps.candidates.get(id);
    if (!candidate || candidate.mergedInto !== null || candidate.anonymised) {
      throw fieldProblem(
        'candidateId',
        'candidate_unavailable',
        'Choose a candidate who is still recorded.',
      );
    }
  }

  private checkDuration(minutes: number): void {
    if (
      !Number.isInteger(minutes) ||
      minutes < MIN_DURATION_MINUTES ||
      minutes > MAX_DURATION_MINUTES
    ) {
      throw fieldProblem(
        'durationMinutes',
        'out_of_range',
        `Enter a duration from ${MIN_DURATION_MINUTES} to ${MAX_DURATION_MINUTES} minutes.`,
      );
    }
  }

  async createInterview(
    ctx: TxContext,
    actor: Actor,
    input: InterviewCreateInput,
  ): Promise<CreateInterviewResult> {
    this.checkDuration(input.durationMinutes);
    await this.requireCandidate(input.candidateId);
    await this.requireInterviewer(ctx.trx, input.interviewerId);

    const start = new Date(input.start);
    const end = new Date(start.getTime() + input.durationMinutes * MINUTE_MS);
    const reason = blankToNull(input.reason);
    if (start < ctx.now && reason === null) {
      throw fieldProblem(
        'reason',
        'past_reason_required',
        'This start time is in the past. Say why it is being recorded now.',
      );
    }

    // BR-I-05: the exact same booking twice is one booking.
    const duplicate = await ctx.trx
      .selectFrom('interview')
      .selectAll()
      .where('candidate_id', '=', input.candidateId)
      .where('interviewer_id', '=', input.interviewerId)
      .where('scheduled_start', '=', start)
      .where('status', '=', 'scheduled')
      .executeTakeFirst();
    if (duplicate) return { interview: toInterviewView(duplicate), existing: true };

    const matches = await this.findOverlaps(ctx.trx, {
      candidateId: input.candidateId,
      interviewerId: input.interviewerId,
      start,
      end,
    });
    this.requireAcknowledged(matches, input.confirm);

    const assignedTaId = input.assignedTaId === undefined ? actor.userId : input.assignedTaId;
    let row: InterviewRow | undefined;
    try {
      row = await ctx.trx
        .insertInto('interview')
        .values({
          id: randomUUID(),
          candidate_id: input.candidateId,
          interviewer_id: input.interviewerId,
          assigned_ta_id: assignedTaId,
          scheduled_start: start,
          scheduled_duration_min: input.durationMinutes,
          effective_end: end,
          round: blankToNull(input.round),
          location: blankToNull(input.location),
          notes: blankToNull(input.notes),
          past_reason: start < ctx.now ? reason : null,
          created_by: actor.userId,
          created_at: ctx.now,
          updated_at: ctx.now,
        })
        // Two identical bookings at the same moment: the second finds the first instead of failing.
        .onConflict((oc) =>
          oc
            .columns(['candidate_id', 'interviewer_id', 'scheduled_start'])
            .where('status', '=', 'scheduled')
            .doNothing(),
        )
        .returningAll()
        .executeTakeFirst();
    } catch (error) {
      if (
        isPgError(error, '23503') &&
        String((error as { constraint?: string }).constraint).includes('assigned_ta')
      ) {
        throw fieldProblem('assignedTaId', 'user_unknown', 'Choose a TA member from the list.');
      }
      throw error;
    }
    if (!row) {
      const winner = await ctx.trx
        .selectFrom('interview')
        .selectAll()
        .where('candidate_id', '=', input.candidateId)
        .where('interviewer_id', '=', input.interviewerId)
        .where('scheduled_start', '=', start)
        .where('status', '=', 'scheduled')
        .executeTakeFirstOrThrow();
      return { interview: toInterviewView(winner), existing: true };
    }

    await record(ctx, {
      action: 'interview.created',
      targetType: 'interview',
      targetId: row.id,
      after: this.auditShape(row),
      ...(start < ctx.now && reason ? { reason } : {}),
      actor: userActor(actor),
    });
    return { interview: toInterviewView(row), existing: false };
  }

  /** What an audit row says about an interview: the facts, and only a marker for the free-text notes. */
  private auditShape(row: InterviewRow): Record<string, unknown> {
    return {
      candidateId: row.candidate_id,
      interviewerId: row.interviewer_id,
      assignedTaId: row.assigned_ta_id,
      start: iso(row.scheduled_start),
      durationMinutes: row.scheduled_duration_min,
      effectiveEnd: iso(row.effective_end),
      round: row.round,
      location: row.location,
      hasNotes: row.notes !== null,
      ...(row.rescheduled_from_id ? { rescheduledFrom: row.rescheduled_from_id } : {}),
    };
  }

  // ----- changing an interview ------------------------------------------------------------

  private async lock(trx: Transaction<Database>, id: string): Promise<InterviewRow> {
    const row = await trx
      .selectFrom('interview')
      .selectAll()
      .where('id', '=', id)
      .forUpdate()
      .executeTakeFirst();
    if (!row) throw new AppError('not_found', 'There is no such interview.');
    return row;
  }

  private requireScheduled(row: InterviewRow, doing: string): void {
    if (row.status !== 'scheduled') {
      throw new AppError(
        'invalid_state',
        `This interview was ${row.status}, so it cannot be ${doing}.`,
      );
    }
  }

  private async visitState(trx: Transaction<Database>, interviewId: string): Promise<VisitState> {
    for (const reader of this.deps.ports.all(VisitStateReaderPort)) {
      const state = await reader.hasVisit(trx, interviewId);
      if (state !== 'none') return state;
    }
    return 'none';
  }

  /** Locks and returns an interview, for EXT and DASH-side writes that must not race a change. */
  async getForUpdate(trx: Transaction<Database>, id: string): Promise<InterviewView> {
    return toInterviewView(await this.lock(trx, id));
  }

  /**
   * EXT's only way to move the end (design section 4): it changes `effective_end` and the version
   * and nothing else. EXT writes the `extension.granted` audit row, so none is written here.
   */
  async setEffectiveEnd(ctx: TxContext, id: string, newEnd: Date): Promise<InterviewView> {
    const current = await this.lock(ctx.trx, id);
    this.requireScheduled(current, 'extended');
    if (newEnd <= current.scheduled_start) {
      throw fieldProblem('effectiveEnd', 'end_before_start', 'The end must be after the start.');
    }
    const row = await ctx.trx
      .updateTable('interview')
      .set({ effective_end: newEnd, updated_at: ctx.now, version: current.version + 1 })
      .where('id', '=', id)
      .returningAll()
      .executeTakeFirstOrThrow();
    return toInterviewView(row);
  }

  async updateInterview(
    ctx: TxContext,
    actor: Actor,
    id: string,
    patch: InterviewUpdateInput,
  ): Promise<InterviewView> {
    const current = await this.lock(ctx.trx, id);
    this.requireScheduled(current, 'edited');
    if (current.version !== patch.version) {
      throw new AppError(
        'version_conflict',
        'Someone else changed this interview. Reload and try again.',
      );
    }

    const hasVisit = (await this.visitState(ctx.trx, id)) !== 'none';
    const timing =
      patch.interviewerId !== undefined ||
      patch.start !== undefined ||
      patch.durationMinutes !== undefined;
    if (hasVisit && timing) {
      throw new AppError(
        'invalid_state',
        'The candidate has been checked in. Only notes, location, round and the assigned TA can change; use delay or reschedule for the time.',
      );
    }

    const interviewerId = patch.interviewerId ?? current.interviewer_id;
    if (interviewerId !== current.interviewer_id)
      await this.requireInterviewer(ctx.trx, interviewerId);
    const start = patch.start === undefined ? current.scheduled_start : new Date(patch.start);
    const durationMinutes = patch.durationMinutes ?? current.scheduled_duration_min;
    this.checkDuration(durationMinutes);
    const timeChanged =
      interviewerId !== current.interviewer_id ||
      start.getTime() !== current.scheduled_start.getTime() ||
      durationMinutes !== current.scheduled_duration_min;
    const effectiveEnd = timeChanged
      ? new Date(start.getTime() + durationMinutes * MINUTE_MS)
      : current.effective_end;

    const reason = blankToNull(patch.reason);
    if (
      start.getTime() !== current.scheduled_start.getTime() &&
      start < ctx.now &&
      reason === null
    ) {
      throw fieldProblem(
        'reason',
        'past_reason_required',
        'This start time is in the past. Say why.',
      );
    }
    if (timeChanged) {
      const matches = await this.findOverlaps(ctx.trx, {
        candidateId: current.candidate_id,
        interviewerId,
        start,
        end: effectiveEnd,
        excludeId: id,
      });
      this.requireAcknowledged(matches, patch.confirm);
    }

    const next = {
      assigned_ta_id:
        patch.assignedTaId === undefined ? current.assigned_ta_id : patch.assignedTaId,
      round: patch.round === undefined ? current.round : blankToNull(patch.round),
      location: patch.location === undefined ? current.location : blankToNull(patch.location),
      notes: patch.notes === undefined ? current.notes : blankToNull(patch.notes),
    };
    const before: Record<string, unknown> = {};
    const after: Record<string, unknown> = {};
    const note = (key: string, was: unknown, now: unknown) => {
      if (was !== now) {
        before[key] = was;
        after[key] = now;
      }
    };
    note('interviewerId', current.interviewer_id, interviewerId);
    note('start', iso(current.scheduled_start), iso(start));
    note('durationMinutes', current.scheduled_duration_min, durationMinutes);
    note('effectiveEnd', iso(current.effective_end), iso(effectiveEnd));
    note('assignedTaId', current.assigned_ta_id, next.assigned_ta_id);
    note('round', current.round, next.round);
    note('location', current.location, next.location);
    if (current.notes !== next.notes) after['notesChanged'] = true;
    if (Object.keys(after).length === 0) return toInterviewView(current);

    let row: InterviewRow;
    try {
      row = await ctx.trx
        .updateTable('interview')
        .set({
          interviewer_id: interviewerId,
          scheduled_start: start,
          scheduled_duration_min: durationMinutes,
          effective_end: effectiveEnd,
          ...next,
          ...(start.getTime() !== current.scheduled_start.getTime() && start < ctx.now
            ? { past_reason: reason }
            : {}),
          updated_at: ctx.now,
          version: current.version + 1,
        })
        .where('id', '=', id)
        .returningAll()
        .executeTakeFirstOrThrow();
    } catch (error) {
      if (isPgError(error, '23505')) {
        throw new AppError(
          'duplicate_interview',
          'The same candidate and interviewer already have an interview at this time.',
        );
      }
      if (
        isPgError(error, '23503') &&
        String((error as { constraint?: string }).constraint).includes('assigned_ta')
      ) {
        throw fieldProblem('assignedTaId', 'user_unknown', 'Choose a TA member from the list.');
      }
      throw error;
    }
    await record(ctx, {
      action: 'interview.updated',
      targetType: 'interview',
      targetId: id,
      before,
      after,
      ...(reason ? { reason } : {}),
      actor: userActor(actor),
    });
    ctx.events.add({ type: 'interview.updated', ids: { interviewId: id } });
    return toInterviewView(row);
  }

  async cancelInterview(
    ctx: TxContext,
    actor: Actor,
    id: string,
    reason: string,
  ): Promise<InterviewView> {
    const current = await this.lock(ctx.trx, id);
    this.requireScheduled(current, 'cancelled');
    if ((await this.visitState(ctx.trx, id)) !== 'none') {
      throw new AppError(
        'invalid_state',
        'The candidate has been checked in. Check them out, or void the check-in if it was a mistake, before cancelling.',
      );
    }
    const row = await ctx.trx
      .updateTable('interview')
      .set({
        status: 'cancelled',
        cancel_reason: reason,
        updated_at: ctx.now,
        version: current.version + 1,
      })
      .where('id', '=', id)
      .returningAll()
      .executeTakeFirstOrThrow();
    await record(ctx, {
      action: 'interview.cancelled',
      targetType: 'interview',
      targetId: id,
      before: { status: 'scheduled' },
      after: { status: 'cancelled' },
      reason,
      actor: userActor(actor),
    });
    ctx.events.add({ type: 'interview.cancelled', ids: { interviewId: id } });
    return toInterviewView(row);
  }

  async rescheduleInterview(
    ctx: TxContext,
    actor: Actor,
    id: string,
    input: {
      start: string;
      durationMinutes?: number | undefined;
      reason: string;
      confirm?: readonly string[] | undefined;
    },
  ): Promise<RescheduleResult> {
    const old = await this.lock(ctx.trx, id);
    this.requireScheduled(old, 'rescheduled');
    if ((await this.visitState(ctx.trx, id)) !== 'none') {
      throw new AppError(
        'invalid_state',
        'The candidate has been checked in, so this interview cannot be rescheduled. Use delay while they are IN.',
      );
    }
    const durationMinutes = input.durationMinutes ?? old.scheduled_duration_min;
    this.checkDuration(durationMinutes);
    const start = new Date(input.start);
    const end = new Date(start.getTime() + durationMinutes * MINUTE_MS);
    const matches = await this.findOverlaps(ctx.trx, {
      candidateId: old.candidate_id,
      interviewerId: old.interviewer_id,
      start,
      end,
      excludeId: id,
    });
    this.requireAcknowledged(matches, input.confirm);

    // The old record leaves 'scheduled' first, so a new one at the very same time is not a duplicate.
    await ctx.trx
      .updateTable('interview')
      .set({
        status: 'rescheduled',
        reschedule_reason: input.reason,
        updated_at: ctx.now,
        version: old.version + 1,
      })
      .where('id', '=', id)
      .execute();
    const created = await ctx.trx
      .insertInto('interview')
      .values({
        id: randomUUID(),
        candidate_id: old.candidate_id,
        interviewer_id: old.interviewer_id,
        assigned_ta_id: old.assigned_ta_id,
        scheduled_start: start,
        scheduled_duration_min: durationMinutes,
        effective_end: end,
        rescheduled_from_id: id,
        round: old.round,
        location: old.location,
        notes: old.notes,
        past_reason: start < ctx.now ? input.reason : null,
        created_by: actor.userId,
        created_at: ctx.now,
        updated_at: ctx.now,
      })
      .returningAll()
      .executeTakeFirstOrThrow();
    const oldRow = await ctx.trx
      .updateTable('interview')
      .set({ rescheduled_to_id: created.id })
      .where('id', '=', id)
      .returningAll()
      .executeTakeFirstOrThrow();

    await record(ctx, {
      action: 'interview.rescheduled',
      targetType: 'interview',
      targetId: id,
      before: { status: 'scheduled', start: iso(old.scheduled_start) },
      after: { status: 'rescheduled', start: iso(start), newInterviewId: created.id },
      reason: input.reason,
      actor: userActor(actor),
    });
    await record(ctx, {
      action: 'interview.created',
      targetType: 'interview',
      targetId: created.id,
      after: this.auditShape(created),
      actor: userActor(actor),
    });
    ctx.events.add({
      type: 'interview.rescheduled',
      ids: { interviewId: id, newInterviewId: created.id },
    });
    return { old: toInterviewView(oldRow), new: toInterviewView(created) };
  }

  /** The interviewer started late: shifts the slot, only while the candidate is IN (C-03). */
  async delayInterview(
    ctx: TxContext,
    actor: Actor,
    id: string,
    input: { minutes: number; reason: string; confirm?: readonly string[] | undefined },
  ): Promise<InterviewView> {
    const current = await this.lock(ctx.trx, id);
    this.requireScheduled(current, 'delayed');
    if ((await this.visitState(ctx.trx, id)) !== 'open') {
      throw new AppError(
        'invalid_state',
        'A delay can only be recorded while the candidate is IN.',
      );
    }
    const shift = input.minutes * MINUTE_MS;
    const start = new Date(current.scheduled_start.getTime() + shift);
    const end = new Date(current.effective_end.getTime() + shift);
    const matches = await this.findOverlaps(ctx.trx, {
      candidateId: current.candidate_id,
      interviewerId: current.interviewer_id,
      start,
      end,
      excludeId: id,
    });
    this.requireAcknowledged(matches, input.confirm);

    const row = await ctx.trx
      .updateTable('interview')
      .set({
        scheduled_start: start,
        effective_end: end,
        updated_at: ctx.now,
        version: current.version + 1,
      })
      .where('id', '=', id)
      .returningAll()
      .executeTakeFirstOrThrow();
    await record(ctx, {
      action: 'interview.delayed',
      targetType: 'interview',
      targetId: id,
      before: { start: iso(current.scheduled_start), effectiveEnd: iso(current.effective_end) },
      after: { start: iso(start), effectiveEnd: iso(end), minutes: input.minutes },
      reason: input.reason,
      actor: userActor(actor),
    });
    ctx.events.add({ type: 'interview.delayed', ids: { interviewId: id } });
    return toInterviewView(row);
  }

  // ----- retention and erasure (PRIV) ---------------------------------------------------

  /**
   * Interviews that started before `cutoff` and can go: no open visit, and not linked to a newer
   * interview that has to stay (a reschedule chain is deleted whole or not at all).
   */
  async listPurgeable(trx: Transaction<Database>, cutoff: Date, limit: number): Promise<string[]> {
    const rows = await sql<{ id: string }>`
      SELECT i.id FROM interview i
      WHERE i.scheduled_start < ${cutoff}
        AND NOT EXISTS (
          SELECT 1 FROM interview n
          WHERE n.scheduled_start >= ${cutoff}
            AND (n.rescheduled_from_id = i.id OR n.rescheduled_to_id = i.id)
        )
      ORDER BY i.scheduled_start
      LIMIT ${limit}
    `.execute(trx);
    const ids: string[] = [];
    for (const row of rows.rows) {
      if ((await this.visitState(trx, row.id)) !== 'open') ids.push(row.id);
    }
    return ids;
  }

  /**
   * Deletes interviews as the retention role (BR-P-03). PRIV removes what refers to them first;
   * rows that point at each other are deleted in one statement, which the database checks at its end.
   */
  async purge(retentionDb: Db, ids: readonly string[]): Promise<{ deleted: number }> {
    if (ids.length === 0) return { deleted: 0 };
    const result = await retentionDb
      .deleteFrom('interview')
      .where('id', 'in', [...ids])
      .executeTakeFirst();
    return { deleted: Number(result.numDeletedRows) };
  }

  /** Erasure: the notes are free text and may name the person, so they are cleared (FR-PRIV-03). */
  async scrubNotes(trx: Transaction<Database>, candidateId: string): Promise<number> {
    const result = await trx
      .updateTable('interview')
      .set({ notes: null })
      .where('candidate_id', '=', candidateId)
      .where('notes', 'is not', null)
      .executeTakeFirst();
    return Number(result.numUpdatedRows);
  }

  // ----- the candidate port (merge) -------------------------------------------------------

  /**
   * INT's side of `CandidateReferenceHandler`. Whether a candidate is IN is VIS's answer, so INT
   * never reports an open visit. Moving a booking onto a candidate who already has the identical
   * one would break BR-I-05, so that merge is refused with a clear message instead.
   */
  candidateReferenceHandler(): CandidateReferenceHandler {
    return {
      hasOpenVisit: async () => false,
      repoint: async (trx, fromId, intoId) => {
        const clash = await sql<{ id: string }>`
          SELECT a.id FROM interview a
          JOIN interview b ON b.candidate_id = ${intoId} AND b.interviewer_id = a.interviewer_id
                          AND b.scheduled_start = a.scheduled_start AND b.status = 'scheduled'
          WHERE a.candidate_id = ${fromId} AND a.status = 'scheduled'
          LIMIT 1
        `.execute(trx);
        if (clash.rows.length > 0) {
          throw new AppError(
            'duplicate_interview',
            'Both candidates have the same interview booked. Cancel one of them, then merge.',
          );
        }
        const result = await trx
          .updateTable('interview')
          .set({ candidate_id: intoId })
          .where('candidate_id', '=', fromId)
          .executeTakeFirst();
        return { interviews: Number(result.numUpdatedRows) };
      },
    };
  }
}
