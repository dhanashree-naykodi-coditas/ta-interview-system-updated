# PLAT review: milestone M0 (Foundation)

| | |
|---|---|
| Phase | 8 (implementation), self-review for gate G5 |
| Status | In review. Approval is yours; I am the only author and reviewer so far (DEC-37), so this is a first pass and not an independent review |
| Date | 2026-12-16 |
| Scope | T-PLAT-01 to T-PLAT-11 (see [tasks.md](tasks.md)) |
| Related | [tests.md](tests.md) · [../../implementation-plan.md](../../implementation-plan.md) section 5 · [../../devops/alert-rules.md](../../devops/alert-rules.md) |

## 1. Result

M0 builds an application with no features yet: it starts, migrates its database, answers health checks, refuses anonymous callers, sends the hardening headers, runs a worker, and has the same one-command pipeline that CI will run. **`npm run ci` passes** (10 of 10 steps: type check, lint, format, module boundaries, tests, build, runtime audit, licence policy, secret scan, docs check). **167 tests in 23 files pass**, against a real PostgreSQL 17. The built API and worker were also started as separate processes against the development database: `/readyz` answered 503 before the worker beat and 200 after, an anonymous call to a protected route got 401, and a browser-free Playwright smoke spec (3 tests) passed against the built server.

Tasks T-PLAT-01 to 09 are done. T-PLAT-10 and 11 are in progress, with the open items below. There are no Critical or High findings. One Medium finding (RV-PLAT-02, browsers) still needs a decision from you.

## 2. What each task delivered, with the evidence

| Task | Delivered | Test cases and evidence |
|---|---|---|
| T-PLAT-01 | npm workspaces `apps/api`, `apps/web`, `packages/contracts`; strict TypeScript 6.0.3 pinned; ESLint with the security rules, Prettier, Vitest; the toolchain proof for RV-ARCH-05 | TC-PLAT-01: `test/smoke/toolchain.test.ts` (4: built-in Argon2id, Kysely on PostgreSQL 17, an encrypted Web Push request with VAPID headers, contracts import) and `apps/web/test/build.test.ts` (1: the React app builds with no inline script or style). Plus `contracts` tests (5) |
| T-PLAT-02 | dependency-cruiser rules generated from the allowed-calls table, plus rules for `internal/` privacy, entry through `index.ts`, no import of `http`/`worker`/`cli` from modules, web imports only contracts, no cycles, production code never imports tests | TC-PLAT-02: `test/boundaries/boundaries.test.ts` (12: one clean tree and 11 deliberately bad trees, each failing the intended rule). `npm run deps:check` is clean on the real tree |
| T-PLAT-03 | Request pipeline: server-generated request id, strict CSP and hardening headers, JSON-only with a 64 KB limit, problem+json for every error, strict validation, authentication, CSRF, address and user rate limits, access log | TC-PLAT-03 and 04 (platform half): `http/app.test.ts` (24) and `e2e/smoke.api.spec.ts` (3) |
| T-PLAT-04 | Idempotency: key header parsing, canonical request hash, insert-in-the-same-transaction, replay, mismatch 422, no storage of failures, 24 h purge by the retention role | TC-PLAT-05: `platform/idempotency.test.ts` (12), including two identical requests at the same moment running the handler once |
| T-PLAT-05 | One clock, the database's, read once per transaction and passed into every statement; unit of work with events published after commit and dropped on rollback; bounded connection pool | TC-PLAT-06: `clock.test.ts` (5), `unit-of-work.test.ts` (6) |
| T-PLAT-06 | Migration runner and migration 0001 (idempotency and heartbeat tables), the three database roles, expand-then-contract policy as a test, a test-database harness that clones a migrated template per test file | TC-PLAT-07: `migrations.test.ts` (9: constraints, rights per role, no schema rights for the app and retention roles, additive-only policy) |
| T-PLAT-07 | Worker loop with heartbeat, failure isolation and graceful stop; advisory locks released by the database on a crash; `/healthz` and `/readyz`; entry points `server`, `worker`, `migrate` | TC-PLAT-08 and 09 (platform half): `worker/loop.test.ts` (5), `platform/locks.test.ts` (5), `http/health.test.ts` (8). Process-level run described in section 1 |
| T-PLAT-08 | Structured logging with redaction and per-request context; the log-event catalogue and eleven alert rules | TC-PLAT-09 (platform half): `logging.test.ts` (16, including 12 redaction cases), `errors.test.ts` describeError cases; [alert-rules.md](../../devops/alert-rules.md) |
| T-PLAT-09 | Composition root, port registry that refuses to start on a missing implementation, post-commit event bus | TC-PLAT-02: `composition.test.ts` (5), `ports.test.ts` (5), `events.test.ts` (6) |
| T-PLAT-10 | `npm run ci` runner, licence check, interim secret scan, multi-stage non-root `Dockerfile` | TC-PLAT-10, 11 (container half done by hand, see RV-PLAT-01), 12: `tools/licence-check.test.ts` (8), `tools/secret-scan.test.ts` (11); the full run above. Open items: RV-PLAT-06 (dedicated secret scanner), CI host file (OQ-40) |
| T-PLAT-11 | Fake clock, fake push service, Playwright configuration with a browser-free `api` project, axe helper for WCAG 2.1 AA | `fake-push-service.test.ts` (3); the API smoke spec. Open items: RV-PLAT-02, and factories arrive with each module's tables |

**What the platform half of a test case means.** TC-PLAT-08 and 09 describe the whole system (kill the worker mid-notification, see every alert sent once; stop the database, see the alert fire). The notification and time modules do not exist yet, so M0 tests the parts it owns: the worker loop, the locks, the health endpoints, the log events and the alert definitions. The full scenarios are due at milestone M4 and in staging.

## 3. Self-review checklist (implementation plan, section 5)

| # | Check | Result |
|---|---|---|
| 1 | Every cited requirement implemented and tested; nothing beyond the spec | Pass. The additions that go beyond the written design are listed in section 5 |
| 2 | Inputs validated with the shared schema; unknown fields rejected; problem format and code catalogue | Pass. `defineRoute` is the only way to add a route and it validates body and query; strict schemas reject unknown fields (tested). The catalogue is one table in `packages/contracts` and a test pins all 20 codes to their statuses |
| 3 | Transaction, locking and idempotency as designed | Pass. Concurrency tests cover duplicate keys and the advisory lock. No module data exists yet, so row-lock ordering is not exercised |
| 4 | Audit record for every state change; no personal data in logs | Audit does not exist until AUD (M1). Logs: redaction, no bodies, no query values, database error text dropped (tested) |
| 5 | Authentication on every non-public route; CSRF in place | Pass. Default is closed: a route is protected unless it says `public: true`. A test calls every protected route anonymously and expects 401. CSRF is checked on every write. Origin checks come with AUTH |
| 6 | No SQL from strings; no `any`; no unused code or dependencies | Pass. ESLint bans `sql.raw` and `any`; two `sql` templates use bound parameters. One dependency added beyond the plan: see section 5 |
| 7 | Accessible names, keyboard use, states for UI | Not applicable: the web app is a placeholder page. The axe helper is ready |
| 8 | Migration additive or expand-then-contract | Pass, and enforced by a test that fails on drop, rename or type change unless a migration is explicitly marked as a contract step. Because migrations only add, the previous application version still runs on the new schema, so an application rollback is safe ([../../architecture.md](../../architecture.md) section 14). Undoing a migration itself is not written down: see RV-PLAT-10 |
| 9 | Failure paths and edge cases tested | Pass for the platform: hostile input, oversized and non-JSON bodies, unreachable database, throwing tasks and subscribers, crash-safe locks, mismatched idempotency keys |
| 10 | Documents updated; `check_docs.py --strict` passes | Pass. 0 errors; every Must requirement has a task and a test |

## 4. Findings

| ID | Finding | Severity | Status |
|---|---|---|---|
| RV-PLAT-01 | The `Dockerfile` was not built until you approved the `node:24-alpine` download. **Built on 2026-12-16 as `ta-interview:m0` (292 MB) and checked:** it runs as the non-root `node` user and the application directory is not writable; no dev tooling, `.env` files, tests or SQL are inside; the migrate command ran in the container; the API answered `/healthz` 200 with the full header set, `/readyz` 503 until the containerised worker beat and then 200, an anonymous call got 401, and Docker's own health check reported healthy. Production mode refused an `http://` origin, as designed. The image was then scanned (RV-PLAT-11) | Medium | **Resolved** |
| RV-PLAT-11 | The built image had not been scanned for known vulnerabilities in the Alpine packages or the Node base image. `npm audit` covers only the npm lockfile | Medium | **Resolved 2026-12-16 with your approval to download Trivy** (run as the `aquasec/trivy` container, version 0.77.0, with its vulnerability database). First scan: Alpine 3.25.0 packages 0 findings; the application's own packages 0 findings; 22 High and 6 Medium findings, all in `tar` 7.5.22 inside the npm that ships with the base image (`/usr/local/lib/node_modules/npm`). Nothing in the image runs npm, so the `Dockerfile` now deletes npm, npx and corepack after the install step. Rescan: 0 findings of any severity (Alpine and Node packages), and the container check passed again. A scan is a point in time: new advisories appear daily, so the Phase 10 pipeline must rescan on every build and on a schedule |
| RV-PLAT-02 | The Playwright browsers (Chromium, Firefox, WebKit) are not installed; `npx playwright install` is a download of a few hundred megabytes. Until it is done, TC-PLAT-13 (browser matrix) and TC-PLAT-14 (axe on real screens) cannot run. There are no screens yet, so nothing is lost today | Medium | **Open. Needs your decision** (can wait until the first UI work) |
| RV-PLAT-03 | The per-user rate limit is an in-memory counter, so it is correct for one API process and is looser with several. At 20 users and one process this is fine. It must move into the database if the API is ever scaled out (TC-PLAT-18 will show it) | Low | Accepted, documented in code and in architecture section 4 |
| RV-PLAT-04 | The design says the API container serves the web app, but no task owned it, and the server does not serve it yet. The `Dockerfile` already copies the built files | Medium | **Resolved in M1**: T-PLAT-16 built (`http/web-files.ts`, 12 tests plus a wiring test). Checked against the built image: the production page loads in a real browser with no CSP violation, assets are immutable for a year, source maps, dotfiles and traversal are refused, `/api` still answers as the API |
| RV-PLAT-05 | The licence policy accepted MPL-2.0 for `web-push` only. Two dev-only tools carry it too (`lightningcss`, which Vite uses, and `axe-core`). MPL-2.0 applies to modified source files only, and nothing is modified or shipped | Low | Resolved: policy, plan and stack table updated |
| RV-PLAT-06 | The secret scan is a small regular-expression scanner over files git would commit. It does not scan history (there is none yet) and is weaker than gitleaks or similar, which DEC-44 approved as the tool class | Low | Open, tied to OQ-40 (CI host): switch or add the dedicated scanner when the pipeline file is written |
| RV-PLAT-07 | Fastify prints "Server listening at <address>" for each network interface at start-up, which puts the host's addresses in the log. Harmless but unneeded | Low | Accepted |
| RV-PLAT-08 | The development database passwords are plain constants in `docker-compose.yml`, `db/init`, `.env.example` and the test support. They only exist on a developer machine; production roles come from `db/roles.sql` with secrets from the platform's store. The secret scan allows exactly those paths and no others | Info | Accepted |
| RV-PLAT-09 | `npm audit` reports known advisories in the lockfile only (0 now). It cannot find unreported flaws. The image scan (RV-PLAT-11) is clean as of today, which is also only a point in time | Info | Accepted, as in G4 review |
| RV-PLAT-10 | Recovering from a migration that applied badly (restore the backup, or a hand-written reversing step) is not documented anywhere. The architecture only says the application can be rolled back | Low | Open: goes into the Phase 10 deployment and rollback runbook |

## 5. Deviations from the approved design

All are small and none changes a requirement. Each is written into the affected document.

1. **Pipeline order.** The per-user rate limit runs after authentication and CSRF, not before, because it needs to know the user. The address limit still runs first. ([architecture.md](../../architecture.md) section 4.)
2. **Request ids** are always generated by the server. The design allowed taking one from a trusted proxy header; ignoring client values removes any chance of a forged id in the log.
3. **`text/plain` bodies get 415.** Fastify parses them by default; I removed that parser, as the API accepts JSON only. The photo route will add its own image parser.
4. **`esbuild`** is now a direct development dependency of the API (bundling for the production image). It was already installed as a dependency of Vite and tsx. The two Playwright packages were in the stack document; `@axe-core/playwright` was not, and is added.
5. **Worker pool size** is set by the `DB_POOL_MAX` environment variable (5 for the worker, 10 for the API); there is no separate variable.
6. **Kysely 0.29** exposes the migrator at `kysely/migration`, which the code imports.

## 6. Process notes, for honesty

- Tests came first (and I watched them fail) for the platform code: contracts, boundaries, ports, events, config, errors, migrations, clock, unit of work, idempotency, logging, request pipeline, worker, locks, health, composition, and the secret-scan false-positive fix. Three exceptions: the toolchain smoke test, which checks the installed libraries and has no production code to drive; the fake push service, which is itself a test double; and the first versions of the secret-scan and licence-check tests, which I wrote together with the tools. For those tools I broke four rules on purpose afterwards and each break was caught by the test meant to catch it.
- Several of my first test runs found problems in my own tests rather than the code (a Fastify default parser, a plugin that only applies to routes defined after it loads, a CSP whitespace assumption, a status code I mis-stated). Each is fixed in the test or the app as appropriate.
- This is one author reviewing their own work. The checklist above is evidence, not independence. I would value a human reading of `apps/api/src/http/app.ts`, `platform/idempotency.ts` and `.dependency-cruiser.cjs` in particular.

## 7. Decisions needed

1. ~~RV-PLAT-01 and RV-PLAT-11~~ (image build and scan): done, with your approvals.
2. **RV-PLAT-02:** may I install the three Playwright browsers now, or wait until the first screens exist?
3. **Commit:** the repository has no commits. Shall I commit M0 on a feature branch following [git-workflow.md](../../process/git-workflow.md)?
