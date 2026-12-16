import { useRef } from 'react';
import { Modal } from '../components/Modal.js';
import { SignInForm } from '../pages/SignInForm.js';
import { useSession } from './context.js';

/**
 * The two dialogs the session can open over any page. The page underneath stays mounted, so
 * nothing the user typed is lost (docs/ui-design.md F11).
 */
export function SessionDialogs() {
  const session = useSession();
  const stay = useRef<HTMLButtonElement>(null);

  if (session.status !== 'signed-in') return null;

  if (session.expired) {
    return (
      <Modal title="Sign in again" initialFocusSelector="input[type='password']">
        <p>Your session has ended. What you typed is still on the page. Sign in to carry on.</p>
        <SignInForm initialUsername={session.session?.user.username ?? ''} focus="password" />
      </Modal>
    );
  }

  if (session.idleWarning) {
    return (
      <Modal
        title="You are about to be signed out"
        initialFocus={stay}
        onEscape={() => void session.staySignedIn()}
      >
        <p>
          You have been inactive for a while. For your security you will be signed out in less than
          two minutes unless you stay signed in.
        </p>
        <div className="actions">
          <button
            type="button"
            className="primary"
            ref={stay}
            onClick={() => void session.staySignedIn()}
          >
            Stay signed in
          </button>
          <button type="button" onClick={() => void session.signOut()}>
            Sign out now
          </button>
        </div>
      </Modal>
    );
  }
  return null;
}
