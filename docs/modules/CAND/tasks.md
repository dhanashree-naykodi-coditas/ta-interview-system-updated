# CAND — Candidate Management: Tasks

| | |
|---|---|
| Phase | 6 |
| Status | v0.1, approved at G3 on 2026-12-16 |
| Version | v0.1 |
| Gate | G3 |
| Related | [design.md](design.md) · [tests.md](tests.md) |

| ID | Task | Implements: | Depends: | Test cases: | Status |
|---|---|---|---|---|---|
| T-CAND-01 | Normalisation functions (email, phone, name key) with unit tests | FR-CAND-02, BR-D-01 | — | TC-CAND-02, TC-CAND-03 | Todo |
| T-CAND-02 | Migration: `candidate` table, constraints, `pg_trgm` extension and indexes | FR-CAND-01, BR-D-04 | T-AUD-02 | TC-CAND-01 | Todo |
| T-CAND-03 | `create`, `update`, `get`, `getMany` with validation and audit | FR-CAND-01, BR-A-01 | T-CAND-01, T-CAND-02, T-AUD-03 | TC-CAND-01, TC-CAND-10 | Todo |
| T-CAND-04 | `search` (email, phone, name) with masking | FR-CAND-02 | T-CAND-03 | TC-CAND-02, TC-CAND-03 | Todo |
| T-CAND-05 | `findDuplicates` and the `confirmation_required` flow | FR-CAND-03, BR-D-02 | T-CAND-03 | TC-CAND-04, TC-CAND-05, TC-CAND-06 | Todo |
| T-CAND-06 | Routes and contracts for the candidate endpoints | FR-CAND-01, FR-CAND-02, FR-CAND-03 | T-CAND-05, T-AUTH-04 | TC-CAND-11 | Todo |
| T-CAND-07 | `CandidateReferenceHandler` port and `merge` | FR-CAND-04, BR-D-03 | T-CAND-03 | TC-CAND-07, TC-CAND-08 | Todo |
| T-CAND-08 | `anonymise` and `purgeUnreferenced` for PRIV | FR-PRIV-03, FR-PRIV-04 | T-CAND-03 | TC-CAND-09 | Todo |
| T-CAND-09 | UI: candidate search, create form with duplicate panel, detail page, merge screen | FR-CAND-01 to 04 | T-CAND-06, T-CAND-07 | TC-CAND-12, TC-CAND-13 | Todo |
