# PRIV — Privacy & Retention: Tasks

| | |
|---|---|
| Phase | 6 |
| Status | v0.1, approved at G3 on 2026-12-16 |
| Version | v0.1 |
| Gate | G3 |
| Related | [design.md](design.md) · [tests.md](tests.md) |

| ID | Task | Implements: | Depends: | Test cases: | Status |
|---|---|---|---|---|---|
| T-PRIV-01 | Migration for `retention_run`; retention database role and grants verified | FR-PRIV-03 | T-AUD-02 | TC-PRIV-06 | Done |
| T-PRIV-02 | Run skeleton: schedule check, advisory lock, batching, time budget, `retention_run` record, `--dry-run` | FR-PRIV-03 | T-PRIV-01, T-SET-04 | TC-PRIV-01, TC-PRIV-02, TC-PRIV-05 | Done |
| T-PRIV-03 | Steps in dependency order using the owners' operations (photos, interview batches, candidates, audit, sessions) | FR-PRIV-03, EC-PRV-02 | T-PRIV-02, T-CHK-06, T-INT-10, T-EXT-05, T-NOT-10, T-VIS-10, T-CAND-08, T-AUD-05, T-AUTH-03 | TC-PRIV-01, TC-PRIV-03, TC-PRIV-04 | Done |
| T-PRIV-04 | Erasure command with the checklist and the audit scrub | FR-PRIV-04, EC-PRV-01 | T-PRIV-03, T-AUTH-09 | TC-PRIV-07, TC-PRIV-08 | Done |
| T-PRIV-05 | Access export command | FR-PRIV-04 | T-AUTH-09 | TC-PRIV-09 | Done |
| T-PRIV-06 | Worker hook and last-success monitoring signal | FR-PRIV-03 | T-PRIV-02, T-NOT-06 | TC-PRIV-02, TC-PRIV-10 | Partial (worker hook; no last-success monitoring signal) |
| T-PRIV-07 | Operator runbook for erasure and access requests (text for the DevOps and privacy handoff) | FR-PRIV-04 | T-PRIV-04, T-PRIV-05 | TC-PRIV-11 | Partial (runbook drafted; the organisation fills in identity checks and deadlines) |