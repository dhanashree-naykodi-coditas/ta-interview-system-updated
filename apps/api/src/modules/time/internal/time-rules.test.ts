import { describe, expect, it } from 'vitest';
import { isDueForAlert, minutesOver } from './time-rules.js';

// TC-TIME-01 to 06, TC-TIME-09 (T-TIME-01, T-TIME-06): the overrun rule, table driven. BR-N-01 and
// DEC-33: an alert is due once the effective end has passed and the candidate was already IN at that
// moment; a candidate who arrives after the end is highlighted on screen but never pushed.

const END = Date.parse('2027-09-01T05:15:00.000Z');
const iso = (offsetMin: number) => new Date(END + offsetMin * 60_000).toISOString();
const visit = (
  inMin: number,
  over: Partial<{ out: string | null; voided: string | null }> = {},
) => ({
  checkedInAt: iso(inMin),
  checkedOutAt: over.out ?? null,
  voidedAt: over.voided ?? null,
});

describe('isDueForAlert', () => {
  const cases: [string, Parameters<typeof isDueForAlert>[0], number, boolean][] = [
    [
      'still IN one minute after the end',
      { status: 'scheduled', effectiveEnd: iso(0), visit: visit(-30) },
      1,
      true,
    ],
    [
      'exactly at the end',
      { status: 'scheduled', effectiveEnd: iso(0), visit: visit(-30) },
      0,
      true,
    ],
    [
      'one minute before the end',
      { status: 'scheduled', effectiveEnd: iso(0), visit: visit(-30) },
      -1,
      false,
    ],
    [
      'arrived after the end',
      { status: 'scheduled', effectiveEnd: iso(0), visit: visit(5) },
      10,
      false,
    ],
    [
      'arrived exactly at the end',
      { status: 'scheduled', effectiveEnd: iso(0), visit: visit(0) },
      1,
      true,
    ],
    [
      'already checked out',
      { status: 'scheduled', effectiveEnd: iso(0), visit: visit(-30, { out: iso(-2) }) },
      5,
      false,
    ],
    [
      'visit voided',
      { status: 'scheduled', effectiveEnd: iso(0), visit: visit(-30, { voided: iso(-2) }) },
      5,
      false,
    ],
    [
      'interview cancelled',
      { status: 'cancelled', effectiveEnd: iso(0), visit: visit(-30) },
      5,
      false,
    ],
    ['no visit', { status: 'scheduled', effectiveEnd: iso(0), visit: null }, 5, false],
  ];
  it.each(cases)('%s', (_label, facts, nowOffset, expected) => {
    expect(isDueForAlert(facts, new Date(END + nowOffset * 60_000))).toBe(expected);
  });
});

describe('minutesOver', () => {
  it('rounds down to whole minutes and is never negative', () => {
    expect(minutesOver(iso(0), new Date(END + 4 * 60_000 + 59_000))).toBe(4);
    expect(minutesOver(iso(0), new Date(END - 60_000))).toBe(0);
  });
});
