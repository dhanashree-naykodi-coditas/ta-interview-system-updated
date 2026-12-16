# ADR-0008: Web Push as the only alert channel, with subscriptions bound to user and browser

| | |
|---|---|
| Status | Accepted (gate G2, 2026-12-15) |
| Date | 2026-12-15 |
| Gate | G2 |
| Related | DEC-04, DD-06, DD-07, RV-01, RV-09, RV-10, FR-NOT-04, FR-NOT-11 to 13, BR-N-03, BR-N-06, BR-N-08, OQ-43, OQ-44, [architecture.md](../architecture.md) §9, §10 |

## Context

You chose browser push only and accepted that an alert can be missed if the browser is closed or the device is off. The brief requires alerts that work with the dashboard closed. A subscription belongs to one browser profile, so shared reception PCs risk alerts reaching the wrong person. Push messages can appear on a lock screen.

## Options considered

| Option | Pros | Cons |
|---|---|---|
| **Web Push (VAPID) from the worker, with a service worker in the browser** | Reaches a closed tab; no third-party account; encrypted by protocol; free | Needs a running browser, permission, and HTTPS; no delivery receipt beyond the push service accepting it; iOS needs a Home Screen install |
| Email or chat webhook | Works with no browser | Rejected by you (DEC-04) for release 1 |
| In-page timer or WebSocket only | Easy | Violates the brief (needs an open tab) |
| Third-party push service (OneSignal, Firebase SDK) | Dashboards, analytics | Extra vendor and data flow for no gain |

## Decision

- Send with the `web-push` library using VAPID keys from the secret store. Payload: first name, interviewer, minutes over, a link to the dashboard (BR-N-06). `TTL` 10 minutes, `Urgency: high`, `Topic` derived from the alert id.
- **Subscription binding (DD-06):** `UNIQUE(endpoint)`; a new opt-in on the same browser **re-binds** the subscription to the signed-in user; **sign-out removes** that browser's subscription; **session expiry does not**; user deactivation deletes all of a user's subscriptions.
- **Recipients (BR-N-03):** the assigned TA's subscriptions, else every active subscription. If the assigned TA has no active subscription, fall back to everyone (DEC-32); the alert is marked `fallback`.
- **Default assignee (DD-07):** the creator of the interview, shown in the form and changeable or clearable (DEC-31).
- Safety net for the accepted limit: subscription status and a test button (FR-NOT-11, 13), per-interview alert state and an open-alerts list (FR-NOT-12), in-app highlight (FR-NOT-09), clear `failed` and `no_subscribers` states.
- The user guide states: keep the browser running; iPhone and iPad users must add the app to the Home Screen.

## Consequences

- Detection and sending are server-side, as the brief requires; delivery to a human is best effort. RV-01 stays open as a known deviation and is tested in UAT as a documented limit.
- The worker must treat 404/410 as "subscription gone" and not retry them.
- We depend on the browser vendors' push services; their outages appear as `failed` deliveries.
- Allow-listing push endpoint hosts (SSRF) means a new vendor needs a configuration change (security design §5).

## Review trigger

Missed alerts in UAT or production; a decision to add email or chat as a backup channel (a new ADR; the channel would be added behind the same alert and delivery tables).
