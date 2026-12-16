import { describe, expect, it } from 'vitest';
import { csvCell, csvLine } from './csv.js';

// TC-VIS-17, EC-SEC-06: a cell that begins like a formula must not run as one.

describe('csv cells', () => {
  it.each(['=1+1', '+1', '-2', '@SUM(A1)', '\tcmd', '\rcmd'])(
    'prefixes %j so a spreadsheet shows text',
    (value) => {
      expect(csvCell(value).replace(/^"/, '')).toMatch(/^'/);
    },
  );

  it('quotes commas, quotes and line breaks, and doubles inner quotes', () => {
    expect(csvCell('a,b')).toBe('"a,b"');
    expect(csvCell('say "hi"')).toBe('"say ""hi"""');
    expect(csvCell('two\nlines')).toBe('"two\nlines"');
  });

  it('leaves plain text, numbers, null and undefined alone', () => {
    expect(csvCell('Meera Nair')).toBe('Meera Nair');
    expect(csvCell(45)).toBe('45');
    expect(csvCell(null)).toBe('');
    expect(csvCell(undefined)).toBe('');
  });

  it('ends a line with CRLF', () => {
    expect(csvLine(['a', 1, null])).toBe('a,1,\r\n');
  });
});
