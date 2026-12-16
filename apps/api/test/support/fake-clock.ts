import type { Clock } from '../../src/platform/clock.js';

/** A clock tests control: business time only moves when the test says so (docs/testing-strategy.md). */
export class FakeClock implements Clock {
  private current: Date;

  constructor(start: Date | string = '2026-12-16T09:00:00.000Z') {
    this.current = new Date(start);
  }

  transactionTime(): Promise<Date> {
    return Promise.resolve(new Date(this.current));
  }

  set(time: Date | string): void {
    this.current = new Date(time);
  }

  advance(ms: number): void {
    this.current = new Date(this.current.getTime() + ms);
  }

  advanceMinutes(minutes: number): void {
    this.advance(minutes * 60_000);
  }
}
