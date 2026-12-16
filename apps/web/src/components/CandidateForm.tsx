import { useState, type FormEvent } from 'react';
import { Link } from 'react-router';
import type { DuplicateMatch, FieldError } from '@ta/contracts';
import { DUPLICATE_CANDIDATE_WARNING } from '@ta/contracts';
import { ApiError } from '../api/client.js';
import { Field } from './Field.js';

export interface CandidateValues {
  fullName: string;
  email: string;
  phone: string;
}

export interface CandidateFormProps {
  readonly initial: CandidateValues;
  readonly submitLabel: string;
  /** Sends the values; `confirm` is true once the user has acknowledged the duplicate panel. */
  readonly run: (values: CandidateValues, confirm: boolean) => Promise<void>;
  readonly onCancel?: () => void;
  /** After a stale-version refusal: load the latest record into the form. */
  readonly onShowLatest?: () => void;
}

const REASON_TEXT: Record<DuplicateMatch['reason'], string> = {
  same_email: 'same email',
  same_phone: 'same phone number',
  similar_name: 'similar name',
};

function duplicatesOf(error: ApiError): DuplicateMatch[] | null {
  for (const warning of error.warnings) {
    const w = warning as { code?: string; matches?: DuplicateMatch[] };
    if (w.code === DUPLICATE_CANDIDATE_WARNING && Array.isArray(w.matches)) return w.matches;
  }
  return null;
}

const messageFor = (errors: readonly FieldError[], field: string) =>
  errors.find((e) => e.field === field)?.message;

/**
 * Name, email and phone for creating or editing a candidate. It owns the error handling shared by
 * both: a message beside each field, the possible-duplicate panel with Create anyway, and the
 * "changed by someone else" notice that keeps what was typed (docs/ui-design.md sections 6 and 7).
 */
export function CandidateForm({
  initial,
  submitLabel,
  run,
  onCancel,
  onShowLatest,
}: CandidateFormProps) {
  const [values, setValues] = useState<CandidateValues>(initial);
  const [fieldErrors, setFieldErrors] = useState<readonly FieldError[]>([]);
  const [failure, setFailure] = useState<string | null>(null);
  const [stale, setStale] = useState(false);
  const [matches, setMatches] = useState<DuplicateMatch[] | null>(null);
  const [busy, setBusy] = useState(false);

  const change = (key: keyof CandidateValues) => (event: { target: { value: string } }) => {
    setValues({ ...values, [key]: event.target.value });
    setMatches(null);
  };

  async function submit(confirm: boolean) {
    setBusy(true);
    setFailure(null);
    setFieldErrors([]);
    setStale(false);
    try {
      await run(values, confirm);
    } catch (error) {
      if (!(error instanceof ApiError)) {
        setFailure('Something went wrong. Try again.');
      } else if (error.code === 'validation_failed') {
        setFieldErrors(error.fieldErrors);
      } else if (error.code === 'confirmation_required' && duplicatesOf(error)) {
        setMatches(duplicatesOf(error));
      } else if (error.code === 'version_conflict') {
        setStale(true);
      } else {
        setFailure(
          error.requestId ? `${error.message} (request id ${error.requestId})` : error.message,
        );
      }
    } finally {
      setBusy(false);
    }
  }

  const onSubmit = (event: FormEvent) => {
    event.preventDefault();
    void submit(false);
  };

  return (
    <form onSubmit={onSubmit} noValidate>
      {failure ? (
        <div className="form-alert" role="alert">
          {failure}
        </div>
      ) : null}
      {stale ? (
        <div className="form-alert" role="alert">
          <p>This record was changed by someone else. What you typed is still here.</p>
          {onShowLatest ? (
            <button type="button" onClick={onShowLatest}>
              Show the latest
            </button>
          ) : null}
        </div>
      ) : null}
      <Field
        label="Full name"
        autoComplete="off"
        maxLength={200}
        value={values.fullName}
        onChange={change('fullName')}
        error={messageFor(fieldErrors, 'fullName')}
      />
      <Field
        label="Email"
        type="email"
        autoComplete="off"
        maxLength={254}
        value={values.email}
        onChange={change('email')}
        error={messageFor(fieldErrors, 'email')}
      />
      <Field
        label="Phone"
        type="tel"
        autoComplete="off"
        maxLength={32}
        hint="Enter an email, a phone number, or both."
        value={values.phone}
        onChange={change('phone')}
        error={messageFor(fieldErrors, 'phone')}
      />
      {matches ? (
        <section className="panel" role="region" aria-label="Possible duplicate">
          <h3>This may be a candidate who is already recorded</h3>
          <ul>
            {matches.map((match) => (
              <li key={match.id}>
                {match.name}{' '}
                <span className="small">
                  ({REASON_TEXT[match.reason]}
                  {match.emailMasked ? `, ${match.emailMasked}` : ''})
                </span>{' '}
                <Link
                  to={`/candidates/${match.id}`}
                  aria-label={`Open existing record of ${match.name}`}
                >
                  Open existing
                </Link>
              </li>
            ))}
          </ul>
          <button type="button" onClick={() => void submit(true)} disabled={busy}>
            {submitLabel === 'Save candidate' ? 'Create anyway' : 'Save anyway'}
          </button>
        </section>
      ) : null}
      <div className="actions">
        <button type="submit" className="primary" disabled={busy}>
          {busy ? 'Saving…' : submitLabel}
        </button>
        {onCancel ? (
          <button type="button" onClick={onCancel}>
            Cancel
          </button>
        ) : null}
      </div>
    </form>
  );
}
