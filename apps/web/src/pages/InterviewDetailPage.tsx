import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import type {
  CandidateView,
  FieldError,
  InterviewView,
  OverlapMatch,
  RescheduleResult,
} from '@ta/contracts';
import { ApiError } from '../api/client.js';
import { Field } from '../components/Field.js';
import { LoadError } from '../components/LoadError.js';
import { Modal } from '../components/Modal.js';
import { OverlapPanel } from '../components/OverlapPanel.js';
import { SelectField } from '../components/SelectField.js';
import { VisitPanel } from '../components/VisitPanel.js';
import { WhenFields, type WhenValues } from '../components/WhenFields.js';
import { useIntentKey } from '../hooks.js';
import { errorFor, failureText, overlapsOf } from '../interview-errors.js';
import {
  formatDateTime,
  formatTime,
  fromInputParts,
  toInputParts,
  useOfficeTimeZone,
} from '../office-time.js';
import { useInterviewers, useUsers } from '../queries.js';
import { useApi } from '../session/context.js';

const STATUS_TEXT = {
  scheduled: 'Scheduled',
  cancelled: 'Cancelled',
  rescheduled: 'Rescheduled',
} as const;
const REASON_MIN = 3;

function CancelDialog({
  interview,
  onClose,
  onDone,
}: {
  interview: InterviewView;
  onClose: () => void;
  onDone: (updated: InterviewView) => void;
}) {
  const api = useApi();
  const keyFor = useIntentKey();
  const [reason, setReason] = useState('');
  const [error, setError] = useState<string | undefined>();
  const [failure, setFailure] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function confirm() {
    if (reason.trim().length < REASON_MIN) {
      setError(`Give a reason of at least ${REASON_MIN} characters.`);
      return;
    }
    setError(undefined);
    setFailure(null);
    setBusy(true);
    try {
      const body = { reason: reason.trim() };
      onDone(
        await api.post<InterviewView>(`/api/v1/interviews/${interview.id}/cancel`, body, {
          idempotencyKey: keyFor(body),
        }),
      );
    } catch (e) {
      setFailure(failureText(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal title="Cancel this interview" onEscape={onClose}>
      <Field
        label="Reason"
        maxLength={500}
        value={reason}
        onChange={(event) => setReason(event.target.value)}
        error={error}
      />
      {failure ? (
        <div className="form-alert" role="alert">
          {failure}
        </div>
      ) : null}
      <div className="actions">
        <button type="button" className="primary" disabled={busy} onClick={() => void confirm()}>
          Confirm cancellation
        </button>
        <button type="button" onClick={onClose}>
          Keep interview
        </button>
      </div>
    </Modal>
  );
}

function RescheduleDialog({
  interview,
  zone,
  onClose,
  onDone,
}: {
  interview: InterviewView;
  zone: string;
  onClose: () => void;
  onDone: (result: RescheduleResult) => void;
}) {
  const api = useApi();
  const keyFor = useIntentKey();
  const [when, setWhen] = useState<WhenValues>({
    date: '',
    time: '',
    duration: String(interview.durationMinutes),
  });
  const [reason, setReason] = useState('');
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [serverErrors, setServerErrors] = useState<readonly FieldError[]>([]);
  const [overlaps, setOverlaps] = useState<OverlapMatch[] | null>(null);
  const [failure, setFailure] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit(confirm: boolean) {
    const start = fromInputParts(when.date, when.time, zone);
    const problems: Record<string, string> = {};
    if (!when.date) problems.date = 'Enter a date.';
    if (!when.time) problems.time = 'Enter a start time.';
    const minutes = Number(when.duration);
    if (!Number.isInteger(minutes) || minutes < 5 || minutes > 480)
      problems.duration = 'Enter 5 to 480 minutes.';
    if (reason.trim().length < REASON_MIN)
      problems.reason = `Give a reason of at least ${REASON_MIN} characters.`;
    setErrors(problems);
    if (Object.keys(problems).length > 0 || !start) return;
    const body = {
      start,
      ...(minutes !== interview.durationMinutes ? { durationMinutes: minutes } : {}),
      reason: reason.trim(),
    };
    setBusy(true);
    setFailure(null);
    setServerErrors([]);
    try {
      onDone(
        await api.post<RescheduleResult>(
          `/api/v1/interviews/${interview.id}/reschedule`,
          confirm ? { ...body, confirm: ['interview_overlap'] } : body,
          { idempotencyKey: keyFor(body) },
        ),
      );
    } catch (e) {
      const matches = overlapsOf(e);
      if (matches) setOverlaps(matches);
      else if (e instanceof ApiError && e.code === 'validation_failed')
        setServerErrors(e.fieldErrors);
      else setFailure(failureText(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal title="Reschedule this interview" onEscape={onClose}>
      <WhenFields
        values={when}
        onChange={(next) => {
          setWhen(next);
          setOverlaps(null);
        }}
        errors={{
          date: errors.date ?? errorFor(serverErrors, 'start'),
          time: errors.time,
          duration: errors.duration ?? errorFor(serverErrors, 'durationMinutes'),
        }}
      />
      <Field
        label="Reason"
        maxLength={500}
        value={reason}
        onChange={(event) => setReason(event.target.value)}
        error={errors.reason ?? errorFor(serverErrors, 'reason')}
      />
      {failure ? (
        <div className="form-alert" role="alert">
          {failure}
        </div>
      ) : null}
      {overlaps ? (
        <OverlapPanel
          matches={overlaps}
          zone={zone}
          busy={busy}
          onConfirm={() => void submit(true)}
        />
      ) : null}
      <div className="actions">
        <button
          type="button"
          className="primary"
          disabled={busy}
          onClick={() => void submit(false)}
        >
          Reschedule interview
        </button>
        <button type="button" onClick={onClose}>
          Close
        </button>
      </div>
    </Modal>
  );
}

function EditForm({
  interview,
  zone,
  onClose,
  onSaved,
  onShowLatest,
}: {
  interview: InterviewView;
  zone: string;
  onClose: () => void;
  onSaved: (updated: InterviewView) => void;
  onShowLatest: () => void;
}) {
  const api = useApi();
  const interviewers = useInterviewers();
  const users = useUsers();
  const original = {
    ...toInputParts(interview.start, zone),
    duration: String(interview.durationMinutes),
    interviewerId: interview.interviewerId,
    assigned: interview.assignedTaId ?? '',
    round: interview.round ?? '',
    location: interview.location ?? '',
    notes: interview.notes ?? '',
  };
  const [v, setV] = useState(original);
  const [serverErrors, setServerErrors] = useState<readonly FieldError[]>([]);
  const [overlaps, setOverlaps] = useState<OverlapMatch[] | null>(null);
  const [stale, setStale] = useState(false);
  const [failure, setFailure] = useState<string | null>(null);
  const [nothing, setNothing] = useState(false);
  const [busy, setBusy] = useState(false);
  const set = (key: keyof typeof original) => (event: { target: { value: string } }) => {
    setV({ ...v, [key]: event.target.value });
    setOverlaps(null);
  };

  async function save(confirm: boolean) {
    const body: Record<string, unknown> = { version: interview.version };
    if (v.interviewerId !== original.interviewerId) body.interviewerId = v.interviewerId;
    if (v.assigned !== original.assigned) body.assignedTaId = v.assigned || null;
    if (v.date !== original.date || v.time !== original.time) {
      const start = fromInputParts(v.date, v.time, zone);
      if (start) body.start = start;
    }
    if (v.duration !== original.duration) body.durationMinutes = Number(v.duration);
    for (const key of ['round', 'location', 'notes'] as const) {
      if (v[key] !== original[key]) body[key] = v[key].trim() || null;
    }
    if (Object.keys(body).length === 1) {
      setNothing(true);
      return;
    }
    if (confirm) body.confirm = ['interview_overlap'];
    setNothing(false);
    setBusy(true);
    setFailure(null);
    setStale(false);
    setServerErrors([]);
    try {
      onSaved(await api.patch<InterviewView>(`/api/v1/interviews/${interview.id}`, body));
    } catch (e) {
      const matches = overlapsOf(e);
      if (matches) setOverlaps(matches);
      else if (e instanceof ApiError && e.code === 'version_conflict') setStale(true);
      else if (e instanceof ApiError && e.code === 'validation_failed')
        setServerErrors(e.fieldErrors);
      else setFailure(failureText(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        void save(false);
      }}
      noValidate
    >
      {failure ? (
        <div className="form-alert" role="alert">
          {failure}
        </div>
      ) : null}
      {stale ? (
        <div className="form-alert" role="alert">
          <p>This record was changed by someone else. What you typed is still here.</p>
          <button type="button" onClick={onShowLatest}>
            Show the latest
          </button>
        </div>
      ) : null}
      <SelectField
        label="Interviewer"
        value={v.interviewerId}
        onChange={set('interviewerId')}
        error={errorFor(serverErrors, 'interviewerId')}
      >
        {(interviewers.data ?? [])
          .filter((i) => i.active || i.id === interview.interviewerId)
          .map((i) => (
            <option key={i.id} value={i.id}>
              {i.name}
            </option>
          ))}
      </SelectField>
      <SelectField
        label="Assigned TA"
        value={v.assigned}
        onChange={set('assigned')}
        error={errorFor(serverErrors, 'assignedTaId')}
      >
        <option value="">Nobody</option>
        {(users.data ?? []).map((u) => (
          <option key={u.id} value={u.id}>
            {u.displayName}
          </option>
        ))}
      </SelectField>
      <WhenFields
        values={{ date: v.date, time: v.time, duration: v.duration }}
        onChange={(next) => {
          setV({ ...v, ...next });
          setOverlaps(null);
        }}
        errors={{
          date: errorFor(serverErrors, 'start'),
          duration: errorFor(serverErrors, 'durationMinutes'),
        }}
      />
      <Field label="Round" maxLength={100} value={v.round} onChange={set('round')} />
      <Field label="Location" maxLength={100} value={v.location} onChange={set('location')} />
      <div className="field">
        <label htmlFor="edit-notes">Notes</label>
        <textarea
          id="edit-notes"
          rows={3}
          maxLength={1000}
          value={v.notes}
          onChange={set('notes')}
        />
      </div>
      {nothing ? <p role="status">Nothing has changed.</p> : null}
      {overlaps ? (
        <OverlapPanel
          matches={overlaps}
          zone={zone}
          busy={busy}
          onConfirm={() => void save(true)}
        />
      ) : null}
      <div className="actions">
        <button type="submit" className="primary" disabled={busy}>
          {busy ? 'Saving…' : 'Save changes'}
        </button>
        <button type="button" onClick={onClose}>
          Cancel
        </button>
      </div>
    </form>
  );
}

/** One interview (FR-INT-03 to 06): its facts and, while it is still scheduled, edit, reschedule and cancel. */
export function InterviewDetailPage() {
  const { id = '' } = useParams();
  const api = useApi();
  const navigate = useNavigate();
  const client = useQueryClient();
  const zone = useOfficeTimeZone();
  const interviewers = useInterviewers();
  const users = useUsers();
  const [dialog, setDialog] = useState<'cancel' | 'reschedule' | null>(null);
  const [editing, setEditing] = useState(false);

  const interview = useQuery({
    queryKey: ['interview', id],
    queryFn: () => api.get<InterviewView>(`/api/v1/interviews/${id}`),
  });
  const candidateId = interview.data?.candidateId;
  const candidate = useQuery({
    queryKey: ['candidate', candidateId],
    queryFn: () => api.get<CandidateView>(`/api/v1/candidates/${candidateId}`),
    enabled: candidateId !== undefined,
  });

  if (interview.isPending) {
    return (
      <div aria-busy="true">
        <p>Loading…</p>
      </div>
    );
  }
  if (interview.isError)
    return <LoadError error={interview.error} onRetry={() => void interview.refetch()} />;
  const data = interview.data;
  const interviewerName =
    interviewers.data?.find((i) => i.id === data.interviewerId)?.name ?? 'the interviewer';
  const assignedName = users.data?.find((u) => u.id === data.assignedTaId)?.displayName;
  const candidateName = candidate.data?.fullName ?? 'Candidate';
  const open = data.status === 'scheduled';

  const accept = (updated: InterviewView) => {
    client.setQueryData(['interview', id], updated);
    void client.invalidateQueries({ queryKey: ['interviews'] });
    setDialog(null);
    setEditing(false);
  };

  return (
    <div>
      <h1>
        {candidateName} with {interviewerName}
      </h1>
      {data.rescheduledFromId ? (
        <p>
          Rescheduled from an earlier interview.{' '}
          <Link to={`/interviews/${data.rescheduledFromId}`}>Open the earlier one</Link>
        </p>
      ) : null}
      {data.rescheduledToId ? (
        <p>
          This interview was rescheduled.{' '}
          <Link to={`/interviews/${data.rescheduledToId}`}>Open the new interview</Link>
        </p>
      ) : null}

      {editing ? (
        <EditForm
          key={data.version}
          interview={data}
          zone={zone}
          onClose={() => setEditing(false)}
          onSaved={accept}
          onShowLatest={() => void interview.refetch()}
        />
      ) : (
        <dl className="facts">
          <dt>Status</dt>
          <dd>{STATUS_TEXT[data.status]}</dd>
          <dt>When</dt>
          <dd>
            {formatDateTime(data.start, zone)} to {formatTime(data.effectiveEnd, zone)}
          </dd>
          <dt>Length</dt>
          <dd>{data.durationMinutes} minutes</dd>
          <dt>Candidate</dt>
          <dd>
            <Link to={`/candidates/${data.candidateId}`}>{candidateName}</Link>
          </dd>
          <dt>Interviewer</dt>
          <dd>{interviewerName}</dd>
          <dt>Assigned TA</dt>
          <dd>{assignedName ?? 'Nobody'}</dd>
          {data.round ? (
            <>
              <dt>Round</dt>
              <dd>{data.round}</dd>
            </>
          ) : null}
          {data.location ? (
            <>
              <dt>Location</dt>
              <dd>{data.location}</dd>
            </>
          ) : null}
          {data.notes ? (
            <>
              <dt>Notes</dt>
              <dd>{data.notes}</dd>
            </>
          ) : null}
          {data.cancelReason ? (
            <>
              <dt>Cancelled because</dt>
              <dd>{data.cancelReason}</dd>
            </>
          ) : null}
          {data.rescheduleReason ? (
            <>
              <dt>Rescheduled because</dt>
              <dd>{data.rescheduleReason}</dd>
            </>
          ) : null}
        </dl>
      )}

      {!editing ? (
        <VisitPanel
          interview={data}
          candidateName={candidateName}
          interviewerName={interviewerName}
        />
      ) : null}

      {open && !editing ? (
        <div className="actions">
          <button type="button" onClick={() => setEditing(true)}>
            Edit details
          </button>
          <button type="button" onClick={() => setDialog('reschedule')}>
            Reschedule
          </button>
          <button type="button" onClick={() => setDialog('cancel')}>
            Cancel interview
          </button>
        </div>
      ) : null}

      {dialog === 'cancel' ? (
        <CancelDialog interview={data} onClose={() => setDialog(null)} onDone={accept} />
      ) : null}
      {dialog === 'reschedule' ? (
        <RescheduleDialog
          interview={data}
          zone={zone}
          onClose={() => setDialog(null)}
          onDone={(result) => {
            client.setQueryData(['interview', result.old.id], result.old);
            client.setQueryData(['interview', result.new.id], result.new);
            void client.invalidateQueries({ queryKey: ['interviews'] });
            setDialog(null);
            void navigate(`/interviews/${result.new.id}`);
          }}
        />
      ) : null}
    </div>
  );
}
