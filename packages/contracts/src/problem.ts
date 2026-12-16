import { z } from 'zod';

/**
 * Stable machine-readable error codes and their HTTP status (docs/api-specification.md section 2).
 * The UI switches on `code`, never on `detail`.
 */
export const ERROR_CODES = {
  unauthenticated: 401,
  invalid_credentials: 401,
  password_change_required: 403,
  csrf_failed: 403,
  not_found: 404,
  validation_failed: 422,
  idempotency_key_required: 400,
  idempotency_key_reused: 422,
  version_conflict: 409,
  confirmation_required: 409,
  invalid_state: 409,
  extension_limit_reached: 409,
  duplicate_interview: 409,
  name_in_use: 409,
  candidate_has_open_visit: 409,
  notice_not_shown: 409,
  invalid_subscription: 422,
  payload_too_large: 413,
  unsupported_media_type: 415,
  rate_limited: 429,
  internal_error: 500,
  not_ready: 503,
} as const;

export type ErrorCode = keyof typeof ERROR_CODES;

export function statusForCode(code: ErrorCode): number {
  return ERROR_CODES[code];
}

const errorCodeSchema = z.custom<ErrorCode>(
  (value) => typeof value === 'string' && Object.hasOwn(ERROR_CODES, value),
  { message: 'Unknown error code' },
);

export const fieldErrorSchema = z.object({
  field: z.string(),
  code: z.string(),
  message: z.string(),
});

/** RFC 9457 problem details with the members this API adds. */
export const problemSchema = z.object({
  type: z.string(),
  title: z.string(),
  status: z.number().int().min(400).max(599),
  code: errorCodeSchema,
  detail: z.string(),
  requestId: z.string(),
  fieldErrors: z.array(fieldErrorSchema).optional(),
  warnings: z.array(z.unknown()).optional(),
});

export type Problem = z.infer<typeof problemSchema>;
export type FieldError = z.infer<typeof fieldErrorSchema>;
