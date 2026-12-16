import { useRef, useState, type FormEvent } from 'react';
import { useNavigate } from 'react-router';
import { ApiError } from '../api/client.js';
import { Field } from '../components/Field.js';
import { useApi, useSession } from '../session/context.js';

type FieldName = 'currentPassword' | 'newPassword' | 'confirm';

/** `/change-password`: forced after a one-time password, optional at any other time (FR-AUTH-06). */
export function ChangePasswordPage() {
  const api = useApi();
  const session = useSession();
  const navigate = useNavigate();
  const [current, setCurrent] = useState('');
  const [next, setNext] = useState('');
  const [confirm, setConfirm] = useState('');
  const [errors, setErrors] = useState<Partial<Record<FieldName, string>>>({});
  const [failure, setFailure] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const busyRef = useRef(false);
  const refs: Record<FieldName, React.RefObject<HTMLInputElement | null>> = {
    currentPassword: useRef<HTMLInputElement>(null),
    newPassword: useRef<HTMLInputElement>(null),
    confirm: useRef<HTMLInputElement>(null),
  };
  const forced = session.session?.mustChangePassword === true;

  function show(problems: Partial<Record<FieldName, string>>) {
    setErrors(problems);
    const first = (['currentPassword', 'newPassword', 'confirm'] as const).find((f) => problems[f]);
    if (first) refs[first].current?.focus();
  }

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (busyRef.current) return;
    setFailure(null);
    if (next !== confirm) {
      show({ confirm: 'The two passwords do not match.' });
      return;
    }
    busyRef.current = true;
    setBusy(true);
    try {
      await api.post('/api/v1/auth/change-password', {
        currentPassword: current,
        newPassword: next,
      });
      setErrors({});
      await session.refresh();
      void navigate('/', { replace: true });
    } catch (error) {
      if (error instanceof ApiError && error.fieldErrors.length > 0) {
        const problems: Partial<Record<FieldName, string>> = {};
        for (const fe of error.fieldErrors) {
          if (fe.field === 'currentPassword' || fe.field === 'newPassword') {
            problems[fe.field] = problems[fe.field]
              ? `${problems[fe.field]} ${fe.message}`
              : fe.message;
          }
        }
        show(problems);
      } else {
        setFailure(error instanceof ApiError ? error.message : 'Something went wrong. Try again.');
      }
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
  }

  return (
    <div className="narrow">
      <h1>Choose a new password</h1>
      {forced ? (
        <p>
          You signed in with a one-time password. Choose your own to continue; nothing else opens
          until you do.
        </p>
      ) : null}
      <form onSubmit={(event) => void submit(event)} noValidate>
        {failure ? (
          <div className="form-alert" role="alert">
            {failure}
          </div>
        ) : null}
        <Field
          label="Current password"
          type="password"
          autoComplete="current-password"
          maxLength={128}
          value={current}
          onChange={(e) => setCurrent(e.target.value)}
          error={errors.currentPassword}
          inputRef={refs.currentPassword}
        />
        <Field
          label="New password"
          type="password"
          autoComplete="new-password"
          maxLength={128}
          hint="Use at least 12 characters. A phrase of several words works well. Do not use your username or a common password."
          value={next}
          onChange={(e) => setNext(e.target.value)}
          error={errors.newPassword}
          inputRef={refs.newPassword}
        />
        <Field
          label="Confirm new password"
          type="password"
          autoComplete="new-password"
          maxLength={128}
          value={confirm}
          onChange={(e) => setConfirm(e.target.value)}
          error={errors.confirm}
          inputRef={refs.confirm}
        />
        <button type="submit" className="primary" disabled={busy}>
          {busy ? 'Changing…' : 'Change password'}
        </button>
      </form>
    </div>
  );
}
