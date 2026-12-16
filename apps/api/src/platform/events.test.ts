import { describe, expect, it, vi } from 'vitest';
import { EventBus, TransactionEvents } from './events.js';

// ADR-0006: domain events are wake-ups published after commit. Correctness never depends on them.

describe('EventBus', () => {
  it('delivers an event to every subscriber of its type', async () => {
    const bus = new EventBus(() => {});
    const a = vi.fn();
    const b = vi.fn();
    bus.subscribe('visit.started', a);
    bus.subscribe('visit.started', b);
    await bus.publish({ type: 'visit.started', ids: { interviewId: 'i1' } });
    expect(a).toHaveBeenCalledWith({ type: 'visit.started', ids: { interviewId: 'i1' } });
    expect(b).toHaveBeenCalledTimes(1);
  });

  it('keeps delivering when one subscriber throws, and reports the failure', async () => {
    const failures: unknown[] = [];
    const bus = new EventBus((error, event) => failures.push([String(error), event.type]));
    const later = vi.fn();
    bus.subscribe('visit.ended', () => {
      throw new Error('boom');
    });
    bus.subscribe('visit.ended', later);
    await expect(bus.publish({ type: 'visit.ended', ids: {} })).resolves.toBeUndefined();
    expect(later).toHaveBeenCalledTimes(1);
    expect(failures).toEqual([['Error: boom', 'visit.ended']]);
  });

  it('ignores events nobody subscribed to', async () => {
    await expect(
      new EventBus(() => {}).publish({ type: 'nobody.listens', ids: {} }),
    ).resolves.toBeUndefined();
  });
});

describe('TransactionEvents', () => {
  it('publishes collected events only after commit', async () => {
    const bus = new EventBus(() => {});
    const seen = vi.fn();
    bus.subscribe('extension.granted', seen);
    const events = new TransactionEvents();
    events.add({ type: 'extension.granted', ids: { interviewId: 'i1' } });
    expect(seen).not.toHaveBeenCalled();
    await events.flushTo(bus);
    expect(seen).toHaveBeenCalledTimes(1);
  });

  it('drops collected events when the transaction rolls back', async () => {
    const bus = new EventBus(() => {});
    const seen = vi.fn();
    bus.subscribe('extension.granted', seen);
    const events = new TransactionEvents();
    events.add({ type: 'extension.granted', ids: { interviewId: 'i1' } });
    events.discard();
    await events.flushTo(bus);
    expect(seen).not.toHaveBeenCalled();
  });

  it('carries ids only, never personal data', () => {
    const events = new TransactionEvents();
    // @ts-expect-error event payloads accept string ids only; a name object must not compile
    events.add({ type: 'candidate.merged', ids: { candidate: { name: 'A. Person' } } });
    expect(events.size).toBe(1);
  });
});
