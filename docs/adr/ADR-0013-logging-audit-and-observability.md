# ADR-0013: Structured logs to stdout, database audit trail, minimal health and metrics

| | |
|---|---|
| Status | Accepted (gate G2, 2026-12-15) |
| Date | 2026-12-15 |
| Gate | G2 |
| Related | FR-AUD-01 to 04, NFR-OBS-01, OQ-34, BR-A-01 to 03, [architecture.md](../architecture.md) §13 |

## Context

The brief asks for application logs and audit history. The two have different purposes: logs are for operating the system and are free of personal data; audit is a business record that must not be lost or edited. Hosting and monitoring tools are not yet chosen.

## Options considered

| Option | Pros | Cons |
|---|---|---|
| **Logs: JSON lines to stdout (Fastify's pino), collected by the platform. Audit: append-only table written in the business transaction. Health endpoints plus a few named metrics.** | Host-neutral; no log agent code; audit cannot be lost without the action | Audit retrieval is SQL, not a log tool |
| Audit as log lines only | Simple | Can be lost, rotated away or altered; not queryable in the UI |
| Hash-chained audit rows | Tamper evidence | More code; only needed if OQ-34 asks for it |
| Full tracing/APM from day one | Rich diagnostics | Vendor and cost before need |
| Audit in a separate database or service | Isolation | Cross-system transaction problem |

## Decision

- Application logs: pino JSON on stdout with `requestId`, `userId`, `module`, `route`, `status`, `durationMs`; redaction list for credentials, tokens, cookies, photo bytes and contact details; levels used consistently (`error` pages someone, `warn` needs attention).
- Audit: table `audit_record` (database design §5), written through `AUD.record(tx, …)`, readable in the UI with filters; the application database role has no update or delete right.
- Health: `/healthz`, `/readyz`; worker heartbeat in the database. Metrics to track: failed deliveries, oldest pending delivery, heartbeat age, overrun-to-send latency, 5xx rate, sign-in failures. How they are exposed (small internal endpoint or log-derived) is decided with DevOps in Phase 10.
- No tamper-evident chaining unless OQ-34 requires it.

## Consequences

- The privacy rule "no personal data in logs" is enforced by one redaction list and tested.
- Audit data is personal data and is subject to retention and erasure scrubbing (database design §7).
- Errors that matter to operators are findable by request id across log and audit.

## Review trigger

Answer to OQ-34 requiring tamper evidence; adoption of a monitoring platform with different needs.
