import { currentEndpoint } from '../push.js';
import { useQueryClient } from '@tanstack/react-query';
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import type { SessionView } from '@ta/contracts';
import { createApiClient } from '../api/client.js';
import { ApiContext, SessionContext, type SessionState, type SessionStatus } from './context.js';

const WARN_BEFORE_MS = 120_000;
const DEFAULT_POLL_MS = 30_000;

export interface SessionProviderProps {
  readonly children: ReactNode;
  /** A different person signed in over an expired page: start again rather than reuse it. */
  readonly onUserChanged?: () => void;
  /** How often to ask the server, without counting as activity, how long the session has left. */
  readonly pollMs?: number;
}

/**
 * The browser's side of the session (docs/ui-design.md F11, docs/modules/AUTH/design.md). The server
 * decides everything; this keeps its answer, notices when the session ends, and warns before an idle
 * sign-out. Time left is counted against the server's clock (`serverTime`), never the local one.
 */
export function SessionProvider({
  children,
  onUserChanged = () => window.location.assign('/'),
  pollMs = DEFAULT_POLL_MS,
}: SessionProviderProps) {
  const queryClient = useQueryClient();
  const [status, setStatus] = useState<SessionStatus>('loading');
  const [session, setSession] = useState<SessionView | null>(null);
  const [expired, setExpired] = useState(false);
  const [idleWarning, setIdleWarning] = useState(false);
  const [offsetMs, setOffsetMs] = useState(0); // server time minus local time

  const statusRef = useRef(status);
  const sessionRef = useRef(session);
  const csrfRef = useRef<string | null>(null);
  statusRef.current = status;
  sessionRef.current = session;

  const api = useMemo(
    () =>
      createApiClient({
        fetch: (input, init) => globalThis.fetch(input, init),
        getCsrfToken: () => csrfRef.current,
        // Only a page that was signed in can have "expired"; the first load answering 401 just means
        // nobody is signed in.
        onUnauthenticated: () => {
          if (statusRef.current === 'signed-in') setExpired(true);
        },
        onUserActivity: () => undefined,
      }),
    [],
  );

  const apply = useCallback((view: SessionView) => {
    csrfRef.current = view.csrfToken;
    setOffsetMs(Date.parse(view.serverTime) - Date.now());
    setSession(view);
    setStatus('signed-in');
  }, []);

  const clear = useCallback(() => {
    csrfRef.current = null;
    setSession(null);
    setStatus('signed-out');
    setExpired(false);
    setIdleWarning(false);
    queryClient.clear();
  }, [queryClient]);

  const refresh = useCallback(async () => {
    try {
      apply(await api.get<SessionView>('/api/v1/auth/session'));
    } catch {
      if (statusRef.current !== 'signed-in') clear();
    }
  }, [api, apply, clear]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  const signIn = useCallback(
    async (username: string, password: string) => {
      const view = await api.post<SessionView>('/api/v1/auth/login', { username, password });
      const previous = sessionRef.current;
      if (statusRef.current === 'signed-in' && previous && previous.user.id !== view.user.id) {
        onUserChanged();
        return;
      }
      const wasExpired = statusRef.current === 'signed-in';
      apply(view);
      setExpired(false);
      if (wasExpired) void queryClient.invalidateQueries();
    },
    [api, apply, onUserChanged, queryClient],
  );

  const signOut = useCallback(async () => {
    try {
      const pushEndpoint = await currentEndpoint();
      await api.post('/api/v1/auth/logout', pushEndpoint ? { pushEndpoint } : undefined);
    } catch {
      // The cookie may already be gone; the browser is signed out either way.
    }
    clear();
  }, [api, clear]);

  const staySignedIn = useCallback(() => refresh(), [refresh]);

  // Ask the server how long is left, as often as pollMs, without keeping the session alive.
  useEffect(() => {
    if (status !== 'signed-in') return;
    const timer = setInterval(() => {
      api
        .get<SessionView>('/api/v1/auth/session', { background: true })
        .then(apply)
        .catch(() => undefined);
    }, pollMs);
    return () => clearInterval(timer);
  }, [status, api, apply, pollMs]);

  // Switch the warning on when two minutes are left on the server's clock.
  useEffect(() => {
    if (!session) return;
    const left = Date.parse(session.idleExpiresAt) - (Date.now() + offsetMs);
    if (left <= WARN_BEFORE_MS) {
      setIdleWarning(true);
      return;
    }
    setIdleWarning(false);
    const timer = setTimeout(() => setIdleWarning(true), left - WARN_BEFORE_MS);
    return () => clearTimeout(timer);
  }, [session, offsetMs]);

  const value = useMemo<SessionState>(
    () => ({ status, session, expired, idleWarning, signIn, signOut, staySignedIn, refresh }),
    [status, session, expired, idleWarning, signIn, signOut, staySignedIn, refresh],
  );

  return (
    <ApiContext.Provider value={api}>
      <SessionContext.Provider value={value}>{children}</SessionContext.Provider>
    </ApiContext.Provider>
  );
}
