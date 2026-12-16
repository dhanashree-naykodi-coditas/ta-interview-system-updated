# AUD — Audit & Activity Logs: Tasks

| | |
|---|---|
| Phase | 6 |
| Status | v0.1, approved at G3 on 2026-12-16 |
| Version | v0.1 |
| Gate | G3 |
| Related | [design.md](design.md) · [tests.md](tests.md) |

| ID | Task | Implements: | Depends: | Test cases: | Status |
|---|---|---|---|---|---|
| T-AUD-01 | Platform logger: pino setup, request id, redaction list, level policy | FR-AUD-03, BR-A-03 | — | TC-AUD-04, TC-AUD-05 | Done |
| T-AUD-02 | Migration for `audit_record`, sequence, grants for `ta_app` and `ta_retention` | FR-AUD-02, BR-A-02 | — | TC-AUD-02 | Done |
| T-AUD-03 | `AuditAction` catalogue type and `record(tx, event)` | FR-AUD-01, BR-A-01 | T-AUD-02 | TC-AUD-01, TC-AUD-03 | Done |
| T-AUD-04 | `search` with filters and cursor paging; `GET /audit` route and contract | FR-AUD-04 | T-AUD-03 | TC-AUD-06, TC-AUD-07 | Done |
| T-AUD-05 | `purgeOlderThan` and `scrubPersonalValues` for `ta_retention` | BR-P-03, FR-PRIV-03 | T-AUD-02 | TC-AUD-08 | Done |
| T-AUD-06 | Audit screen: filters, table, paging, empty and error states | FR-AUD-04 | T-AUD-04 | TC-AUD-07 | Done (M1): `AuditPage.tsx`; system fonts until the brand files arrive (RV-M1-11) |
