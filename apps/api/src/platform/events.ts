/**
 * In-process domain events (ADR-0006, docs/architecture.md section 8). They are wake-ups published
 * after the transaction commits. Nothing depends on one arriving for correctness: the worker finds
 * work by reading database state. Payloads carry ids only, never personal data.
 */

export interface DomainEvent {
  readonly type: string;
  readonly ids: Readonly<Record<string, string>>;
}

export type EventHandler = (event: DomainEvent) => void | Promise<void>;
export type EventFailureReporter = (error: unknown, event: DomainEvent) => void;

export class EventBus {
  private readonly handlers = new Map<string, EventHandler[]>();

  constructor(private readonly reportFailure: EventFailureReporter) {}

  subscribe(type: string, handler: EventHandler): void {
    const list = this.handlers.get(type) ?? [];
    list.push(handler);
    this.handlers.set(type, list);
  }

  /** Delivers to every subscriber; a failing subscriber is reported and never stops the others. */
  async publish(event: DomainEvent): Promise<void> {
    for (const handler of this.handlers.get(event.type) ?? []) {
      try {
        await handler(event);
      } catch (error) {
        this.reportFailure(error, event);
      }
    }
  }
}

/** Events collected during one transaction; published after commit, dropped on rollback. */
export class TransactionEvents {
  private pending: DomainEvent[] = [];

  get size(): number {
    return this.pending.length;
  }

  add(event: DomainEvent): void {
    this.pending.push(event);
  }

  discard(): void {
    this.pending = [];
  }

  async flushTo(bus: EventBus): Promise<void> {
    const events = this.pending;
    this.pending = [];
    for (const event of events) await bus.publish(event);
  }
}
