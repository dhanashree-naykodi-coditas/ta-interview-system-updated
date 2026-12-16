import { useInfiniteQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { useSearchParams } from 'react-router';
import { MAX_EXPORT_DAYS, type VisitHistoryPage as Page } from '@ta/contracts';
import { Field } from '../components/Field.js';
import { LoadError } from '../components/LoadError.js';
import { SelectField } from '../components/SelectField.js';
import { formatTime, useOfficeTimeZone } from '../office-time.js';
import { useInterviewers } from '../queries.js';
import { useApi } from '../session/context.js';

const DAY_MS = 86_400_000;
const PAGE_SIZE = 50;

interface Filters {
  readonly from: string;
  readonly to: string;
  readonly interviewerId: string;
  readonly candidateId: string;
}

/** Whole days from `from` to `to` inclusive, or null when either is not a date. */
function spanDays(from: string, to: string): number | null {
  const a = Date.parse(`${from}T00:00:00Z`);
  const b = Date.parse(`${to}T00:00:00Z`);
  return Number.isNaN(a) || Number.isNaN(b) ? null : Math.round((b - a) / DAY_MS) + 1;
}

/** Visit history (FR-OUT-03, FR-OUT-05): scheduled against actual times, with a CSV export of a date range. */
export function VisitHistoryPage() {
  const api = useApi();
  const zone = useOfficeTimeZone();
  const interviewers = useInterviewers();
  const [params] = useSearchParams();
  const [draft, setDraft] = useState<Filters>({
    from: params.get('from') ?? '',
    to: params.get('to') ?? '',
    interviewerId: params.get('interviewerId') ?? '',
    candidateId: params.get('candidateId') ?? '',
  });
  const [applied, setApplied] = useState<Filters>(draft);

  const history = useInfiniteQuery({
    queryKey: ['visit-history', applied],
    initialPageParam: '',
    queryFn: ({ pageParam }) => {
      const query: Record<string, string> = { limit: String(PAGE_SIZE) };
      for (const key of ['from', 'to', 'interviewerId', 'candidateId'] as const)
        if (applied[key]) query[key] = applied[key];
      if (pageParam) query.cursor = pageParam;
      return api.get<Page>('/api/v1/visits', { query });
    },
    getNextPageParam: (last) => last.nextCursor ?? undefined,
  });

  const days = draft.from && draft.to ? spanDays(draft.from, draft.to) : null;
  const tooLong = days !== null && days > MAX_EXPORT_DAYS;
  const canExport = days !== null && days >= 1 && !tooLong;
  const exportHref = `/api/v1/visits/export.csv?from=${draft.from}&to=${draft.to}${
    draft.interviewerId ? `&interviewerId=${draft.interviewerId}` : ''
  }`;
  const items = history.data?.pages.flatMap((p) => p.items) ?? [];

  return (
    <div>
      <h1>Visit history</h1>

      <form
        className="filters"
        onSubmit={(event) => {
          event.preventDefault();
          setApplied(draft);
        }}
      >
        <Field
          label="From"
          type="date"
          value={draft.from}
          onChange={(event) => setDraft({ ...draft, from: event.target.value })}
        />
        <Field
          label="To"
          type="date"
          value={draft.to}
          onChange={(event) => setDraft({ ...draft, to: event.target.value })}
        />
        <SelectField
          label="Interviewer"
          value={draft.interviewerId}
          onChange={(event) => setDraft({ ...draft, interviewerId: event.target.value })}
        >
          <option value="">All interviewers</option>
          {(interviewers.data ?? []).map((i) => (
            <option key={i.id} value={i.id}>
              {i.name}
            </option>
          ))}
        </SelectField>
        <div className="actions">
          <button type="submit" className="primary">
            Apply filters
          </button>
          {canExport ? (
            <a className="button" href={exportHref}>
              Export CSV
            </a>
          ) : null}
        </div>
        {tooLong ? (
          <p className="field-error">
            The export covers at most {MAX_EXPORT_DAYS} days. Choose a shorter range.
          </p>
        ) : null}
      </form>

      {history.isError ? (
        <LoadError error={history.error} onRetry={() => void history.refetch()} />
      ) : history.isPending ? (
        <p aria-busy="true">Loading…</p>
      ) : items.length === 0 ? (
        <p>No visits match these filters.</p>
      ) : (
        <div className="table-wrap">
          <table aria-label="Visit history">
            <thead>
              <tr>
                <th scope="col">Candidate</th>
                <th scope="col">Interviewer</th>
                <th scope="col">Scheduled</th>
                <th scope="col">In</th>
                <th scope="col">Out</th>
                <th scope="col">Overrun</th>
                <th scope="col">Extensions</th>
                <th scope="col">Status</th>
              </tr>
            </thead>
            <tbody>
              {items.map((v) => (
                <tr key={v.visitId}>
                  <th scope="row" data-label="Candidate">
                    {v.candidateName}
                  </th>
                  <td data-label="Interviewer">{v.interviewerName}</td>
                  <td data-label="Scheduled">
                    {formatTime(v.scheduledStart, zone)} ({v.scheduledMinutes} min)
                  </td>
                  <td data-label="In">
                    {formatTime(v.checkedInAt, zone)}
                    {v.lateMinutes > 0 ? ` (${v.lateMinutes} min late)` : ''}
                  </td>
                  <td data-label="Out">
                    {v.checkedOutAt ? formatTime(v.checkedOutAt, zone) : '—'}
                  </td>
                  <td data-label="Overrun">
                    {v.overrunMinutes > 0 ? `${v.overrunMinutes} min over` : '—'}
                  </td>
                  <td data-label="Extensions">{v.extensionsUsed}</td>
                  <td data-label="Status">
                    {v.status === 'voided' ? (
                      <span>Voided{v.voidReason ? `: ${v.voidReason}` : ''}</span>
                    ) : v.status === 'in' ? (
                      'IN'
                    ) : (
                      'OUT'
                    )}
                    {v.corrections > 0 ? ` (${v.corrections} corrections)` : ''}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {history.hasNextPage ? (
        <div className="actions">
          <button
            type="button"
            disabled={history.isFetchingNextPage}
            onClick={() => void history.fetchNextPage()}
          >
            Load more
          </button>
        </div>
      ) : null}
    </div>
  );
}
