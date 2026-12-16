# AUD — Audit & Activity Logs: Specification

| | |
|---|---|
| Phase | 6 |
| Status | v0.1, approved at G3 on 2026-12-16 |
| Version | v0.1 |
| Gate | G3 |
| Related | [plan.md](plan.md) · [design.md](design.md) · [tests.md](tests.md) |

> This file lists IDs and adds clarification. It does not copy requirement text.

## 1. Requirements owned
| ID | Priority | Module-specific clarification |
|---|---|---|
| FR-AUD-01 | Must | MS-AUD-01: the list of audited actions is BR-A-01; the concrete action names are the catalogue in design §3. MS-AUD-02: an audit write failure fails the business action (same transaction). |
| FR-AUD-02 | Must | MS-AUD-03: append-only is enforced by database grants for the application role, not by code alone. |
| FR-AUD-03 | Must | MS-AUD-04: the redaction list in design §5 is part of the contract and is tested. |
| FR-AUD-04 | Should | MS-AUD-05: filters are actor, action, target type and id, date range; newest first; reading the audit log is written to the application log, not to the audit log itself. |

## 2. Requirements supported
| ID | Owner | Contribution |
|---|---|---|
| FR-INT-03, FR-OUT-04, FR-HIST-04, FR-PRIV-04, FR-AUTH-07, FR-SET-03 | various | Their audit requirements are met by calling `AUD.record` |
| NFR-OBS-01 | platform | Log format and request correlation |

## 3. Business rules applied
BR-A-01, BR-A-02, BR-A-03, BR-P-03 (audit retention one year).

## 4. Acceptance criteria
AC-FR-AUD-01-1, AC-FR-AUD-02-1, AC-FR-AUD-03-1, AC-FR-AUD-04-1.

## 5. Workflows
1. **Record:** a module finishes its change inside a transaction → calls `AUD.record(tx, event)` → row inserted → transaction commits. If the insert fails the transaction rolls back and the caller returns a generic 500.
2. **Browse:** a TA user opens the audit screen → filters → server returns a page of records and a cursor.
3. **Operator and system actors:** operator commands and worker actions record with actor type `operator` or `system`.

## 6. Edge cases covered
EC-PRV-04 (personal data in logs), EC-SEC-02 (unauthenticated request: logged, 401, nothing disclosed).

## 7. Out of scope
Retention deletion logic (PRIV), hash chaining (OQ-34).

## 8. Open questions
OQ-34 only for tamper evidence; no other.
