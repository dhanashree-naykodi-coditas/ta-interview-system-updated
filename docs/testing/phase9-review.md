# Phase 9 review: testing and integration

| | |
|---|---|
| Phase | 9, first pass |
| Date | 2026-12-16 |
| Status | **G6 is not ready.** Automated checks that need no downloads are done and green; browser, security-scanner, image and manual checks are still to do (section 6) |
| Related | [../testing-strategy.md](../testing-strategy.md) · [manual-verification.md](manual-verification.md) · [uat-scripts.md](uat-scripts.md) · [../traceability.md](../traceability.md) |

Written and run by one author, who also wrote the code, so the evidence is kept visible: commands, counts and the numbers below. Reviewer: the owner (DEC-37).

## 1. What was added

| Item | Where | Result |
|---|---|---|
| System test over HTTP: real sign-in, session cookie, CSRF, idempotency keys, worker tick, fake push service | `apps/api/test/system/system.test.ts` | 14 tests pass |
| Performance check at the agreed volume (200 interviews, 20 users) | `apps/api/test/perf/dashboard-load.perf.ts`, run with `npm run test:perf` (on demand, not in `npm run ci`) | passes, numbers in section 3 |
| Manual checklist (real browsers, camera, push, failure drills) | [manual-verification.md](manual-verification.md) | written, **not run** |
| UAT scripts for TA staff | [uat-scripts.md](uat-scripts.md) | written, **not run** |

Whole pipeline after these changes: `npm run ci` passes 10 of 10 steps, 824 tests in 76 files, 0 known runtime vulnerabilities, secret scan clean, documentation check 0 errors.

## 2. Cross-cutting scenarios (testing-strategy §6)

| # | Scenario | Evidence | Status |
|---|---|---|---|
| X-01 | Day in the life | System test: book, check in with photo, two extensions, third refused (409 `extension_limit_reached`), alert, acknowledge, check-out, history, CSV without email or phone; also without photo | Done (API); UAT-01, 03 for the screens |
| X-02 | Two TAs at once | Three simultaneous extensions give exactly two 201 and one clean 409; double check-in gives one visit; same Idempotency-Key twice gives one extension | Done |
| X-03 | Reschedule and delay | Module tests only (INT, TIME); the delay dialog is not built (RV-M2-02) | Partial |
| X-04 | Notification guarantees | Two ticks and parallel ticks give one alert and one send; unreachable assignee falls back to everyone subscribed; late arrival raises no alert. Push failing then recovering and gone subscriptions are covered in `notifications.test.ts`. Worker killed mid-run: not run | Mostly done; MV-31, MV-32 open |
| X-05 | Dashboard closed | Alert is created and sent by the worker with no browser involved (server side). Delivery to a real browser: not verified | Partial; MV-03 open |
| X-06 | Voided check-in redone | Void removes the photo (404) and the alert; the redone check-in alerts, for the new visit only | Done |
| X-07 | Retention and erasure | `retention.test.ts`, `privacy.test.ts` (database level). Real CLI not run | Partial; MV-40, MV-41 open |
| X-08 | Account lifecycle | Deactivation ends the session and removes subscriptions; repeated wrong passwords refuse even the right one | Done |
| X-09 | Session expiry mid-action | Idempotent resubmit tested at the API. The form-kept behaviour has a jsdom test (M1). Real browser: not run | Partial; MV-27, MV-33 open |
| X-10 | Network and database failure | Not automated | Open; MV-30 |

## 3. Performance (NFR-PERF, DEC-41)

200 interviews on one day, 120 checked in, 64 checked out, 40 extended, 56 overrun with alerts. Run in one process with Fastify `inject`, so it covers API code and PostgreSQL but **not** network, TLS or the browser.

| Measure | Samples | p50 | p95 | Max | Budget | Result |
|---|---|---|---|---|---|---|
| Day view, one user | 40 | 193 ms | 258 ms | 396 ms | 2000 ms (design aim 400 ms) | Pass |
| Day view, `status=in` filter | 20 | 178 ms | 255 ms | 257 ms | 2000 ms | Pass |
| Day view, 20 users at once | 100 | 707 ms | 1077 ms | 1096 ms | 2000 ms | Pass, but over half the budget |
| Check-in | 120 | 84 ms | 104 ms | 126 ms | 1000 ms | Pass |
| Extension | 40 | 97 ms | 119 ms | 170 ms | 1000 ms | Pass |
| Check-out | 64 | 56 ms | 70 ms | 99 ms | 1000 ms | Pass |

Raw lines are written to `test-results/perf-summary.txt` (not committed). The 20-at-once figure is a burst; real use is far lighter because each open dashboard polls rather than all asking in the same instant. The per-user write limit (300 a minute) stayed on, so the seeding used 8 TA sessions, as an office would. Not measured: 50 simultaneous overruns, photo upload size, CSV export of a large history, sustained load.

## 4. Security

| Check | Result |
|---|---|
| Write without CSRF token, or from another origin | 403 (tested; breaking the check makes the test fail) |
| Security headers, no caching of personal data | Present (tested) |
| Hostile input (script text, SQL text, bad id) | 4xx problem answer, no stack trace |
| Lockout after repeated wrong passwords | Tested |
| Every route except sign-in and the two health checks refuses anonymous calls | Existing route-inventory test, still green |
| Runtime dependency audit | 0 vulnerabilities (`npm audit`) |
| Secret scan | No findings (interim scanner, RV-PLAT-06) |
| Container image scan | Last done at M0 (0 findings); **not repeated** for M1 to M5 |
| ZAP baseline against the running app | **Not run** (needs a download) |
| Manual ASVS Level 1 pass | Design-level pass at G4; not repeated on the built system |

## 5. Do the new tests catch breakage? (checked, not assumed)

I broke the code on purpose and ran the system suite, then restored it (confirmed with `git status`).
- **CSRF check disabled:** caught, one failing test.
- **Extension limit raised from 2 to 3:** *not* caught at first, because the database also enforces the limit and my assertions only checked "status 400 or more". Tightened to require the clean refusal (409 with `extension_limit_reached`). Rerun with the limit broken: caught, two failing tests.

## 6. Findings from Phase 9

No product defect was found by the new tests.

| ID | Severity | Finding | State |
|---|---|---|---|
| RV-P9-01 | Low | Extension-limit assertions in the system test were too loose to tell a clean refusal from a database error | Fixed |
| RV-P9-02 | **Medium** | The real-browser end-to-end suite has not been run: the Playwright browsers are not installed (a download) and only a smoke spec exists | Open; needs your OK to download |
| RV-P9-03 | **Medium** | No ZAP baseline scan yet (a download of a scanner image) | Open; needs your OK |
| RV-P9-04 | **Medium** | The container image was not rebuilt or rescanned after M0 (downloads packages and the scanner database) | Open; needs your OK |
| RV-P9-05 | **Medium** | The manual checks (real push, camera, closed-browser behaviour, failure drills) and the UAT scripts have not been run; they need a person at a browser | Open; yours to run, steps are written |
| RV-P9-06 | Low | The 20-user burst uses about half the 2 s budget in-process; network time and a longer day will add to it. ETag/304 (RV-M5 Low item) is the cheap fix if it tightens | Watch |
| RV-P9-07 | Low | Performance numbers exclude the network; repeat on the real run with a browser | Open |
| RV-P9-08 | Low | The intermittent test-worker crash (RV-M3-07) did not recur in about ten full or partial runs in this phase; still not understood | Watch |

## 7. G6 exit criteria (testing-strategy §5) against today

| Criterion | Status |
|---|---|
| End-to-end suite, regression | **Not met**: API-level end to end and the full 824-test regression are green; browser end to end is not run (RV-P9-02) |
| Security tests | **Partly met**: header, CSRF, input, lockout, audit, secrets and dependencies done; ZAP and image rescan open (RV-P9-03, 04) |
| Performance targets | **Met in-process**; repeat with a browser (RV-P9-07) |
| Failure and recovery drills | **Not met**: written as MV-30 to MV-34, not run |
| Accessibility and browser matrix | **Partly met**: axe checks per screen in the suite; keyboard, screen-reader and multi-browser passes not run (MV-25 to MV-27, MV-07) |
| No open Critical or High defects | **Met today**: none open. The photo legal check (DEC-40) is a G7 condition, not a G6 one |
| Numbers confirmed at G4 are met | Met for the measured ones (section 3) |

**Verdict: not ready for G6.** The remaining work is mostly checks only a person or a download can do. What I can do next once you say so: install the Playwright browsers and write the browser end-to-end specs (check-in with a fake camera, dashboard, extension, check-out, axe per screen); run ZAP; rebuild and rescan the image. What only you can do: the manual checklist and, later, the UAT scripts.
