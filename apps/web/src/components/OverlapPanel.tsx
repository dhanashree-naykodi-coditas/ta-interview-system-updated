import type { OverlapMatch } from '@ta/contracts';
import { formatTime } from '../office-time.js';

export function describeOverlap(match: OverlapMatch, zone: string): string {
  const when = `${formatTime(match.start, zone)} to ${formatTime(match.end, zone)}`;
  return match.with === 'interviewer'
    ? `${match.interviewerName} is already interviewing ${match.candidateName}, ${when}.`
    : `${match.candidateName} already has an interview with ${match.interviewerName}, ${when}.`;
}

/** The confirmation step that names each conflict before an interview is saved anyway (F5, api-specification section 4). */
export function OverlapPanel({
  matches,
  zone,
  busy,
  onConfirm,
}: {
  matches: readonly OverlapMatch[];
  zone: string;
  busy: boolean;
  onConfirm: () => void;
}) {
  return (
    <section className="panel" role="region" aria-label="Overlapping interviews">
      <h3>This time overlaps another interview</h3>
      <ul>
        {matches.map((match) => (
          <li key={match.interviewId}>{describeOverlap(match, zone)}</li>
        ))}
      </ul>
      <button type="button" onClick={onConfirm} disabled={busy}>
        Save anyway
      </button>
    </section>
  );
}
