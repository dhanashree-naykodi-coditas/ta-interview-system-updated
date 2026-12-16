# NOT — Notification Management: Specification

| | |
|---|---|
| Phase | 6 |
| Status | v0.1, approved at G3 on 2026-12-16 |
| Version | v0.1 |
| Gate | G3 |
| Related | [plan.md](plan.md) · [design.md](design.md) · [tests.md](tests.md) |

## 1. Requirements owned
| ID | Priority | Module-specific clarification |
|---|---|---|
| FR-NOT-01 | Must | MS-NOT-01: due means `TIME.isDueForAlert` (open visit, past the effective end, checked in before it). A late arrival gets no push (CR-001). |
| FR-NOT-02 | Must | MS-NOT-02: detection and sending run in the separate worker process; nothing depends on an open page. The documented dependency is a running browser (DEC-04). |
| FR-NOT-03 | Must | MS-NOT-03: `UNIQUE (visit_id, effective_end)` on `alert`; creation is `INSERT … ON CONFLICT DO NOTHING`. An extension changes the effective end, so a later overrun gets its own alert. |
| FR-NOT-04 | Must | MS-NOT-04: Web Push (VAPID) via the `web-push` library and a service worker. The accepted limit is repeated in the user guide and on the settings screen: alerts need a running browser with permission granted. On iPhone and iPad the web app must be added to the Home Screen (EC-NOT-15). |
| FR-NOT-05 | Must | MS-NOT-05: recipients per BR-N-03 and DEC-32. Recipient mode is `assigned`, `all` (no assigned TA) or `fallback` (assigned TA has no active subscription); the mode is stored and shown. |
| FR-NOT-06 | Must | MS-NOT-06: attempts at once, then after 1, 2, 5 and 10 minutes (five attempts); `Retry-After` is respected when longer; then `failed`. 404 or 410 means the subscription is gone and no retry is made. |
| FR-NOT-07 | Must | MS-NOT-07: `alert_delivery` is the delivery log: channel (always push), recipient, subscription, attempts, times, outcome code. Kept 1 year. |
| FR-NOT-08 | Must | MS-NOT-08: before each send the worker re-reads the interview and visit; if the visit is closed or voided, the interview is cancelled or rescheduled, or the effective end differs from the alert's, the delivery is `cancelled` and the alert is resolved (BR-N-02). No module has to call NOT for this to work. |
| FR-NOT-11 | Must | MS-NOT-09: opt-in per browser; list with status `active`, `expired` ("needs re-subscribe") or `revoked`; at most 10 active per user; an endpoint belongs to one user (re-bound on a new opt-in); removed on sign-out of that browser and on deactivation. |
| FR-NOT-13 | Should | MS-NOT-10: the test push is sent immediately (not queued), to the caller's active subscriptions, with per-browser results returned within 10 s; limited to 3 per minute; audited. |

FR-NOT-10 is withdrawn (DEC-25).

## 2. Requirements supported
FR-NOT-09 and FR-NOT-12 (owned by DASH; NOT provides open alerts, alert state per interview and acknowledgement), FR-AUTH-04 (deactivation), FR-PRIV-03 (retention of the log).

## 3. Business rules applied
BR-N-01 to BR-N-09, BR-P-03, BR-A-01.

## 4. Acceptance criteria
AC-FR-NOT-01-1, -01-2, -02-1, -03-1, -03-2, -04-1, -04-2, -05-1, -05-2, -06-1, -06-2, -07-1, -08-1, -11-1, -13-1.

## 5. Workflows
1. **Opt in:** settings screen → "Enable alerts on this browser" → browser permission → subscription sent to the server → status "Active".
2. **Overrun:** worker tick → due overruns → alert created with recipients and one delivery per subscription → deliveries claimed → re-check → push sent → outcome recorded.
3. **Notification shown:** service worker displays it (first name, interviewer, minutes over); clicking opens the dashboard on that interview, which acknowledges the alert.
4. **Failure:** retry schedule → final `failed` → shown on the row and in the missed-alert list.
5. **Nobody subscribed:** alert stored as `no_subscribers`, shown on the row and in the list.

## 6. Edge cases covered
EC-NOT-01 to EC-NOT-20, EC-SCH-05, EC-EXT-07, EC-NET-02 (retries are safe).

## 7. Out of scope
Other channels, digests, reminders, per-user quiet hours.

## 8. Open questions
None.
