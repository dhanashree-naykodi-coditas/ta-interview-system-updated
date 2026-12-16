import { AsyncLocalStorage } from 'node:async_hooks';

/** The signed-in user as the HTTP layer sees them. AUTH supplies it; nothing else creates one. */
export interface Actor {
  readonly userId: string;
  readonly csrfToken: string;
}

export interface RequestContext {
  readonly requestId: string;
  readonly actor: Actor | null;
}

const store = new AsyncLocalStorage<RequestContext>();

/** Runs `fn` with this request's id and user visible to every log line and call beneath it. */
export function runWithRequestContext<T>(context: RequestContext, fn: () => T): T {
  return store.run(context, fn);
}

export function getRequestContext(): RequestContext | undefined {
  return store.getStore();
}
