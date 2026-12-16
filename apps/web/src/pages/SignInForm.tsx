import { useRef, useState, type FormEvent } from 'react';
import { ApiError } from '../api/client.js';
import { Field } from '../components/Field.js';
import { useSession } from '../session/context.js';

export interface SignInFormProps {
  readonly initialUsername?: string;
  /** Which field gets focus first: the password when the username is already known. */
  readonly focus?: 'username' | 'password';
}

function messageFor(error: unknown): string {
  if (!(error instanceof ApiError)) return 'Something went wrong. Try again.';
  const wait =
    error.retryAfterSeconds === null
      ? ''
      : ` Try again in ${error.retryAfterSeconds} ${error.retryAfterSeconds === 1 ? 'second' : 'seconds'}.`;
  return `${error.message}${wait}`;
}

/**
 * Username and password (FR-AUTH-03). Used on the sign-in page and in the dialog over an expired
 * session. A wrong sign-in always says the same thing; the password is cleared, the username kept.
 */
export function SignInForm({ initialUsername = '', focus = 'username' }: SignInFormProps) {
  const session = useSession();
  const [username, setUsername] = useState(initialUsername);
  const [password, setPassword] = useState('');
  const [errors, setErrors] = useState<{ username?: string; password?: string }>({});
  const [failure, setFailure] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const busyRef = useRef(false);
  const usernameRef = useRef<HTMLInputElement>(null);
  const passwordRef = useRef<HTMLInputElement>(null);
  const alertRef = useRef<HTMLDivElement>(null);

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (busyRef.current) return;
    const problems: { username?: string; password?: string } = {};
    if (username.trim() === '') problems.username = 'Enter your username.';
    if (password === '') problems.password = 'Enter your password.';
    setErrors(problems);
    setFailure(null);
    if (problems.username || problems.password) {
      (problems.username ? usernameRef : passwordRef).current?.focus();
      return;
    }
    busyRef.current = true;
    setBusy(true);
    try {
      await session.signIn(username.trim(), password);
    } catch (error) {
      setPassword('');
      setFailure(messageFor(error));
      // The alert is rendered by this state change; focus it after the render.
      setTimeout(() => alertRef.current?.focus(), 0);
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
  }

  return (
    <form onSubmit={(event) => void submit(event)} noValidate>
      {failure ? (
        <div className="form-alert" role="alert" tabIndex={-1} ref={alertRef}>
          {failure}
        </div>
      ) : null}
      <Field
        label="Username"
        name="username"
        autoComplete="username"
        autoCapitalize="none"
        spellCheck={false}
        maxLength={64}
        value={username}
        onChange={(event) => setUsername(event.target.value)}
        error={errors.username}
        inputRef={usernameRef}
        autoFocus={focus === 'username'}
      />
      <Field
        label="Password"
        name="password"
        type="password"
        autoComplete="current-password"
        maxLength={128}
        value={password}
        onChange={(event) => setPassword(event.target.value)}
        error={errors.password}
        inputRef={passwordRef}
        autoFocus={focus === 'password'}
      />
      <button type="submit" className="primary" disabled={busy}>
        {busy ? 'Signing in…' : 'Sign in'}
      </button>
    </form>
  );
}
