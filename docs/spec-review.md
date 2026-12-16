# Module Specification Review (gate G3)

| | |
|---|---|
| Phase | 6 — Module-wise Specification & Design |
| Status | v0.1, approved at G3 on 2026-12-16 (DEC-39). Self-review. **Not independent:** the reviewer is the author; the only other human reviewer is the project owner (DEC-37, DEC-38). |
| Reviewed | `docs/ui-design.md` and the five documents of each of the 12 modules in `docs/modules/<CODE>/`, plus `docs/modules/PLAT/` (platform tasks and tests) |
| Method | Checklist in §2, scripted checks by `tools/check_docs.py` (IDs, ownership, traceability), manual walk of every cross-module call against the build waves |
| Result | **0 critical, 0 high open.** Eight findings were fixed during the review (§4). Nine clarifications need your confirmation at G3 (§5). Four items are carried to G4. |

## 1. Outcome in numbers

| Check | Result |
|---|---|
| Functional requirements | 87 defined; each has exactly one owning module (ownership table in `module-breakdown.md`) |
| Must requirements with a task and with a test case | 68 of 68 and 68 of 68 (`tools/check_docs.py --strict`) |
| Non-functional requirements | 20 of 20 have a task and a test criterion in `modules/PLAT/` |
| Acceptance criteria | Every active acceptance criterion appears in the `Covers` cell of at least one test case (checked by the script) |
| Edge cases | Every active edge case is named in at least one module document (checked by the script; the owning module is the one listed in each `spec.md`) |
| Dependency order | No call goes to a later wave; upward needs use five explicit ports (§3) |
| Documents | `plan`, `spec`, `design`, `tasks`, `tests` for 12 modules, `ui-design.md`, PLAT `tasks` and `tests`; no `research.md` was needed |

## 2. Checklist

| Area | Question | Result |
|---|---|---|
| Completeness | Does each module cover every requirement, rule and edge case assigned to it? | Yes after fixes RV-SPEC-03 and RV-SPEC-04 |
| Consistency | Do names, endpoints, tables and rules agree across modules and with the G2 baseline? | Yes after fixes RV-SPEC-01, 02, 05, 06, 07 and the change request CR-002 |
| Testability | Is every acceptance criterion testable and tested, with expected results? | Yes; criteria with proposed numbers are marked ⚠ and confirmed at G4 |
| Traceability | Requirement → task → test is generated, not hand-kept | Yes (`traceability.md`, strict check passes) |
| Contracts | Are shared contracts SC-1 to SC-8 used as written? | Yes; refinements are listed in CR-002 |
| Concurrency and idempotency | Is each write path locked, constrained and replay-safe? | Yes: interview row lock first, constraints as backstop, platform idempotency (check-in, extension, create) |
| Security and privacy | Is data minimised, protected and purged? | Designed; review at G4 with the privacy items in §6 |
| UI, UX and accessibility | Are screens, states and rules defined? | Yes in `ui-design.md`; verification by tests and the G4 reviews |

## 3. Dependency check

Build waves: **0** AUD, SET, AUTH · **1** CAND, INT · **2** VIS, CHK, EXT · **3** TIME, NOT · **4** DASH, PRIV. A module may call only earlier waves, or earlier modules within its wave (VIS before CHK and EXT).

| Module | Calls (public functions only) |
|---|---|
| AUD | none |
| SET | AUD |
| AUTH | AUD, SET |
| CAND | AUD, SET, AUTH |
| INT | CAND, AUTH, AUD, SET |
| VIS | INT, CAND, AUTH, AUD, SET |
| CHK | CAND, INT, VIS, SET, AUTH, AUD |
| EXT | INT, VIS, SET, AUTH, AUD |
| TIME | INT, VIS, SET |
| NOT | TIME, INT, VIS, CAND, AUTH, SET, AUD |
| DASH | INT, CAND, VIS, EXT, TIME, NOT, SET, AUTH |
| PRIV | CHK, INT, EXT, NOT, VIS, CAND, AUD, AUTH, SET |

**Ports** are the only way a lower module reaches something in a higher one. Each is an interface owned by the lower module and implemented by the higher one; the composition root registers them. They are enforced by dependency-cruiser (T-PLAT-02, T-PLAT-09).

| Port | Defined by | Implemented by | Why |
|---|---|---|---|
| `CandidateReferenceHandler` | CAND | INT, VIS | Merge must re-point interviews and visits and know about open visits |
| `VisitStateReader` | INT | VIS | Edit, cancel, reschedule, delay and purge rules depend on whether a visit exists |
| `ExtensionCountProvider` | VIS | EXT | History shows extension counts without VIS depending on EXT |
| `VisitLifecycleHandler` | VIS | CHK, NOT | A voided check-in deletes its photo and suppresses its alerts in the same transaction |
| `UserLifecycleHandler` | AUTH | NOT | Deactivation deletes push subscriptions in the same transaction |

## 4. Findings and resolutions

Severity: Critical (blocks the gate), High (fix before the gate), Medium, Low. All findings here were found by me in my own drafts.

| ID | Severity | Finding | Resolution | Status |
|---|---|---|---|---|
| RV-SPEC-01 | High | INT needs to know whether a visit exists, but VIS depends on INT: a dependency cycle | Port `VisitStateReader` (INT defines, VIS implements); routes compose the interview-plus-visit view | Resolved |
| RV-SPEC-02 | High | AUTH needed NOT (delete subscriptions on deactivation and sign-out), but NOT depends on AUTH: a cycle | Port `UserLifecycleHandler`; the logout route passes the browser's push endpoint to NOT | Resolved |
| RV-SPEC-03 | Medium | FR-INT-07 and FR-INT-08 were written into the INT spec, but the module breakdown assigns them to TIME (two owners) | Moved to TIME; INT keeps them as "supported"; test and task references corrected | Resolved |
| RV-SPEC-04 | Medium | FR-PRIV-01 and FR-PRIV-02 (photo notice, photo security) belong to CHK in the breakdown but were missing from CHK's spec and tests | Added with their acceptance criteria, tasks T-CHK-10 and tests TC-CHK-18, 19 | Resolved |
| RV-SPEC-05 | Medium | Wrong business-rule references (BR-P-04 is withdrawn; BR-P-02 is not minimisation) in CHK and VIS | Corrected to BR-P-01 to BR-P-03 and NFR-PRIV-01 | Resolved |
| RV-SPEC-06 | Medium | Photo downscale size 1 280 px in CHK contradicted architecture §12 (640 px) | CHK aligned to 640 px | Resolved |
| RV-SPEC-07 | Medium | The G2 design describes the overrun scan as one SQL statement across several modules' tables. That breaks module ownership and the TIME/NOT split in the breakdown | TIME reads open visits and their interviews through INT and VIS, NOT inserts the alerts with the unique key; same guarantees, the open set is tiny. A parity test (T-TIME-06) keeps the rule in one place. Recorded in CR-002 | Resolved (CR-002 approved) |
| RV-SPEC-08 | Medium | AC-FR-PRIV-03-1 says photos on visits still IN are untouched; the draft photo purge deleted by age only | Purge keeps photos of open visits (`VIS.closedAmong`); test added to TC-CHK-12 and TC-PRIV-01 | Resolved |
| RV-SPEC-09 | Medium | Retention was specified as `purgeOlderThan(cutoff)` in four modules, which cannot respect foreign-key order or "open visits never purged" | Id-based purge driven by `INT.listPurgeable`, in a fixed order owned by PRIV | Resolved |
| RV-SPEC-10 | Medium | Non-functional requirements had no tasks or tests | `modules/PLAT/` holds platform tasks T-PLAT-01 to 15 and tests TC-PLAT-01 to 22 | Resolved |
| RV-SPEC-11 | Low | Status filter default was undefined, which affects whether cancelled rows show (EC-SCH-02) | Default "Active"; listed in §5 for confirmation | Resolved (C-07 confirmed) |
| RV-SPEC-12 | Low | "More than 5 minutes late" is ambiguous at 5 min 30 s | Whole minutes, floor; documented in MS-TIME-01 | Accepted |
| RV-SPEC-13 | Medium | Single human reviewer for specs and code (DEC-37): my self-review is not independent, so G3 and G5 rest on you alone | Accepted by you at DEC-37; I will keep findings and evidence visible so your review is easier | Carried (risk) |
| RV-SPEC-14 | Medium | Real Web Push cannot be proven by automated tests, and Safari and iOS behave differently | TC-NOT-06 and TC-NOT-07 are manual staging tests with an observer; the limit is stated to users | Carried to Phase 11 |
| RV-SPEC-15 | Medium | Photo notice wording and the legal basis for storing photos for 7 days are unreviewed (OQ-25); erasure and photo-access request handling is a proposal (OQ-27, OQ-28) | Design is conservative (notice, tick, encryption, 7-day expiry, audit); needs your accept or waive at G4 (DEC-38) | Carried to G4 |
| RV-SPEC-16 | Low | Brand fonts and logo files are not supplied; the design forbids hot-linking them | Listed in `ui-design.md` §11 | Open (before UI build) |
| RV-SPEC-17 | Low | Performance, availability and recovery numbers are proposals (OQ-05, OQ-24, OQ-29, OQ-34), marked ⚠ in the tests | Confirm at G4; tests do not change | Carried to G4 |

## 5. Clarifications that need your confirmation at G3

These are places where the requirement text allowed more than one reading. I chose one and wrote it down as an `MS-` item; none is applied silently. If you reject one, I change the spec before G3 closes.

| # | Item | What I chose | Where |
|---|---|---|---|
| C-01 | Duplicate candidate warning | Warns on same email or phone, and separately (lower confidence) on a similar name with no matching contact | MS-CAND-04 |
| C-02 | Editing an interview after check-in | Only notes, location, round and assigned TA can change; time and interviewer changes use delay or reschedule | MS-INT-04 |
| C-03 | Meaning of "delay" | Moves the scheduled start and effective end forward by N minutes (1 to 240) while IN, with a reason; extensions are unaffected | MS-INT-11 |
| C-04 | Corrections | A correction can set a corrected check-in time, set a corrected check-out time, reopen a mistaken check-out, or void a wrong check-in (which deletes the photo and suppresses alerts) | MS-VIS-07 |
| C-05 | History CSV | Contains name, interviewer, times, durations, extensions, late minutes and status; no email, phone or notes | MS-VIS-11 |
| C-06 | Cancelled interview and a candidate who arrives | No reinstatement in release 1; the TA schedules a new interview | MS-CHK-07 |
| C-07 | Dashboard default filter | "Active" (Expected, IN, OUT); cancelled and rescheduled rows appear under All, Cancelled or Rescheduled | MS-DASH-03 |
| C-08 | Branding | Use Coditas colours and fonts with accessible variants, self-hosted | `ui-design.md` §3 |
| C-09 | Refinements to the G2 baseline | The list in CR-002 (new ports, a few columns and endpoints, id-based retention, scan through ports) | `change-control.md` |

## 6. Carried to G4 (design and security review)

1. Legal review or waiver of photo storage and the notice text (RV-SPEC-15).
2. Confirmation of the proposed numbers (RV-SPEC-17).
3. Operator tool access and who holds it (RV-ARCH-06, Phase 10).
4. The independent-review gap (RV-SPEC-13): decide whether anyone besides you reviews security-sensitive designs (AUTH, CHK photos, NOT, PRIV).

## 7. Gate G3 readiness

| Gate condition | Status |
|---|---|
| Spec consistency per module | Met (findings RV-SPEC-01 to 10 fixed) |
| Test and edge-case coverage of the test plans | Met (strict traceability check passes; PLAT covers non-functional criteria) |
| Unresolved critical issues | None |
| Your approval | **Given 2026-12-16**, including §5 (DEC-39) |
