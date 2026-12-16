import pino, { type DestinationStream, type Logger } from 'pino';
import { getRequestContext } from './request-context.js';

/**
 * Structured JSON logging (NFR-OBS, SC-8, docs/architecture.md section 13). One object per line,
 * with the request id and user id added automatically. Secrets and personal data are redacted as a
 * second line of defence; the first is not logging bodies, query values or contact details at all.
 */

// Keys whose values must never reach a log, at any of the first four nesting levels.
const SENSITIVE_KEYS = [
  'password',
  'newPassword',
  'currentPassword',
  'passwordHash',
  'token',
  'csrfToken',
  'authorization',
  'cookie',
  'email',
  'phone',
  'photo',
  'body',
  'p256dh',
  'auth',
  'vapidPrivateKey',
  'secret',
  'set-cookie',
  'x-csrf-token',
  'endpoint',
  'ciphertext',
  'fullName',
  'notes',
];

// A key with a hyphen needs the bracket form in a redaction path.
const member = (key: string): string => (/^[A-Za-z_$][\w$]*$/.test(key) ? key : `["${key}"]`);
const join = (prefix: string, key: string): string =>
  key.startsWith('[') ? `${prefix}${key}` : `${prefix}.${key}`;

const REDACT_PATHS = SENSITIVE_KEYS.flatMap((key) => {
  const name = member(key);
  return [name, join('*', name), join('*.*', name), join('*.*.*', name)];
});

export interface LoggerOptions {
  readonly level: string;
  /** Defaults to standard output. Tests pass a collector. */
  readonly destination?: { write(chunk: string): void };
}

export function createLogger(options: LoggerOptions): Logger {
  return pino(
    {
      level: options.level,
      base: { service: 'ta-interview' },
      timestamp: pino.stdTimeFunctions.isoTime,
      formatters: { level: (label) => ({ level: label }) },
      redact: { paths: REDACT_PATHS, censor: '[Redacted]' },
      mixin() {
        const context = getRequestContext();
        if (!context) return {};
        return {
          requestId: context.requestId,
          ...(context.actor ? { userId: context.actor.userId } : {}),
        };
      },
    },
    options.destination as DestinationStream | undefined,
  );
}
