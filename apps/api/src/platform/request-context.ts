import { AsyncLocalStorage } from 'node:async_hooks';

/** The signed-in user as the HTTP layer sees them. AUTH supplies it; nothing else creates one. */
export interface Actor {
  readonly userId: string;
  /** The sign-in name, kept so an audit row says who acted even after the account changes. */
  readonly username: string;
  readonly csrfToken: string;
  /** A one-time password is still in use: only the change-password routes work (FR-AUTH-06). */
  readonly mustChangePassword: boolean;
}

export interface RequestContext {
  readonly requestId: string;
  readonly actor: Actor | null;
  /** Client address of the request, recorded with audit rows. Absent for worker and operator work. */
  readonly ip?: string;
}

const store = new AsyncLocalStorage<RequestContext>();

/** Runs `fn` with this request's id and user visible to every log line and call beneath it. */
export function runWithRequestContext<T>(context: RequestContext, fn: () => T): T {
  return store.run(context, fn);
}

export function getRequestContext(): RequestContext | undefined {
  return store.getStore();
}
