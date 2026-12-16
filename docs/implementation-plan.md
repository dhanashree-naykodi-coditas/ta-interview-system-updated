# Implementation Plan

| | |
|---|---|
| Phase | 7 (planned here), executed in Phase 8 |
| Status | v0.1, approved at gate G4 on 2026-12-16. Implementation began on 2026-12-16 with milestone M0 on your instruction; M0 progress is in [modules/PLAT/review.md](modules/PLAT/review.md). |
| Related | [modules/README.md](modules/README.md) · [scope/module-breakdown.md](scope/module-breakdown.md) · [testing-strategy.md](testing-strategy.md) · [process/definition-of-ready-done.md](process/definition-of-ready-done.md) · [process/git-workflow.md](process/git-workflow.md) |

## 1. Order of work

Build in the wave order fixed at Phase 3. Each step ends with a usable, tested slice, so you can look at working software early instead of at the end.

| Milestone | Contents | Tasks | You can then see |
|---|---|---|---|
| **M0 Foundation** | PLAT: skeleton, toolchain smoke test, boundaries, request pipeline, clock, idempotency, migrations and roles, worker scaffold, CI | T-PLAT-01 to 11 | An empty but secure, tested application that builds and deploys in CI |
| **M1 Wave 0** | AUD, SET, AUTH | 24 tasks | Sign-in, first-password change, operator tool, settings, audit log |
| **M2 Wave 1** | CAND, INT | 20 tasks | Create candidates and interviewers, schedule, edit, cancel, reschedule; warnings |
| **M3 Wave 2** | VIS, CHK, EXT | 28 tasks | Check in (with or without photo), extend twice, check out, history, CSV, corrections. First end-to-end day without alerts |
| **M4 Wave 3** | TIME, NOT | 17 tasks | Overrun detection, push alerts, fallback, retries, acknowledgement. Real-browser push test |
| **M5 Wave 4** | DASH, PRIV | 16 tasks | The dashboard, banners and polling; retention and erasure |
| **M6 Platform checks** | T-PLAT-12 to 15 | 4 tasks | Performance, privacy checks, backup drill, usability test |

The dashboard screen itself needs the data from every earlier module. Until M5, each module's own screens (forms, dialogs, lists) are built with it, and M5 composes them on the day view.

## 2. Module readiness (Definition of Ready) at the end of G4

A module is ready when the DoR in [definition-of-ready-done.md](process/definition-of-ready-done.md) holds. Specs are approved (G3); G4 adds design and security review. What is still blocking, per module:

| Module | Tasks | Relative size | Ready after G4? | Blockers or conditions |
|---|---|---|---|---|
| PLAT | 15 | L | Yes (T-PLAT-01 to 11) | None. T-PLAT-12 to 15 wait for later modules or an environment |
| AUD | 6 | S | Yes | None |
| SET | 6 | S | Yes | None |
| AUTH | 12 | L | Yes | None. The operator tool needs the access rule from DevOps only in Phase 10 |
| CAND | 9 | M | Yes | None |
| INT | 11 | M | Yes | None |
| VIS | 11 | M | Yes | None |
| CHK | 10 | M | **Partly** | Search and check-in tasks: yes. Photo tasks (T-CHK-03 to 06, 08, 09 and 10) wait only for the final notice wording; the OQ-25 risk is accepted (DEC-40), with a legal check before go-live |
| EXT | 7 | S | Yes | None |
| TIME | 6 | S | Yes | None |
| NOT | 11 | M | Yes | VAPID keys are generated per environment (development keys locally). Real delivery tests need staging (Phase 10) |
| DASH | 9 | M | Yes | Brand fonts and logo files can arrive later; the build uses a fallback font until then |
| PRIV | 7 | S | Yes | Request-handling procedure (OQ-27, OQ-28) is confirmed at G4; the periods are already fixed (DEC-26) |

## 3. How each task is carried out

For every task, in this order (this is the brief's Phase 8 list):

1. **Branch** `feature/<module>-<slug>` from `main` (git workflow). Branches are local until you ask me to push, and **I commit only when you ask** (standing rule); during Phase 8 I will ask at the end of each module whether to commit it.
2. **Read** the task, the module `spec.md`, `design.md` and `tests.md` rows it cites. If anything is unclear or in conflict, stop and raise it; do not guess.
3. **Write the failing tests** for the cited test cases (unit, integration, API, database, concurrency as listed).
4. **Implement** to the design and the contracts in `packages/contracts`.
5. **Run** type-check, lint, format, boundary check, the module's tests, and `tools/check_docs.py --strict`.
6. **Self-review** against the checklist in §5 and fix findings.
7. **Update documents in the same change** if behaviour, contract or design changed (change control applies to anything that changes behaviour).
8. **Mark the task done** in `tasks.md` (status column) and note the test results.

When all tasks of a module are done, the module is reviewed once as a whole (`modules/<CODE>/review.md`: findings, severity, resolution) and presented to you for **G5 per module**. You review and approve before the next wave starts (DEC-37: you are the only reviewer, so this step is the real control).

## 4. Rules that apply to all code

- **Spec first.** Code follows `spec.md`, `design.md` and the contracts. A needed change goes through [change-control.md](process/change-control.md) before the code changes.
- **Module boundaries** are enforced by dependency-cruiser; a failing boundary check fails CI. Cross-module calls use only each module's public `index.ts` and the five ports.
- **Contracts** (zod schemas) live in `packages/contracts` once; the server validates with them and the browser uses the same types.
- **Writes** run in one transaction, lock the interview row first, take times from the `Clock`, write their audit record in the same transaction, and use the idempotency mechanism where the API requires a key.
- **No personal data** in logs, errors, URLs of the web app, test fixtures or the repository. No secrets in the repository.
- **Photo capture is never required**; no code path may block check-in on a photo.
- **No silent behaviour:** every state change the user can cause has an audit action in the AUD catalogue.
- **Dependencies:** only those in [technology-stack.md](technology-stack.md). A new runtime dependency needs a short justification and your approval.
- **Conventions:** strict TypeScript, naming and formatting from the technology stack §5; Conventional Commits with the module code as scope.

## 5. Code review checklist (self-review, recorded in each `review.md`)

| # | Check |
|---|---|
| 1 | Every cited requirement, rule and acceptance criterion is implemented and tested; no behaviour beyond the spec |
| 2 | Inputs validated with the shared schema; unknown fields rejected; errors use the problem format and the code catalogue |
| 3 | Transaction, locking order and idempotency as designed; no read-then-write without a lock or constraint backstop |
| 4 | Audit record for every state change; no personal data in logs |
| 5 | Authentication required on every non-public route; CSRF and Origin checks in place |
| 6 | No SQL built from strings; no `any` without a comment; no unused code or dependencies |
| 7 | Accessible names, keyboard operation and states for every UI element added |
| 8 | Migration is additive or follows expand-then-contract; rollback or recovery noted |
| 9 | Tests include failure paths and edge cases from the module spec, not only the happy path |
| 10 | Documents updated in the same change; `check_docs.py --strict` passes |

Static analysis in CI: type-check (strict), ESLint with the security-relevant rules, Prettier, dependency-cruiser, `npm audit`, secret scan, and a licence check. MPL-2.0 (file-level copyleft, used unmodified) is accepted for `web-push`, which ships, and for `lightningcss` (a build tool) and `axe-core` (test tool), which do not; the list is in `tools/licence-check.mjs`.

## 6. Integration and release path

| Step | What | Gate |
|---|---|---|
| Module done | All tasks, tests, `review.md` | G5 (per module) |
| M5 complete | Full application on a staging-like environment: end-to-end day-in-the-life (X-01 to X-10), regression, security, performance, failure drills, accessibility, browser matrix | G6 |
| Staging release candidate | UAT scripts with TA staff, real push on the browsers in use, restore drill, release notes, readiness checklist | G7 |
| Production deployment | Config and secrets verified, backup verified, migrations, smoke tests, first real alert, monitoring, rollback rehearsed | G8 |

Phases 10 (DevOps and infrastructure) run in parallel with M3 to M5 so that staging exists when M4 needs real push delivery. Hosting is deferred (DEC-47): until deployment is planned, everything runs locally, and real push is tested on `localhost`; testing on other devices or a real host waits for the hosting decision.

## 7. Risks and mitigations

| Risk | Mitigation |
|---|---|
| Toolchain versions untested (RV-ARCH-05); TypeScript 7 conflicts with typescript-eslint's supported range (RV-G4-12) | First task T-PLAT-01 pins TypeScript 6.0.x and proves the whole toolchain before any module work |
| Hosting deferred (DEC-47): no staging, and no push test from a real host | Local runs and `localhost` push tests meanwhile; hosting decided before deployment, so before G6 and G7 |
| Single reviewer (DEC-37) | Small modules, evidence kept in `review.md`, strict CI gates |
| Specification drift | Same-change document updates; strict traceability check in CI |
| Photo legal basis unknown (OQ-25); risk accepted with a go-live condition (DEC-40) | Photo tasks are isolated in CHK; photo capture can be switched off for a release without touching check-in |
| Real push cannot be automated | Manual staging tests scheduled in M4, not left to the end |
| Scope creep from the "full brief in one release" decision (DEC-27) | Anything not in a spec goes to change control and the release-2 list |

## 8. Release 2 list (not in scope now)

Collected here so ideas do not leak into the build: authenticator-app MFA; email or chat backup for alerts; pre-expiry reminders and repeat alerts; walk-ins; bulk import; photo matching; server-sent events instead of polling; reporting beyond the visit CSV.
