# ADR-0011: Dashboard refresh by short polling with ETag

| | |
|---|---|
| Status | Accepted (gate G2, 2026-12-15) |
| Date | 2026-12-15 |
| Gate | G2 |
| Related | DD-03, FR-DASH-08, NFR-PERF-01, NFR-SCAL-01, [architecture.md](../architecture.md) §11 |

## Context

The dashboard must refresh without manual reload, show when it last updated, and warn when updates stop (FR-DASH-08). Up to about 20 users watch a day of at most 200 rows. Hosting and proxies are undecided.

## Options considered

| Option | Pros | Cons |
|---|---|---|
| **Poll one endpoint every 10 s while the tab is visible; `ETag` returns 304 when nothing changed** | Works through every proxy; trivial to build, test and debug; failure detection is natural (failed polls); stateless servers | Up to 10 s staleness; about 2 requests per second at full use |
| Server-Sent Events | Near-instant updates | Long-lived connections through proxies and load balancers; needs a hub and fan-out across instances |
| WebSockets | Bidirectional | More infrastructure and complexity than the need; not needed for one-way updates |

## Decision

Poll `GET /dashboard/day` every 10 seconds while the page is visible (TanStack Query `refetchInterval`, paused when hidden); refetch immediately after the user's own action. Return `ETag` and 304 when unchanged. After three consecutive failures show the "not updating" banner with the last successful time. Polling does not extend the login session (security design §3).

## Consequences

- Another user's check-in appears within about 10 seconds; the user's own actions appear at once.
- No connection state to manage on the server; any number of app instances.
- The endpoint must stay cheap: one query set for the day plus alerts and banners, covered by the indexes in the database design.
- Domain events (ADR-0006) are not needed for refresh.

## Review trigger

More than about 50 concurrent users, or a requirement for sub-second updates.
