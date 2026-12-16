# Documentation Standards

| | |
|---|---|
| Status | Draft v0.1 (Phase 4, in review) |
| Decision | [ADR-0001](../adr/ADR-0001-documentation-structure-and-conventions.md) |

## 1. Format

- Markdown in the repository, next to the code. Diagrams as Mermaid text so they diff in version control.
- Plain English, short sentences, tables where a list of similar things is clearer. Dates as `YYYY-MM-DD`.
- File names in lower-case kebab-case. Folders per module use the module code in upper case (`modules/INT/`).
- Relative links between documents. Link to an ID's home document rather than restating it.

## 2. Header block

Every document starts with a title and a small table:

| Field | Values |
|---|---|
| Phase | The phase that produced it |
| Status | `Draft`, `In review`, `Approved`, `Superseded` |
| Version | `v0.1`, `v0.2` … raised on each reviewed change; `v1.0` on first approval |
| Gate | The gate it must pass (G1 to G8), if any |
| Related | Links to neighbouring documents |

After approval, a change that alters meaning follows [change-control.md](change-control.md). Typos and clarifications that change no behaviour only need a version bump.

## 3. ID registry

IDs are written exactly as below, never reused, and not renumbered. A withdrawn item stays in place, struck through, with the reason.

| Prefix | Meaning | Defined in |
|---|---|---|
| `FR-<AREA>-nn` | Functional requirement. Areas: AUTH INT CAND DASH CHK TIME EXT NOT OUT HIST AUD SET PRIV | `requirements/requirements.md` |
| `NFR-<AREA>-nn` | Non-functional requirement | `requirements/requirements.md` |
| `BR-<X>-nn` | Business rule. X: T time, C check-in, E extension, O check-out, I scheduling, D candidates, N notifications, A audit, P privacy, R roles | `requirements/business-rules.md` |
| `EC-<AREA>-nn` | Edge case or failure scenario | `requirements/edge-cases.md` |
| `AC-<FR or NFR id>-n` | Acceptance criterion, e.g. `AC-FR-EXT-03-1` | `requirements/acceptance-criteria.md` |
| `OQ-nn` | Open question | `requirements/open-questions.md` |
| `DEC-nn` | Recorded decision from the question rounds | `requirements/open-questions.md` |
| `RV-nn` | Review finding from the G1 review. Later reviews use `RV-<scope>-nn`, e.g. `RV-INT-03` | the review document |
| `DD-nn` | Design decision deferred to Phase 5/6 | `scope/module-breakdown.md` |
| `SC-n` | Shared cross-module contract | `scope/module-breakdown.md` |
| `ADR-nnnn` | Architecture decision record | `adr/` |
| `CR-nnn` | Change request after approval | `process/change-control.md` |
| `T-<CODE>-nn` | Implementation task | `modules/<CODE>/tasks.md` |
| `TC-<CODE>-nn` | Test case | `modules/<CODE>/tests.md` |
| `MS-<CODE>-nn` | Module-specific clarification that adds no new requirement | `modules/<CODE>/spec.md` |

Module codes: `AUD SET AUTH CAND INT VIS CHK EXT TIME NOT DASH PRIV`.

## 4. Where each kind of fact lives

| Fact | Home | Everyone else |
|---|---|---|
| What the system must do | `requirements.md` | Cites the ID |
| Rules and formulas | `business-rules.md` | Cites the ID |
| "Given/When/Then" checks | `acceptance-criteria.md` (also for criteria first needed by a module) | Cites the ID |
| Failure scenarios | `edge-cases.md` | Cites the ID |
| Which module owns a requirement | `scope/module-breakdown.md` ownership table | Cites the module code |
| Cross-module structure, conventions, shared types | project-level `architecture.md`, `database-design.md`, `api-specification.md` | Link |
| A module's own tables, endpoints, events, workflows | `modules/<CODE>/design.md` | Project-level documents index it and link |
| Why a significant technical choice was made | an ADR | Link |
| What to build, in order | `modules/<CODE>/tasks.md` | |
| How it is verified | `modules/<CODE>/tests.md` (scenarios) and the code's tests | |
| Who decided what and when | decision log, `gates.md` approval log, `change-control.md` log | |

## 5. Module documents

Each module (see [templates](../templates/)) has:

| File | Required | Purpose |
|---|---|---|
| `plan.md` | Yes | Objectives, scope, dependencies, approach |
| `spec.md` | Yes | The requirement and rule IDs the module owns, plus module-specific clarifications |
| `design.md` | Yes | Technical design: workflows, data, API contracts, events, errors |
| `tasks.md` | Yes | Ordered implementation tasks |
| `tests.md` | Yes | Test scenarios tied to acceptance criteria and edge cases |
| `research.md` | Only when an investigation was needed | Options and findings |
| `review.md` | Only when a review produced findings | Findings and resolutions |

Rules:

- **`spec.md` lists IDs and adds clarification. It does not copy requirement text.** If a module needs a new requirement or criterion, it goes into the master documents (through change control after G1), not only into the module.
- **Proportional size.** Small modules (AUD, SET, EXT, PRIV) aim for about a page per document; large ones (INT, NOT, DASH) as much as they need.
- **Design owns the contract.** Tables and endpoints are defined once, in the module's `design.md`.
- **Research and review files appear only when they have content.** Empty files are not kept.

## 6. Keeping documents honest

- `python tools/check_docs.py` verifies that every referenced ID is defined, every active requirement has an owner and a criterion, and (once Phase 6 starts) reports which requirements lack tasks or tests.
- `python tools/check_docs.py --write` regenerates [traceability.md](../traceability.md).
- The definition of done requires specs, design and tests to be updated in the same change as the code ([definition-of-ready-done.md](definition-of-ready-done.md)).
