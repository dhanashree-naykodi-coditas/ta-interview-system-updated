import { describe, expect, it } from 'vitest';
import { maskEmail, maskPhone, nameKey, normaliseEmail, normalisePhone } from './normalise.js';

// TC-CAND-02, TC-CAND-03, TC-CAND-05, TC-CAND-10 (T-CAND-01; BR-D-01, EC-CHK-09 to 11, EC-DUP-02,
// EC-DUP-08): the pure functions that make two spellings of one contact compare equal.

describe('normaliseEmail', () => {
  it('trims and lower-cases', () => {
    expect(normaliseEmail('  Asha.Rao@Example.TEST ')).toBe('asha.rao@example.test');
  });

  it.each([
    '',
    'asha',
    'asha@',
    '@example.test',
    'a b@example.test',
    'a@b',
    'a@@b.test',
    'a@b..test',
  ])('rejects %j', (value) => {
    expect(normaliseEmail(value)).toBeNull();
  });

  it('rejects an address over 254 characters', () => {
    expect(normaliseEmail(`${'a'.repeat(250)}@x.test`)).toBeNull();
  });
});

describe('normalisePhone', () => {
  it.each([
    ['+91 98765 43210', '+919876543210'],
    ['098765-43210', '+919876543210'],
    ['(98765) 43210', '+919876543210'],
    ['9876543210', '+919876543210'],
    ['+44 20 7946 0958', '+442079460958'],
  ])('turns %j into %s', (input, expected) => {
    expect(normalisePhone(input)).toBe(expected);
  });

  it.each(['', '12345', 'call me', '+91 12', '0000000000'])('rejects %j', (value) => {
    expect(normalisePhone(value)).toBeNull();
  });
});

describe('nameKey', () => {
  it('ignores case, accents are kept, and whitespace is collapsed', () => {
    expect(nameKey('  Asha   RAO ')).toBe('asha rao');
    expect(nameKey('José')).toBe('josé');
  });

  it('keeps Devanagari and apostrophes, and folds width variants (NFKC)', () => {
    expect(nameKey('आशा राव')).toBe('आशा राव');
    expect(nameKey("O'Brien-Smith")).toBe("o'brien-smith");
    expect(nameKey('Ａｓｈａ')).toBe('asha');
  });
});

describe('masking for lists', () => {
  it('shows the first character of the local part and the last three digits', () => {
    expect(maskEmail('asha.rao@example.test')).toBe('a•••@example.test');
    expect(maskPhone('+919876543210')).toBe('•••••••••210');
  });

  it('returns null for a missing contact', () => {
    expect(maskEmail(null)).toBeNull();
    expect(maskPhone(null)).toBeNull();
  });
});
