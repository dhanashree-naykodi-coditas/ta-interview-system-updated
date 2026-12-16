import { useState } from 'react';
import type { CheckInResult } from '@ta/contracts';
import { ApiError } from '../api/client.js';
import { useIntentKey } from '../hooks.js';
import { failureText } from '../interview-errors.js';
import { formatTime } from '../office-time.js';
import { useApi } from '../session/context.js';
import { Modal } from './Modal.js';

export interface PhotoToSend {
  readonly noticeShown: boolean;
  readonly photo: Blob | null;
}

export interface CheckInDialogProps {
  readonly interviewId: string;
  readonly candidateName: string;
  readonly interviewerName: string;
  readonly start: string;
  readonly end: string;
  readonly zone: string;
  /** What the photo step produced, if anything. It is sent after the check-in, never with it. */
  readonly photo: PhotoToSend | null;
  readonly onClose: () => void;
  readonly onDone: (result: CheckInResult) => void;
}

function earlyMinutes(error: unknown): number | null {
  if (!(error instanceof ApiError) || error.code !== 'confirmation_required') return null;
  const warning = error.warnings.find(
    (w): w is { code: string; minutesEarly: number } =>
      typeof w === 'object' && w !== null && (w as { code?: string }).code === 'early_check_in',
  );
  return warning ? warning.minutesEarly : null;
}

/**
 * The one check-in confirmation, opened from the search screen and from an interview's page
 * (FR-CHK-01): names the candidate, interviewer and time, and asks for a second confirmation when
 * the candidate is more than the early threshold ahead (FR-CHK-11).
 */
export function CheckInDialog(props: CheckInDialogProps) {
  const api = useApi();
  const keyFor = useIntentKey();
  const [early, setEarly] = useState<number | null>(null);
  const [failure, setFailure] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit(confirm: boolean) {
    // The notice tick travels with the check-in so a photo can be attached afterwards (BR-P-01).
    const base = props.photo?.noticeShown ? { noticeShown: true } : {};
    setBusy(true);
    setFailure(null);
    try {
      const result = await api.post<CheckInResult>(
        `/api/v1/interviews/${props.interviewId}/check-in`,
        confirm ? { ...base, confirm: ['early_check_in'] } : base,
        { idempotencyKey: keyFor(base) },
      );
      keyFor.settle();
      props.onDone(result);
    } catch (e) {
      const minutes = earlyMinutes(e);
      if (minutes !== null) setEarly(minutes);
      else setFailure(failureText(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal title={`Check in ${props.candidateName}`} onEscape={props.onClose}>
      <p>
        {formatTime(props.start, props.zone)} to {formatTime(props.end, props.zone)} with{' '}
        {props.interviewerName}.
      </p>
      {props.photo?.photo ? <p>A photo is ready and will be saved after the check-in.</p> : null}
      {early !== null ? (
        <div className="form-alert" role="alert">
          <p>
            This candidate is {early} minutes early. Check them in now only if they are really here.
          </p>
        </div>
      ) : null}
      {failure ? (
        <div className="form-alert" role="alert">
          {failure}
        </div>
      ) : null}
      <div className="actions">
        {early !== null ? (
          <button
            type="button"
            className="primary"
            disabled={busy}
            onClick={() => void submit(true)}
          >
            Check in anyway
          </button>
        ) : (
          <button
            type="button"
            className="primary"
            disabled={busy}
            onClick={() => void submit(false)}
          >
            Check in
          </button>
        )}
        <button type="button" onClick={props.onClose}>
          Cancel
        </button>
      </div>
    </Modal>
  );
}
