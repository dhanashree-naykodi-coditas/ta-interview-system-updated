import { NavLink, Outlet } from 'react-router';
import { AcknowledgeFromLink } from './AcknowledgeFromLink.js';
import { SessionDialogs } from '../session/SessionDialogs.js';
import { useSession } from '../session/context.js';

/** The frame around every signed-in page: skip link, header, navigation and the session dialogs. */
export function Layout() {
  const session = useSession();
  const forced = session.session?.mustChangePassword === true;
  return (
    <>
      <a className="skip-link" href="#main">
        Skip to main content
      </a>
      <header className="app-header">
        <span className="brand">TA Interviews</span>
        {forced ? null : (
          <nav aria-label="Main">
            <NavLink to="/" end>
              Dashboard
            </NavLink>
            <NavLink to="/check-in">Check in</NavLink>
            <NavLink to="/interviews/new">New interview</NavLink>
            <NavLink to="/visits">Visit history</NavLink>
            <NavLink to="/candidates">Candidates</NavLink>
            <NavLink to="/interviewers">Interviewers</NavLink>
            <NavLink to="/notifications">Alerts</NavLink>
            <NavLink to="/audit">Audit log</NavLink>
          </nav>
        )}
        <div className="who">
          <span>{session.session?.user.displayName}</span>
          <button type="button" onClick={() => void session.signOut()}>
            Sign out
          </button>
        </div>
      </header>
      <main id="main" tabIndex={-1}>
        <AcknowledgeFromLink />
        <Outlet />
      </main>
      <SessionDialogs />
    </>
  );
}
