/**
 * The overrun rule, as one pure function (docs/modules/TIME/design.md). Everything that decides
 * "is this interview over its time while the candidate is still IN" calls this, so the worker's scan
 * and any later screen cannot disagree (T-TIME-06).
 */
export interface OverrunFacts {
  readonly status: string;
  readonly effectiveEnd: string;
  readonly visit: {
    readonly checkedInAt: string;
    readonly checkedOutAt: string | null;
    readonly voidedAt: string | null;
  } | null;
}

/**
 * Due once the effective end has passed, the visit is open, and the candidate was already IN at that
 * moment. Someone who arrives after the end is shown as overrun but never pushed (BR-N-01, DEC-33).
 */
export function isDueForAlert(facts: OverrunFacts, now: Date): boolean {
  const { visit } = facts;
  if (facts.status !== 'scheduled' || !visit) return false;
  if (visit.checkedOutAt !== null || visit.voidedAt !== null) return false;
  const end = Date.parse(facts.effectiveEnd);
  return end <= now.getTime() && Date.parse(visit.checkedInAt) <= end;
}

/** Whole minutes past the effective end, never negative. */
export function minutesOver(effectiveEnd: string, now: Date): number {
  return Math.max(0, Math.floor((now.getTime() - Date.parse(effectiveEnd)) / 60_000));
}

/**
 * What a screen shows for an open visit: overrun once the effective end has passed, whether or not
 * an alert was pushed (a late arrival is highlighted but never pushed, DEC-33).
 */
export function overrunOf(
  effectiveEnd: string,
  visit: { readonly checkedOutAt: string | null; readonly voidedAt: string | null } | null,
  now: Date,
): { overrun: boolean; minutesOver: number } {
  const open = visit !== null && visit.checkedOutAt === null && visit.voidedAt === null;
  const over = open && Date.parse(effectiveEnd) < now.getTime();
  return { overrun: over, minutesOver: over ? minutesOver(effectiveEnd, now) : 0 };
}
