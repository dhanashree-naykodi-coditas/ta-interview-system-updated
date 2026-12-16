import { useInfiniteQuery, useQuery } from '@tanstack/react-query';
import { useState, type FormEvent } from 'react';
import {
  AUDIT_ACTIONS,
  type AuditPage as AuditPageData,
  type AuditRecordView,
  type PublicSettings,
} from '@ta/contracts';
import { ApiError } from '../api/client.js';
import { Field } from '../components/Field.js';
import { useDelayedFlag } from '../hooks.js';
import { useApi } from '../session/context.js';

const PAGE_SIZE = 50;
const ACTOR_TYPE_LABEL = { user: 'User', operator: 'Operator', system: 'System' } as const;

interface Filters {
  action: string;
  targetType: string;
  targetId: string;
  actorId: string;
  from: string;
  to: string;
}
const NO_FILTERS: Filters = {
  action: '',
  targetType: '',
  targetId: '',
  actorId: '',
  from: '',
  to: '',
};

/** The browser's own midnight for a date field; the office and the TA team share a time zone. */
const startOfDay = (date: string) =>
  date ? new Date(`${date}T00:00:00`).toISOString() : undefined;
const endOfDay = (date: string) =>
  date ? new Date(`${date}T23:59:59.999`).toISOString() : undefined;
const text = (value: string) => value.trim() || undefined;

function formatTime(iso: string, timeZone: string): string {
  try {
    return new Intl.DateTimeFormat(undefined, {
      dateStyle: 'medium',
      timeStyle: 'medium',
      timeZone,
    }).format(new Date(iso));
  } catch {
    return iso;
  }
}

const COLUMNS = ['When', 'Who', 'Action', 'Target', 'Reason', 'Details'] as const;

function RecordRow({ record, timeZone }: { record: AuditRecordView; timeZone: string }) {
  const [open, setOpen] = useState(false);
  const show = (value: unknown) =>
    value === null || value === undefined ? 'nothing' : JSON.stringify(value, null, 2);
  return (
    <tr>
      <td data-label="When">
        <time dateTime={record.occurredAt}>{formatTime(record.occurredAt, timeZone)}</time>
      </td>
      <td data-label="Who">
        {record.actorLabel} <span className="tag">{ACTOR_TYPE_LABEL[record.actorType]}</span>
      </td>
      <td data-label="Action">
        <code>{record.action}</code>
      </td>
      <td data-label="Target">
        {record.targetType} <code>{record.targetId}</code>
      </td>
      <td data-label="Reason">{record.reason ?? ''}</td>
      <td data-label="Details">
        <button type="button" className="link" aria-expanded={open} onClick={() => setOpen(!open)}>
          {open ? 'Hide details' : 'Show details'}
        </button>
        {open ? (
          <div className="details">
            <p>Before</p>
            <pre>{show(record.before)}</pre>
            <p>After</p>
            <pre>{show(record.after)}</pre>
            {record.requestId ? <p>Request ID: {record.requestId}</p> : null}
          </div>
        ) : null}
      </td>
    </tr>
  );
}

/** `/audit`: read-only browsing of the audit trail, newest first (FR-AUD-04). */
export function AuditPage() {
  const api = useApi();
  const [draft, setDraft] = useState<Filters>(NO_FILTERS);
  const [applied, setApplied] = useState<Filters>(NO_FILTERS);
  const [rangeError, setRangeError] = useState<string | null>(null);

  const settings = useQuery({
    queryKey: ['settings', 'public'],
    queryFn: () => api.get<PublicSettings>('/api/v1/settings/public'),
    staleTime: 5 * 60_000,
  });
  // Until the office time zone is known (or if it cannot be loaded) times are shown in UTC, and the
  // page says so; rows are not drawn in the wrong zone and corrected afterwards.
  const timeZone = settings.data?.officeTimeZone ?? 'UTC';

  const audit = useInfiniteQuery({
    queryKey: ['audit', applied],
    initialPageParam: undefined as string | undefined,
    queryFn: ({ pageParam }) =>
      api.get<AuditPageData>('/api/v1/audit', {
        query: {
          action: text(applied.action),
          targetType: text(applied.targetType),
          targetId: text(applied.targetId),
          actorId: text(applied.actorId),
          from: startOfDay(applied.from),
          to: endOfDay(applied.to),
          cursor: pageParam,
          limit: PAGE_SIZE,
        },
      }),
    getNextPageParam: (last) => last.nextCursor ?? undefined,
    retry: false,
  });

  // Rows wait for the time zone so they are never drawn in the wrong one.
  const records = settings.isPending ? [] : (audit.data?.pages.flatMap((page) => page.items) ?? []);
  const loadingFirst = audit.isPending || settings.isPending;
  const showSkeleton = useDelayedFlag(loadingFirst, 300);
  const filtered = Object.values(applied).some((v) => v.trim() !== '');
  const error =
    audit.error instanceof ApiError
      ? audit.error
      : audit.error
        ? new ApiError('server', 0, 'Something went wrong. Try again.')
        : null;
  // An ended session is explained by the sign-in dialog; do not show a second message behind it.
  const showError = error && error.code !== 'unauthenticated';

  function apply(event: FormEvent) {
    event.preventDefault();
    if (draft.from && draft.to && draft.from > draft.to) {
      setRangeError('From must not be after To.');
      return;
    }
    setRangeError(null);
    const same = JSON.stringify(draft) === JSON.stringify(applied);
    setApplied(draft);
    if (same) void audit.refetch();
  }

  function clear() {
    setDraft(NO_FILTERS);
    setRangeError(null);
    const same = JSON.stringify(NO_FILTERS) === JSON.stringify(applied);
    setApplied(NO_FILTERS);
    if (same) void audit.refetch();
  }

  const set = (key: keyof Filters) => (event: { target: { value: string } }) =>
    setDraft({ ...draft, [key]: event.target.value });

  return (
    <div>
      <h1>Audit log</h1>
      <p>Every change made in the system, newest first. This list cannot be edited.</p>
      <p>Times are shown in {timeZone}.</p>
      <form className="filters" onSubmit={apply} noValidate>
        <div className="field">
          <label htmlFor="audit-action">Action</label>
          <select id="audit-action" value={draft.action} onChange={set('action')}>
            <option value="">Any action</option>
            {AUDIT_ACTIONS.map((action) => (
              <option key={action} value={action}>
                {action}
              </option>
            ))}
          </select>
        </div>
        <Field
          label="Target type"
          maxLength={200}
          value={draft.targetType}
          onChange={set('targetType')}
        />
        <Field
          label="Target ID"
          maxLength={200}
          value={draft.targetId}
          onChange={set('targetId')}
        />
        <Field label="Actor ID" maxLength={200} value={draft.actorId} onChange={set('actorId')} />
        <Field
          label="From"
          type="date"
          value={draft.from}
          onChange={set('from')}
          error={rangeError ?? undefined}
        />
        <Field label="To" type="date" value={draft.to} onChange={set('to')} />
        <div className="actions">
          <button type="submit" className="primary">
            Apply filters
          </button>
          <button type="button" onClick={clear}>
            Clear filters
          </button>
        </div>
      </form>

      <section aria-label="Audit records" aria-busy={loadingFirst}>
        {loadingFirst && showSkeleton ? (
          <div data-testid="skeleton" className="skeleton" aria-hidden="true" />
        ) : null}
        {showError ? (
          <div className="form-alert" role="alert">
            <p>{error.message}</p>
            {error.requestId ? <p className="small">Reference: {error.requestId}</p> : null}
            <button type="button" onClick={() => void audit.refetch()}>
              Retry
            </button>
          </div>
        ) : null}
        {audit.isSuccess && !settings.isPending && records.length === 0 ? (
          <p>
            {filtered ? 'No audit records match these filters.' : 'There are no audit records yet.'}
          </p>
        ) : null}
        {records.length > 0 ? (
          <div className="table-wrap">
            <table>
              <caption className="visually-hidden">Audit log</caption>
              <thead>
                <tr>
                  {COLUMNS.map((heading) => (
                    <th key={heading} scope="col">
                      {heading}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {records.map((record) => (
                  <RecordRow key={record.id} record={record} timeZone={timeZone} />
                ))}
              </tbody>
            </table>
          </div>
        ) : null}
        <p role="status" className="small">
          {audit.isSuccess && records.length > 0 ? `${records.length} records loaded.` : ''}
        </p>
        {audit.hasNextPage ? (
          <button
            type="button"
            onClick={() => void audit.fetchNextPage()}
            disabled={audit.isFetchingNextPage}
          >
            {audit.isFetchingNextPage ? 'Loading…' : 'Load more'}
          </button>
        ) : null}
      </section>
    </div>
  );
}
