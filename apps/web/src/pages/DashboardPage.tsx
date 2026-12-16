import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router';
import {
  DASHBOARD_STATUS_FILTERS,
  type DashboardDay,
  type DashboardRow,
  type DashboardStatusFilter,
  type PublicSettings,
} from '@ta/contracts';
import { CheckOutDialog, ExtendDialog } from '../components/VisitDialogs.js';
import { LoadError } from '../components/LoadError.js';
import { SelectField } from '../components/SelectField.js';
import { formatTime, useOfficeTimeZone } from '../office-time.js';
import { useInterviewers } from '../queries.js';
import { useApi } from '../session/context.js';

const FILTER_LABEL: Record<DashboardStatusFilter, string> = {
  active: 'Active',
  expected: 'Expected',
  in: 'IN',
  out: 'OUT',
  cancelled: 'Cancelled',
  rescheduled: 'Rescheduled',
  all: 'All',
};

function isFilter(value: string | null): value is DashboardStatusFilter {
  return value !== null && (DASHBOARD_STATUS_FILTERS as readonly string[]).includes(value);
}

type Dialog =
  | { readonly kind: 'extend'; readonly row: DashboardRow }
  | { readonly kind: 'out'; readonly row: DashboardRow };

/**
 * The day view (FR-DASH-01 to 11): one request per refresh, polled while the page is visible. The
 * server decides statuses, overrun and which actions are allowed; this screen only shows them.
 */
export function DashboardPage() {
  const api = useApi();
  const zone = useOfficeTimeZone();
  const queryClient = useQueryClient();
  const interviewers = useInterviewers();
  const [params, setParams] = useSearchParams();
  const [dialog, setDialog] = useState<Dialog | null>(null);
  const [dismissedPush, setDismissedPush] = useState(false);

  const date = params.get('date') ?? '';
  const interviewerId = params.get('interviewer') ?? '';
  const statusParam = params.get('status');
  const status: DashboardStatusFilter = isFilter(statusParam) ? statusParam : 'active';

  const settings = useQuery({
    queryKey: ['settings', 'public'],
    queryFn: () => api.get<PublicSettings>('/api/v1/settings/public'),
    staleTime: 5 * 60_000,
  });
  const pollSeconds = settings.data?.dashboardPollSeconds ?? 15;

  const dayQuery = useQuery({
    queryKey: ['dashboard', date, interviewerId, status],
    queryFn: () =>
      api.get<DashboardDay>('/api/v1/dashboard/day', {
        query: { date, interviewerId, status },
        background: true,
      }),
    // Refetch on a timer, never while the tab is hidden; coming back refetches at once.
    refetchInterval: () =>
      typeof document !== 'undefined' && document.visibilityState === 'hidden'
        ? false
        : pollSeconds * 1000 + Math.floor(Math.random() * 2000),
    refetchOnWindowFocus: true,
    retry: false,
  });
  const data = dayQuery.data;

  // The title badge: a count of overruns in the tab title, so it shows on another tab.
  const overruns = data?.summary.overrun ?? 0;
  useEffect(() => {
    document.title = overruns > 0 ? `(${overruns}) Overrun – TA Interviews` : 'TA Interviews';
  }, [overruns]);

  function setParam(name: string, value: string) {
    const next = new URLSearchParams(params);
    if (value) next.set(name, value);
    else next.delete(name);
    setParams(next);
  }
  const refresh = () => void queryClient.invalidateQueries({ queryKey: ['dashboard'] });

  async function acknowledge(alertId: string) {
    try {
      await api.post(`/api/v1/alerts/${alertId}/acknowledge`);
    } catch {
      // The next refresh shows whether it took; the alert stays listed until it did.
    }
    refresh();
  }

  const stale = dayQuery.isError && data !== undefined;

  return (
    <div>
      <h1>Dashboard</h1>

      <div className="filters">
        <div className="field">
          <label htmlFor="dash-date">Date</label>
          <input
            id="dash-date"
            type="date"
            value={date || data?.date || ''}
            onChange={(e) => setParam('date', e.target.value)}
          />
        </div>
        <SelectField
          label="Interviewer"
          value={interviewerId}
          onChange={(e) => setParam('interviewer', e.target.value)}
        >
          <option value="">All interviewers</option>
          {interviewers.data?.map((i) => (
            <option key={i.id} value={i.id}>
              {i.name}
            </option>
          ))}
        </SelectField>
        <button type="button" onClick={refresh}>
          Refresh
        </button>
      </div>

      {stale ? (
        <div className="form-alert" role="status">
          Not updating. Showing the last data from {formatTime(data.serverNow, zone)}. Retrying…
        </div>
      ) : null}

      {dayQuery.isError && data === undefined ? (
        <LoadError error={dayQuery.error} onRetry={refresh} />
      ) : null}

      {data ? (
        <>
          <div role="group" aria-label="Summary" className="summary">
            {(['expected', 'in', 'out'] as const).map((key) => (
              <button
                key={key}
                type="button"
                aria-pressed={status === key}
                onClick={() => setParam('status', status === key ? '' : key)}
              >
                {FILTER_LABEL[key]} {data.summary[key]}
              </button>
            ))}
            <span className={data.summary.overrun > 0 ? 'overrun-count' : undefined}>
              Overrun {data.summary.overrun}
            </span>
            <SelectField
              label="Show"
              value={status}
              onChange={(e) =>
                setParam('status', e.target.value === 'active' ? '' : e.target.value)
              }
            >
              {DASHBOARD_STATUS_FILTERS.map((s) => (
                <option key={s} value={s}>
                  {FILTER_LABEL[s]}
                </option>
              ))}
            </SelectField>
          </div>

          {data.banners.openAlerts.length > 0 ? (
            <section aria-label="Open alerts" className="form-alert">
              <h2>Open alerts</h2>
              <ul>
                {data.banners.openAlerts.map((a) => (
                  <li key={a.alertId}>
                    {a.candidateName} with {a.interviewer}: {a.minutesOver} min over.{' '}
                    <Link to={`/interviews/${a.interviewId}`}>Open interview</Link>{' '}
                    <button type="button" onClick={() => void acknowledge(a.alertId)}>
                      Acknowledge
                    </button>
                  </li>
                ))}
              </ul>
            </section>
          ) : null}

          {!data.banners.myPushActive && !dismissedPush ? (
            <div className="status-info" role="note">
              Alerts are not turned on in this browser.{' '}
              <Link to="/notifications">Turn them on</Link>{' '}
              <button type="button" onClick={() => setDismissedPush(true)}>
                Dismiss
              </button>
            </div>
          ) : null}

          {data.rows.length === 0 ? (
            <p>
              No interviews for this day. <Link to="/interviews/new">Schedule an interview</Link>.
            </p>
          ) : (
            <div className="table-wrap">
              <table aria-label={`Interviews for ${data.date}`}>
                <thead>
                  <tr>
                    <th scope="col">Candidate</th>
                    <th scope="col">Email</th>
                    <th scope="col">Phone</th>
                    <th scope="col">Interviewer</th>
                    <th scope="col">Time</th>
                    <th scope="col">Duration</th>
                    <th scope="col">Status</th>
                    <th scope="col">Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {data.rows.map((r) => (
                    <tr key={r.interviewId} className={r.flags.overrun ? 'row-overrun' : undefined}>
                      <td data-label="Candidate">
                        <Link to={`/interviews/${r.interviewId}`}>{r.candidate.name}</Link>
                      </td>
                      <td data-label="Email">{r.candidate.email ?? '—'}</td>
                      <td data-label="Phone">{r.candidate.phone ?? '—'}</td>
                      <td data-label="Interviewer">{r.interviewer.name}</td>
                      <td data-label="Time">
                        {formatTime(r.start, zone)} to {formatTime(r.effectiveEnd, zone)}
                      </td>
                      <td data-label="Duration">{r.durationMinutes} min</td>
                      <td data-label="Status">
                        {r.status}
                        {r.flags.overrun ? (
                          <strong className="flag"> {r.flags.minutesOver} min over</strong>
                        ) : null}
                        {r.flags.late ? <span className="flag"> Late</span> : null}
                        {r.flags.noCheckIn ? <span className="flag"> Not arrived</span> : null}
                      </td>
                      <td data-label="Actions">
                        {r.actions.checkIn ? (
                          <Link to={`/interviews/${r.interviewId}`}>Check in</Link>
                        ) : null}
                        {r.actions.extend ? (
                          <button
                            type="button"
                            onClick={() => setDialog({ kind: 'extend', row: r })}
                          >
                            Extend
                          </button>
                        ) : null}
                        {r.actions.checkOut ? (
                          <button type="button" onClick={() => setDialog({ kind: 'out', row: r })}>
                            Check out
                          </button>
                        ) : null}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          {data.truncated ? <p>Only the first rows are shown. Narrow the filters.</p> : null}
        </>
      ) : null}

      {dialog?.kind === 'extend' ? (
        <ExtendDialog
          zone={zone}
          interviewId={dialog.row.interviewId}
          used={dialog.row.extensionsUsed}
          max={dialog.row.extensionsUsed + dialog.row.extensionsRemaining}
          minutes={15}
          onClose={() => setDialog(null)}
          onDone={() => {
            setDialog(null);
            refresh();
          }}
        />
      ) : null}
      {dialog?.kind === 'out' ? (
        <CheckOutDialog
          zone={zone}
          interviewId={dialog.row.interviewId}
          candidateName={dialog.row.candidate.name}
          onClose={() => setDialog(null)}
          onDone={() => {
            setDialog(null);
            refresh();
          }}
        />
      ) : null}
    </div>
  );
}
