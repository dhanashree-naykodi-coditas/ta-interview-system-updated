# EXT — Time Extension: Tasks

| | |
|---|---|
| Phase | 6 |
| Status | v0.1, approved at G3 on 2026-12-16; task statuses updated for M3 on 2026-12-16 |
| Version | v0.1 |
| Gate | G3 |
| Related | [design.md](design.md) · [tests.md](tests.md) |

| ID | Task | Implements: | Depends: | Test cases: | Status |
|---|---|---|---|---|---|
| T-EXT-01 | Migration: `extension` with unique and check constraints | FR-EXT-03, FR-EXT-04 | T-INT-01 | TC-EXT-01 | Done |
| T-EXT-02 | `grantExtension`: lock, state checks, limit, new end calculation, insert, `setEffectiveEnd`, audit | FR-EXT-01, FR-EXT-02, FR-EXT-03, FR-EXT-05, BR-E-07 | T-EXT-01, T-INT-09, T-VIS-03, T-AUD-03 | TC-EXT-02, TC-EXT-03, TC-EXT-04, TC-EXT-05, TC-EXT-09 | Done |
| T-EXT-03 | Overlap check for the newly occupied time with the confirmation flow | FR-EXT-06, BR-E-08 | T-EXT-02, T-INT-04 | TC-EXT-06 | Done |
| T-EXT-04 | Endpoint with required `Idempotency-Key` and platform idempotency integration | FR-EXT-04, BR-E-05 | T-EXT-02 | TC-EXT-07, TC-EXT-08 | Done |
| T-EXT-05 | `countFor`, `usedFor`, retention `purge(tx, interviewIds)`; register the VIS port | FR-TIME-04, FR-PRIV-03 | T-EXT-01 | TC-EXT-10 | Done |
| T-EXT-06 | UI: Extend dialog, remaining count, disabled state with reason | FR-EXT-01, FR-EXT-03 | T-EXT-04 | TC-EXT-11 | Done |
| T-EXT-07 | Pre-send alert interaction test (with NOT, run in Phase 9 once NOT exists) | FR-EXT-06 | T-EXT-02, T-NOT-05 | TC-EXT-12 | Todo (needs NOT, M4) |
