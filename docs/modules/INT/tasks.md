# INT — Interview Management: Tasks

| | |
|---|---|
| Phase | 6 |
| Status | v0.1, approved at G3 on 2026-12-16 |
| Version | v0.1 |
| Gate | G3 |
| Related | [design.md](design.md) · [tests.md](tests.md) |

| ID | Task | Implements: | Depends: | Test cases: | Status |
|---|---|---|---|---|---|
| T-INT-01 | Migrations: `interviewer`, `interview` with all constraints and indexes | FR-INT-01, BR-I-05, BR-I-06 | T-CAND-02 | TC-INT-01, TC-INT-02 | Todo |
| T-INT-02 | Interviewer operations and endpoints (list, create, rename, deactivate with future-interview list) | FR-INT-09, EC-SCH-10 | T-INT-01, T-AUTH-04, T-AUD-03 | TC-INT-14, TC-INT-15 | Todo |
| T-INT-03 | `createInterview`: validation, default assigned TA, past-date reason, effective end, exact-duplicate handling, idempotency | FR-INT-01, FR-INT-02, FR-TIME-01, BR-I-07 | T-INT-01, T-CAND-03, T-AUTH-07 | TC-INT-01, TC-INT-03, TC-INT-04, TC-INT-05 | Todo |
| T-INT-04 | `findOverlaps` and the `confirmation_required` flow; `POST /interviews/conflicts` | FR-INT-06, BR-I-04 | T-INT-03 | TC-INT-06, TC-INT-07 | Todo |
| T-INT-05 | `updateInterview` with the visit-aware field rules and recomputed effective end | FR-INT-03, FR-TIME-01 | T-INT-04 | TC-INT-08, TC-INT-09 | Todo |
| T-INT-06 | `cancelInterview` | FR-INT-04, BR-I-01 | T-INT-03 | TC-INT-10 | Todo |
| T-INT-07 | `rescheduleInterview` (linked records, one transaction) | FR-INT-05, BR-I-02 | T-INT-04 | TC-INT-11 | Todo |
| T-INT-08 | `delayInterview` (uses the `VisitStateReader` port; the VIS implementation is T-VIS-03) | BR-I-03, EC-SCH-01 | T-INT-04 | TC-INT-12 | Todo |
| T-INT-09 | `getForUpdate`, `setEffectiveEnd`, `getMany`, `listForDay` for other modules | FR-TIME-01 | T-INT-03 | TC-INT-13, TC-INT-16 | Todo |
| T-INT-10 | Candidate port: `repoint`; retention: `listPurgeable` and `purge`; erasure: `scrubNotes` | FR-CAND-04, FR-PRIV-03 | T-INT-03, T-CAND-07 | TC-INT-17, TC-INT-18 | Todo |
| T-INT-11 | UI: interview form with conflict confirmation, detail page with cancel, reschedule, delay; interviewer list | FR-INT-01 to 06, FR-INT-09 | T-INT-05 to T-INT-08 | TC-INT-19, TC-INT-20 | Todo |
