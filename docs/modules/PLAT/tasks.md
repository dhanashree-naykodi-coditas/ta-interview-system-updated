# PLAT — Platform and Cross-cutting: Tasks

| | |
|---|---|
| Phase | 6 |
| Status | v0.1, approved at G3 on 2026-12-16 |
| Version | v0.1 |
| Gate | G3 |
| Related | [tests.md](tests.md) · [../../architecture.md](../../architecture.md) · [../../scope/module-breakdown.md](../../scope/module-breakdown.md) §5 |

PLAT is **not a module**. It is the folder for the foundation tasks and cross-cutting tests that belong to no single module: the repository skeleton, the request pipeline, the clock, idempotency, the worker scaffold, CI and the non-functional checks. The design for each is in `architecture.md` and its ADRs, so there are no `plan`, `spec` or `design` files here. These tasks run first in Phase 8 (T-PLAT-01 to T-PLAT-09 before wave 0).

| ID | Task | Implements: | Depends: | Test cases: | Status |
|---|---|---|---|---|---|
| T-PLAT-01 | Toolchain smoke test and repository skeleton: npm workspaces (`apps/api`, `apps/web`, `packages/contracts`), TypeScript strict, ESLint, Prettier, Vitest, pinned versions; verify `crypto.argon2`, Kysely, `web-push` and React build work together on Node 24 (RV-ARCH-05) | NFR-MNT-01 | — | TC-PLAT-01 | Done |
| T-PLAT-02 | Module boundary enforcement with dependency-cruiser: build waves, `internal/` privacy, the three ports as the only allowed upward interfaces | NFR-MNT-01 | T-PLAT-01 | TC-PLAT-02 | Done |
| T-PLAT-03 | Request pipeline: request id, RFC 9457 error handler, security headers and strict CSP, body size limits, rate limiting, JSON schema validation hook | NFR-SEC-01, NFR-SEC-02 | T-PLAT-01 | TC-PLAT-03, TC-PLAT-04 | Done |
| T-PLAT-04 | Idempotency mechanism: `Idempotency-Key`, `idempotency_record`, replay and mismatch handling, 24 h purge | NFR-DATA-01, BR-E-05, BR-C-07 | T-PLAT-03 | TC-PLAT-05 | Done |
| T-PLAT-05 | Database clock and time helpers: single `now()` source per request, UTC storage, office-zone day functions; the `Clock` rule in architecture §6 (time passed into every statement, no SQL `DEFAULT now()` for business times) | NFR-TIME-01 | T-PLAT-01 | TC-PLAT-06 | Done |
| T-PLAT-06 | Migration framework, database roles (`ta_migrator`, `ta_app`, `ta_retention`), expand-then-contract rule, and the constraint test harness; connection pool limits per process (`DB_POOL_MAX`: app 10, worker 5) checked against PostgreSQL `max_connections` | NFR-DATA-01 | T-PLAT-01 | TC-PLAT-07 | Done |
| T-PLAT-07 | Worker process scaffold: tick loop, advisory lock helper, heartbeat table, graceful shutdown; `/healthz` and `/readyz` | NFR-REL-02, NFR-OBS-01, NFR-AVAIL-01 | T-PLAT-06 | TC-PLAT-08, TC-PLAT-09 | Done |
| T-PLAT-08 | Observability: structured log fields, log-derived metrics and alert rule definitions for worker liveness, failed deliveries, oldest pending delivery, last retention run | NFR-OBS-01 | T-PLAT-07, T-AUD-01 | TC-PLAT-09 | Done |
| T-PLAT-09 | Composition root: module registration, port wiring (`CandidateReferenceHandler`, `VisitLifecycleHandler`, `VisitStateReader`, `ExtensionCountProvider`, `UserLifecycleHandler`), in-process event bus | NFR-MNT-01 | T-PLAT-02 | TC-PLAT-02 | Done |
| T-PLAT-10 | CI pipeline: type-check, lint, unit and integration tests against a PostgreSQL container, dependency audit and licence check, secret scan, `tools/check_docs.py --strict`, build of the single image | NFR-MNT-01, NFR-MNT-02, NFR-SEC-03 | T-PLAT-01 | TC-PLAT-10, TC-PLAT-11, TC-PLAT-12 | In progress |
| T-PLAT-11 | Test support: fake clock, fake push service, factories, Playwright set-up with axe, browser matrix | NFR-USE-02, NFR-USE-03 | T-PLAT-01 | TC-PLAT-13, TC-PLAT-14 | In progress |
| T-PLAT-12 | Performance and load scripts: dashboard at 200 interviews and 20 users, action latency, 50 simultaneous overruns, photo upload, two-instance run | NFR-PERF-01, NFR-PERF-02, NFR-PERF-03, NFR-REL-01, NFR-SCAL-01 | T-DASH-01, T-NOT-06 | TC-PLAT-15, TC-PLAT-16, TC-PLAT-17, TC-PLAT-18 | Todo |
| T-PLAT-13 | Privacy checks: personal-data field inventory test, retention coverage test, no personal data in logs | NFR-PRIV-01 | T-AUD-01, T-PRIV-03 | TC-PLAT-19 | Todo |
| T-PLAT-14 | Backup and restore drill, uptime measurement from health checks (executed in Phases 10 to 13) | NFR-REC-01, NFR-AVAIL-01 | T-PLAT-07 | TC-PLAT-20, TC-PLAT-21 | Todo |
| T-PLAT-15 | Usability check of the check-in path with TA staff (interaction count) and the manual accessibility pass | NFR-USE-01, NFR-USE-02 | T-DASH-09 | TC-PLAT-22, TC-PLAT-14 | Todo |
| T-PLAT-16 | Serve the built web app from the API container: static files with long-lived caching for hashed assets, `index.html` fallback for client-side routes (not for `/api`), the same security headers; the CSP smoke test runs against a real page (RV-PLAT-04) | NFR-SEC-02, NFR-MNT-01 | T-PLAT-03 | TC-PLAT-04 | Done (M1): `http/web-files.ts`, `WEB_ROOT`; checked against the built image and in a real browser |

## M0 notes (2026-12-16)

T-PLAT-01 to 09 are done: the evidence is in [review.md](review.md). Two are still open:

- **T-PLAT-10 (CI)** runs end to end locally as `npm run ci` (type check, lint, format, module boundaries, tests, build, runtime audit, licence policy, secret scan, docs check). The single image is built (`docker build -t ta-interview:m0 .`, 292 MB) and was run by hand as API, worker and migrate command against the dev database (RV-PLAT-01). Still to do: the pipeline file for the CI host (needs OQ-40) with a PostgreSQL service and the image build step, and a scheduled rescan of the image. The image scan was clean after npm was removed from the runtime stage (RV-PLAT-11). The `Dockerfile` is written but has not been built, because that pulls a base image (RV-PLAT-01).
- **T-PLAT-11 (test support)** has the fake clock, the fake push service, the Playwright configuration and the axe helper, plus a browser-free API smoke spec that passes. Still to do: test data factories (they need the module tables, so each module adds its own), and installing the Chromium, Firefox and WebKit browsers, which is a large download (RV-PLAT-02).
- **T-PLAT-16** is new: the design says the API container serves the web app, and no task owned it.
