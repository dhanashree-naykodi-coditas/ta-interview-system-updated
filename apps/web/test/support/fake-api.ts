import { vi } from 'vitest';

/**
 * A stand-in for the server for component tests. Handlers are keyed "METHOD /path" (no query
 * string). Every call is recorded so a test can check what the browser sent.
 */

export interface FakeRequest {
  readonly method: string;
  readonly path: string;
  readonly query: URLSearchParams;
  readonly headers: Headers;
  readonly body: unknown;
}
export type FakeHandler = (request: FakeRequest) => Response | Promise<Response>;

export const json = (status: number, body: unknown, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json', ...headers },
  });

export const noContent = () => new Response(null, { status: 204 });

export function problem(status: number, code: string, detail: string, extra: object = {}) {
  return json(status, {
    type: `https://app.test/problems/${code}`,
    title: code,
    status,
    code,
    detail,
    requestId: 'req-test-1',
    ...extra,
  });
}

export function installFakeApi(handlers: Record<string, FakeHandler>) {
  const calls: FakeRequest[] = [];
  const table = new Map(Object.entries(handlers));
  const fake = vi.fn(async (input: RequestInfo | URL, init: RequestInit = {}) => {
    const url = new URL(String(input), 'https://app.test');
    const method = (init.method ?? 'GET').toUpperCase();
    const request: FakeRequest = {
      method,
      path: url.pathname,
      query: url.searchParams,
      headers: new Headers(init.headers),
      body: typeof init.body === 'string' ? JSON.parse(init.body) : undefined,
    };
    calls.push(request);
    const handler = table.get(`${method} ${url.pathname}`);
    if (!handler) throw new Error(`No fake handler for ${method} ${url.pathname}`);
    return handler(request);
  });
  vi.stubGlobal('fetch', fake);
  return {
    calls,
    callsTo: (key: string) => calls.filter((c) => `${c.method} ${c.path}` === key),
    set: (key: string, handler: FakeHandler) => void table.set(key, handler),
  };
}

export function sessionView(overrides: Record<string, unknown> = {}) {
  const now = Date.now();
  return {
    user: { id: 'u-1', username: 'asha.rao', displayName: 'Asha Rao' },
    csrfToken: 'csrf-1',
    serverTime: new Date(now).toISOString(),
    idleExpiresAt: new Date(now + 60 * 60_000).toISOString(),
    absoluteExpiresAt: new Date(now + 12 * 3_600_000).toISOString(),
    mustChangePassword: false,
    ...overrides,
  };
}
