import type { ReactNode } from 'react';
import { Navigate, Route, Routes, useLocation } from 'react-router';
import { Layout } from './components/Layout.js';
import { AuditPage } from './pages/AuditPage.js';
import { ChangePasswordPage } from './pages/ChangePasswordPage.js';
import { DashboardPage } from './pages/DashboardPage.js';
import { NotFoundPage } from './pages/NotFoundPage.js';
import { SignInPage } from './pages/SignInPage.js';
import { SessionProvider, type SessionProviderProps } from './session/SessionProvider.js';
import { useSession } from './session/context.js';

/** Providers for the session and its API client. The query client and the router wrap this. */
export function AppProviders(props: SessionProviderProps & { children: ReactNode }) {
  return <SessionProvider {...props} />;
}

/** Everything except the sign-in page needs a session; a pending password change comes first. */
function RequireSession() {
  const session = useSession();
  const location = useLocation();
  if (session.status === 'loading') {
    return (
      <main id="main" aria-busy="true">
        <p>Loading…</p>
      </main>
    );
  }
  if (session.status === 'signed-out' || !session.session) {
    return <Navigate to="/sign-in" replace state={{ from: location.pathname + location.search }} />;
  }
  if (session.session.mustChangePassword && location.pathname !== '/change-password') {
    return <Navigate to="/change-password" replace />;
  }
  return <Layout />;
}

export function AppRoutes() {
  return (
    <Routes>
      <Route path="/sign-in" element={<SignInPage />} />
      <Route element={<RequireSession />}>
        <Route path="/" element={<DashboardPage />} />
        <Route path="/audit" element={<AuditPage />} />
        <Route path="/change-password" element={<ChangePasswordPage />} />
        <Route path="*" element={<NotFoundPage />} />
      </Route>
    </Routes>
  );
}
