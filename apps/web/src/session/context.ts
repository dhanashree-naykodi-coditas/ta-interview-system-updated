import { createContext, useContext } from 'react';
import type { SessionView } from '@ta/contracts';
import type { ApiClient } from '../api/client.js';

export type SessionStatus = 'loading' | 'signed-out' | 'signed-in';

export interface SessionState {
  readonly status: SessionStatus;
  readonly session: SessionView | null;
  /** The session ended while a page was open. The page stays; a sign-in dialog opens over it. */
  readonly expired: boolean;
  /** Under two minutes of idle time are left (WCAG 2.2.1). */
  readonly idleWarning: boolean;
  signIn(username: string, password: string): Promise<void>;
  signOut(): Promise<void>;
  /** Asks the server for the session as a user request, which counts as activity. */
  staySignedIn(): Promise<void>;
  /** Reloads the session (after a password change, for instance). */
  refresh(): Promise<void>;
}

export const SessionContext = createContext<SessionState | null>(null);
export const ApiContext = createContext<ApiClient | null>(null);

export function useSession(): SessionState {
  const value = useContext(SessionContext);
  if (!value) throw new Error('useSession needs a SessionProvider');
  return value;
}

export function useApi(): ApiClient {
  const value = useContext(ApiContext);
  if (!value) throw new Error('useApi needs a SessionProvider');
  return value;
}
