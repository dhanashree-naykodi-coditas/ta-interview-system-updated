import { ZodError, type ZodType } from 'zod';
import {
  ERROR_CODES,
  statusForCode,
  type ErrorCode,
  type FieldError,
  type Problem,
} from '@ta/contracts';

/** A failure the caller can understand and act on, with a stable `code` (docs/api-specification.md). */
export class AppError extends Error {
  readonly status: number;

  constructor(
    readonly code: ErrorCode,
    detail: string,
    readonly extras: { fieldErrors?: FieldError[]; warnings?: unknown[] } = {},
  ) {
    super(detail);
    this.name = 'AppError';
    this.status = statusForCode(code);
  }
}

function titleFor(code: ErrorCode): string {
  const words = code.replaceAll('_', ' ');
  return words.charAt(0).toUpperCase() + words.slice(1);
}

/** Field messages describe the rule, never the submitted value. */
function fieldErrorsFrom(error: ZodError): FieldError[] {
  const result: FieldError[] = [];
  for (const issue of error.issues) {
    const field = issue.path.join('.') || '(body)';
    switch (issue.code) {
      case 'unrecognized_keys':
        for (const key of issue.keys) {
          result.push({
            field: [field === '(body)' ? '' : `${field}.`, key].join(''),
            code: 'unknown_field',
            message: 'This field is not accepted.',
          });
        }
        break;
      case 'too_small':
        result.push({
          field,
          code: 'out_of_range',
          message:
            issue.origin === 'string'
              ? `Must be at least ${String(issue.minimum)} characters.`
              : `Must be at least ${String(issue.minimum)}.`,
        });
        break;
      case 'too_big':
        result.push({
          field,
          code: 'out_of_range',
          message:
            issue.origin === 'string'
              ? `Must be at most ${String(issue.maximum)} characters.`
              : `Must be at most ${String(issue.maximum)}.`,
        });
        break;
      case 'invalid_type':
        result.push({ field, code: 'invalid_type', message: 'Has the wrong type or is missing.' });
        break;
      case 'invalid_format':
        result.push({ field, code: 'invalid_format', message: 'Has an invalid format.' });
        break;
      default:
        result.push({ field, code: 'invalid', message: 'Is not valid.' });
    }
  }
  return result;
}

/**
 * Validates `value` against `schema`. Request schemas must be built with `z.strictObject`, so an
 * unknown field is rejected rather than silently ignored (docs/api-specification.md section 1).
 */
export function parseWith<T>(schema: ZodType<T>, value: unknown): T {
  const result = schema.safeParse(value);
  if (result.success) return result.data;
  throw new AppError('validation_failed', 'One or more fields are invalid.', {
    fieldErrors: fieldErrorsFrom(result.error),
  });
}

/** Turns any thrown value into the problem body. Unexpected errors never expose their cause. */
export function toProblem(error: unknown, requestId: string, origin = ''): Problem {
  if (error instanceof AppError) {
    return {
      type: `${origin}/problems/${error.code}`,
      title: titleFor(error.code),
      status: error.status,
      code: error.code,
      detail: error.message,
      requestId,
      ...(error.extras.fieldErrors ? { fieldErrors: error.extras.fieldErrors } : {}),
      ...(error.extras.warnings ? { warnings: error.extras.warnings } : {}),
    };
  }
  if (error instanceof ZodError) {
    return toProblem(
      new AppError('validation_failed', 'One or more fields are invalid.', {
        fieldErrors: fieldErrorsFrom(error),
      }),
      requestId,
      origin,
    );
  }
  return {
    type: `${origin}/problems/internal_error`,
    title: 'Internal error',
    status: ERROR_CODES.internal_error,
    code: 'internal_error',
    detail: 'Something went wrong. Quote the request id if you contact support.',
    requestId,
  };
}

export interface DescribedError {
  readonly name: string;
  readonly code?: string;
  readonly message?: string;
  readonly frames: readonly string[];
}

/**
 * What the log may record about an unexpected failure. A database error's message and detail can
 * quote row values (an email in a duplicate-key message, say), so for those only the name, the
 * SQLSTATE code and the stack frames are kept. Anything thrown that is not an Error is not printed.
 */
export function describeError(error: unknown): DescribedError {
  if (!(error instanceof Error)) return { name: 'NonError', frames: [] };
  const frames = (error.stack ?? '')
    .split('\n')
    .filter((line) => line.trim().startsWith('at '))
    .slice(0, 12);
  const code = (error as { code?: unknown }).code;
  const looksLikeDatabaseError = 'severity' in error || 'detail' in error;
  return {
    name: error.name,
    ...(typeof code === 'string' ? { code } : {}),
    ...(looksLikeDatabaseError ? {} : { message: error.message.slice(0, 300) }),
    frames,
  };
}
