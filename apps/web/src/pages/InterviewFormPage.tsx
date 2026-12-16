import { useQuery } from '@tanstack/react-query';
import { useState, type FormEvent } from 'react';
import { useNavigate, useSearchParams } from 'react-router';
import type { CandidateView, FieldError, InterviewView, OverlapMatch } from '@ta/contracts';
import { ApiError } from '../api/client.js';
import { CandidatePicker } from '../components/CandidatePicker.js';
import { Field } from '../components/Field.js';
import { OverlapPanel } from '../components/OverlapPanel.js';
import { SelectField } from '../components/SelectField.js';
import { WhenFields, type WhenValues } from '../components/WhenFields.js';
import { useIntentKey } from '../hooks.js';
import { errorFor, failureText, overlapsOf } from '../interview-errors.js';
import { fromInputParts, useOfficeTimeZone } from '../office-time.js';
import { useInterviewers, useUsers } from '../queries.js';
import { useApi, useSession } from '../session/context.js';

const MIN = 5;
const MAX = 480;

/** Booking an interview (F5, FR-INT-01): who, with whom, when. Overlaps and past starts are confirmed in the form. */
export function InterviewFormPage() {
  const api = useApi();
  const navigate = useNavigate();
  const zone = useOfficeTimeZone();
  const keyFor = useIntentKey();
  const session = useSession();
  const [params] = useSearchParams();
  const interviewers = useInterviewers();
  const users = useUsers();

  const presetId = params.get('candidateId');
  const preset = useQuery({
    queryKey: ['candidate', presetId],
    queryFn: () => api.get<CandidateView>(`/api/v1/candidates/${presetId}`),
    enabled: presetId !== null,
  });

  const [picked, setPicked] = useState<{ id: string; name: string } | null>(null);
  const [changing, setChanging] = useState(false);
  const candidate = changing
    ? picked
    : (picked ?? (preset.data ? { id: preset.data.id, name: preset.data.fullName } : null));
  const [interviewerId, setInterviewerId] = useState('');
  const [assigned, setAssigned] = useState<string | null>(null);
  const [when, setWhen] = useState<WhenValues>({ date: '', time: '', duration: '45' });
  const [round, setRound] = useState('');
  const [location, setLocation] = useState('');
  const [notes, setNotes] = useState('');
  const [reason, setReason] = useState('');
  const [errors, setErrors] = useState<readonly FieldError[]>([]);
  const [local, setLocal] = useState<Record<string, string>>({});
  const [overlaps, setOverlaps] = useState<OverlapMatch[] | null>(null);
  const [failure, setFailure] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const assignedValue = assigned ?? session.session?.user.id ?? '';
  const start = fromInputParts(when.date, when.time, zone);
  const inPast = start !== null && Date.parse(start) < Date.now();
  const needsReason = inPast || errorFor(errors, 'reason') !== undefined;

  function check(): Record<string, string> {
    const problems: Record<string, string> = {};
    if (!candidate) problems.candidate = 'Choose a candidate.';
    if (!interviewerId) problems.interviewer = 'Choose an interviewer.';
    if (!when.date) problems.date = 'Enter a date.';
    if (!when.time) problems.time = 'Enter a start time.';
    const minutes = Number(when.duration);
    if (!Number.isInteger(minutes) || minutes < MIN || minutes > MAX) {
      problems.duration = `Enter ${MIN} to ${MAX} minutes.`;
    }
    if (inPast && reason.trim().length < 3)
      problems.reason = 'Say why this is being recorded after the start (3 characters or more).';
    return problems;
  }

  async function submit(confirm: boolean) {
    const problems = check();
    setLocal(problems);
    if (Object.keys(problems).length > 0 || !candidate || !start) return;
    const body = {
      candidateId: candidate.id,
      interviewerId,
      assignedTaId: assignedValue || null,
      start,
      durationMinutes: Number(when.duration),
      ...(round.trim() ? { round: round.trim() } : {}),
      ...(location.trim() ? { location: location.trim() } : {}),
      ...(notes.trim() ? { notes: notes.trim() } : {}),
      ...(inPast ? { reason: reason.trim() } : {}),
    };
    setBusy(true);
    setFailure(null);
    setErrors([]);
    try {
      const saved = await api.post<InterviewView>(
        '/api/v1/interviews',
        confirm ? { ...body, confirm: ['interview_overlap'] } : body,
        { idempotencyKey: keyFor(body) },
      );
      void navigate(`/interviews/${saved.id}`);
    } catch (error) {
      const matches = overlapsOf(error);
      if (matches) setOverlaps(matches);
      else if (error instanceof ApiError && error.code === 'validation_failed')
        setErrors(error.fieldErrors);
      else setFailure(failureText(error));
    } finally {
      setBusy(false);
    }
  }

  const onSubmit = (event: FormEvent) => {
    event.preventDefault();
    void submit(false);
  };
  const reset = () => setOverlaps(null);

  return (
    <div className="narrow">
      <h1>New interview</h1>
      <form onSubmit={onSubmit} noValidate>
        {failure ? (
          <div className="form-alert" role="alert">
            {failure}
          </div>
        ) : null}

        {candidate ? (
          <p>
            Candidate: {candidate.name}{' '}
            <button
              type="button"
              className="link"
              onClick={() => {
                setPicked(null);
                setChanging(true);
              }}
            >
              Change
            </button>
          </p>
        ) : (
          <>
            <CandidatePicker
              label="Search for the candidate"
              pickLabel={(name) => `Choose ${name}`}
              onPick={(item) => {
                setPicked({ id: item.id, name: item.name });
                setChanging(false);
                reset();
              }}
            />
            {local.candidate || errorFor(errors, 'candidateId') ? (
              <p className="field-error">{local.candidate ?? errorFor(errors, 'candidateId')}</p>
            ) : null}
          </>
        )}

        <SelectField
          label="Interviewer"
          value={interviewerId}
          onChange={(event) => {
            setInterviewerId(event.target.value);
            reset();
          }}
          error={local.interviewer ?? errorFor(errors, 'interviewerId')}
        >
          <option value="">Choose…</option>
          {(interviewers.data ?? [])
            .filter((i) => i.active)
            .map((i) => (
              <option key={i.id} value={i.id}>
                {i.name}
              </option>
            ))}
        </SelectField>

        <SelectField
          label="Assigned TA"
          value={assignedValue}
          onChange={(event) => setAssigned(event.target.value)}
          error={errorFor(errors, 'assignedTaId')}
        >
          <option value="">Nobody</option>
          {(users.data ?? []).map((u) => (
            <option key={u.id} value={u.id}>
              {u.displayName}
            </option>
          ))}
        </SelectField>

        <WhenFields
          values={when}
          onChange={(next) => {
            setWhen(next);
            reset();
          }}
          errors={{
            date: local.date ?? errorFor(errors, 'start'),
            time: local.time,
            duration: local.duration ?? errorFor(errors, 'durationMinutes'),
          }}
        />
        {needsReason ? (
          <Field
            label="Why is this being recorded after the start time?"
            maxLength={500}
            value={reason}
            onChange={(event) => setReason(event.target.value)}
            error={local.reason ?? errorFor(errors, 'reason')}
          />
        ) : null}
        <Field
          label="Round"
          maxLength={100}
          value={round}
          onChange={(e) => setRound(e.target.value)}
        />
        <Field
          label="Location"
          maxLength={100}
          value={location}
          onChange={(e) => setLocation(e.target.value)}
        />
        <div className="field">
          <label htmlFor="interview-notes">Notes</label>
          <textarea
            id="interview-notes"
            rows={3}
            maxLength={1000}
            value={notes}
            onChange={(event) => setNotes(event.target.value)}
          />
        </div>

        {overlaps ? (
          <OverlapPanel
            matches={overlaps}
            zone={zone}
            busy={busy}
            onConfirm={() => void submit(true)}
          />
        ) : null}
        <div className="actions">
          <button type="submit" className="primary" disabled={busy}>
            {busy ? 'Saving…' : 'Book interview'}
          </button>
        </div>
      </form>
    </div>
  );
}
