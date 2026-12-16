import { z } from 'zod';
import type { CandidateListItem } from './candidate.js';
import type { VisitView } from './visit.js';

/** The warning a check-in can raise; acknowledged by sending it back in `confirm` (FR-CHK-11). */
export const EARLY_CHECK_IN_WARNING = 'early_check_in' as const;

const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Enter a day as YYYY-MM-DD.');

export const checkInSearchQuerySchema = z.strictObject({
  q: z.string().trim().max(100),
  date: day.optional(),
});
export type CheckInSearchQuery = z.infer<typeof checkInSearchQuerySchema>;

export const checkInExpectedQuerySchema = z.strictObject({ date: day.optional() });
export type CheckInExpectedQuery = z.infer<typeof checkInExpectedQuerySchema>;

/**
 * `noticeShown` is true only when the TA ticked that the photo notice was shown; the screen sends
 * nothing otherwise. A check-in without it is valid but cannot take a photo later (BR-P-01).
 */
export const checkInSchema = z.strictObject({
  noticeShown: z.boolean().optional(),
  confirm: z.array(z.literal(EARLY_CHECK_IN_WARNING)).max(1).optional(),
});
export type CheckInInput = z.infer<typeof checkInSchema>;

/** Why an interview in the results cannot be selected. The screen words it from the code. */
export type CheckInUnavailable = 'cancelled' | 'rescheduled' | 'in' | 'out' | 'not_today';

export interface CheckInInterviewItem {
  readonly id: string;
  readonly start: string;
  readonly end: string;
  readonly interviewerName: string;
  readonly state: 'expected' | 'in' | 'out';
  readonly selectable: boolean;
  readonly unavailable: CheckInUnavailable | null;
  /** When the candidate went IN or OUT, for "Already IN since 10:05". */
  readonly since: string | null;
  /** The nearest upcoming selectable interview of the candidate: highlighted, never preselected. */
  readonly suggested: boolean;
}

export interface CheckInCandidateRow {
  readonly candidate: CandidateListItem;
  readonly interviews: readonly CheckInInterviewItem[];
  /** True when the candidate has nothing that day and these are the other dates, for information. */
  readonly informationOnly: boolean;
}

export interface CheckInSearchResult {
  readonly date: string;
  readonly rows: readonly CheckInCandidateRow[];
  readonly hint?: string;
}

export interface ExpectedItem {
  readonly interviewId: string;
  readonly candidate: CandidateListItem;
  readonly interviewerName: string;
  readonly start: string;
  readonly end: string;
}

export interface CheckInResult {
  readonly visit: VisitView;
  readonly alreadyCheckedIn: boolean;
}
