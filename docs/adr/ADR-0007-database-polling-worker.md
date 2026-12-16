# ADR-0007: Separate worker that polls the database

| | |
|---|---|
| Status | Accepted (gate G2, 2026-12-15) |
| Date | 2026-12-15 |
| Gate | G2 |
| Related | DD-04, FR-NOT-02, FR-TIME-03, NFR-REL-01, NFR-REL-02, OQ-24, [architecture.md](../architecture.md) §9 |

## Context

Overruns must be detected on the server, within a minute, with no lost or duplicate alerts, across restarts, and when more than one instance runs. Scheduled housekeeping (photo and data retention) is also needed. The brief forbids relying on frontend timers and discourages extra infrastructure.

## Options considered

| Option | Pros | Cons |
|---|---|---|
| **Separate worker process; every 10 s it runs set-based SQL and claims deliveries with `FOR UPDATE SKIP LOCKED` and a lease** | No new infrastructure; safe with any number of workers; restart-safe because state is in the database; simple to test with a fake clock | Latency bounded by the tick (≤ 10 s); polling cost is trivial at this scale |
| One timer per interview inside the app process (`setTimeout`) | Precise | Lost on restart; duplicates with several instances; unrecoverable state |
| Scheduler inside the app with a leader lock | One process | Alerts stop when the web process is down or scaled to zero; needs leader election |
| Job queue (BullMQ/Redis, pg-boss, cloud schedulers) | Mature features | Extra service or dependency for a few hundred jobs a day |
| Database or cloud cron per interview | Precise | Platform-specific; hard to keep in step with extensions and cancellations |

## Decision

A **worker** process (same image) runs one loop every `WORKER_TICK_SECONDS` (default 10):
1. insert alerts for overdue open visits (`ON CONFLICT DO NOTHING` on the unique key) and their deliveries;
2. claim due deliveries with a lease, re-check, send, record the outcome;
3. once a day (advisory lock) run retention; every tick write a heartbeat row.

On start it runs immediately, so a restart loses nothing. Any number of workers may run.

## Consequences

- Alert latency is the tick plus send time, comfortably inside 60 s (NFR-REL-01).
- Stateless workers mean restarts and scaling need no coordination (NFR-REL-02).
- Sends are at-least-once; `Topic` and notification `tag` collapse a repeated send to one visible notification.
- `/readyz` reports a stale heartbeat so the platform can restart a stuck worker; Phase 10 sets the alert on it.
- Lowering the tick is a configuration change if OQ-24 asks for faster alerts.

## Review trigger

A need for sub-second precision, or alert volume far above the sizing.
