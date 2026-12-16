# VIS — Check-out & Visit History: Tasks

| | |
|---|---|
| Phase | 6 |
| Status | v0.1, approved at G3 on 2026-12-16; task statuses updated for M3 on 2026-12-16 |
| Version | v0.1 |
| Gate | G3 |
| Related | [design.md](design.md) · [tests.md](tests.md) |

| ID | Task | Implements: | Depends: | Test cases: | Status |
|---|---|---|---|---|---|
| T-VIS-01 | Migrations: `visit`, `visit_correction`, constraints and indexes | FR-CHK-09, BR-C-02, BR-C-07 | T-INT-01 | TC-VIS-01, TC-VIS-02 | Done |
| T-VIS-02 | `recordCheckIn` with lock, idempotent return, late minutes, constraint translation | FR-CHK-08, FR-CHK-09, BR-C-08 | T-VIS-01, T-INT-09 | TC-VIS-03, TC-VIS-04, TC-VIS-05, TC-VIS-06 | Done |
| T-VIS-03 | Reads: `getOpenVisit`, `hasOpenVisit`, `listOpen`, and the `VisitStateReader` implementation for INT | FR-CHK-09, FR-EXT-02 | T-VIS-01 | TC-VIS-07 | Done |
| T-VIS-04 | `checkOut` and `POST /interviews/{id}/check-out` | FR-OUT-01, FR-OUT-02, FR-OUT-03 | T-VIS-02 | TC-VIS-08, TC-VIS-09, TC-VIS-10 | Done |
| T-VIS-05 | `VisitLifecycleHandler` port, `ExtensionCountProvider` port, registration in the composition root | FR-TIME-04, FR-OUT-04 | T-VIS-01 | TC-VIS-11 | Done |
| T-VIS-06 | `correct` (check-in time, check-out time, reopen, void) and endpoint | FR-OUT-04, BR-O-04 | T-VIS-05, T-AUD-03 | TC-VIS-12, TC-VIS-13, TC-VIS-14 | Done |
| T-VIS-07 | `history` query and endpoints (global and per candidate) | FR-HIST-01, FR-HIST-02, FR-TIME-04 | T-VIS-05, T-CAND-03 | TC-VIS-15, TC-VIS-16 | Done |
| T-VIS-08 | CSV export with neutralisation, streaming and audit | FR-HIST-04 | T-VIS-07 | TC-VIS-17 | Done |
| T-VIS-09 | Read-only guarantee: route inventory shows no update or delete for visits | FR-HIST-03 | T-VIS-06 | TC-VIS-18 | Done |
| T-VIS-10 | CAND port `repoint` / `hasOpenVisit`; retention `purge(tx, interviewIds)` | FR-CAND-04, FR-PRIV-03 | T-VIS-01, T-CAND-07 | TC-VIS-19, TC-VIS-20 | Done |
| T-VIS-11 | UI: check-out button and confirm, correction dialog, history screens, export button | FR-OUT-01, FR-OUT-04, FR-HIST-01, FR-HIST-02, FR-HIST-04 | T-VIS-04, T-VIS-06, T-VIS-08 | TC-VIS-21 | Done |
