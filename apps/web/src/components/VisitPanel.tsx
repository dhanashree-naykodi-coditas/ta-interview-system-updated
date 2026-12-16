import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { Link } from 'react-router';
import type {
  CheckInResult,
  ExtensionResult,
  InterviewView,
  PublicSettings,
  VisitHistoryPage,
} from '@ta/contracts';
import { formatTime, minutesText, useOfficeTimeZone } from '../office-time.js';
import { useApi } from '../session/context.js';
import { CheckInDialog } from './CheckInDialog.js';
import { LoadError } from './LoadError.js';
import { CheckOutDialog, CorrectionDialog, DelayDialog, ExtendDialog } from './VisitDialogs.js';

type Dialog = 'check-in' | 'extend' | 'check-out' | 'delay' | 'correct' | null;
const FALLBACK_MAX = 2;
const FALLBACK_MINUTES = 15;

/**
 * The visit of one interview: Expected, IN or OUT, and the actions that belong to each state
 * (FR-CHK, FR-EXT, FR-OUT). Every button names the candidate and every result is announced in a
 * polite live region (docs/ui-design.md section 9). The server decides what is allowed; the
 * panel only shows it.
 */
export function VisitPanel({
  interview,
  candidateName,
  interviewerName,
}: {
  readonly interview: InterviewView;
  readonly candidateName: string;
  readonly interviewerName: string;
}) {
  const api = useApi();
  const client = useQueryClient();
  const zone = useOfficeTimeZone();
  const [dialog, setDialog] = useState<Dialog>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const settings = useQuery({
    queryKey: ['settings', 'public'],
    queryFn: () => api.get<PublicSettings>('/api/v1/settings/public'),
    staleTime: 5 * 60_000,
  });
  const visits = useQuery({
    queryKey: ['candidate-visits', interview.candidateId],
    queryFn: () => api.get<VisitHistoryPage>(`/api/v1/candidates/${interview.candidateId}/visits`),
  });

  if (
    interview.status !== 'scheduled' &&
    !visits.data?.items.some((v) => v.interviewId === interview.id)
  )
    return null;
  if (visits.isPending) return <p aria-busy="true">Loading the visit…</p>;
  if (visits.isError)
    return <LoadError error={visits.error} onRetry={() => void visits.refetch()} />;

  const visit = visits.data.items.find(
    (v) => v.interviewId === interview.id && v.status !== 'voided',
  );
  const max = settings.data?.maxExtensions ?? FALLBACK_MAX;
  const minutes = settings.data?.extensionMinutes ?? FALLBACK_MINUTES;
  const used = visit?.extensionsUsed ?? 0;

  const refresh = () => {
    void client.invalidateQueries({ queryKey: ['candidate-visits', interview.candidateId] });
    void client.invalidateQueries({ queryKey: ['interview', interview.id] });
    void client.invalidateQueries({ queryKey: ['interviews'] });
    void client.invalidateQueries({ queryKey: ['check-in-expected'] });
  };
  const done = (message: string) => {
    setDialog(null);
    setNotice(message);
    refresh();
  };

  return (
    <section className="panel" aria-label="Visit">
      <h2>Visit</h2>
      {!visit ? (
        <div>
          <p>Not checked in.</p>
          <div className="actions">
            <button type="button" className="primary" onClick={() => setDialog('check-in')}>
              Check in
            </button>
          </div>
        </div>
      ) : visit.status === 'in' ? (
        <div>
          <p>
            <strong>IN since {formatTime(visit.checkedInAt, zone)}</strong>
            {visit.lateMinutes > 0 ? ` (${minutesText(visit.lateMinutes)} late)` : ''}.
          </p>
          <p>
            {used} of {max} extensions used.
          </p>
          <div className="actions">
            <button type="button" disabled={used >= max} onClick={() => setDialog('extend')}>
              Extend by {minutes} minutes
            </button>
            <button type="button" onClick={() => setDialog('delay')}>
              Interviewer is late
            </button>
            <button type="button" className="primary" onClick={() => setDialog('check-out')}>
              Check out
            </button>
            <button type="button" onClick={() => setDialog('correct')}>
              Correct this visit
            </button>
          </div>
          {used >= max ? (
            <p>Both extensions used. Check out, or reschedule the next round.</p>
          ) : null}
        </div>
      ) : (
        <div>
          <p>
            <strong>
              OUT at {visit.checkedOutAt ? formatTime(visit.checkedOutAt, zone) : 'unknown'}
            </strong>{' '}
            after {minutesText(visit.actualMinutes)}.
          </p>
          <div className="actions">
            <button type="button" onClick={() => setDialog('correct')}>
              Correct this visit
            </button>
          </div>
        </div>
      )}
      {visit ? (
        <p>
          <Link to={`/visits?candidateId=${interview.candidateId}`}>Visit history</Link>
        </p>
      ) : null}
      <p role="status" aria-live="polite">
        {notice}
      </p>

      {dialog === 'check-in' ? (
        <CheckInDialog
          interviewId={interview.id}
          candidateName={candidateName}
          interviewerName={interviewerName}
          start={interview.start}
          end={interview.effectiveEnd}
          zone={zone}
          photo={null}
          onClose={() => setDialog(null)}
          onDone={(result: CheckInResult) =>
            done(
              result.alreadyCheckedIn
                ? `${candidateName} was already checked in.`
                : `${candidateName} is checked in.`,
            )
          }
        />
      ) : null}
      {dialog === 'extend' ? (
        <ExtendDialog
          interviewId={interview.id}
          used={used}
          max={max}
          minutes={minutes}
          zone={zone}
          onClose={() => setDialog(null)}
          onDone={(result: ExtensionResult) =>
            done(`Extended to ${formatTime(result.effectiveEnd, zone)}.`)
          }
        />
      ) : null}
      {dialog === 'check-out' ? (
        <CheckOutDialog
          interviewId={interview.id}
          candidateName={candidateName}
          zone={zone}
          onClose={() => setDialog(null)}
          onDone={() => done(`${candidateName} is checked out.`)}
        />
      ) : null}
      {dialog === 'delay' ? (
        <DelayDialog
          interviewId={interview.id}
          zone={zone}
          onClose={() => setDialog(null)}
          onDone={() => done('The slot was moved.')}
        />
      ) : null}
      {dialog === 'correct' && visit ? (
        <CorrectionDialog
          visitId={visit.visitId}
          checkedInAt={visit.checkedInAt}
          checkedOutAt={visit.checkedOutAt}
          zone={zone}
          onClose={() => setDialog(null)}
          onDone={() => done('The correction was saved.')}
        />
      ) : null}
    </section>
  );
}
