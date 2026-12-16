import { parsePhoneNumberFromString } from 'libphonenumber-js';

/** BR-D-01: a number without a country code is read as Indian. */
const DEFAULT_COUNTRY = 'IN';
const MAX_EMAIL_LENGTH = 254;
// One @, no spaces, a dot in the domain, no empty label. Deliberately conservative (design 3).
const EMAIL = /^[^\s@]+@[^\s@.]+(\.[^\s@.]+)+$/;

/** Trimmed and lower-cased, or null when it is not a plausible address. */
export function normaliseEmail(input: string): string | null {
  const value = input.trim().toLowerCase();
  if (value.length === 0 || value.length > MAX_EMAIL_LENGTH) return null;
  return EMAIL.test(value) ? value : null;
}

/** E.164 (for example `+919876543210`), or null when it is not a possible number. */
export function normalisePhone(input: string): string | null {
  const value = input.trim();
  if (value === '') return null;
  const parsed = parsePhoneNumberFromString(value, DEFAULT_COUNTRY);
  return parsed?.isPossible() && parsed.isValid() ? parsed.number : null;
}

/** What names are compared on: Unicode-normalised (NFKC), lower-cased, single spaces. */
export function nameKey(input: string): string {
  return input.normalize('NFKC').toLowerCase().replace(/\s+/g, ' ').trim();
}

/** `a•••@example.test`: enough for a TA to recognise a person, not enough to copy a contact. */
export function maskEmail(email: string | null): string | null {
  if (email === null) return null;
  const at = email.lastIndexOf('@');
  if (at < 1) return '•••';
  return `${email.slice(0, 1)}•••${email.slice(at)}`;
}

/** The last three digits only. */
export function maskPhone(phone: string | null): string | null {
  if (phone === null) return null;
  const digits = phone.replace(/\D/g, '');
  return `${'•'.repeat(Math.max(0, digits.length - 3))}${digits.slice(-3)}`;
}
