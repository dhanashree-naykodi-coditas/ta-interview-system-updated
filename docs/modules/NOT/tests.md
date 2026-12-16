# NOT — Notification Management: Tests

| | |
|---|---|
| Phase | 6 |
| Status | v0.1, approved at G3 on 2026-12-16 |
| Version | v0.1 |
| Gate | G3 |
| Related | [spec.md](spec.md) · [tasks.md](tasks.md) · [../../requirements/acceptance-criteria.md](../../requirements/acceptance-criteria.md) |

Automated rows run against a local fake push service that can answer 201, 404, 410, 429, 5xx, 401 and hang. Real delivery is proved only by the manual staging rows, which are independent of application logs (TC-NOT-06).

| ID | Scenario | Covers: | Level | Steps | Expected result |
|---|---|---|---|---|---|
| TC-NOT-01 | Alert to the assigned TA | AC-FR-NOT-01-1, AC-FR-NOT-05-1 | integration (worker) | Open visit passes its end; TA A assigned and subscribed; TA B subscribed | One delivery, to A only; recipient mode `assigned`; sent within the latency target |
| TC-NOT-02 | Late arrival gets no push | AC-FR-NOT-01-2, EC-NOT-19 | integration | Check in after the effective end; run ticks | No alert, no delivery; TIME still reports overrun and late (dashboard highlight is DASH's test) |
| TC-NOT-03 | Dashboard closed | AC-FR-NOT-02-1, EC-NOT-01 | e2e (fake service) + staging | No page open; worker running; pass the end | Push request sent without any client call; staging: see TC-NOT-06 |
| TC-NOT-04 | One alert per effective end | AC-FR-NOT-03-1, EC-NOT-03 | integration + concurrency | Run the scan twice; run two workers; insert the same key by hand | Exactly one `alert` row; database refuses the duplicate; deliveries not doubled |
| TC-NOT-05 | Extension that also expires | AC-FR-NOT-03-2, EC-EXT-07 | integration | Overrun and alert sent; extend; pass the new end | Second alert for the new end; first not repeated |
| TC-NOT-06 | Real browsers, tab closed | AC-FR-NOT-04-1 | manual UAT on staging | Subscribe Chrome, Edge, Firefox (and Safari where supported); close the tab (browser running); let a test interview overrun; a second person watches the device | Notification appears on each subscribed browser; result recorded on the UAT sheet by the observer, not read from the logs ; clicking the notification while signed in opens the interview still signed in (the `SameSite=Strict` cookie is sent; if not, relax to `Lax` with CSRF and Origin checks unchanged, RV-G4-04) |
| TC-NOT-07 | Browser fully closed is shown honestly | AC-FR-NOT-04-2, EC-NOT-13, EC-NOT-09 | manual + integration | Close the browser; overrun; reopen the dashboard | Alert state shows it was not confirmed delivered or has no subscriber; missed-alert list shows it (DASH renders it) |
| TC-NOT-08 | Fallback recipients | AC-FR-NOT-05-2, EC-NOT-07, EC-NOT-20 | integration | Assigned TA with no subscription; interview with no assigned TA; nobody subscribed | `fallback` to all subscribed users; `all`; `no_subscribers` respectively; row shows the right state |
| TC-NOT-09 | Retry and final failure | AC-FR-NOT-06-1, EC-NOT-04 | integration (fake clock) | Fake service answers 503 then 429 with Retry-After then 201; another run answers 503 always; a 401 case | Retries at 1, 2, 5, 10 minutes (or longer on Retry-After), success stops retries; always-failing ends `failed` after 5 attempts; 401 fails at once with an error log |
| TC-NOT-10 | Worker down across the end | AC-FR-NOT-06-2, EC-NOT-02 | integration | Stop the worker, pass the end, restart | Missed alert sent once on the first tick; leases of crashed sends expire and are retried; duplicates collapse by topic and tag |
| TC-NOT-11 | Delivery log | AC-FR-NOT-07-1 | integration | Any send, success and failure | Row has recipient, subscription, attempts, times, outcome code; channel is push; no payload content stored |
| TC-NOT-12 | Suppression before sending | AC-FR-NOT-08-1, EC-NOT-05, EC-NOT-06, EC-NOT-11, EC-SCH-05 | integration | Pending delivery, then: check out; extend; cancel or reschedule is impossible once IN, so also void the check-in | Delivery `cancelled`, nothing sent for the old end; alert resolved; extension later creates the new alert |
| TC-NOT-13 | Subscription lifecycle | AC-FR-NOT-11-1, EC-NOT-10, EC-NOT-14 | integration | Subscribe; a 410 on send; second user subscribes on the same endpoint; sign-out with `pushEndpoint`; deactivate a user | Status active then `expired` ("needs re-subscribe"); re-bound to the second user; removed on sign-out; deleted on deactivation with pending deliveries cancelled |
| TC-NOT-14 | Test push | AC-FR-NOT-13-1 | integration + manual | Press "Send test" with one working and one expired subscription; press four times in a minute | Result per browser within 10 s; test arrives on the working one; fourth press 429; audited |
| TC-NOT-15 | Message privacy | EC-NOT-12, EC-NOT-18, BR-N-06 | unit | Render with a candidate whose name has a surname, email and phone; try a template containing `{email}` | Output has first name, interviewer and minutes only; the template is rejected by SET |
| TC-NOT-16 | Endpoint guard | security-design §5 | unit | Endpoints with `http:`, an unknown host, a redirect, a private address, an over-long URL, bad key lengths | All rejected at subscribe and refused at send |
| TC-NOT-17 | Many overruns at once | EC-NOT-08 | integration | Ten interviews pass their ends in the same tick | Ten alerts, none merged or lost; sends bounded to 5 concurrent |
| TC-NOT-18 | Click acknowledges | EC-NOT-17 | UI | Open `/?interview=X&ack=Y` with a session | Dashboard focuses the interview; the page calls acknowledge once; the alert leaves the open list; the service worker made no authenticated call |
| TC-NOT-19 | Retention and key rotation | BR-P-03 | integration | Purge old alerts; run `vapid generate` and replace keys | Old rows removed; after rotation subscriptions fail with 403/410 handling and users see "needs re-subscribe" |

## Coverage check
All 15 acceptance criteria and EC-NOT-01 to 20 are covered. TC-NOT-06 and TC-NOT-07 are the independent notification validation required in Phase 11; they cannot be replaced by automated tests.
