import { describe, expect, it } from 'vitest';
import { ERROR_CODES, problemSchema, statusForCode } from './index.js';

describe('problem details contract (SC-6, RFC 9457)', () => {
  it('accepts a well-formed problem with field errors', () => {
    const parsed = problemSchema.safeParse({
      type: 'https://app.example.test/problems/validation_failed',
      title: 'Validation failed',
      status: 422,
      code: 'validation_failed',
      detail: 'One or more fields are invalid.',
      requestId: 'abc',
      fieldErrors: [
        { field: 'durationMinutes', code: 'out_of_range', message: 'Must be 5 to 480.' },
      ],
    });
    expect(parsed.success).toBe(true);
  });

  it('rejects an unknown error code', () => {
    const parsed = problemSchema.safeParse({
      type: 't',
      title: 't',
      status: 400,
      code: 'made_up_code',
      detail: 'x',
      requestId: 'abc',
    });
    expect(parsed.success).toBe(false);
  });

  it('maps every code in the API specification to the documented HTTP status', () => {
    expect(statusForCode('unauthenticated')).toBe(401);
    expect(statusForCode('invalid_credentials')).toBe(401);
    expect(statusForCode('password_change_required')).toBe(403);
    expect(statusForCode('csrf_failed')).toBe(403);
    expect(statusForCode('not_found')).toBe(404);
    expect(statusForCode('validation_failed')).toBe(422);
    expect(statusForCode('idempotency_key_required')).toBe(400);
    expect(statusForCode('idempotency_key_reused')).toBe(422);
    expect(statusForCode('version_conflict')).toBe(409);
    expect(statusForCode('confirmation_required')).toBe(409);
    expect(statusForCode('invalid_state')).toBe(409);
    expect(statusForCode('extension_limit_reached')).toBe(409);
    expect(statusForCode('duplicate_interview')).toBe(409);
    expect(statusForCode('name_in_use')).toBe(409);
    expect(statusForCode('candidate_has_open_visit')).toBe(409);
    expect(statusForCode('notice_not_shown')).toBe(409);
    expect(statusForCode('invalid_subscription')).toBe(422);
    expect(statusForCode('payload_too_large')).toBe(413);
    expect(statusForCode('unsupported_media_type')).toBe(415);
    expect(statusForCode('rate_limited')).toBe(429);
    expect(statusForCode('internal_error')).toBe(500);
    expect(statusForCode('not_ready')).toBe(503);
    expect(Object.keys(ERROR_CODES)).toHaveLength(22);
  });
});
