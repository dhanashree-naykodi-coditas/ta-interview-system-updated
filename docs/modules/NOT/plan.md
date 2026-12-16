# NOT — Notification Management: Plan

| | |
|---|---|
| Phase | 6 |
| Status | v0.1, approved at G3 on 2026-12-16 |
| Version | v0.1 |
| Gate | G3 |
| Related | [spec.md](spec.md) · [design.md](design.md) · [tasks.md](tasks.md) · [tests.md](tests.md) |

## 1. Objectives
Send exactly one Web Push alert per overrun (per visit and effective end) from the server, with the dashboard closed; keep a delivery log; retry; manage push subscriptions; and keep the data for the missed-alert list. This module carries the brief's hardest rule: no reliance on frontend timers.

## 2. Scope
**In scope:** FR-NOT-01 to FR-NOT-08, FR-NOT-11, FR-NOT-13 (FR-NOT-10 withdrawn); the tables `push_subscription`, `alert`, `alert_delivery`; the worker's alert pipeline; the service worker; the notification settings screen; operator command `vapid generate`.

**Out of scope:** the in-app highlight and the missed-alert banner (DASH, FR-NOT-09 and 12, using NOT's data); email, chat or SMS channels (DEC-04); pre-expiry reminders and repeats (DEC-25).

## 3. Dependencies
| Depends on | For what | Contract |
|---|---|---|
| TIME | What is due | `TIME.scanOverruns` |
| INT | Interview data, current effective end, assigned TA | `INT.getMany` |
| VIS | Is the visit still open | `VIS.visitsFor` |
| CAND | First name for the message | `CAND.getMany` |
| AUTH | Active users | `AUTH.listActiveUsers` |
| SET | Message templates, keys, allow-list | `SET.get`, environment |
| AUD | Audit | `AUD.record` |
| Ports | Implements `UserLifecycleHandler` (AUTH) and `VisitLifecycleHandler` (VIS) | registered at start-up |
| Called by | DASH, PRIV, platform worker | `listOpenAlerts`, `alertStatesFor`, `purge`, `process` |

Open questions: none for the design. OQ-24 (alert latency target) sets the tick; OQ-30 (hosting) needs HTTPS and outbound access to the push services.

## 4. Approach
1. Tables and subscription management (needed to test anything).
2. The push sender with outcome mapping, tested against a local fake push service.
3. Alert creation and recipient selection.
4. Delivery processing: claim, re-check, send, retry, resolve.
5. Worker loop, heartbeat and start-up catch-up.
6. Missed-alert data, acknowledgement and test push.
7. Service worker and settings screen.
8. A real-browser verification procedure for staging (Phase 11), independent of application logs.

## 5. Risks and mitigations
| Risk | Mitigation |
|---|---|
| Push-only means a closed browser misses the alert (RV-01, accepted) | Alert state on each row, missed-alert banner, subscription status, test push, staging verification with real browsers, documented in the user guide |
| Duplicate alerts from two workers or a crash between send and record | Unique key on the alert; `SKIP LOCKED` claims; `Topic` and notification `tag` make a repeated send replace the earlier one |
| Push service outage or throttling | Back-off and `Retry-After`, bounded concurrency, final `failed` state shown to users |
| SSRF through a hostile subscription endpoint | HTTPS only, host allow-list, no redirects followed, short timeout (security-design §5) |
| Shared reception PC alerts the wrong person (RV-09) | A subscription belongs to one user and is re-bound when another user opts in on the same browser; sign-out removes it |
| Personal data on a lock screen | Message has first name, interviewer and minutes only (BR-N-06) |
| Web Push cannot be tested fully in automation | Automated tests against a fake push service; independent real-browser UAT script; headless-browser push is not claimed as proof |

## 6. Size and order
Wave 3, size L. After TIME and the earlier modules; DASH depends on its data.
