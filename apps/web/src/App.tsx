import type { ReactNode } from 'react';
import { Navigate, Route, Routes, useLocation } from 'react-router';
import { Layout } from './components/Layout.js';
import { AuditPage } from './pages/AuditPage.js';
import { CandidateDetailPage } from './pages/CandidateDetailPage.js';
import { CandidateFormPage } from './pages/CandidateFormPage.js';
import { CandidatesPage } from './pages/CandidatesPage.js';
import { CheckInPage } from './pages/CheckInPage.js';
import { VisitHistoryPage } from './pages/VisitHistoryPage.js';
import { ChangePasswordPage } from './pages/ChangePasswordPage.js';
import { DashboardPage } from './pages/DashboardPage.js';
import { InterviewDetailPage } from './pages/InterviewDetailPage.js';
import { InterviewFormPage } from './pages/InterviewFormPage.js';
import { InterviewersPage } from './pages/InterviewersPage.js';
import { NotificationsPage } from './pages/NotificationsPage.js';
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
        <Route path="/check-in" element={<CheckInPage />} />
        <Route path="/visits" element={<VisitHistoryPage />} />
        <Route path="/candidates" element={<CandidatesPage />} />
        <Route path="/candidates/new" element={<CandidateFormPage />} />
        <Route path="/candidates/:id" element={<CandidateDetailPage />} />
        <Route path="/interviews/new" element={<InterviewFormPage />} />
        <Route path="/interviews/:id" element={<InterviewDetailPage />} />
        <Route path="/interviewers" element={<InterviewersPage />} />
        <Route path="/notifications" element={<NotificationsPage />} />
        <Route path="/audit" element={<AuditPage />} />
        <Route path="/change-password" element={<ChangePasswordPage />} />
        <Route path="*" element={<NotFoundPage />} />
      </Route>
    </Routes>
  );
}
