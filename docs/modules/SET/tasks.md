# SET — Settings & Configuration: Tasks

| | |
|---|---|
| Phase | 6 |
| Status | v0.1, approved at G3 on 2026-12-16 |
| Version | v0.1 |
| Gate | G3 |
| Related | [design.md](design.md) · [tests.md](tests.md) |

| ID | Task | Implements: | Depends: | Test cases: | Status |
|---|---|---|---|---|---|
| T-SET-01 | Constants in `packages/contracts` and the read-only constants contract | FR-SET-02, BR-E-01, BR-E-02 | — | TC-SET-02 | Done |
| T-SET-02 | Environment schema and `loadEnv` with fail-fast and name-only errors | NFR-SEC-03, FR-SET-03 | — | TC-SET-03 | Done |
| T-SET-03 | Migration for `setting`; per-key schemas and defaults | FR-SET-01 | T-AUD-02 | TC-SET-01, TC-SET-04 | Done |
| T-SET-04 | `get`, `getAll` with 60-second cache; `set` with audit | FR-SET-01, FR-SET-03, BR-T-01 | T-SET-03, T-AUD-03 | TC-SET-01, TC-SET-05 | Done |
| T-SET-05 | `GET /settings/public` route and contract | FR-SET-01, FR-SET-02 | T-SET-04 | TC-SET-06 | Done |
| T-SET-06 | Operator commands `setting set` and `setting list` (uses the CLI harness from AUTH) | FR-SET-03, FR-AUTH-07 | T-SET-04, T-AUTH-09 | TC-SET-05 | Done |
