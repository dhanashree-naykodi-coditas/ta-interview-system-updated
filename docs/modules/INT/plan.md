# INT — Interview Management: Plan

| | |
|---|---|
| Phase | 6 |
| Status | v0.1, approved at G3 on 2026-12-16 |
| Version | v0.1 |
| Gate | G3 |
| Related | [spec.md](spec.md) · [design.md](design.md) · [tasks.md](tasks.md) · [tests.md](tests.md) |

## 1. Objectives
Own the schedule: interviewers, interviews and everything that changes a slot (create, edit, cancel, reschedule, delay), overlap warnings, and the one stored field the clock depends on, the effective end.

## 2. Scope
**In scope:** FR-INT-01 to FR-INT-06, FR-INT-09 and FR-TIME-01; the interviewer list; the interview and interviewer screens; `setEffectiveEnd` for EXT; the interview side of candidate merge and of retention.

**Out of scope:** check-in and check-out (CHK, VIS); extensions (EXT); the day view (DASH); alerts (TIME, NOT); calendar or ATS import (DEC-01); rooms.

## 3. Dependencies
| Depends on | For what | Contract |
|---|---|---|
| CAND | Candidate must exist and be usable | `CAND.get`, `getMany` |
| AUTH | Actor; active users for "assigned TA" | request context, `listActiveUsers` |
| AUD | Audit | `AUD.record` |
| SET | Duration bounds, time zone, late threshold | `SET.get` |
| Port (defined by INT) | Whether a visit exists, without importing VIS | `VisitStateReader`, implemented by VIS |
| Called by | EXT, CHK, VIS, TIME, DASH, PRIV, CAND (port) | `getForUpdate`, `setEffectiveEnd`, `findOverlaps`, `listForDay`, `repoint`, `listPurgeable`, `purge`, `scrubNotes` |

Open questions: none.

## 4. Approach
1. Interviewer list (simple, unblocks the form).
2. Interview table, constraints, create with duplicate and past-date rules.
3. Overlap detection, then the `confirmation_required` flow.
4. Edit, cancel, reschedule, delay (each locks the interview row first).
5. Operations for other modules (`getForUpdate`, `setEffectiveEnd`, `listForDay`).
6. Screens, then the merge and retention hooks.

## 5. Risks and mitigations
| Risk | Mitigation |
|---|---|
| Interview status stays minimal while "IN/OUT" is derived (ADR-0005), so every reader must join the visit | INT exposes `listForDay` and `getWithVisit` so other modules do not each write the join |
| Cancel racing a check-in | Both lock the interview row first; the second sees the other's result (EC-CON-01) |
| Delay semantics are underspecified in the brief | Clarified in the spec (MS-INT-06) and flagged for G3 confirmation |
| Overlap query cost | Indexes on `(interviewer_id, scheduled_start)` and `(candidate_id, scheduled_start)`; a day window keeps the scan tiny |

## 6. Size and order
Wave 1, size L. After CAND; VIS, CHK and EXT all need it.
