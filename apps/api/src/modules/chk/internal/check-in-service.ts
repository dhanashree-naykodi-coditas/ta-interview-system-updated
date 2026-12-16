import {
  EARLY_CHECK_IN_WARNING,
  type CandidateListItem,
  type CheckInCandidateRow,
  type CheckInInput,
  type CheckInInterviewItem,
  type CheckInResult,
  type CheckInSearchResult,
  type CheckInUnavailable,
  type ExpectedItem,
  type InterviewView,
  type VisitView,
} from '@ta/contracts';
import { AppError } from '../../../platform/errors.js';
import type { Actor } from '../../../platform/request-context.js';
import type { TxContext } from '../../../platform/unit-of-work.js';
import { maskEmail, maskPhone, type CandidateService } from '../../cand/index.js';
import type { InterviewService } from '../../int/index.js';
import type { SettingsService } from '../../set/index.js';
import type { VisitService } from '../../vis/index.js';

const MINUTE_MS = 60_000;
const DAY_MS = 86_400_000;
const INFORMATION_DAYS = 7;

export interface CheckInServiceDeps {
  readonly candidates: CandidateService;
  readonly interviews: InterviewService;
  readonly visits: VisitService;
  readonly settings: SettingsService;
}

const dayOf = (instant: Date, timeZone: string): string =>
  new Intl.DateTimeFormat('en-CA', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(instant);

/**
 * Finding a candidate and checking them in (docs/modules/CHK/design.md). CHK never writes the visit:
 * it checks the early-arrival rule and asks VIS to record it. The photo is a separate step, so a
 * photo problem can never stop a check-in (FR-CHK-05).
 */
export class CheckInService {
  constructor(private readonly deps: CheckInServiceDeps) {}

  /**
   * One search box (FR-CHK-02). Each match comes with that day's interviews and why any of them
   * cannot be chosen. With nothing on the day the nearby dates are listed for information only.
   */
  async search(
    text: string,
    date: string,
    timeZone: string,
    now: Date,
  ): Promise<CheckInSearchResult> {
    const found = await this.deps.candidates.search(text);
    if (found.items.length === 0) {
      return { date, rows: [], ...(found.hint ? { hint: found.hint } : {}) };
    }
    const ids = new Set(found.items.map((c) => c.id));
    const todays = (await this.deps.interviews.listForDay(date, timeZone)).filter((i) =>
      ids.has(i.candidateId),
    );
    const withToday = new Set(todays.map((i) => i.candidateId));
    const without = found.items.filter((c) => !withToday.has(c.id));
    const nearby: InterviewView[] = [];
    for (const candidate of without) {
      nearby.push(
        ...(await this.deps.interviews.list({
          candidateId: candidate.id,
          from: new Date(
            Date.parse(`${date}T00:00:00Z`) - (INFORMATION_DAYS + 1) * DAY_MS,
          ).toISOString(),
          to: new Date(
            Date.parse(`${date}T00:00:00Z`) + (INFORMATION_DAYS + 2) * DAY_MS,
          ).toISOString(),
          limit: 20,
        })),
      );
    }
    const nearbyInRange = nearby.filter((i) => {
      const offset = Math.abs(
        (Date.parse(`${dayOf(new Date(i.start), timeZone)}T00:00:00Z`) -
          Date.parse(`${date}T00:00:00Z`)) /
          DAY_MS,
      );
      return offset >= 1 && offset <= INFORMATION_DAYS;
    });
    const all = [...todays, ...nearbyInRange];
    const [interviewers, states, visitRows] = await Promise.all([
      this.deps.interviews.listInterviewers(),
      this.deps.visits.statesFor(all.map((i) => i.id)),
      this.deps.visits.visitsFor(all.map((i) => i.id)),
    ]);
    const interviewerName = new Map(interviewers.map((i) => [i.id, i.name]));

    const item = (interview: InterviewView, informationOnly: boolean): CheckInInterviewItem => {
      const state = states.get(interview.id) ?? 'expected';
      const visit = visitRows.get(interview.id);
      let unavailable: CheckInUnavailable | null = null;
      if (informationOnly) unavailable = 'not_today';
      else if (interview.status === 'cancelled') unavailable = 'cancelled';
      else if (interview.status === 'rescheduled') unavailable = 'rescheduled';
      else if (state === 'in') unavailable = 'in';
      else if (state === 'out') unavailable = 'out';
      return {
        id: interview.id,
        start: interview.start,
        end: interview.effectiveEnd,
        interviewerName: interviewerName.get(interview.interviewerId) ?? 'Interviewer',
        state,
        selectable: unavailable === null,
        unavailable,
        since:
          state === 'in'
            ? (visit?.checkedInAt ?? null)
            : state === 'out'
              ? (visit?.checkedOutAt ?? null)
              : null,
        suggested: false,
      };
    };

    const rows: CheckInCandidateRow[] = found.items.map((candidate) => {
      const informationOnly = !withToday.has(candidate.id);
      const own = (informationOnly ? nearbyInRange : todays)
        .filter((i) => i.candidateId === candidate.id)
        .sort((a, b) => Date.parse(a.start) - Date.parse(b.start))
        .map((i) => item(i, informationOnly));
      // Highlight the selectable interview nearest to now; never preselect it (BR-C-03).
      let nearest: CheckInInterviewItem | undefined;
      for (const entry of own) {
        if (!entry.selectable) continue;
        if (
          !nearest ||
          Math.abs(Date.parse(entry.start) - now.getTime()) <
            Math.abs(Date.parse(nearest.start) - now.getTime())
        ) {
          nearest = entry;
        }
      }
      return {
        candidate,
        informationOnly,
        interviews: own.map((entry) => (entry === nearest ? { ...entry, suggested: true } : entry)),
      };
    });
    return { date, rows };
  }

  /** The day's Expected interviews, for the list beside a captured photo (FR-CHK-04). */
  async expected(date: string, timeZone: string): Promise<ExpectedItem[]> {
    const day = (
      await this.deps.interviews.listForDay(date, timeZone, { status: 'scheduled' })
    ).sort((a, b) => Date.parse(a.start) - Date.parse(b.start));
    if (day.length === 0) return [];
    const [states, candidates, interviewers] = await Promise.all([
      this.deps.visits.statesFor(day.map((i) => i.id)),
      this.deps.candidates.getMany([...new Set(day.map((i) => i.candidateId))]),
      this.deps.interviews.listInterviewers(),
    ]);
    const candidateById = new Map(candidates.map((c) => [c.id, c]));
    const interviewerName = new Map(interviewers.map((i) => [i.id, i.name]));
    const items: ExpectedItem[] = [];
    for (const interview of day) {
      if (states.get(interview.id) !== 'expected') continue;
      const candidate = candidateById.get(interview.candidateId);
      if (!candidate) continue;
      const listItem: CandidateListItem = {
        id: candidate.id,
        name: candidate.fullName,
        emailMasked: maskEmail(candidate.email?.toLowerCase() ?? null),
        phoneMasked: maskPhone(candidate.phone),
      };
      items.push({
        interviewId: interview.id,
        candidate: listItem,
        interviewerName: interviewerName.get(interview.interviewerId) ?? 'Interviewer',
        start: interview.start,
        end: interview.effectiveEnd,
      });
    }
    return items;
  }

  /** Check in (FR-CHK-01, FR-CHK-11). The same call serves the dashboard row and the search screen. */
  async checkIn(
    ctx: TxContext,
    actor: Actor,
    interviewId: string,
    input: CheckInInput,
  ): Promise<CheckInResult> {
    const interview = await this.deps.interviews.getForUpdate(ctx.trx, interviewId);
    const existing = await this.deps.visits.getVisitForInterview(ctx.trx, interviewId);
    if (existing) return { visit: existing, alreadyCheckedIn: true };
    if (interview.status !== 'scheduled') {
      throw new AppError(
        'invalid_state',
        `This interview is ${interview.status}, so the candidate cannot be checked in to it.`,
      );
    }
    const earlyAfter = await this.deps.settings.get('early_check_in_minutes');
    const minutesEarly = Math.ceil((Date.parse(interview.start) - ctx.now.getTime()) / MINUTE_MS);
    const early = minutesEarly > earlyAfter;
    if (early && !input.confirm?.includes(EARLY_CHECK_IN_WARNING)) {
      // A candidate who is IN elsewhere cannot be checked in at all, so say that first instead of
      // asking the TA to confirm something that would then be refused.
      if (await this.deps.visits.hasOpenVisit(ctx.trx, interview.candidateId)) {
        await this.deps.visits.recordCheckIn(ctx, actor, interviewId, {});
      }
      throw new AppError(
        'confirmation_required',
        `This candidate is ${minutesEarly} minutes early. Confirm to check them in now.`,
        { warnings: [{ code: EARLY_CHECK_IN_WARNING, minutesEarly }] },
      );
    }
    const result = await this.deps.visits.recordCheckIn(ctx, actor, interviewId, {
      noticeShown: input.noticeShown === true,
      earlyConfirmed: early,
    });
    return { visit: result.visit as VisitView, alreadyCheckedIn: result.alreadyCheckedIn };
  }
}
