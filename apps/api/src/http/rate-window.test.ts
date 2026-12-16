import { describe, expect, it } from 'vitest';
import { RateWindow } from './rate-window.js';

describe('RateWindow', () => {
  it('allows up to the maximum, then blocks with the seconds until the window resets', () => {
    let now = 1_000_000;
    const limiter = new RateWindow(() => now);
    expect(limiter.hit('u1', 2, 60_000)).toEqual({ allowed: true });
    expect(limiter.hit('u1', 2, 60_000)).toEqual({ allowed: true });
    now += 15_000;
    expect(limiter.hit('u1', 2, 60_000)).toEqual({ allowed: false, retryAfterSeconds: 45 });
  });

  it('starts a fresh window after the old one ends', () => {
    let now = 0;
    const limiter = new RateWindow(() => now);
    limiter.hit('u1', 1, 1_000);
    expect(limiter.hit('u1', 1, 1_000).allowed).toBe(false);
    now = 1_001;
    expect(limiter.hit('u1', 1, 1_000).allowed).toBe(true);
  });

  it('counts each key separately', () => {
    const limiter = new RateWindow(() => 0);
    limiter.hit('a', 1, 1_000);
    expect(limiter.hit('a', 1, 1_000).allowed).toBe(false);
    expect(limiter.hit('b', 1, 1_000).allowed).toBe(true);
  });
});
