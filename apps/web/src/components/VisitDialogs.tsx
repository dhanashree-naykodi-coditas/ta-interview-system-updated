import { useState } from 'react';
import {
  CORRECTION_KINDS,
  MAX_DELAY_MINUTES,
  type CorrectionKind,
  type ExtensionResult,
  type OverlapMatch,
} from '@ta/contracts';
import { useIntentKey } from '../hooks.js';
import { failureText, overlapsOf } from '../interview-errors.js';
import { formatTime, fromInputParts, minutesText, toInputParts } from '../office-time.js';
import { useApi } from '../session/context.js';
import { Field } from './Field.js';
import { Modal } from './Modal.js';
import { OverlapPanel } from './OverlapPanel.js';
import { SelectField } from './SelectField.js';

const REASON_MIN = 3;

interface DialogBase {
  readonly zone: string;
  readonly onClose: () => void;
}

function Failure({ text }: { text: string | null }) {
  return text ? (
    <div className="form-alert" role="alert">
      {text}
    </div>
  ) : null;
}

/** Extend by 15 minutes (FR-EXT-01 to 05). The server enforces the limit; this only shows it. */
export function ExtendDialog(
  props: DialogBase & {
    readonly interviewId: string;
    readonly used: number;
    readonly max: number;
    readonly minutes: number;
    readonly onDone: (result: ExtensionResult) => void;
  },
) {
  const api = useApi();
  const keyFor = useIntentKey();
  const [reason, setReason] = useState('');
  const [overlaps, setOverlaps] = useState<OverlapMatch[] | null>(null);
  const [failure, setFailure] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit(confirm: boolean) {
    const base = reason.trim() ? { reason: reason.trim() } : {};
    setBusy(true);
    setFailure(null);
    try {
      const result = await api.post<ExtensionResult>(
        `/api/v1/interviews/${props.interviewId}/extensions`,
        confirm ? { ...base, confirm: ['interview_overlap'] } : base,
        { idempotencyKey: keyFor(base) },
      );
      keyFor.settle();
      props.onDone(result);
    } catch (e) {
      const matches = overlapsOf(e);
      if (matches) setOverlaps(matches);
      else setFailure(failureText(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal title="Extend interview" onEscape={props.onClose}>
      <p>
        Extension {props.used + 1} of {props.max}: {minutesText(props.minutes)} more.
      </p>
      <Field
        label="Reason (optional)"
        value={reason}
        maxLength={200}
        onChange={(event) => setReason(event.target.value)}
      />
      <Failure text={failure} />
      {overlaps ? (
        <OverlapPanel
          matches={overlaps}
          zone={props.zone}
          busy={busy}
          confirmLabel="Extend anyway"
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
          Extend
        </button>
        <button type="button" onClick={props.onClose}>
          Cancel
        </button>
      </div>
    </Modal>
  );
}

/** Check out: one confirmation, and no time to enter: the server stamps it (FR-OUT-01). */
export function CheckOutDialog(
  props: DialogBase & {
    readonly interviewId: string;
    readonly candidateName: string;
    readonly onDone: () => void;
  },
) {
  const api = useApi();
  const keyFor = useIntentKey();
  const [failure, setFailure] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit() {
    setBusy(true);
    setFailure(null);
    try {
      await api.post(
        `/api/v1/interviews/${props.interviewId}/check-out`,
        {},
        { idempotencyKey: keyFor({}) },
      );
      keyFor.settle();
      props.onDone();
    } catch (e) {
      setFailure(failureText(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal title={`Check out ${props.candidateName}`} onEscape={props.onClose}>
      <p>This marks them as OUT now. It cannot be undone, only corrected afterwards.</p>
      <Failure text={failure} />
      <div className="actions">
        <button type="button" className="primary" disabled={busy} onClick={() => void submit()}>
          Check out
        </button>
        <button type="button" onClick={props.onClose}>
          Cancel
        </button>
      </div>
    </Modal>
  );
}

/** The interviewer is late while the candidate is IN: move the slot later, with a reason (FR-INT-06, RV-M2-02). */
export function DelayDialog(
  props: DialogBase & { readonly interviewId: string; readonly onDone: () => void },
) {
  const api = useApi();
  const keyFor = useIntentKey();
  const [minutes, setMinutes] = useState('');
  const [reason, setReason] = useState('');
  const [errors, setErrors] = useState<{ minutes?: string; reason?: string }>({});
  const [overlaps, setOverlaps] = useState<OverlapMatch[] | null>(null);
  const [failure, setFailure] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit(confirm: boolean) {
    const count = Number(minutes);
    const next: { minutes?: string; reason?: string } = {};
    if (!Number.isInteger(count) || count < 1 || count > MAX_DELAY_MINUTES)
      next.minutes = `Enter a whole number from 1 to ${MAX_DELAY_MINUTES}.`;
    if (reason.trim().length < REASON_MIN)
      next.reason = `Give a reason of at least ${REASON_MIN} characters.`;
    setErrors(next);
    if (next.minutes || next.reason) return;
    const base = { minutes: count, reason: reason.trim() };
    setBusy(true);
    setFailure(null);
    try {
      await api.post(
        `/api/v1/interviews/${props.interviewId}/delay`,
        confirm ? { ...base, confirm: ['interview_overlap'] } : base,
        { idempotencyKey: keyFor(base) },
      );
      keyFor.settle();
      props.onDone();
    } catch (e) {
      const matches = overlapsOf(e);
      if (matches) setOverlaps(matches);
      else setFailure(failureText(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal title="The interviewer is late" onEscape={props.onClose}>
      <p>This moves the start and the end later by the same number of minutes.</p>
      <Field
        label="Minutes later"
        type="number"
        inputMode="numeric"
        min={1}
        max={MAX_DELAY_MINUTES}
        value={minutes}
        error={errors.minutes}
        onChange={(event) => setMinutes(event.target.value)}
      />
      <Field
        label="Reason"
        value={reason}
        error={errors.reason}
        onChange={(event) => setReason(event.target.value)}
      />
      <Failure text={failure} />
      {overlaps ? (
        <OverlapPanel
          matches={overlaps}
          zone={props.zone}
          busy={busy}
          confirmLabel="Move anyway"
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
          Move the slot
        </button>
        <button type="button" onClick={props.onClose}>
          Cancel
        </button>
      </div>
    </Modal>
  );
}

const KIND_TEXT: Record<CorrectionKind, string> = {
  check_in_time: 'The check-in time',
  check_out_time: 'The check-out time',
  reopen: 'Reopen it (undo the check-out)',
  void: 'Void it (it was a mistake)',
};

/** Corrections are the only way to change a visit's times, each with a reason, all audited (FR-OUT-02). */
export function CorrectionDialog(
  props: DialogBase & {
    readonly visitId: string;
    readonly checkedInAt: string;
    readonly checkedOutAt: string | null;
    readonly onDone: () => void;
  },
) {
  const api = useApi();
  const keyFor = useIntentKey();
  // A visit still IN has no check-out to correct or reopen.
  const kinds = CORRECTION_KINDS.filter(
    (k) => props.checkedOutAt !== null || (k !== 'check_out_time' && k !== 'reopen'),
  );
  const [kind, setKind] = useState<CorrectionKind>(kinds[0] ?? 'void');
  const current =
    kind === 'check_out_time' && props.checkedOutAt ? props.checkedOutAt : props.checkedInAt;
  const start = toInputParts(current, props.zone);
  const [date, setDate] = useState(start.date);
  const [time, setTime] = useState(start.time);
  const [reason, setReason] = useState('');
  const [errors, setErrors] = useState<{ when?: string; reason?: string }>({});
  const [failure, setFailure] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const timed = kind === 'check_in_time' || kind === 'check_out_time';

  async function submit() {
    const next: { when?: string; reason?: string } = {};
    const when = timed ? fromInputParts(date, time, props.zone) : null;
    if (timed && !when) next.when = 'Enter a valid date and time.';
    if (reason.trim().length < REASON_MIN)
      next.reason = `Give a reason of at least ${REASON_MIN} characters.`;
    setErrors(next);
    if (next.when || next.reason) return;
    const body = {
      kind,
      reason: reason.trim(),
      ...(kind === 'check_in_time' && when ? { checkedInAt: when } : {}),
      ...(kind === 'check_out_time' && when ? { checkedOutAt: when } : {}),
    };
    setBusy(true);
    setFailure(null);
    try {
      await api.post(`/api/v1/visits/${props.visitId}/corrections`, body, {
        idempotencyKey: keyFor(body),
      });
      keyFor.settle();
      props.onDone();
    } catch (e) {
      setFailure(failureText(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal title="Correct this visit" onEscape={props.onClose}>
      <p>
        Checked in {formatTime(props.checkedInAt, props.zone)}
        {props.checkedOutAt ? `, out ${formatTime(props.checkedOutAt, props.zone)}` : ''}. Every
        correction is recorded with your reason.
      </p>
      <SelectField
        label="What to correct"
        value={kind}
        onChange={(event) => {
          const picked = event.target.value as CorrectionKind;
          const from =
            picked === 'check_out_time' && props.checkedOutAt
              ? props.checkedOutAt
              : props.checkedInAt;
          const parts = toInputParts(from, props.zone);
          setKind(picked);
          setDate(parts.date);
          setTime(parts.time);
        }}
      >
        {kinds.map((k) => (
          <option key={k} value={k}>
            {KIND_TEXT[k]}
          </option>
        ))}
      </SelectField>
      {timed ? (
        <>
          <Field
            label="New date"
            type="date"
            value={date}
            error={errors.when}
            onChange={(event) => setDate(event.target.value)}
          />
          <Field
            label="New time"
            type="time"
            value={time}
            onChange={(event) => setTime(event.target.value)}
          />
        </>
      ) : null}
      <Field
        label="Reason"
        value={reason}
        error={errors.reason}
        onChange={(event) => setReason(event.target.value)}
      />
      <Failure text={failure} />
      <div className="actions">
        <button type="button" className="primary" disabled={busy} onClick={() => void submit()}>
          Save correction
        </button>
        <button type="button" onClick={props.onClose}>
          Cancel
        </button>
      </div>
    </Modal>
  );
}
