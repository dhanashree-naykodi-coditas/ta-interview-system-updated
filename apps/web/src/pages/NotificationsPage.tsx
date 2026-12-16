import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { Link } from 'react-router';
import { LoadError } from '../components/LoadError.js';
import { formatTime, useOfficeTimeZone } from '../office-time.js';
import { currentEndpoint, enablePush, pushSupported } from '../push.js';
import { useApi } from '../session/context.js';

interface SubscriptionRow {
  id: string;
  label: string;
  status: string;
}
interface AlertRow {
  id: string;
  interviewId: string;
  state: string;
  effectiveEnd: string;
}
interface TestResult {
  subscriptionId: string;
  label: string;
  outcome: 'sent' | 'gone' | 'failed';
}

const ALERT_STATE: Record<string, string> = {
  no_subscribers: 'No one could be reached: nobody had alerts turned on.',
  failed: 'Delivery failed.',
  pending: 'Being sent.',
  sent: 'Sent, not yet acknowledged.',
};

function testLine(result: TestResult): string {
  if (result.outcome === 'sent') return `Sent to ${result.label}.`;
  if (result.outcome === 'gone')
    return `${result.label}: this browser's alerts expired. Turn alerts on again.`;
  return `${result.label}: the test could not be delivered.`;
}

/** Alerts: turn overrun alerts on for this browser, test them, and see alerts nobody acknowledged (FR-NOT-04, 08, 11, 13). */
export function NotificationsPage() {
  const api = useApi();
  const zone = useOfficeTimeZone();
  const queryClient = useQueryClient();
  const supported = pushSupported();
  const [permission, setPermission] = useState<NotificationPermission>(
    supported ? Notification.permission : 'denied',
  );
  const [thisEndpoint, setThisEndpoint] = useState<string | null>(null);
  const [testResults, setTestResults] = useState<TestResult[] | null>(null);

  const key = useQuery({
    queryKey: ['push-key'],
    queryFn: () => api.get<{ publicKey: string | null }>('/api/v1/push/public-key'),
  });
  const mine = useQuery({
    queryKey: ['push-mine'],
    queryFn: () => api.get<SubscriptionRow[]>('/api/v1/push/subscriptions/mine'),
  });
  const alerts = useQuery({
    queryKey: ['alerts-open'],
    queryFn: () => api.get<AlertRow[]>('/api/v1/alerts', { query: { open: 'true' } }),
    refetchInterval: 30_000,
  });

  useEffect(() => {
    void currentEndpoint().then(setThisEndpoint);
  }, [mine.data]);

  const enable = useMutation({
    mutationFn: async () => {
      const publicKey = key.data?.publicKey;
      if (!publicKey) return;
      const result = await enablePush(api, publicKey);
      setPermission(Notification.permission);
      if (result === 'enabled') await queryClient.invalidateQueries({ queryKey: ['push-mine'] });
    },
  });
  const test = useMutation({
    mutationFn: () => api.post<{ results: TestResult[] }>('/api/v1/push/test'),
    onSuccess: (data) => {
      setTestResults(data.results);
      void queryClient.invalidateQueries({ queryKey: ['push-mine'] });
    },
  });
  const acknowledge = useMutation({
    mutationFn: (id: string) => api.post(`/api/v1/alerts/${id}/acknowledge`),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['alerts-open'] }),
  });

  const hasActive = (mine.data ?? []).some((s) => s.status === 'active');
  const notSetUp = key.isSuccess && !key.data.publicKey;

  return (
    <main id="main">
      <h1>Alerts</h1>

      <section aria-labelledby="alerts-this-browser">
        <h2 id="alerts-this-browser">Overrun alerts on this browser</h2>
        <p>
          When an interview runs past its time and the candidate is still in, the server sends an
          alert. It reaches you only while this browser is running (it can be minimised or in the
          background). If the browser is fully closed, the alert waits and shows in the list below
          once you are back.
        </p>
        {!supported ? (
          <p>This browser does not support push alerts. Use a current Chrome, Edge or Firefox.</p>
        ) : notSetUp ? (
          <p>Alerts are not set up on this server yet. Ask the person who runs it.</p>
        ) : permission === 'denied' ? (
          <p>
            Alerts are blocked in this browser. Allow notifications for this site in the browser’s
            site settings, then reload this page.
          </p>
        ) : thisEndpoint && hasActive ? (
          <p className="status-ok">Alerts are on for this browser.</p>
        ) : (
          <button
            type="button"
            onClick={() => enable.mutate()}
            disabled={enable.isPending || !key.data}
          >
            Enable alerts on this browser
          </button>
        )}
        {enable.isError ? <LoadError error={enable.error} /> : null}
      </section>

      <section aria-labelledby="alerts-browsers">
        <h2 id="alerts-browsers">Your browsers</h2>
        {mine.isError ? (
          <LoadError error={mine.error} onRetry={() => void mine.refetch()} />
        ) : (mine.data ?? []).length === 0 ? (
          <p>No browser has alerts turned on for you.</p>
        ) : (
          <ul aria-label="Your browsers">
            {(mine.data ?? []).map((s) => (
              <li key={s.id}>
                {s.label} {s.status === 'active' ? '' : '(expired: turn alerts on again)'}
              </li>
            ))}
          </ul>
        )}
        {hasActive && supported ? (
          <button type="button" onClick={() => test.mutate()} disabled={test.isPending}>
            Send a test notification
          </button>
        ) : null}
        {test.isError ? <LoadError error={test.error} /> : null}
        {testResults ? (
          <ul aria-label="Test result">
            {testResults.map((r) => (
              <li key={r.subscriptionId}>{testLine(r)}</li>
            ))}
          </ul>
        ) : null}
      </section>

      <section aria-labelledby="alerts-open">
        <h2 id="alerts-open">Open alerts</h2>
        {alerts.isError ? (
          <LoadError error={alerts.error} onRetry={() => void alerts.refetch()} />
        ) : (alerts.data ?? []).length === 0 ? (
          <p>No open alerts.</p>
        ) : (
          <ul aria-label="Open alerts">
            {(alerts.data ?? []).map((a) => (
              <li key={a.id}>
                <p>
                  Interview was due to end at {formatTime(a.effectiveEnd, zone)}.{' '}
                  {ALERT_STATE[a.state] ?? a.state}
                </p>
                <Link to={`/interviews/${a.interviewId}`}>View interview</Link>{' '}
                <button
                  type="button"
                  onClick={() => acknowledge.mutate(a.id)}
                  disabled={acknowledge.isPending}
                >
                  Acknowledge
                </button>
              </li>
            ))}
          </ul>
        )}
        {acknowledge.isError ? <LoadError error={acknowledge.error} /> : null}
      </section>
    </main>
  );
}
