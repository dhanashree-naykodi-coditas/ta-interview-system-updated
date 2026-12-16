import { describe, expect, it, vi } from 'vitest';
import { ApiError, createApiClient } from './client.js';

// T-AUTH-11 groundwork (docs/api-specification.md sections 1 and 2): one place that talks to the
// API, so cookies, the CSRF header, the polling marker and error handling are never repeated.

type Call = { url: string; init: RequestInit };

function fakeFetch(respond: (call: Call) => Response | Promise<Response>) {
  const calls: Call[] = [];
  const fn = vi.fn(async (url: string, init: RequestInit = {}) => {
    const call = { url, init };
    calls.push(call);
    return respond(call);
  });
  return { fn: fn as unknown as typeof fetch, calls };
}

const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
const problem = (status: number, code: string, extra: object = {}) =>
  json(status, {
    type: `https://x.test/problems/${code}`,
    title: 'T',
    status,
    code,
    detail: 'Something specific.',
    requestId: 'req-123',
    ...extra,
  });

const headersOf = (call?: Call) => new Headers(call?.init.headers);

function client(
  fetchImpl: typeof fetch,
  overrides: Partial<Parameters<typeof createApiClient>[0]> = {},
) {
  return createApiClient({
    fetch: fetchImpl,
    getCsrfToken: () => 'csrf-abc',
    onUnauthenticated: () => undefined,
    onUserActivity: () => undefined,
    ...overrides,
  });
}

describe('requests', () => {
  it('sends GET with the cookie, JSON accept, no CSRF header and no body', async () => {
    const { fn, calls } = fakeFetch(() => json(200, { ok: true }));
    const result = await client(fn).get<{ ok: boolean }>('/api/v1/users');
    expect(result).toEqual({ ok: true });
    expect(calls[0]?.url).toBe('/api/v1/users');
    expect(calls[0]?.init).toMatchObject({ method: 'GET', credentials: 'same-origin' });
    expect(calls[0]?.init.body).toBeUndefined();
    expect(headersOf(calls[0]).get('accept')).toBe('application/json');
    expect(headersOf(calls[0]).has('x-csrf-token')).toBe(false);
  });

  it('sends POST with the CSRF token and a JSON body', async () => {
    const { fn, calls } = fakeFetch(() => new Response(null, { status: 204 }));
    const result = await client(fn).post('/api/v1/auth/change-password', { a: 1 });
    expect(result).toBeUndefined();
    const headers = headersOf(calls[0]);
    expect(headers.get('x-csrf-token')).toBe('csrf-abc');
    expect(headers.get('content-type')).toBe('application/json');
    expect(calls[0]?.init.body).toBe('{"a":1}');
  });

  it('leaves the CSRF header off when there is no session yet (sign-in)', async () => {
    const { fn, calls } = fakeFetch(() => json(200, {}));
    await client(fn, { getCsrfToken: () => null }).post('/api/v1/auth/login', { u: 1 });
    expect(headersOf(calls[0]).has('x-csrf-token')).toBe(false);
  });

  it('builds the query string, leaving out empty values and encoding the rest', async () => {
    const { fn, calls } = fakeFetch(() => json(200, {}));
    await client(fn).get('/api/v1/audit', {
      query: { action: 'user.created', targetId: 'a b&c', cursor: undefined, actorId: '' },
    });
    expect(calls[0]?.url).toBe('/api/v1/audit?action=user.created&targetId=a+b%26c');
  });

  it('marks background polling, and only on GET', async () => {
    const { fn, calls } = fakeFetch(() => json(200, {}));
    const api = client(fn);
    await api.get('/api/v1/users', { background: true });
    await api.post('/api/v1/auth/logout', {}, { background: true } as never);
    expect(headersOf(calls[0]).get('x-background-poll')).toBe('1');
    expect(headersOf(calls[1]).has('x-background-poll')).toBe(false);
  });
});

describe('user activity (idle timeout)', () => {
  it('reports every successful user request, and not background polling or failures', async () => {
    const seen = vi.fn();
    const { fn } = fakeFetch((call) =>
      call.url.includes('bad') ? problem(422, 'validation_failed') : json(200, {}),
    );
    const api = client(fn, { onUserActivity: seen });
    await api.get('/api/v1/a');
    await api.get('/api/v1/a', { background: true });
    await api.get('/api/v1/bad').catch(() => undefined);
    expect(seen).toHaveBeenCalledTimes(1);
  });
});

describe('errors', () => {
  it('turns a problem response into an ApiError with the code, message, request id and field errors', async () => {
    const { fn } = fakeFetch(() =>
      problem(422, 'validation_failed', {
        fieldErrors: [
          { field: 'newPassword', code: 'too_short', message: 'Use at least 12 characters.' },
        ],
      }),
    );
    const error = await client(fn)
      .post('/x', {})
      .catch((e: unknown) => e);
    expect(error).toBeInstanceOf(ApiError);
    expect(error).toMatchObject({
      kind: 'problem',
      status: 422,
      code: 'validation_failed',
      message: 'Something specific.',
      requestId: 'req-123',
      fieldErrors: [
        { field: 'newPassword', code: 'too_short', message: 'Use at least 12 characters.' },
      ],
    });
  });

  it('handles a failure that is not JSON (a proxy error page) without exposing it', async () => {
    const { fn } = fakeFetch(() => new Response('<html>Bad gateway</html>', { status: 502 }));
    const error = (await client(fn)
      .get('/x')
      .catch((e: unknown) => e)) as ApiError;
    expect(error).toMatchObject({ kind: 'server', status: 502 });
    expect(error.message).toBe('The server could not be reached. Try again in a moment.');
    expect(error.message).not.toContain('Bad gateway');
  });

  it('reports a network failure as offline and keeps the original request id empty', async () => {
    const { fn } = fakeFetch(() => {
      throw new TypeError('Failed to fetch');
    });
    const error = (await client(fn)
      .get('/x')
      .catch((e: unknown) => e)) as ApiError;
    expect(error).toMatchObject({ kind: 'network', status: 0, requestId: null });
    expect(error.message).toMatch(/offline|connection/i);
  });

  it('calls onUnauthenticated for a 401 "unauthenticated" and still rejects, but not for wrong credentials', async () => {
    const lost = vi.fn();
    const { fn } = fakeFetch((call) =>
      call.url.includes('login')
        ? problem(401, 'invalid_credentials')
        : problem(401, 'unauthenticated'),
    );
    const api = client(fn, { onUnauthenticated: lost });
    await expect(api.get('/api/v1/users')).rejects.toMatchObject({ code: 'unauthenticated' });
    expect(lost).toHaveBeenCalledTimes(1);
    await expect(api.post('/api/v1/auth/login', {})).rejects.toMatchObject({
      code: 'invalid_credentials',
    });
    expect(lost).toHaveBeenCalledTimes(1);
  });

  it('exposes retry-after for a 429', async () => {
    const { fn } = fakeFetch(
      () =>
        new Response(
          JSON.stringify({
            type: 't',
            title: 'T',
            status: 429,
            code: 'rate_limited',
            detail: 'Slow down.',
            requestId: 'r',
          }),
          { status: 429, headers: { 'content-type': 'application/json', 'retry-after': '30' } },
        ),
    );
    const error = (await client(fn)
      .get('/x')
      .catch((e: unknown) => e)) as ApiError;
    expect(error).toMatchObject({ code: 'rate_limited', retryAfterSeconds: 30 });
  });
});

describe('PATCH, idempotency keys and warnings (T-CAND-09, T-INT-11)', () => {
  it('sends PATCH with the CSRF header and a JSON body', async () => {
    const { fn, calls } = fakeFetch(() => json(200, { ok: true }));
    await client(fn).patch('/api/v1/candidates/1', { fullName: 'A', version: 1 });
    const call = calls[0];
    expect(call?.init.method).toBe('PATCH');
    expect(headersOf(call).get('x-csrf-token')).toBe('csrf-abc');
    expect(headersOf(call).get('content-type')).toBe('application/json');
    expect(JSON.parse(String(call?.init.body))).toEqual({ fullName: 'A', version: 1 });
  });

  it('sends the Idempotency-Key header when one is given, on POST', async () => {
    const { fn, calls } = fakeFetch(() => json(201, {}));
    await client(fn).post('/api/v1/candidates', { fullName: 'A' }, { idempotencyKey: 'key-1' });
    expect(headersOf(calls[0]).get('idempotency-key')).toBe('key-1');
    await client(fn).post('/api/v1/candidates', { fullName: 'A' });
    expect(headersOf(calls[1]).has('idempotency-key')).toBe(false);
  });

  it('keeps the warnings of a 409 on the error, and counts a PATCH as activity', async () => {
    const warning = { code: 'possible_duplicate_candidate', matches: [{ id: 'c-1', name: 'A' }] };
    const refused = fakeFetch(() => problem(409, 'confirmation_required', { warnings: [warning] }));
    const error = await client(refused.fn)
      .post('/api/v1/candidates', {})
      .catch((e: unknown) => e);
    expect(error).toBeInstanceOf(ApiError);
    expect((error as ApiError).code).toBe('confirmation_required');
    expect((error as ApiError).warnings).toEqual([warning]);

    const onUserActivity = vi.fn();
    const ok = fakeFetch(() => json(200, {}));
    await client(ok.fn, { onUserActivity }).patch('/api/v1/candidates/1', { version: 1 });
    expect(onUserActivity).toHaveBeenCalledTimes(1);
  });
});
