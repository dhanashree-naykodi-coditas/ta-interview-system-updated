# TIME — Interview Time Tracking: Specification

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
| FR-INT-07 | Should | MS-TIME-01: late minutes are measured from the scheduled start in force at check-in to the check-in time, in whole minutes; the flag shows when `lateMinutes > late_flag_minutes` (5). The effective end does not move. VIS stores `late_minutes` at check-in; TIME interprets it. |
| FR-INT-08 | Should | MS-TIME-02: `noCheckIn` is true when the stored status is `scheduled`, no non-voided visit exists and `now > effective_end`. It is computed, never stored, and the status stays Expected (DEC-22). |
| FR-TIME-02 | Must | MS-TIME-03: actual minutes = (check-out or `now`) − check-in, rounded down to whole minutes for display; the exact timestamps are always available. |
| FR-TIME-03 | Must | MS-TIME-04: overrun ⇔ open visit and `now > effective_end`, evaluated on the server with the database clock. The API returns `serverNow` with every facts response so the browser can show a countdown without trusting its own clock; decisions are never taken in the browser. |
| FR-OUT-05 | Should | MS-TIME-05: a visit is "still IN from an earlier day" when it is open and its interview's start is before the start of today in the office zone. There is no automatic check-out. |

## 2. Requirements supported
FR-DASH-05 and 06 (overrun highlight, remaining or over), FR-NOT-01 (what is due), FR-CHK-11, FR-TIME-04 (shared duration function).

## 3. Business rules applied
BR-T-01 to BR-T-06, BR-C-04, BR-I-08, BR-O-05, BR-N-01 (the rule for what counts as due).

## 4. Acceptance criteria
AC-FR-INT-07-1, AC-FR-INT-08-1, AC-FR-TIME-02-1, AC-FR-TIME-03-1, AC-FR-OUT-05-1.

## 5. Workflows
1. **Facts for rows:** DASH asks for facts for the interviews on screen → TIME reads interviews and visits, computes with one `now` → returns per-interview facts and `serverNow`.
2. **Scan (worker, every tick):** list open visits → read their interviews → pick those past their effective end that were checked in before it → return them to NOT.
3. **Stale banner:** open visits whose interview started before today (office zone) are listed.

## 6. Edge cases covered
EC-TIME-01 to EC-TIME-04, EC-OUT-01, EC-CHK-06 (late arrival), EC-SCH-08 (no-show flag), EC-NOT-02 (worker restart catch-up, with NOT).

## 7. Out of scope
Working-hours logic, multiple time zones (single office, DEC-12).

## 8. Open questions
None.
