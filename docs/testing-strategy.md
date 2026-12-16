# Testing Strategy

| | |
|---|---|
| Phase | 7 (planned here), executed in Phases 8, 9 and 11 |
| Status | v0.1, approved at gate G4 on 2026-12-16 |
| Phase 9 | First-pass results: [testing/phase9-review.md](testing/phase9-review.md); manual steps: [testing/manual-verification.md](testing/manual-verification.md); UAT: [testing/uat-scripts.md](testing/uat-scripts.md) |
| Related | [modules/README.md](modules/README.md) · [modules/PLAT/tests.md](modules/PLAT/tests.md) · [traceability.md](traceability.md) · [process/definition-of-ready-done.md](process/definition-of-ready-done.md) |
| Numbers | 205 test cases across 13 test documents (12 modules plus PLAT), 120 tasks. Levels: integration 97, API 37, UI 30, unit 18, database 10, end-to-end 9, concurrency 5, manual 5, others 6 (counted from the `Level` column; a case with several levels counts once per level). |

## 1. Principles

1. **Test the invariants where they live.** The rules that must never break (one open visit, at most two extensions, one alert per end, no audit edits) are tested against a real PostgreSQL, directly at the database as well as through the API (TC-PLAT-07).
2. **No mocked database.** Integration tests run on a PostgreSQL 17 container with migrations applied. Mocks are used only for the outside world: the push service, the camera and the clock.
3. **Time is a parameter.** Every time rule takes `now`; tests use a fake clock, never sleeping. In production the `Clock` reads the database's `now()` once at the start of each transaction, and the application passes that value into every statement; business times never come from SQL `DEFAULT now()` (RV-G4-09). Tests supply a fake `Clock`, so "later" is a parameter, not a wait.
4. **Traceability is automatic.** Each test case lists the acceptance criteria and edge cases it covers; `tools/check_docs.py --strict` fails CI if any Must requirement lacks a task or a test, any acceptance criterion lacks a test, or any edge case is not named in a module document.
5. **A defect gets a test first.** A bug found in any phase gets a failing test that is committed with the fix, and the test case is added to `tests.md`.
6. **Honest limits.** Real push delivery and real browser behaviour cannot be fully automated. They are manual staging tests with an observer and a written result (TC-NOT-06, TC-NOT-07, TC-PLAT-14).

## 2. Levels and tools

| Level | Scope | Tool | Runs | Gate |
|---|---|---|---|---|
| Unit | Pure functions (time rules, normalisation, password policy, payload builders, CSV escaping) | Vitest | every commit | G5 |
| Integration | One module's operations against PostgreSQL, ports wired as in production; worker steps with a fake push sender | Vitest + PostgreSQL container | every commit | G5 |
| API | HTTP contract of each endpoint: status codes, error body, validation, CSRF, idempotency, rate limits | Vitest + Fastify `inject` | every commit | G5 |
| Database | Constraints, roles and grants, migrations up (and down where defined) | Vitest + SQL | every commit | G5 |
| Concurrency | Parallel requests on the same interview: two extensions at once, three at once, double check-in, check-in while cancelling, worker and extension racing | Vitest with parallel clients | every commit | G5 |
| UI component | Screens and states with mocked API, axe checks | Vitest + Testing Library + axe | every commit | G5 |
| End-to-end | Real browser against the real server and database, fake camera, fake push service | Playwright (Chromium, Firefox, WebKit) | every pull request (smoke), nightly (full) | G6 |
| Security | Route inventory, header and cookie checks, hostile input, session and lockout behaviour, dependency, image and secret scans, manual ASVS L1 pass | Vitest, ZAP baseline or equivalent, npm audit, gitleaks or equivalent | CI plus a manual pass | G5, G6 |
| Performance | Dashboard under 200 interviews and 20 users, action latency, 50 simultaneous overruns, photo upload, CSV export | k6 or autocannon scripts (`T-PLAT-12`) | staging, before G6 | G6 |
| Failure and recovery | Worker killed mid-run, database down, push service failing, network cut during action, restore from backup | scripted plus manual drills | staging | G6, G7 |
| Accessibility | axe on every screen in CI; keyboard-only pass; NVDA with Firefox and VoiceOver with Safari | axe + manual | CI plus per release | G6, G7 |
| Browser matrix | Latest two versions of Chrome, Edge, Firefox, Safari; one real iPhone if any TA user has one | Playwright plus manual | before G6 and G7 | G6, G7 |
| Real push delivery | Chrome, Edge, Firefox on desktop; Android Chrome; iOS Home Screen web app if used; browser closed and background cases | manual with observer | staging, before G7 | G7 |
| Regression | The whole automated suite plus the manual checklist for changed areas | all of the above | every release candidate | G6 |
| UAT | Business scripts run by TA staff (§6) | manual | staging | G7 |

Tooling choices are fixed by [technology-stack.md](technology-stack.md). Tools named for security and load testing (ZAP, k6, gitleaks) are proposals; they are free and run in CI or locally and are confirmed with the CI host (OQ-40).

## 3. Test data

- Only **synthetic** data: invented names, `@example.test` emails, reserved phone numbers. No real candidate, no real photo, ever (security rule; `.gitignore` excludes photo files and dumps).
- A seed script builds a realistic day (60 to 200 interviews across interviewers and statuses) for UI and performance work.
- Camera tests use Chromium's fake video stream (a static image), never a real camera.
- Photo samples are generated JPEGs of a few hundred KB, with variants: truncated, PNG renamed `.jpg`, 2 MB, with embedded script text.
- Time-sensitive fixtures are built relative to the fake clock; one set sits across midnight in the office zone, one across the month and year boundary.
- Each test starts from a clean schema (template database cloned per file) so tests can run in parallel.

## 4. Test environments

| Environment | Purpose | Data | Real push |
|---|---|---|---|
| Developer machine | Unit, integration, API, UI component, local end-to-end | Synthetic | No (fake) |
| CI | Everything automated, on a PostgreSQL service container | Synthetic | No |
| QA/staging (Phase 10 and 11) | Full end-to-end, performance, failure drills, real push, UAT | Synthetic (UAT users use invented candidates) | Yes |
| Production | Smoke test and monitoring only (Phase 12) | Real, never used for tests | Yes, one controlled test subscription |

## 5. Entry and exit criteria per gate

| Gate | Entry | Exit (all must hold) |
|---|---|---|
| **G5** Code review and test completion (per module, during Phase 8) | Module tasks done, module's test cases implemented | Unit, integration, API, database and concurrency tests of the module pass; no new static-analysis warnings; coverage of the module's acceptance criteria is complete in `traceability.md`; every audited action has an audit test; no personal data in logs (log test); `review.md` for the module has no open Critical or High finding; **you** have reviewed (DEC-37) |
| **G6** Integration and QA | All modules past G5 | End-to-end suite, regression, security tests, performance targets, failure and recovery drills, accessibility and browser matrix pass; no open Critical or High defects; numbers confirmed at G4 are met |
| **G7** UAT and release | G6 passed, staging identical to the release candidate | UAT scripts signed by you with the named TA testers (DEC-38 lets you sign alone; I recommend at least two TA members run the scripts); real push delivery verified on the browsers TA actually uses; restore drill done; release notes and readiness checklist done |
| **G8** Production verification | Production deployed | Smoke tests pass; a real overrun alert reaches a real browser; logs, metrics and alerts working; rollback rehearsed |

**Defect severity:** Critical = data loss or exposure, extension limit or alert guarantee broken, check-in or check-out impossible; High = a Must requirement does not work or no workaround; Medium = works with a workaround or limited impact; Low = cosmetic. No Critical or High may be open at G6, G7 or G8.

## 6. Cross-cutting scenarios (beyond single modules)

These are written as scripts in Phase 9 from the module test cases; they exercise several modules together.

| # | Scenario | Modules |
|---|---|---|
| X-01 | Day in the life: create candidates and interviews, check in with and without photo, extend twice, third refused, overrun alert, check out, history and CSV | INT, CAND, CHK, EXT, TIME, NOT, VIS, DASH |
| X-02 | Two TAs, same candidate: simultaneous check-in, simultaneous extension, extension against check-out | CHK, EXT, VIS |
| X-03 | Reschedule and delay: reschedule before arrival, delay while IN, alert moves with the new end | INT, TIME, NOT |
| X-04 | Notification guarantees: worker restart, two workers, push service failing then recovering, subscription gone, assigned TA unreachable falls back to everyone, late arrival gets no push | NOT, TIME |
| X-05 | Dashboard closed: no browser tab open, alert still delivered to a running browser | NOT |
| X-06 | Voided check-in redone: photo removed, alert suppressed then re-created for the new visit | VIS, CHK, NOT |
| X-07 | Retention and erasure: data older than the windows purged, open visits kept; erasure leaves no personal value anywhere | PRIV, all |
| X-08 | Account lifecycle: operator creates, first password change, lockout, deactivation ends sessions and removes push subscriptions | AUTH, NOT |
| X-09 | Session expiry mid-action: form kept, re-sign-in, resubmit with the same idempotency key creates one record | AUTH, platform |
| X-10 | Network and database failure: banners, no partial writes, recovery without reload | DASH, platform |

## 7. Traceability and reporting

- The matrix is generated: requirement → owning module → acceptance criteria → tasks → test cases ([traceability.md](traceability.md)).
- Phase 9 adds **results** next to each test case: a CI job writes `test-results/summary.md` (counts per module and level, failures, duration) and the release report links it.
- Manual tests record who ran them, the browser and version, the date and the result in the module's `review.md`, or in the UAT report.
- A requirement counts as **verified** only when every one of its test cases has a passing result in the release candidate's run.

## 8. Risks to the test plan

| Risk | Handling |
|---|---|
| Real push cannot be automated | Manual staging tests with an observer; the limit is stated to users (RV-01) |
| One human reviewer (DEC-37) | Evidence kept visible: test results, review checklists, diff summaries; self-review checklist in every `review.md` |
| Time-dependent tests are flaky | Fake `Clock` passed into every statement; no sleeps |
| Browser differences (Safari, iOS) | Matrix run in CI for engines, manual for push on iOS and Safari |
| Tests slow down as they grow | Template database per file, parallel files, smoke subset on pull requests and the full suite nightly |
| Performance numbers are proposals (OQ-05, OQ-24, OQ-29) | Confirmed at G4; tests parameterised so numbers change without rewriting |
