import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import type {
  CandidateListItem,
  CandidateMergeResult,
  CandidateView,
  InterviewView,
} from '@ta/contracts';
import { ApiError } from '../api/client.js';
import { CandidateForm, type CandidateValues } from '../components/CandidateForm.js';
import { CandidatePicker } from '../components/CandidatePicker.js';
import { Field } from '../components/Field.js';
import { LoadError } from '../components/LoadError.js';
import { useIntentKey } from '../hooks.js';
import { formatDateTime, useOfficeTimeZone } from '../office-time.js';
import { useApi } from '../session/context.js';

const STATUS_TEXT = {
  scheduled: 'Scheduled',
  cancelled: 'Cancelled',
  rescheduled: 'Rescheduled',
} as const;

function Interviews({ candidateId }: { candidateId: string }) {
  const api = useApi();
  const zone = useOfficeTimeZone();
  const list = useQuery({
    queryKey: ['interviews', 'candidate', candidateId],
    queryFn: () =>
      api.get<{ items: InterviewView[] }>('/api/v1/interviews', { query: { candidateId } }),
  });
  return (
    <section aria-labelledby="interviews-h">
      <h2 id="interviews-h">Interviews</h2>
      {list.isError ? <LoadError error={list.error} onRetry={() => void list.refetch()} /> : null}
      {list.isSuccess && list.data.items.length === 0 ? <p>No interviews yet.</p> : null}
      {list.isSuccess && list.data.items.length > 0 ? (
        <ul aria-label="Interviews of this candidate">
          {list.data.items.map((interview) => (
            <li key={interview.id}>
              <Link to={`/interviews/${interview.id}`}>
                {formatDateTime(interview.start, zone)}
              </Link>{' '}
              <span className="small">
                {interview.durationMinutes} min · {STATUS_TEXT[interview.status]}
              </span>
            </li>
          ))}
        </ul>
      ) : null}
    </section>
  );
}

function MergePanel({ candidate }: { candidate: CandidateView }) {
  const api = useApi();
  const navigate = useNavigate();
  const client = useQueryClient();
  const keyFor = useIntentKey();
  const [open, setOpen] = useState(false);
  const [target, setTarget] = useState<CandidateListItem | null>(null);
  const [reason, setReason] = useState('');
  const [reasonError, setReasonError] = useState<string | undefined>();
  const [failure, setFailure] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  if (!open) {
    return (
      <button type="button" onClick={() => setOpen(true)}>
        Merge into another candidate
      </button>
    );
  }

  async function merge() {
    if (!target) return;
    if (reason.trim().length < 3) {
      setReasonError('Give a reason of at least 3 characters.');
      return;
    }
    setReasonError(undefined);
    setFailure(null);
    setBusy(true);
    try {
      const body = { intoId: target.id, reason: reason.trim() };
      const result = await api.post<CandidateMergeResult>(
        `/api/v1/candidates/${candidate.id}/merge`,
        body,
        {
          idempotencyKey: keyFor(body),
        },
      );
      void client.invalidateQueries({ queryKey: ['candidate'] });
      void navigate(`/candidates/${result.survivor.id}`);
    } catch (error) {
      setFailure(error instanceof ApiError ? error.message : 'Something went wrong. Try again.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="panel" aria-label="Merge candidates">
      <h2>Merge into another candidate</h2>
      <CandidatePicker
        label="Find the record to keep"
        excludeId={candidate.id}
        pickLabel={(name) => `Keep ${name}`}
        onPick={(item) => setTarget(item)}
      />
      {target ? (
        <>
          <p>
            {candidate.fullName} will be merged into {target.name}. Their interviews and visits move
            to {target.name}; {candidate.fullName} stays as a marked record. This cannot be undone.
          </p>
          <Field
            label="Reason for the merge"
            maxLength={500}
            value={reason}
            onChange={(event) => setReason(event.target.value)}
            error={reasonError}
          />
          {failure ? (
            <div className="form-alert" role="alert">
              {failure}
            </div>
          ) : null}
          <div className="actions">
            <button type="button" className="primary" disabled={busy} onClick={() => void merge()}>
              Merge candidates
            </button>
            <button type="button" onClick={() => setOpen(false)}>
              Cancel
            </button>
          </div>
        </>
      ) : (
        <button type="button" onClick={() => setOpen(false)}>
          Cancel
        </button>
      )}
    </section>
  );
}

/** One candidate: the record, editing it, merging it, and its interviews (FR-CAND-03, FR-CAND-04). */
export function CandidateDetailPage() {
  const { id = '' } = useParams();
  const api = useApi();
  const client = useQueryClient();
  const [editing, setEditing] = useState(false);
  const [saved, setSaved] = useState(false);
  const candidate = useQuery({
    queryKey: ['candidate', id],
    queryFn: () => api.get<CandidateView>(`/api/v1/candidates/${id}`),
  });

  if (candidate.isPending) {
    return (
      <div aria-busy="true">
        <p>Loading…</p>
      </div>
    );
  }
  if (candidate.isError)
    return <LoadError error={candidate.error} onRetry={() => void candidate.refetch()} />;
  const data = candidate.data;
  const closed = data.mergedInto !== null || data.anonymised;

  async function save(values: CandidateValues, confirm: boolean) {
    const body = {
      fullName: values.fullName,
      email: values.email.trim() || null,
      phone: values.phone.trim() || null,
      version: data.version,
      ...(confirm ? { confirm: ['possible_duplicate_candidate'] } : {}),
    };
    const updated = await api.patch<CandidateView>(`/api/v1/candidates/${id}`, body);
    client.setQueryData(['candidate', id], updated);
    setEditing(false);
    setSaved(true);
  }

  return (
    <div>
      <h1>{data.fullName}</h1>
      {data.mergedInto ? (
        <p role="status" className="form-alert">
          This record was merged into another record and can no longer be edited.{' '}
          <Link to={`/candidates/${data.mergedInto}`}>Open the record it was merged into</Link>
        </p>
      ) : null}
      {data.anonymised ? (
        <p role="status" className="form-alert">
          This record was erased and can no longer be edited.
        </p>
      ) : null}
      {saved ? (
        <p role="status" className="success">
          Saved.
        </p>
      ) : null}

      {editing ? (
        <CandidateForm
          key={data.version}
          initial={{ fullName: data.fullName, email: data.email ?? '', phone: data.phone ?? '' }}
          submitLabel="Save changes"
          run={save}
          onCancel={() => setEditing(false)}
          onShowLatest={() => void candidate.refetch()}
        />
      ) : (
        <>
          <dl className="facts">
            <dt>Email</dt>
            <dd>{data.email ?? 'Not given'}</dd>
            <dt>Phone</dt>
            <dd>{data.phone ?? 'Not given'}</dd>
          </dl>
          {closed ? null : (
            <div className="actions">
              <button type="button" onClick={() => setEditing(true)}>
                Edit details
              </button>
              <Link className="button" to={`/interviews/new?candidateId=${data.id}`}>
                Schedule an interview
              </Link>
              <Link className="button" to={`/visits?candidateId=${data.id}`}>
                Visit history
              </Link>
              <MergePanel candidate={data} />
            </div>
          )}
        </>
      )}
      <Interviews candidateId={data.id} />
    </div>
  );
}
