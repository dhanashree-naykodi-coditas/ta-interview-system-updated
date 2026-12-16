import { INTERVIEW_OVERLAP_WARNING, type FieldError, type OverlapMatch } from '@ta/contracts';
import { ApiError } from './api/client.js';

/** The overlaps a 409 asks the user to acknowledge, or null if the error is something else. */
export function overlapsOf(error: unknown): OverlapMatch[] | null {
  if (!(error instanceof ApiError) || error.code !== 'confirmation_required') return null;
  for (const warning of error.warnings) {
    const w = warning as { code?: string; matches?: OverlapMatch[] };
    if (w.code === INTERVIEW_OVERLAP_WARNING && Array.isArray(w.matches)) return w.matches;
  }
  return null;
}

/** Server field names to the form's: the start is typed as a date and a time. */
export function errorFor(errors: readonly FieldError[], ...fields: string[]): string | undefined {
  return errors.find((e) => fields.includes(e.field))?.message;
}

export const failureText = (error: unknown): string =>
  error instanceof ApiError
    ? error.requestId
      ? `${error.message} (request id ${error.requestId})`
      : error.message
    : 'Something went wrong. Try again.';
