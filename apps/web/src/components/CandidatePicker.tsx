import { useQuery } from '@tanstack/react-query';
import { useId, useState } from 'react';
import { Link } from 'react-router';
import type { CandidateListItem, CandidateSearchResult } from '@ta/contracts';
import { useDebounced } from '../hooks.js';
import { useApi } from '../session/context.js';
import { LoadError } from './LoadError.js';

export interface CandidatePickerProps {
  readonly label: string;
  /** Without `onPick` the results are links to each candidate's page. */
  readonly onPick?: (item: CandidateListItem) => void;
  /** Builds the button text of a result, for example "Keep Asha Rau". */
  readonly pickLabel?: (name: string) => string;
  /** A candidate that must not be offered (the one being merged away). */
  readonly excludeId?: string;
}

const MIN_CHARS = 2;

/** One search box for candidates (FR-CAND-02): results are masked, never more than 20. */
export function CandidatePicker({ label, onPick, pickLabel, excludeId }: CandidatePickerProps) {
  const api = useApi();
  const [text, setText] = useState('');
  const query = useDebounced(text.trim(), 250);
  const hintId = useId();
  const search = useQuery({
    queryKey: ['candidates', 'search', query],
    queryFn: () => api.get<CandidateSearchResult>('/api/v1/candidates', { query: { q: query } }),
    enabled: query.length >= MIN_CHARS,
  });
  const typed = text.trim().length;
  const items = (search.data?.items ?? []).filter((item) => item.id !== excludeId);

  return (
    <div className="picker">
      <div className="field">
        <label htmlFor={`${hintId}-box`}>{label}</label>
        <input
          id={`${hintId}-box`}
          type="search"
          role="searchbox"
          autoComplete="off"
          maxLength={200}
          value={text}
          aria-describedby={hintId}
          onChange={(event) => setText(event.target.value)}
        />
        <p className="hint" id={hintId}>
          {typed < MIN_CHARS
            ? 'Type at least 2 characters to search.'
            : 'Search by name, email or phone.'}
        </p>
      </div>
      <div aria-live="polite" aria-busy={search.isFetching}>
        {search.isError ? (
          <LoadError error={search.error} onRetry={() => void search.refetch()} />
        ) : null}
        {search.isSuccess && query === text.trim() ? (
          items.length === 0 ? (
            <p>
              No candidate matches '{query}'. Check the spelling or{' '}
              <Link to="/interviews/new">schedule an interview</Link> first.
            </p>
          ) : (
            <ul className="results" aria-label="Candidates found">
              {items.map((item) => (
                <li key={item.id}>
                  {onPick ? (
                    <button
                      type="button"
                      aria-label={pickLabel ? pickLabel(item.name) : item.name}
                      onClick={() => onPick(item)}
                    >
                      {item.name}
                    </button>
                  ) : (
                    <Link to={`/candidates/${item.id}`}>{item.name}</Link>
                  )}{' '}
                  <span className="small">
                    {[item.emailMasked, item.phoneMasked].filter(Boolean).join(' · ')}
                  </span>
                </li>
              ))}
            </ul>
          )
        ) : null}
      </div>
    </div>
  );
}
