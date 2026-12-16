# ADR-0006: Audit in the transaction, best-effort events, correctness from database state

| | |
|---|---|
| Status | Accepted (gate G2, 2026-12-15) |
| Date | 2026-12-15 |
| Gate | G2 |
| Related | DD-02, SC-4, SC-5, FR-AUD-01, NFR-REL-02, [architecture.md](../architecture.md) §8 |

## Context

Modules must tell each other things happened without creating upward dependencies. The module breakdown lists events. The risk is that a missed event means a missed or duplicated alert. Audit records must not be lost: an action without a record is not acceptable.

## Options considered

| Option | Pros | Cons |
|---|---|---|
| **Audit by direct call inside the transaction; in-process events after commit as wake-ups only; workers read database state** | No outbox or broker; nothing depends on event delivery; simple to test | Events are not a durable log |
| Transactional outbox table plus a dispatcher | Durable, replayable events | More tables, a dispatcher and ordering concerns that this scale does not need |
| Message broker (RabbitMQ, Kafka, SQS) | Standard messaging | New infrastructure the brief asks us to avoid |
| Events carry the correctness (e.g. NOT reacts to `visit.ended`) | Loosely coupled | A lost event leaves a stale alert; needs the outbox after all |

## Decision

1. **Audit** is written by `AUD.record(tx, …)` in the same transaction as the change. Failure to audit fails the action.
2. **Domain events** are published in-process after the transaction commits. Consumers use them only to act sooner (refresh the dashboard, nudge the worker); the next worker tick would find the same facts anyway.
3. **The worker's correctness comes from database state**: the scan query, the unique alert key, and the re-check immediately before sending (BR-N-02). Cancelling a pending alert (FR-NOT-08) is therefore "the re-check fails", not "an event was handled".

## Consequences

- A crash after commit but before an event costs at most one tick of freshness.
- No event store means no replay; audit is the history.
- Every new consumer must be written so that it also works if its event never arrives; reviewers check this.
- If a later requirement needs guaranteed event delivery (for example an external integration), an outbox is added then, behind the same publish interface.

## Review trigger

An integration with an external system that must be told about changes reliably.
