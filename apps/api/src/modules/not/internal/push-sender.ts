import { createHash } from 'node:crypto';
import { generateRequestDetails, type RequestDetails } from 'web-push';

/** What the browser's push service needs to reach one browser (never logged, never returned by the API). */
export interface PushTarget {
  readonly endpoint: string;
  readonly p256dh: string;
  readonly auth: string;
}

/** The notification text and routing; first name only, no contact details (BR-N-06). */
export interface PushMessage {
  readonly title: string;
  readonly body: string;
  readonly tag: string;
  readonly url: string;
  readonly alertId: string;
}

export interface SendOptions {
  readonly topic: string;
  readonly ttl: number;
}

/** What the push service said, reduced to what the worker has to decide (design section 3, step 6). */
export type PushOutcome =
  | { readonly kind: 'sent' }
  | { readonly kind: 'gone' }
  | { readonly kind: 'retry'; readonly retryAfterSeconds?: number }
  | { readonly kind: 'fatal'; readonly status: number };

export interface PushSender {
  send(target: PushTarget, message: PushMessage, options?: SendOptions): Promise<PushOutcome>;
}

export interface VapidConfig {
  readonly publicKey: string;
  readonly privateKey: string;
  readonly subject: string;
}

const REQUEST_TIMEOUT_MS = 10_000;

/** Topic header: at most 32 URL-safe characters, so a re-send replaces the earlier one (design section 5). */
export function topicFor(alertId: string): string {
  return createHash('sha256').update(alertId).digest('base64url').slice(0, 32);
}

/**
 * Sends Web Push with the `web-push` library's encryption and VAPID signing, but makes the HTTP
 * call itself so it can refuse redirects and time out (the library has neither).
 */
export class WebPushSender implements PushSender {
  constructor(private readonly vapid: VapidConfig) {}

  async send(
    target: PushTarget,
    message: PushMessage,
    options: SendOptions = { topic: topicFor(message.alertId), ttl: 600 },
  ): Promise<PushOutcome> {
    const payload = JSON.stringify({ v: 1, ...message });
    let request: RequestDetails;
    try {
      request = generateRequestDetails(
        { endpoint: target.endpoint, keys: { p256dh: target.p256dh, auth: target.auth } },
        payload,
        {
          TTL: options.ttl,
          urgency: 'high',
          topic: options.topic,
          vapidDetails: {
            subject: this.vapid.subject,
            publicKey: this.vapid.publicKey,
            privateKey: this.vapid.privateKey,
          },
        },
      );
    } catch {
      // Malformed keys: this subscription can never work.
      return { kind: 'gone' };
    }
    try {
      const response = await fetch(request.endpoint, {
        method: 'POST',
        headers: request.headers as Record<string, string>,
        body: request.body,
        redirect: 'manual',
        signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      });
      return outcomeOf(response.status, response.headers.get('retry-after'));
    } catch {
      return { kind: 'retry' };
    }
  }
}

export function outcomeOf(status: number, retryAfter: string | null): PushOutcome {
  if (status >= 200 && status < 300) return { kind: 'sent' };
  if (status === 404 || status === 410) return { kind: 'gone' };
  if (status === 429 || status >= 500) {
    const seconds = retryAfter ? Number.parseInt(retryAfter, 10) : Number.NaN;
    return Number.isFinite(seconds)
      ? { kind: 'retry', retryAfterSeconds: seconds }
      : { kind: 'retry' };
  }
  // 400, 401, 403 and any redirect: a configuration fault (wrong keys or subject), not worth retrying.
  return { kind: 'fatal', status };
}
