# TA Interview Management System — Documentation

This folder is the single source of truth for what the system must do, how it is designed, and how it is built, tested and run. Specifications drive the code, not the other way round.

## Where things are

| Area | Location | Phase | Status |
|---|---|---|---|
| Discovery snapshot | [discovery/](discovery/) | 1 | Done; superseded in parts by the decision log |
| Requirements, rules, edge cases, acceptance criteria, questions, decisions | [requirements/](requirements/) | 2 | **Approved at G1** (2026-12-15) |
| Module breakdown and scope | [scope/module-breakdown.md](scope/module-breakdown.md) | 3 | Approved 2026-12-15 (no gate; confirmed with the architecture at G2) |
| Standards, gates, definitions of ready/done, change control, Git workflow | [process/](process/) | 4 | Approved 2026-12-15 |
| Templates for every document type | [templates/](templates/) | 4 | Approved 2026-12-15 |
| Architecture decision records | [adr/](adr/) | 4 onward | ADR-0001 to 0014 accepted (0014 provisional until hosting is chosen) |
| Traceability matrix (generated) | [traceability.md](traceability.md) | 4 onward | Generated |
| Architecture, technology stack, database design, API specification, security design | [architecture.md](architecture.md), [technology-stack.md](technology-stack.md), [database-design.md](database-design.md), [api-specification.md](api-specification.md), [security-design.md](security-design.md) | 5 | **Approved at G2** (2026-12-15) |
| Architecture and design review for G2 (findings RV-ARCH-nn) | [architecture-review.md](architecture-review.md) | 5 | v0.2, G2 outcome recorded |
| UI design: screens, flows, states, accessibility rules | [ui-design.md](ui-design.md) | 6 | **Approved at G3** (2026-12-16); UX and accessibility review at G4 |
| Per-module documents | `modules/<CODE>/` ([index](modules/README.md)) | 6 | **Approved at G3** (12 modules plus PLAT) |
| Module specification review (findings RV-SPEC-nn) | [spec-review.md](spec-review.md) | 6 | v0.1, G3 outcome recorded |
| Design, security and quality review for G4 (findings RV-G4-nn) | [g4-review.md](g4-review.md) | 7 | **Approved at G4** |
| Testing strategy | [testing-strategy.md](testing-strategy.md) | 7 and 9 | **Approved at G4** |
| Phase 9 report, manual checklist, UAT scripts | [testing/phase9-review.md](testing/phase9-review.md) | 9 | Draft; G6 not ready |
| Implementation plan | [implementation-plan.md](implementation-plan.md) | 7 and 8 | **Approved at G4** |
| Alert rules and log events | [devops/alert-rules.md](devops/alert-rules.md) | 8 and 10 | Draft, with the M0 review |
| M0 foundation review (findings RV-PLAT-nn) | [modules/PLAT/review.md](modules/PLAT/review.md) | 8 | In review (G5) |
| DevOps and release | `devops/` | 10 to 12 | Planned |

Planned documents are created when their phase starts; no empty placeholders are kept.

## Rules of the road

1. **One fact, one place.** Each kind of fact has one home ([documentation-standards.md](process/documentation-standards.md)). Other documents link by ID; they do not copy.
2. **IDs are stable and never reused.** Requirements, rules, edge cases, criteria, questions, decisions, tasks and tests all have IDs, which is what makes traceability possible.
3. **Specs change before code changes.** A behaviour change goes through [change-control.md](process/change-control.md) first.
4. **Gates are explicit.** Work does not pass a gate with open critical findings ([gates.md](process/gates.md)).
5. **Docs and code move together.** A change that alters behaviour updates its spec, design and tests in the same change (part of the definition of done).
6. **Check before you share.** Run `python tools/check_docs.py` (add `--write` to regenerate the traceability matrix). It needs only Python 3.

## Reading order for a newcomer

1. [requirements/requirements.md](requirements/requirements.md) — what and why.
2. [requirements/open-questions.md](requirements/open-questions.md) — decision log with your answers.
3. [scope/module-breakdown.md](scope/module-breakdown.md) — how the work is split.
4. [process/gates.md](process/gates.md) — where the project stands.
