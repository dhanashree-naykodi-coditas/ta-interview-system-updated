# Approval Gates

| | |
|---|---|
| Status | Draft v0.1 (Phase 4, in review) |
| Approver | You (project owner) at every gate. Other reviewers are open question OQ-42. |
| Rule | A gate does not open while a **Critical** finding is open. **High** findings need a fix or your explicit written acceptance. |

## 1. Severity scale (used in every review)

| Severity | Meaning | Effect |
|---|---|---|
| Critical | The system would be unsafe, unlawful, wrong in a core flow, or unbuildable as specified | Blocks the gate |
| High | Serious defect or risk | Resolve, or you accept it in writing |
| Medium | Real but contained | Resolve or carry to a named phase |
| Low | Minor | Note |
| Info | Observation | None |

## 2. Gates

| Gate | Name | Opens after | Reviews performed before it | Evidence presented | Status |
|---|---|---|---|---|---|
| G1 | Requirement approval | Phase 2 | Requirement completeness and consistency | `requirements/*` incl. `review.md` | **Approved 2026-12-15** |
| G2 | Architecture & technology approval | Phase 5 | Architecture and technical design; dependency choices; performance and scalability (design level) | `architecture.md`, `technology-stack.md`, `database-design.md`, `api-specification.md` (conventions), `security-design.md` (draft), ADRs | **Approved 2026-12-15** (deferred items in the log) |
| G3 | Module specification approval | Phase 6 | Spec consistency per module; test coverage and edge-case coverage of the test plans | Per-module `plan`, `spec`, `tasks`, `tests` | **Approved 2026-12-16** |
| G4 | Design & security review approval | Phase 6–7 | Database schema and API design; security and privacy (including the legal review of photo storage, OQ-25); UI design and responsiveness; UX and usability; accessibility | Per-module `design`, `security-design.md`, UI designs, review documents | **Approved 2026-12-16** |
| G5 | Code review & test completion | Phase 8 | Code quality and maintainability; static analysis; unit-test results; dependency and vulnerability scan | Reviewed code, test reports, scan reports | Not started |
| G6 | Integration & QA approval | Phase 9 | Integration, API, database, UI, end-to-end, regression, security, performance, failure-and-recovery tests | Test reports with traceability | Not started |
| G7 | UAT & release approval | Phase 10–11 | DevOps and deployment readiness; UAT; independent check of notification delivery | UAT sign-off, release notes, production-readiness checklist, DevOps handoff | Not started. **Release condition (DEC-40): legal or privacy check of photo storage recorded before production go-live** |
| G8 | Production deployment verification | Phase 12 | Smoke tests, core workflows, notification delivery, monitoring, rollback availability | Verification record | Not started |

Reviews are also done continuously, not only before a gate; findings are recorded in the module's or project's `review.md` with the severity scale above.

## 3. Entry rules

- **G2 onward** also require: the requirement-to-document traceability check passes (`tools/check_docs.py`), and every open question that the gate depends on is answered or explicitly deferred.
- **Implementation (Phase 8)** starts only after G3 and G4 for the module in question, and after you say so in chat.

## 4. Approval log

| Date | Gate / item | Decision | Notes |
|---|---|---|---|
| 2026-12-15 | Phase 1 discovery | Approved | Project treated as greenfield |
| 2026-12-15 | G1 | Approved | Requirements v0.3, including the push-only alert limit, the human-assisted photo reading and the interpretations in DEC-22, DEC-24, DEC-26 |
| 2026-12-15 | Phase 3 module breakdown | Approved | 12 modules in 5 waves |
| 2026-12-15 | Phase 4 documentation structure | Approved | Standards, process documents, templates, checker |
| 2026-12-15 | G2 | Approved | architecture, technology stack, database, API, security design, ADR-0002 to 0014 (Accepted). Decisions DEC-31 to DEC-34; CR-001 |
| 2026-12-15 | G2 deferred items | Recorded | Not confirmed by you; my proposals stand until answered. Numbers (OQ-05, 24, 29, 34) and the legal review of photos (OQ-25), erasure and photo access (OQ-27, OQ-28): before G4. Git host/CI (OQ-40): before G3. Answered later the same day: devices, accessibility, reviewers and sign-offs (DEC-35 to DEC-38; you are the only reviewer and signer). Hosting (OQ-30): before Phase 10. |
| 2026-12-16 | Phase 6 | Drafted | Wave-ordered module documents, ui-design.md, PLAT tasks and tests, spec-review.md |
| 2026-12-16 | G3 | Approved | 12 module document sets, ui-design.md, PLAT; clarifications C-01 to C-09 (DEC-39); CR-002. Design, UX, accessibility and security reviews remain for G4. Carried to G4: photo legal basis (OQ-25), proposed numbers, single-reviewer risk (RV-SPEC-13), erasure and access handling (OQ-27, OQ-28) |
| 2026-12-16 | Phase 7 | Drafted | Reviews, dependency audit, testing strategy, implementation plan; 21 findings (0 Critical, 1 High, 11 Medium, 9 Low); 12 fixed in the documents |
| 2026-12-16 | G4 decisions D-1 to D-8 | Decided | DEC-40 to DEC-46: photo risk accepted with a go-live legal check; numbers, request handling, lockout and no-MFA, TypeScript 6.0.3 and test tools approved; no iOS users; hosting, CI and backups before M3. G4 approval itself pending |
| 2026-12-16 | G4 | Approved | Database, API, security and privacy, UI/UX/accessibility, performance, dependency, test and DevOps-readiness reviews (`g4-review.md`), `testing-strategy.md`, `implementation-plan.md`; DEC-40 to DEC-46. Conditions: legal check of photo storage before production go-live (DEC-40); hosting, CI host and backup targets before milestone M3 (DEC-46). Implementation starts only on your instruction in chat |
| 2026-12-16 | M0 (foundation) as G5 | Approved | You approved M0 and asked for M1 to start. Committed on `feature/plat-foundation`; tag `gate-G5-M0`. Container image built and scanned with Trivy: 0 findings after the fix |
| 2026-12-16 | M1 (AUD, SET, AUTH) | Approved as G5 and committed on `feature/m1-aud-set-auth`; tag `gate-G5-M1` | 406 tests in 41 files; `npm run ci` passes on a clean run, but a test worker crashes in about one run in five on this machine (RV-M1-03). Screens built and checked in a real browser; API serves the web app (T-PLAT-16); image `ta-interview:m1` scanned, 0 findings. Findings RV-M1-01 to 15 in `modules/AUTH/review.md`. Not committed |
| 2026-12-16 | M2 (CAND, INT) | Approved as G5 and committed on `feature/m2-cand-int`; tag `gate-G5-M2` | 562 tests in 50 files; `npm run ci` passes all 10 steps on the final run (one earlier run had an unlabelled test-step error that I could not reproduce, RV-M2-06). Review: [modules/CAND/review.md](../modules/CAND/review.md). No Critical or High findings; three Medium (RV-M2-01 to 03). Not committed. | You |
| 2026-12-16 | Hosting, CI and backups (DEC-47 to 49) | Recorded | Local-only for now; GitHub without CI; local backup documented. Not blockers for M3. **Production hosting, HTTPS on a real host, backup and recovery targets, and a CI pipeline must be decided before G6 (integration and QA on a real environment) and G7 (release).** |
| 2026-12-16 | M3 (VIS, CHK, EXT) | Approved as G5 and committed on `feature/m3-vis-chk-ext`; tag `gate-G5-M3` | 708 tests in 64 files; `npm run ci` passes all 10 steps on the final run (the intermittent worker crash recurred; test pool switched to threads, RV-M3-07). Real-browser check done except the camera (the pane blocks it). Four Medium findings (RV-M3-01, 03, 04, 07), none Critical or High. See `modules/VIS/review.md`; CR-005 |
| 2026-12-16 | M4 (TIME, NOT) | Approved as G5 and committed on `feature/m4-time-not`; tag `gate-G5-M4` | 771 tests in 70 files; `npm run ci` 10 of 10; essentials only; real push and a live worker run still to verify by hand (RV-M4-01, 02) |
| 2026-12-16 | M5 (DASH, PRIV) | Approved as G5 and committed on `feature/m5-dash-priv`; tag `gate-G5-M5` | 798 tests in 73 files; `npm run ci` 10 of 10 on the second run (first run's test step failed, cause not captured); essentials only; erasure, export and runbook (RV-M5-01, High) must be built before go-live |
| 2026-12-16 | M5b (PRIV erasure, export, retention run) | Approved as G5 and committed on `feature/priv-erasure-export`; tag `gate-G5-M5b` | 810 tests in 75 files; `npm run ci` 10 of 10; closes RV-M5-01 and RV-M5-02; commands not run from the real CLI; runbook is a draft |

