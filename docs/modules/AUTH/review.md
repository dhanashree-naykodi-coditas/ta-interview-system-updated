# M1 review: Audit, Settings and Authentication (AUD, SET, AUTH)

| | |
|---|---|
| Phase | 8 (implementation), self-review for gate G5 |
| Status | In review. Approval is yours; I am the only author and reviewer (DEC-37), so this is a first pass and not an independent review |
| Date | 2026-12-16 |
| Scope | T-AUD-01 to 06, T-SET-01 to 06, T-AUTH-01 to 12, and T-PLAT-16 (serving the web app), which the screens needed |
| Related | [../AUD/tasks.md](../AUD/tasks.md) · [../SET/tasks.md](../SET/tasks.md) · [tasks.md](tasks.md) · [tests.md](tests.md) · [../PLAT/review.md](../PLAT/review.md) |

## 1. Result

M1 is built and tested, on the server and in the browser: the audit trail, the settings store, accounts and sessions, sign-in with lockout, the forced password change, the operator command tool and the deny-by-default check over every route, plus the audit, sign-in and password screens and the API serving the web app. **`npm run ci` passed all 10 steps on a clean run** (406 tests in 41 files, up from 167 in 23 at M0; 0 known vulnerabilities in the runtime dependencies). It does not pass every time on this machine: about one full test run in five fails because a test worker process crashes at start-up (RV-M1-03). The failure is not in a test assertion, and the next run passes.

I also ran the built files (not the test harness) against the dev database: `migrate.js` applied migrations 0002 to 0004, `cli.js user create` printed a one-time password, `server.js` answered 401 to an anonymous call and to a wrong password, signed the user in with a `__Host-session` cookie (HttpOnly, Secure, SameSite=Strict, no expiry date) and then answered 403 `password_change_required` to every other route. Neither the password nor the session token appears in the server log. I deactivated the smoke-test user afterwards.

There are no Critical or High findings. Two Medium findings still need a decision from you (RV-M1-01 and RV-M1-03). The two screens are built (RV-M1-02 is resolved); see section 8 for what was checked in a real browser and what was not.

## 2. What each task delivered, with the evidence

| Task | Delivered | Test cases and evidence |
|---|---|---|
| T-AUD-01 | Logger and redaction list (done at M0, extended here with `set-cookie`, `x-csrf-token`, `endpoint`, `ciphertext`, `fullName`, `notes`) | TC-AUD-04: `logging.test.ts` (23). TC-AUD-05: access-log test in `http/app.test.ts` |
| T-AUD-02 | Migration 0002: `audit_record`, indexes, grants (`ta_app` may insert and read only) | TC-AUD-02: `modules/aud/aud.test.ts` |
| T-AUD-03 | 38-action catalogue in `packages/contracts`; `record(ctx, event)` inside the caller's transaction; unknown action refused; values over 500 characters truncated | TC-AUD-01, 03: `aud.test.ts` (17 in all) |
| T-AUD-04 | `searchAudit` (filters, newest first, cursor paging) and `GET /api/v1/audit`; the route logs filter names, never values, and writes no audit row of its own | TC-AUD-06, 09: `aud.test.ts`, `http/routes/audit.test.ts` (5) |
| T-AUD-05 | `purgeOlderThan` and `scrubPersonalValues`, only through the retention role | TC-AUD-08: `aud.test.ts` |
| T-SET-01 | Constants (`EXTENSION_MINUTES`, `MAX_EXTENSIONS`, …) in `packages/contracts`, not editable | TC-SET-02: `set.test.ts` |
| T-SET-02 | Environment validation with name-only errors (done at M0) | TC-SET-03: `platform/config.test.ts` |
| T-SET-03 | Migration 0003 and 15 per-key schemas with bounds and defaults | TC-SET-04: `set.test.ts` (29 in all) |
| T-SET-04 | `get`, `getAll`, `set` with a 60-second cache; `set` is audited as `setting.changed` with old and new value | TC-SET-01, 05: `set.test.ts` |
| T-SET-05 | `GET /api/v1/settings/public` | TC-SET-06: `http/routes/settings.test.ts` (2) |
| T-SET-06 | `setting set` and `setting list` operator commands | TC-SET-05: `cli/operator.test.ts` |
| T-AUTH-01 | Migration 0004: `app_user` (unique on lower-cased username), `session` keyed by the SHA-256 of the token; `ta_app` cannot delete sessions | TC-AUTH-04: `modules/auth/auth.test.ts` |
| T-AUTH-02 | Argon2id (19 MiB, 2 passes), policy (12 to 128 characters, common-password list, not the username, not the current password), rehash on parameter change | TC-AUTH-07, 08: `password.test.ts` (15) |
| T-AUTH-03 | Sessions: 12-hour absolute and 60-minute idle expiry, a write at most once a minute, revoke, polling does not extend | TC-AUTH-05, 06: `auth.test.ts` and `http/routes/auth.test.ts` |
| T-AUTH-04 | Cookie reader and `createAuthenticate` hook (no cookie-parser dependency); Origin check and the forced-change gate in the pipeline | TC-AUTH-01, 02, 03: `http/server-app.test.ts` (4), `http/routes/auth.test.ts`; TC-AUTH-15: `http/app.test.ts`, `http/routes/auth.test.ts` |
| T-AUTH-05 | `signIn`: lockout after 5 failures for 15 minutes, identical failure for wrong password, unknown user, locked and inactive accounts, a dummy hash check for unknown users, audit rows | TC-AUTH-09, 10: `auth.test.ts` (36 in all, including the timing test) |
| T-AUTH-06 | Login, logout, session and change-password routes; contracts in `packages/contracts/src/auth.ts` | TC-AUTH-11, 12: `http/routes/auth.test.ts` (16) |
| T-AUTH-07 | `GET /api/v1/users` (active users only) | TC-AUTH-13: `http/routes/auth.test.ts` |
| T-AUTH-08 | `deactivateUser`: ends sessions, calls every registered `UserLifecycleHandler` inside the transaction (rolls back if one fails), publishes `user.deactivated` | TC-AUTH-14, 15: `auth.test.ts`, `http/routes/auth.test.ts` |
| T-AUTH-09 | Operator runner: asks for the operator name, audits `operator.command` before running, leaves secret options out, exit codes 0, 1, 2 | TC-AUTH-16, 18: `cli/operator.test.ts` (16), `cli/no-listener.test.ts` (3) |
| T-AUTH-10 | `user create`, `deactivate`, `reset-password`, `list`; one-time passwords go to the terminal only | TC-AUTH-17: `cli/operator.test.ts` |
| T-AUD-06 | Audit screen: captioned table, filters, Load more, skeleton after 300 ms, empty and error states, times in the office zone | TC-AUD-07: `pages/AuditPage.test.tsx` (13, with axe) |
| T-AUTH-11 | Sign-in, forced password change, session-expiry dialog (input kept, same request retried), idle warning, StrictMode focus | TC-AUTH-19, 20: `pages/SignInPage.test.tsx`, `ChangePasswordPage.test.tsx`, `App.test.tsx`, `session/SessionProvider.test.tsx`, `api/client.test.ts` (59 web tests in total) |
| T-PLAT-16 | The API serves the web app: immutable assets, index page for client routes, no source maps, dotfiles or traversal, `/api` stays the API | TC-PLAT-04: `http/web-files.test.ts` (12), `http/server-app.test.ts` (wiring); mutation-checked three ways |
| T-AUTH-12 | Route inventory test against the assembled server: three public routes, every other route answers 401 | TC-AUTH-01, 03: `http/server-app.test.ts` |

Test cases with no automated test yet: **TC-AUD-10** (every module audits its writes; it can only run when the other modules exist, RV-M1-08). TC-SET-07 is covered in `set.test.ts` although it was written as part of the settings task.

## 3. Self-review checklist (implementation plan, section 5)

| # | Check | Result |
|---|---|---|
| 1 | Every cited requirement implemented and tested; nothing beyond the spec | Pass for the server side. Additions beyond the written design are in section 5 |
| 2 | Inputs validated with the shared schema; unknown fields rejected | Pass. Request bodies use strict schemas; login and password lengths are bounded so a huge body cannot reach the hashing code (tested) |
| 3 | Writes are transactional and audited | Pass. Each operation is one unit of work: the change, its audit row and its event commit or roll back together (rollback tested for `deactivateUser`) |
| 4 | Secrets and personal data kept out of logs, audit rows and errors | Pass, tested. One-time passwords and tokens appear in no audit row or log line (TC-AUTH-11, 17; the smoke run above); a failing operator command shows no cause on screen |
| 5 | Authorisation on every route | Pass. Deny by default; the inventory test fails if a route is added without a decision |
| 6 | Concurrency and retries considered | Pass with one note. The user row is locked (`FOR UPDATE`) during sign-in, so two simultaneous wrong passwords count twice and a lock cannot be skipped; sign-out is idempotent. I did not write a test that races two sign-ins (RV-M1-09) |
| 7 | No new dependency | Pass. No package was added; the cookie is read by 12 lines of code and hashing is Node's built-in `crypto.argon2` |
| 8 | Boundaries respected | Pass. `deps:check` reports no violation; AUTH calls only AUD and SET. One test originally imported AUTH internals and was changed to use the public API |
| 9 | Static analysis and format | Pass: type check, ESLint (four errors found and fixed along the way), Prettier |

## 4. Findings

| ID | Severity | Finding | Resolution |
|---|---|---|---|
| RV-M1-01 | Medium | **The common-password list is self-generated, not a published corpus** (about 150 base words, common endings, keyboard walks; filtered to 12 characters or more). It stops obvious choices but not a leaked-password set. A published list, for example the UK NCSC 100,000 list, needs a download I have not been approved to make | Open: you decide. Options: approve the download (filename, source and size will be stated first), or accept the generated list for release 1 and review at G7 |
| RV-M1-02 | Medium | **The two screens are not built** (T-AUD-06 audit screen, T-AUTH-11 sign-in, forced password change, session-expiry dialog, idle warning). They need packages from the approved stack that are not installed (react-router, @tanstack/react-query, @testing-library/react, jsdom, and later the Playwright browsers, RV-PLAT-02), the Coditas fonts and logo (CSP forbids hot-linking), and T-PLAT-16 (the API serving the built web app) | **Resolved in M1.** Packages installed with your approval (react-router 8.5.4, react-query 5.108.7, Testing Library, jsdom 31.3.0, axe-core 4.14.1), all 0 vulnerabilities. Screens built test first. The brand fonts and logo are still missing: RV-M1-11 |
| RV-M1-03 | Medium | **Intermittent test-runner crash.** On this Windows machine a Vitest worker process sometimes exits with code 3221226505 (0xC0000409, a native fast-fail) as it starts a test file. In about 18 full-suite runs since M1 began it happened 4 times (once together with an unrelated assertion failure in the migration test, which I fixed separately). It hit `operator.test.ts`, `set.test.ts`, `composition.test.ts` and `auth.test.ts` in different runs; the last `npm run ci` run failed on it. What I ruled out: it is not about how many workers run (it still happened with 3 workers, 1 run in 8); it did not reproduce running `composition.test.ts` alone 20 times; and a stress run of Node's built-in Argon2 (six processes, about 750 hashes in 25 seconds) did not crash. The cause is not found. It is the test runner and not the application, but it makes `npm run ci` unreliable here | Open. I have not changed the configuration because I cannot show a change helps. Next steps if you want them pursued: run the suite on Linux or in the CI host once OQ-40 is decided, and try another Node patch version. Until then, a red run caused by a worker crash is re-run, and every such re-run is recorded here |
| RV-M1-04 | Low | A write request with **no `Origin` header** is accepted if the CSRF token is right. Browsers always send `Origin` on cross-site writes, and the token is still required, but the written spec says the header is checked | Clarification recorded here; say if you want a missing header refused too (it would break non-browser clients such as curl) |
| RV-M1-05 | Low | `scrubPersonalValues` does not write its own audit row; the caller (PRIV, the operator erasure command) must record `candidate.erased` | Written into the PRIV tasks as a requirement on that module |
| RV-M1-06 | Low | An unknown path under `/api/v1/` answers 401 before 404, because authentication runs first. Nothing about the path set is revealed to someone who is not signed in | Accepted as intended |
| RV-M1-07 | Low | A wrong **current password** on change-password answers 422 with a field error, not 401, so the screen never mistakes it for a lost session | Matches the UI design (keep what the user typed) |
| RV-M1-08 | Low | TC-AUD-10 (every module audits its writes) can only be run when the other modules exist | Carried: run it at M6 |
| RV-M1-09 | Low | No test races two simultaneous sign-ins against the lockout counter, although the row lock is designed for it | Add a concurrency test with the sign-in work at M6 (failure and recovery tests) |
| RV-M1-10 | Info | Equal-work sign-in is by design (a dummy hash is checked for unknown, locked and inactive users). Tests prove the responses are identical, and a timing test checks that an unknown user takes between half and twice as long as a wrong password (median of four runs). That is a loose bound so the test is not flaky; it would not catch a difference of a few milliseconds | A closer timing check belongs to the security tests at G6 |
| RV-M1-11 | Low | **Brand fonts and logo are not in yet.** The screens use the system font stack and the violet and grey tokens from `docs/ui-design.md`. The content-security policy allows only our own origin, so Urbanist and Inter must be self-hosted, never loaded from Google. Contrast is checked by the token ratios in the design and by axe without its contrast rule (jsdom cannot measure it); a real contrast, keyboard, zoom and screen-reader pass is still to do | Open: needs the font and logo files from you, and the Playwright browsers (RV-PLAT-02) |
| RV-M1-12 | Low | The audit date filters mean midnight in the **browser's own time zone**. That matches the office while every TA user is in it; a browser set to another zone would shift the day boundaries | Accepted for release 1 (single office, DEC-17); noted on the audit design |
| RV-M1-13 | Low | A signed-out page load makes one `GET /auth/session` that answers 401, which the browser prints in its console as an error. It is how the app learns it is signed out | Accepted; a separate "am I signed in" endpoint would only hide the line |
| RV-M1-14 | Low | The idle warning relies on the 30 second background poll and the server's clock. Escape on the warning means "stay signed in" (the safe reading); the expiry dialog cannot be dismissed. The warning itself was only exercised with a fake clock, not waited out in a browser (it takes 58 idle minutes) | Accepted; listed for UAT |
| RV-M1-15 | Low | The image carries the source maps in `dist/assets` (about 2 MB). They are never served (tested) | Accepted; they can be used for error reports later, or dropped from the image if you prefer |

## 5. Differences from the approved design

Each is written into the module it affects.

1. **Routes are in `apps/api/src/http/routes/`**, not inside the modules, because the boundary rule forbids a module importing `http/`. The modules expose services; the route files call them through `index.ts`.
2. **The command registry is in `platform/commands.ts`** (the design put `registerCommand` in AUTH). SET must add commands, and SET may not call AUTH, so the registry sits below both. The runner that asks for the operator name and writes the audit row is `cli/operator.ts`.
3. **`authenticate` takes `{token, backgroundPoll}`** and returns the whole session (the design showed only the user), so the session endpoint can return both expiry times without a second query. `Actor` carries `csrfToken` and `mustChangePassword`.
4. **The operator audit row is written before the command runs**, so a command that then fails is still recorded.
5. **A missing `Origin` header is allowed on writes** (RV-M1-04).
6. **`listUsersForOperator`** is an extra method for the `user list` command; it never returns a password hash.
7. **Session cleanup is not an M1 job.** `purgeExpiredSessions` exists and is tested, but the worker calls it from the PRIV retention job (as the PRIV design says), so there is no separate worker task now.

## 6. What I would like a human to read

`modules/auth/internal/auth-service.ts` (sign-in, lockout and the session touch), `http/auth-hook.ts` and `http/app.ts` (the order of authentication, CSRF and the forced-change gate), and `modules/auth/internal/password.ts`. They are the code a mistake in would hurt most, and I wrote the tests and the code.

## 7. Before M1 can close

**M1 was approved as gate G5 on 2026-12-16 with RV-M1-01, 03 and 11 carried forward as open.** The list below is what remains open.

- RV-M1-01 and RV-M1-03 decisions (the published password list; the intermittent test-runner crash).
- The brand font and logo files (RV-M1-11), which can follow M1.
- Phase 10 items carried from M0 are unchanged (RV-PLAT-02, 06, 10, 11).

## 8. Checked in a real browser

I ran the built API and the Vite dev server and used the screens by hand, then ran the container image and loaded the production build in the same browser.

- **Worked as designed:** sign-in, the forced password change (nothing else opens, a wrong current password shows its message on that field with focus there), the audit log with real rows in IST, the expired-session dialog over the audit page (username kept, password focused), and the phone width (single column, cards instead of a wide table).
- **A bug the tests had not found:** under React's StrictMode (which `main.tsx` uses) the sign-in-again dialog opened with focus on the page, not on its password field, because development runs effects twice and the first clean-up gives focus back to the opener. A failing test came first (`App.test.tsx`, run under StrictMode with a button that had focus), then the fix (the dialog says which control to focus, and never trusts an autofocus field).
- **The production image:** `GET /` and client routes return the index page with the strict policy and no cookie; assets carry `public, max-age=31536000, immutable`; the source map, a missing asset and path traversal all fail; `/api` anonymous is 401; the page loads in the browser with no policy violation in the console. Trivy found nothing in the new image (Alpine packages and Node packages).
- **Not checked:** an iPhone or iPad (DEC-45), a screen reader, the idle warning waited out for real, and a sign-in as a different user over an expired page (unit-tested only).
- The throwaway browser user was deactivated, the saved passwords deleted, and the servers I started were stopped.
