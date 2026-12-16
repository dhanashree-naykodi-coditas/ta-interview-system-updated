# M4 review: Time Tracking and Notifications (TIME, NOT)

| | |
|---|---|
| Phase | 8 (implementation), self-review for gate G5 |
| Status | In review. Approval is yours; I am the only author and reviewer (DEC-37), so this is a first pass and not an independent review |
| Date | 2026-12-16 |
| Scope | The essentials only, as you asked: the server-side overrun scan, alerts with one-per-end deduplication, Web Push delivery with retries, subscriptions, the missed-alert list, the test notification, and a minimal Alerts screen. What was left out is in section 4 |
| Related | [tasks.md](tasks.md) · [tests.md](tests.md) · [design.md](design.md) · [../TIME/tasks.md](../TIME/tasks.md) · [../../process/change-control.md](../../process/change-control.md) (CR-006) |

## 1. Result

M4 is built and tested. The worker now decides on the server, with no browser open, when an interview is over its time while the candidate is still IN, creates one alert per effective end, and pushes it to the assigned TA (or to every subscribed TA user when that person cannot be reached). It checks again just before sending, retries a failing push up to five times, and gives up visibly.

There are no Critical or High findings. Two Medium findings need your attention (RV-M4-01, RV-M4-02).

## 2. What was checked

- 33 integration tests for alerts, recipients, the re-check before sending, retries, subscription rules, acknowledging and the missed-alert list, using the fake push service.
- The sender is tested over real HTTP against that fake service: encrypted body, VAPID header, TTL, urgency and topic, and every status mapping.
- 8 route tests, 8 Alerts-screen tests with an axe check, 2 tests for acknowledging from a notification link, 10 for the overrun rule, 1 for the operator command.
- The full pipeline is the last step, run after this review was written (section 6).

## 3. Findings

| ID | Severity | Finding | Status |
|---|---|---|---|
| RV-M4-01 | Medium | **Real push delivery has not been proven against a real browser push service.** Every test uses the local fake. TC-NOT-06 and 07 are manual by design (docs/testing-strategy.md). To check it yourself: run `vapid generate`, set the three `VAPID_*` variables, start the API and worker, open the app on `localhost` in Chrome or Edge, enable alerts on the Alerts screen and press "Send a test notification" | Open; manual test, needs you |
| RV-M4-02 | Medium | **The worker process itself was not run end to end in this session.** `worker.ts` only wires `notifications.tick` into the loop that M0 already tested; the tick is covered by the integration tests. A real run (start worker, check in a candidate past their end, watch the alert row appear) was not done | Open; to run with RV-M4-01 |
| RV-M4-03 | Low | RV-M3-03 is resolved: "an extension stops a pending alert" (TC-EXT-12) is now a passing test in `notifications.test.ts` | Resolved |
| RV-M4-04 | Low | The test-notification limit (3 a minute) is counted in memory in the API process, so a restart resets it. Fine for one API process; the route also has a per-user rate limit | Accepted |
| RV-M4-05 | Low | There is no "remove this browser" button. Signing out removes this browser's subscription, and an expired one shows a hint to turn alerts on again | Accepted for now |
| RV-M4-06 | Low | The acknowledge-from-notification flow and the Alerts screen are tested in jsdom, not clicked through in a browser | Open; part of RV-M4-01 |
| RV-M4-07 | Low | The alert is created by the first worker tick after the end, then sent in the same tick, so the delay is at most one tick (10 s) plus the push service. Not measured against the 60 s target (NFR-REL-01) | Open; measure in UAT |

## 4. Left out on purpose (to keep M4 small)

| Item | Where it goes |
|---|---|
| `timeFacts`, `staleOpenVisits`, the client countdown helper (T-TIME-02, 04, 05) | M5, with the dashboard that uses them |
| `alertStatesFor` and the on-screen overrun highlight | M5 (DASH) |
| `onVoided` immediate resolve | Not needed: the next tick resolves a voided visit's alert anyway |
| Retention `purge` for alerts and deliveries (T-NOT-10) | M5 (PRIV) |
| Web app manifest and icons | Not needed: iOS is unsupported (DEC-45) |
| Staging verification procedure (T-NOT-11) | Phase 11 |

## 5. Decisions worth knowing

- **`web-push` is used for encryption and VAPID signing only.** The HTTP call is made by our own code so it can refuse redirects and time out after 10 seconds (the library does neither). Version 4 is a pure ES module with named exports, which the typings from `@types/web-push` 3.6.4 still describe correctly.
- **Endpoint safety:** a subscription is stored and called only if it is https on an allow-listed host (`PUSH_HOST_ALLOWLIST`, defaulting to the Google, Mozilla, Microsoft and Apple push services). Plain http to loopback exists for tests and is refused in production.
- **Without VAPID keys the app still runs:** alerts are recorded, deliveries fail with `not_configured`, and the Alerts screen says alerts are not set up.

## 6. Pipeline result

See the closing message of the M4 turn; the numbers are written there after the last run, not here.
