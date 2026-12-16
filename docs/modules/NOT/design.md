# NOT — Notification Management: Design

| | |
|---|---|
| Phase | 6 |
| Status | v0.1, approved at G3 on 2026-12-16 and at G4 on 2026-12-16 (design and security review) |
| Version | v0.1 |
| Gate | G4 |
| Related | [spec.md](spec.md) · [../../architecture.md](../../architecture.md) §9, §10 · [../../security-design.md](../../security-design.md) §5 · ADR-0007 · ADR-0008 |

> Single home for NOT's tables, operations and endpoints.

## 1. Overview and boundaries
NOT owns `push_subscription`, `alert` and `alert_delivery`. It reads INT, VIS, CAND and AUTH only through their public functions and never writes to their tables. It is the only module that talks to push services.

## 2. Data
**`push_subscription`**: `id`, `user_id`, `endpoint text` (unique), `p256dh text`, `auth text`, `label text` (browser name from the user agent, for display), `status` (`active`, `expired`, `revoked`), `created_at`, `last_success_at null`, `last_failure_at null`. The two key columns are secrets: never logged, never returned by the API.

**`alert`**: `id`, `interview_id`, `visit_id`, `effective_end`, `state` (`pending`, `sent`, `failed`, `no_subscribers`, `suppressed`), `recipient_mode` (`assigned`, `all`, `fallback`), `created_at`, `resolved_at null` (visit closed or end changed), `acknowledged_by null`, `acknowledged_at null`. `UNIQUE (visit_id, effective_end)`.

**`alert_delivery`**: `id`, `alert_id`, `subscription_id` (set null when the subscription is deleted), `user_id`, `state` (`pending`, `sending`, `sent`, `failed`, `gone`, `cancelled`), `attempts int`, `next_attempt_at`, `lease_until null`, `last_status int null`, `last_error text null` (short code), `sent_at null`, `created_at`.

Indexes: `alert_delivery (next_attempt_at) WHERE state = 'pending'`; `alert (state)`; `alert (resolved_at, acknowledged_at)`.

**Alert state rules.** `pending` while any delivery is pending or sending; `sent` when at least one delivery is `sent` and none pending; `failed` when none sent and the rest are failed or gone; `no_subscribers` when no subscription existed at creation; `suppressed` when every delivery was cancelled before sending. **Open** (shown in the missed-alert list) means `acknowledged_at IS NULL AND resolved_at IS NULL AND state <> 'suppressed'`.

## 3. Worker pipeline `process(now)`
Run every `WORKER_TICK_SECONDS` (10) by the worker process, each step in its own short transaction:

1. **Create alerts.** `due = TIME.scanOverruns(now)`. For each: read recipients (§4); `INSERT INTO alert … ON CONFLICT (visit_id, effective_end) DO NOTHING RETURNING id`; if a row was inserted, insert one `alert_delivery` per recipient subscription (state `pending`, `next_attempt_at = now`); if there are no subscriptions at all the alert is stored as `no_subscribers`. Audit `alert.created`.
2. **Resolve.** For open alerts, read `VIS.visitsFor` and `INT.getMany`: if the visit is closed or voided, or the interview's effective end differs from the alert's, or the interview is no longer `scheduled`, set `resolved_at`; deliveries still pending become `cancelled` and the alert `suppressed` if nothing was sent.
3. **Claim.** `UPDATE alert_delivery SET state = 'sending', lease_until = now + 60 s … WHERE state = 'pending' AND next_attempt_at <= now … FOR UPDATE SKIP LOCKED LIMIT 20 RETURNING …`. Deliveries stuck in `sending` with an expired lease are picked up again.
4. **Re-check before sending (BR-N-02).** As in step 2, plus: subscription `active`, user active. Otherwise mark `cancelled` or `gone` and continue.
5. **Send** with at most 5 concurrent requests, 10 s timeout each (§5).
6. **Record the outcome.** 201 → `sent`, `last_success_at`. 404 or 410 → `gone`, subscription `expired`. 429, 5xx, timeout or network error → attempts + 1; if attempts < 5, `next_attempt_at = now + [1, 2, 5, 10][attempts − 1] min` (or `Retry-After` if longer) and back to `pending`, else `failed`. 400, 401, 403 → `failed` at once and an `error` log (configuration fault: wrong keys or subject). Then recompute the alert state.
7. **Heartbeat.** Write the worker heartbeat row (used by `/readyz`).

Start-up runs the whole pipeline once immediately, so anything overdue after a restart is sent once (AC-FR-NOT-06-2). Two workers are safe: step 1 by the unique key, step 3 by `SKIP LOCKED`.

## 4. Recipients (BR-N-03, DEC-32)
1. If the interview has `assigned_ta_id` and that user is active, take that user's `active` subscriptions → mode `assigned`.
2. If the assigned TA is missing, deactivated, or has no active subscription → take the active subscriptions of every active user → mode `fallback` (when an assigned TA existed) or `all` (when none was assigned).
3. If that set is empty → `no_subscribers`.

## 5. Sending
- Library `web-push`; VAPID keys from the environment; subject from `VAPID_SUBJECT`.
- Payload JSON: `{ v: 1, alertId, title, body, tag, url }` with `title` and `body` rendered from the SET templates; defaults "Interview overrun" and "{firstName} with {interviewer} is {minutesOver} min over". First name is the first word of the candidate name; no email, phone, full name or photo (BR-N-06).
- Options: `TTL 600`, `urgency: 'high'`, `topic` = first 32 characters of base64url(SHA-256(alertId)), notification `tag` = `alert-<alertId>`, so a repeated send replaces the earlier notification.
- Endpoint guard before every send: `https:` only, host matches `PUSH_HOST_ALLOWLIST`, no redirects followed, no private-address resolution.
- Metrics (log-derived, security-design §8): sends by outcome, oldest pending delivery age, overrun-to-send latency.

## 6. Operations (non-worker)
| Operation | Behaviour |
|---|---|
| `subscribe(tx, user, input)` | Validates endpoint (HTTPS, allow-list, ≤ 2 048 characters), key lengths (p256dh 87, auth 22 base64url characters), at most 10 active per user. `INSERT … ON CONFLICT (endpoint) DO UPDATE SET user_id, keys, status = 'active'` (re-binds a shared browser). Audit `push.subscribed`. |
| `unsubscribe(tx, user, id)` and `unsubscribeEndpoint(tx, user, endpoint)` | Delete; the second is used by the logout route (ADR-0008). Audit `push.unsubscribed`. |
| `listMine(user)` | Subscriptions without key columns. |
| `onDeactivated(tx, userId)` | `UserLifecycleHandler`: delete the user's subscriptions; pending deliveries become `cancelled`. |
| `sendTest(user)` | Immediate push of a test message to the caller's active subscriptions; returns `[ { subscriptionId, label, outcome } ]`; 3 per minute; audit `push.test_sent`. Not recorded in `alert_delivery` (it has no alert). |
| `listOpenAlerts()` | Open alerts with per-alert delivery counts, interview id and age (for DASH). |
| `alertStatesFor(interviewIds)` | State, recipient mode and acknowledged flag of the latest alert of each interview (for DASH rows: sent, delivery failed, no subscribers, sent to all, acknowledged). |
| `acknowledge(tx, alertId, user)` | Sets `acknowledged_by` and `_at` once; later calls are no-ops; audit `alert.acknowledged`. |
| `onVoided(tx, visit)` | `VisitLifecycleHandler`: resolve and suppress that visit's alerts immediately (the worker would also catch it). |
| `purge(tx, interviewIds)` | Retention (PRIV, after EXT): deletes alerts and deliveries of those interviews (the notification log keeps the same one-year window as the history it belongs to). |

## 7. API
| Endpoint | Request | Response | Errors |
|---|---|---|---|
| `GET /push/public-key` | | `{ publicKey }` | |
| `GET /push/subscriptions/mine` | | list `{ id, label, status, createdAt, lastSuccessAt, lastFailureAt }` | |
| `POST /push/subscriptions` | `{ endpoint, keys: { p256dh, auth } }` | 201 subscription | 422 `invalid_subscription` (host, keys, limit) |
| `DELETE /push/subscriptions/{id}` | | 204 | 404 |
| `POST /push/test` | | `{ results[] }` | 429 |
| `GET /alerts?open=true` | | list of open alerts | |
| `POST /alerts/{id}/acknowledge` | | 204 | 404 |

## 8. Browser side
- `sw.js` (service worker at the site root): on `push` it shows the notification (`requireInteraction: true` so it stays until dismissed, `tag` from the payload); on `notificationclick` it focuses or opens `/?interview=<id>&ack=<alertId>`. The page, which holds the session and CSRF token, then calls `acknowledge`. The service worker never makes an authenticated request itself.
- Subscription flow runs only on a user click on "Enable alerts on this browser" (browsers require a user gesture), uses `Notification.requestPermission()` then `pushManager.subscribe({ userVisibleOnly: true, applicationServerKey })`.
- The settings screen explains the accepted limit in plain words, lists subscriptions with status and a "Send test notification" button, and shows the iPhone and iPad Home Screen note. An "expired" status offers "Enable again".
- At sign-out the page sends its endpoint with `POST /auth/logout` so the subscription is removed.

## 9. Events
Raises `alert.state_changed { alertId, interviewId }` (wake-up for DASH).

## 10. Errors and failure behaviour
| Failure | Behaviour |
|---|---|
| Worker down | No new alerts; `/readyz` fails; on restart the first tick sends what is overdue; dashboard highlight still shows the overrun |
| Database down | Tick fails and retries next tick; nothing sent without a recorded alert |
| Push service error | Back-off, then `failed`, visible to users |
| Crash between send and record | Delivery lease expires; resent; `Topic` and `tag` collapse duplicates on the device |
| Bad VAPID configuration | 401 or 403 from the push service: `failed`, `error` log; deployment checklist verifies keys with a test push |

## 11. Security and privacy
Endpoint and key columns are secrets (not logged, not returned). Payload carries first name only. Subscriptions are removed on sign-out and deactivation. Allow-list and no-redirect rule prevent request forgery to internal addresses. The operator command `vapid generate` prints a new key pair once; rotating keys invalidates all subscriptions (users re-subscribe) and is a documented procedure for Phase 10.

## 12. Performance
Tick work is proportional to open visits (tens) and due deliveries (tens). Target: overrun-to-push-accepted latency ≤ 15 s at p95 (the brief's 60 s proposal, NFR-REL-01).

## 13. Alternatives considered
Browser-side timers or polling for alerts (forbidden by the brief); email or chat as a second channel (declined, DEC-04); a message queue (the database is the queue at this volume); a third-party push provider (extra service and data sharing).
