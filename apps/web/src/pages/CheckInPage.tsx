import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router';
import type {
  CheckInInterviewItem,
  CheckInResult,
  CheckInSearchResult,
  ExpectedItem,
} from '@ta/contracts';
import { CheckInDialog, type PhotoToSend } from '../components/CheckInDialog.js';
import { LoadError } from '../components/LoadError.js';
import { PhotoCapture } from '../components/PhotoCapture.js';
import { useDebounced } from '../hooks.js';
import { formatDateTime, formatTime, useOfficeTimeZone } from '../office-time.js';
import { useApi } from '../session/context.js';

const MIN_SEARCH = 2;
const UPLOAD_TIMEOUT_MS = 10_000;

interface Chosen {
  readonly interviewId: string;
  readonly candidateName: string;
  readonly interviewerName: string;
  readonly start: string;
  readonly end: string;
}
type PhotoState = 'none' | 'uploading' | 'saved' | 'failed' | 'skipped';
interface Done {
  readonly candidateName: string;
  readonly result: CheckInResult;
  readonly photo: PhotoState;
}

function unavailableText(item: CheckInInterviewItem, zone: string): string {
  switch (item.unavailable) {
    case 'cancelled':
      return 'Cancelled';
    case 'rescheduled':
      return 'Rescheduled';
    case 'in':
      return `Already IN since ${item.since ? formatTime(item.since, zone) : 'earlier'}`;
    case 'out':
      return `Already checked out${item.since ? ` at ${formatTime(item.since, zone)}` : ''}`;
    case 'not_today':
      return `Not scheduled today (${formatDateTime(item.start, zone)})`;
    default:
      return '';
  }
}

async function withTimeout<T>(work: Promise<T>): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const limit = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error('timeout')), UPLOAD_TIMEOUT_MS);
  });
  try {
    return await Promise.race([work, limit]);
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Find a candidate and check them in (FR-CHK-01 to 07). Search and the day's Expected list work with
 * no camera at all; the photo step is a separate, optional panel (FR-CHK-05). The photo is uploaded
 * only after the check-in exists, so a photo problem can never block a check-in (ADR-0010).
 */
export function CheckInPage() {
  const api = useApi();
  const client = useQueryClient();
  const zone = useOfficeTimeZone();
  const [text, setText] = useState('');
  const q = useDebounced(text.trim(), 300);
  const [photoOpen, setPhotoOpen] = useState(false);
  const [photo, setPhoto] = useState<PhotoToSend | null>(null);
  const [chosen, setChosen] = useState<Chosen | null>(null);
  const [done, setDone] = useState<Done | null>(null);
  const photoRef = useRef<PhotoToSend | null>(null);
  photoRef.current = photo;

  const searching = q.length >= MIN_SEARCH;
  const results = useQuery({
    queryKey: ['check-in-search', q],
    queryFn: () => api.get<CheckInSearchResult>('/api/v1/check-in/search', { query: { q } }),
    enabled: searching,
  });
  const expected = useQuery({
    queryKey: ['check-in-expected'],
    queryFn: () => api.get<ExpectedItem[]>('/api/v1/check-in/expected'),
    enabled: !searching,
  });

  async function upload(result: CheckInResult, blob: Blob): Promise<PhotoState> {
    const attempt = () =>
      withTimeout(api.putBytes(`/api/v1/visits/${result.visit.id}/photo`, blob, 'image/jpeg'));
    try {
      await attempt();
      return 'saved';
    } catch {
      try {
        await attempt(); // one automatic retry (design section 6)
        return 'saved';
      } catch {
        return 'failed';
      }
    }
  }

  async function finished(candidateName: string, result: CheckInResult) {
    const blob = photoRef.current?.photo ?? null;
    const sendPhoto = blob !== null && !result.alreadyCheckedIn && result.visit.noticeShown;
    setChosen(null);
    setDone({ candidateName, result, photo: sendPhoto ? 'uploading' : 'none' });
    void client.invalidateQueries({ queryKey: ['check-in-search'] });
    void client.invalidateQueries({ queryKey: ['check-in-expected'] });
    void client.invalidateQueries({ queryKey: ['candidate-visits'] });
    if (sendPhoto) {
      const outcome = await upload(result, blob);
      setDone((d) => (d && d.result.visit.id === result.visit.id ? { ...d, photo: outcome } : d));
      if (outcome === 'saved') setPhoto(null);
    }
  }

  async function retryPhoto() {
    const blob = photo?.photo;
    if (!done || !blob) return;
    setDone({ ...done, photo: 'uploading' });
    const outcome = await upload(done.result, blob);
    setDone((d) => (d ? { ...d, photo: outcome } : d));
    if (outcome === 'saved') setPhoto(null);
  }

  const choose = (name: string, item: CheckInInterviewItem) =>
    setChosen({
      interviewId: item.id,
      candidateName: name,
      interviewerName: item.interviewerName,
      start: item.start,
      end: item.end,
    });

  // The notice tick is gone with the picture: leaving the screen drops it from memory too.
  useEffect(() => () => setPhoto(null), []);

  return (
    <div>
      <h1>Check in a candidate</h1>

      <div className="field">
        <label htmlFor="check-in-search">Find a candidate by name, email or phone</label>
        <input
          id="check-in-search"
          type="search"
          role="searchbox"
          autoComplete="off"
          value={text}
          onChange={(event) => setText(event.target.value)}
        />
      </div>

      {done ? (
        <div className="status-ok" role="status">
          <p>
            {done.result.alreadyCheckedIn
              ? `${done.candidateName} was already checked in.`
              : `${done.candidateName} is checked in.`}
          </p>
          {done.photo === 'uploading' ? <p>Saving the photo…</p> : null}
          {done.photo === 'saved' ? <p>Photo saved.</p> : null}
          {done.photo === 'failed' ? (
            <div>
              <p>Checked in. The photo could not be saved.</p>
              <div className="actions">
                <button type="button" onClick={() => void retryPhoto()}>
                  Retry photo
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setPhoto(null);
                    setDone({ ...done, photo: 'skipped' });
                  }}
                >
                  Skip photo
                </button>
              </div>
            </div>
          ) : null}
        </div>
      ) : null}

      {photoOpen ? (
        <PhotoCapture
          onChange={setPhoto}
          onClose={() => {
            setPhotoOpen(false);
            setPhoto(null);
          }}
        />
      ) : (
        <div className="actions">
          <button type="button" onClick={() => setPhotoOpen(true)}>
            Take a photo (optional)
          </button>
        </div>
      )}

      {searching ? (
        results.isError ? (
          <LoadError error={results.error} onRetry={() => void results.refetch()} />
        ) : results.isPending ? (
          <p aria-busy="true">Searching…</p>
        ) : (
          <div>
            <h2>Results</h2>
            {results.data.hint ? <p>{results.data.hint}</p> : null}
            {results.data.rows.length === 0 && !results.data.hint ? (
              <p>
                Nobody matches that. Try the email or phone, or{' '}
                <Link to="/interviews/new">schedule an interview first</Link>.
              </p>
            ) : null}
            <ul className="result-list">
              {results.data.rows.map((row) => (
                <li key={row.candidate.id}>
                  <strong>{row.candidate.name}</strong>
                  {row.candidate.emailMasked ? <span> {row.candidate.emailMasked}</span> : null}
                  <ul>
                    {row.interviews.map((item) => (
                      <li key={item.id}>
                        {formatTime(item.start, zone)} with {item.interviewerName}
                        {item.suggested ? ' (suggested: next up)' : ''}
                        {item.selectable ? (
                          <button type="button" onClick={() => choose(row.candidate.name, item)}>
                            <span className="visually-hidden">
                              {`Check in ${row.candidate.name}${
                                row.interviews.length > 1
                                  ? `, ${formatTime(item.start, zone)} with ${item.interviewerName}`
                                  : ''
                              }`}
                            </span>
                            <span aria-hidden="true">Check in</span>
                          </button>
                        ) : (
                          <span> {unavailableText(item, zone)}</span>
                        )}
                      </li>
                    ))}
                  </ul>
                </li>
              ))}
            </ul>
          </div>
        )
      ) : (
        <div>
          <h2>Expected today</h2>
          {expected.isError ? (
            <LoadError error={expected.error} onRetry={() => void expected.refetch()} />
          ) : expected.isPending ? (
            <p aria-busy="true">Loading…</p>
          ) : expected.data.length === 0 ? (
            <p>Nobody else is expected today. Search above for anyone not listed.</p>
          ) : (
            <ul className="result-list">
              {expected.data.map((entry) => (
                <li key={entry.interviewId}>
                  <strong>{entry.candidate.name}</strong>{' '}
                  <span>
                    {formatTime(entry.start, zone)} with {entry.interviewerName}
                  </span>
                  <button
                    type="button"
                    onClick={() =>
                      setChosen({
                        interviewId: entry.interviewId,
                        candidateName: entry.candidate.name,
                        interviewerName: entry.interviewerName,
                        start: entry.start,
                        end: entry.end,
                      })
                    }
                  >
                    <span className="visually-hidden">{`Check in ${entry.candidate.name}`}</span>
                    <span aria-hidden="true">Check in</span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}

      {chosen ? (
        <CheckInDialog
          {...chosen}
          zone={zone}
          photo={photo}
          onClose={() => setChosen(null)}
          onDone={(result) => void finished(chosen.candidateName, result)}
        />
      ) : null}
    </div>
  );
}
