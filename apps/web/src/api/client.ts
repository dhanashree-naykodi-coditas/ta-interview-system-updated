import { type ErrorCode, type FieldError, problemSchema } from '@ta/contracts';

/**
 * The only code that calls the API (docs/api-specification.md sections 1 and 2): it sends the
 * cookie, adds the CSRF header, marks background polling, and turns every failure into an
 * `ApiError` whose message is safe to show to the user. Screens switch on `kind` and `code`, never
 * on message text.
 */

export type ApiErrorKind =
  | 'problem' // the API answered with a problem document
  | 'server' // an answer that is not ours (a proxy page, a crash)
  | 'network'; // no answer at all

export class ApiError extends Error {
  constructor(
    readonly kind: ApiErrorKind,
    readonly status: number,
    message: string,
    readonly code: ErrorCode | null = null,
    readonly requestId: string | null = null,
    readonly fieldErrors: readonly FieldError[] = [],
    readonly retryAfterSeconds: number | null = null,
    /** Things the user can acknowledge and resend with `confirm` (docs/api-specification.md section 4). */
    readonly warnings: readonly unknown[] = [],
  ) {
    super(message);
    this.name = 'ApiError';
  }
}

export interface ApiClientOptions {
  readonly fetch: typeof fetch;
  /** The CSRF token of the current session, or null before sign-in. */
  getCsrfToken(): string | null;
  /** A request that needed a session got 401 "unauthenticated": the session has ended. */
  onUnauthenticated(): void;
  /** A request the user caused succeeded: the server has counted it as activity. */
  onUserActivity(): void;
}

export interface RequestOptions {
  readonly query?: Record<string, string | number | undefined>;
  /** Polling the user did not cause; it must not keep the session alive (DEC-34). GET only. */
  readonly background?: boolean;
  /** One per user intent, reused on a retry, so the server does the action once (section 4). */
  readonly idempotencyKey?: string;
}

export interface ApiClient {
  get<T>(path: string, options?: RequestOptions): Promise<T>;
  post<T = undefined>(path: string, body?: unknown, options?: RequestOptions): Promise<T>;
  patch<T>(path: string, body: unknown, options?: RequestOptions): Promise<T>;
  /** Sends raw bytes, for the photo upload. */
  putBytes(path: string, body: Blob, contentType: string): Promise<void>;
}

const SERVER_MESSAGE = 'The server could not be reached. Try again in a moment.';
const NETWORK_MESSAGE = 'You seem to be offline. Check your connection and try again.';

function withQuery(path: string, query: RequestOptions['query']): string {
  if (!query) return path;
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(query)) {
    if (value !== undefined && value !== '') params.set(key, String(value));
  }
  const text = params.toString();
  return text ? `${path}?${text}` : path;
}

async function toError(response: Response): Promise<ApiError> {
  const retry = Number(response.headers.get('retry-after'));
  const retryAfter = Number.isFinite(retry) && retry > 0 ? retry : null;
  const type = response.headers.get('content-type') ?? '';
  if (type.includes('json')) {
    const parsed = problemSchema.safeParse(await response.json().catch(() => null));
    if (parsed.success) {
      const p = parsed.data;
      return new ApiError(
        'problem',
        response.status,
        p.detail,
        p.code,
        p.requestId,
        p.fieldErrors ?? [],
        retryAfter,
        p.warnings ?? [],
      );
    }
  }
  return new ApiError('server', response.status, SERVER_MESSAGE, null, null, [], retryAfter);
}

export function createApiClient(options: ApiClientOptions): ApiClient {
  async function send<T>(
    method: 'GET' | 'POST' | 'PATCH' | 'PUT',
    path: string,
    body: unknown,
    request: RequestOptions | undefined,
    raw?: { type: string },
  ): Promise<T> {
    const headers = new Headers({ accept: 'application/json' });
    const csrf = options.getCsrfToken();
    if (method !== 'GET') {
      if (csrf) headers.set('x-csrf-token', csrf);
      headers.set('content-type', raw?.type ?? 'application/json');
      if (request?.idempotencyKey) headers.set('idempotency-key', request.idempotencyKey);
    }
    const background = method === 'GET' && request?.background === true;
    if (background) headers.set('x-background-poll', '1');

    let response: Response;
    try {
      response = await options.fetch(withQuery(path, request?.query), {
        method,
        credentials: 'same-origin',
        headers,
        body: body === undefined ? undefined : raw ? (body as Blob) : JSON.stringify(body),
      });
    } catch {
      throw new ApiError('network', 0, NETWORK_MESSAGE);
    }

    if (!response.ok) {
      const error = await toError(response);
      if (error.code === 'unauthenticated') options.onUnauthenticated();
      throw error;
    }
    if (!background) options.onUserActivity();
    if (response.status === 204) return undefined as T;
    return (await response.json()) as T;
  }

  return {
    get: (path, request) => send('GET', path, undefined, request),
    post: (path, body, request) => send('POST', path, body ?? {}, request),
    patch: (path, body, request) => send('PATCH', path, body, request),
    putBytes: (path, body, contentType) =>
      send<undefined>('PUT', path, body, undefined, { type: contentType }),
  };
}
