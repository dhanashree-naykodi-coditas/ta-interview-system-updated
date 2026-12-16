import { Navigate, useLocation } from 'react-router';
import { useSession } from '../session/context.js';
import { SignInForm } from './SignInForm.js';

/** `/sign-in`. A signed-in person is sent on; otherwise this is the only page that opens. */
export function SignInPage() {
  const session = useSession();
  const location = useLocation();
  const from = (location.state as { from?: string } | null)?.from;

  if (session.status === 'signed-in' && session.session) {
    return (
      <Navigate
        to={session.session.mustChangePassword ? '/change-password' : (from ?? '/')}
        replace
      />
    );
  }
  return (
    <main id="main" className="narrow" tabIndex={-1}>
      <h1>Sign in</h1>
      {session.status === 'loading' ? (
        <p aria-live="polite">Checking your session…</p>
      ) : (
        <SignInForm />
      )}
    </main>
  );
}
