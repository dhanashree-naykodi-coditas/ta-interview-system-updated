# AUD — Audit & Activity Logs: Tests

| | |
|---|---|
| Phase | 6 |
| Status | v0.1, approved at G3 on 2026-12-16 |
| Version | v0.1 |
| Gate | G3 |
| Related | [spec.md](spec.md) · [tasks.md](tasks.md) · [../../requirements/acceptance-criteria.md](../../requirements/acceptance-criteria.md) |

| ID | Scenario | Covers: | Level | Steps | Expected result |
|---|---|---|---|---|---|
| TC-AUD-01 | A state change writes an audit record | AC-FR-AUD-01-1 | integration | Perform a create through a module operation | One row with actor, action, target, before/after, timestamp, request id, written in the same transaction |
| TC-AUD-02 | Application role cannot change or delete audit rows | AC-FR-AUD-02-1 | database | As `ta_app`, run `UPDATE` and `DELETE` on `audit_record` | Both fail with a permission error; `INSERT` and `SELECT` succeed |
| TC-AUD-03 | Audit failure fails the action | AC-FR-AUD-01-1 | integration | Make `record` throw inside an operation | Operation returns 500, no business row remains (rolled back) |
| TC-AUD-04 | Forbidden fields never reach the log | AC-FR-AUD-03-1, EC-PRV-04 | unit | Log objects containing each field in the redaction list | Output contains `[redacted]` and none of the values |
| TC-AUD-05 | Every request log line has a request id and no query values | AC-FR-AUD-03-1 | integration | Call an endpoint with `?q=secret` | Log line has `requestId` and route pattern; `secret` absent |
| TC-AUD-06 | Audit filters work and order is newest first | AC-FR-AUD-04-1 | integration | Seed records; filter by actor, action, target, date range | Only matching rows, descending id, cursor returns the next page without overlap |
| TC-AUD-07 | Audit screen states | AC-FR-AUD-04-1 | UI | Open with data, with no match, with a server error | Table, empty message, error with retry; keyboard operable |
| TC-AUD-08 | Retention and scrub through the retention role | BR-P-03 | database | As `ta_retention`: purge rows older than cutoff; scrub a candidate's values | Only old rows removed; personal values replaced; `scrubbed_at` set; the scrub itself is audited |
| TC-AUD-09 | Unauthenticated audit request | EC-SEC-02 | API | `GET /audit` with no session | 401, no data |
| TC-AUD-10 | Each module audits its write operations | AC-FR-AUD-01-1 | integration (cross-module) | For every action in the catalogue, run the operation and look for the row | Every catalogue action is produced by exactly one operation; no write operation lacks one |

## Coverage check
All four FR have a test. The cross-module coverage check (TC-AUD-10) is executed in Phase 9 once all modules exist.
