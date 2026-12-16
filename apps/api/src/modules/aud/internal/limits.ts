const MAX_TEXT = 500;
const MARKER = '…[truncated]';

/** Text longer than 500 characters is cut and marked, at any depth (docs/modules/AUD/design.md section 4). */
export function limitValues(value: unknown): unknown {
  if (typeof value === 'string') {
    return value.length > MAX_TEXT ? `${value.slice(0, MAX_TEXT)}${MARKER}` : value;
  }
  if (Array.isArray(value)) return value.map(limitValues);
  if (value !== null && typeof value === 'object') {
    return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, limitValues(item)]));
  }
  return value;
}

const PERSONAL_KEYS = new Set(['email', 'phone', 'fullName', 'notes']);
export const ERASED = '[erased]';

/** Replaces the personal fields of a before/after document, at any depth. */
export function scrubValues(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(scrubValues);
  if (value !== null && typeof value === 'object') {
    return Object.fromEntries(
      Object.entries(value).map(([key, item]) => [
        key,
        PERSONAL_KEYS.has(key) ? ERASED : scrubValues(item),
      ]),
    );
  }
  return value;
}
