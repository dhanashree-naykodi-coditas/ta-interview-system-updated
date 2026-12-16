# Module Documents

Module definitions, scope and dependencies are in [scope/module-breakdown.md](../scope/module-breakdown.md). This index tracks only the state of each module's documents. A module's folder (`modules/<CODE>/`) is created when its specification starts in Phase 6, in build-wave order. Use the [templates](../templates/).

Legend: — not started, D draft, R in review, A approved.

| Wave | Code | Module | plan | spec | design | tasks | tests | research | review |
|---|---|---|---|---|---|---|---|---|---|
| 0 | AUD | Audit & Activity Logs | A | A | A | A | A | | R |
| 0 | SET | Settings & Configuration | A | A | A | A | A | | R |
| 0 | AUTH | Authentication & Access | A | A | A | A | A | | R |
| 1 | CAND | Candidate Management | A | A | A | A | A | | R |
| 1 | INT | Interview Management | A | A | A | A | A | | R |
| 2 | VIS | Check-out & Visit History | A | A | A | A | A | | R |
| 2 | CHK | Candidate Check-in | A | A | A | A | A | | R |
| 2 | EXT | Time Extension | A | A | A | A | A | | R |
| 3 | TIME | Interview Time Tracking | A | A | A | A | A | | |
| 3 | NOT | Notification Management | A | A | A | A | A | | R |
| 4 | DASH | Dashboard | A | A | A | A | A | | R |
| 4 | PRIV | Privacy & Retention | A | A | A | A | A | | R |

`modules/PLAT/` is not a module: it holds the platform and non-functional tasks and tests (no plan, spec or design; those are `architecture.md` and the ADRs). All module documents were approved at gate G3 on 2026-12-16 (A); designs were reviewed and approved at G4 on 2026-12-16. The review is in [../spec-review.md](../spec-review.md).

Specify in wave order so that shared contracts are final before dependent modules are designed. Modules in the same wave can be specified in parallel.
