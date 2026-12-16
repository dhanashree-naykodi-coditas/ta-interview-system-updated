# TIME — Interview Time Tracking: Tasks

| | |
|---|---|
| Phase | 6 |
| Status | v0.1, approved at G3 on 2026-12-16 |
| Version | v0.1 |
| Gate | G3 |
| Related | [design.md](design.md) · [tests.md](tests.md) |

| ID | Task | Implements: | Depends: | Test cases: | Status |
|---|---|---|---|---|---|
| T-TIME-01 | Pure functions in `packages/contracts/time.ts` with table-driven tests (overrun, remaining, late, no check-in, actual duration, due for alert, office day) | FR-TIME-02, FR-TIME-03, FR-INT-07, FR-INT-08, BR-T-04, BR-T-05, BR-T-06 | — | TC-TIME-01 to TC-TIME-06 | Done |
| T-TIME-02 | `timeFacts` with one database `now` per call | FR-TIME-03, FR-DASH-06 | T-TIME-01, T-INT-09, T-VIS-03 | TC-TIME-07 | Deferred to M5 (DASH) |
| T-TIME-03 | `scanOverruns` and the `overrun.detected` event | FR-TIME-03, BR-N-01 | T-TIME-01, T-VIS-03, T-INT-09 | TC-TIME-08, TC-TIME-09 | Done |
| T-TIME-04 | `staleOpenVisits` | FR-OUT-05, BR-O-05 | T-TIME-01, T-VIS-03 | TC-TIME-10 | Deferred to M5 |
| T-TIME-05 | Client helper: server-offset countdown formatting (no decisions) | FR-DASH-06, EC-TIME-01 | T-TIME-02 | TC-TIME-11 | Deferred to M5 (DASH) |
| T-TIME-06 | Parity test: the scan and `isDueForAlert` agree on a table of cases | FR-TIME-03, BR-N-01 | T-TIME-03 | TC-TIME-09 | Done |