# PRIV — Privacy & Retention: Specification

| | |
|---|---|
| Phase | 6 |
| Status | v0.1, approved at G3 on 2026-12-16 |
| Version | v0.1 |
| Gate | G3 |
| Related | [plan.md](plan.md) · [design.md](design.md) · [tests.md](tests.md) |

## 1. Requirements owned
| ID | Priority | Module-specific clarification |
|---|---|---|
| FR-PRIV-03 | Must | MS-PRIV-01: a daily run at `retention_run_hour` (office zone, default 02:00) does, in order: expired photos of closed visits (7 days); interviews older than the history window (365 days) together with their extensions, alerts, deliveries, corrections and visits, never one with an open visit; candidates left with no interview and created before the cutoff; audit rows older than 365 days; expired sessions and idempotency records. MS-PRIV-02: the notification log is deleted with the interview it belongs to, so it also lasts one year from the interview (DEC-26). MS-PRIV-03: each run writes one `retention_run` row with counts per step and audits `retention.run`; photo expiry is audited per photo by CHK. |
| FR-PRIV-04 | Should | MS-PRIV-04 (process, proposal for OQ-27 and OQ-28, confirm before G4): an erasure or access request reaches the operator outside the application; the operator verifies the requester's identity by the organisation's own procedure, then runs `candidate erase --id ID --reason TEXT` or `candidate export --id ID`. **Erase** anonymises the candidate (name replaced by "Erased candidate", email and phone cleared), deletes their photos, clears notes on their interviews, and scrubs their personal values from audit records; visit times, durations and extension counts remain as anonymous statistics. **Export** prints the candidate's record, interviews, visits and extensions as JSON to the operator's terminal; photo bytes are not included (they live 7 days and are viewable in the app meanwhile). Both are audited (`operator.command`, `candidate.erased`). |

## 2. Requirements supported
FR-CHK-10 (photo expiry runs through CHK), FR-AUD-02 (audit purge through the restricted role), FR-AUTH-03 (expired sessions).

## 3. Business rules applied
BR-P-01 to BR-P-03, BR-A-02, BR-O-04 (corrected records keep their trail until purge).

## 4. Acceptance criteria
AC-FR-PRIV-03-1, AC-FR-PRIV-03-2, AC-FR-PRIV-04-1.

## 5. Workflows
1. **Daily run:** worker tick → "is it past the run hour and has no run completed today?" → take the advisory lock → run the steps in order in batches → record the run.
2. **Erasure:** operator command → one transaction → audited.
3. **Access export:** operator command → JSON to the terminal → audited.

## 6. Edge cases covered
EC-PRV-01, EC-PRV-02, EC-PRV-03 (backups: covered by the Phase 10 backup policy, checked there), EC-PRV-04 (with AUD).

## 7. Out of scope
A privacy screen in the application, automated handling of requests, consent management beyond the photo notice.

## 8. Open questions
OQ-25 (legal basis for photos) and OQ-27, OQ-28 stay open until G4; PRIV's behaviour does not change with the answers except possibly the periods in SET and the request procedure text.
