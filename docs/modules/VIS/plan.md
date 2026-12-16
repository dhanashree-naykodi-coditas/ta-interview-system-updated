# VIS — Check-out & Visit History: Plan

| | |
|---|---|
| Phase | 6 |
| Status | v0.1, approved at G3 on 2026-12-16 |
| Version | v0.1 |
| Gate | G3 |
| Related | [spec.md](spec.md) · [design.md](design.md) · [tasks.md](tasks.md) · [tests.md](tests.md) |

## 1. Objectives
Own the visit: the one record that says a candidate was IN and later OUT, with server-clock times. Provide check-out, audited corrections, the history screens and the CSV export. It is the source of truth for the derived IN and OUT states.

## 2. Scope
**In scope:** FR-CHK-08, FR-CHK-09 (the visit record and its idempotency), FR-OUT-01 to FR-OUT-04, FR-HIST-01 to FR-HIST-04, FR-TIME-04; the `visit` and `visit_correction` tables; history and export screens.

**Out of scope:** the check-in flow and its warnings (CHK, which calls VIS to record the visit); photos (CHK); extensions (EXT); overrun detection and the stale-IN banner (TIME).

## 3. Dependencies
| Depends on | For what | Contract |
|---|---|---|
| INT | Lock the interview first; read interview data | `getForUpdate`, `getMany` |
| CAND | Candidate names in history | `getMany` |
| AUTH, AUD, SET | Actor, audit, thresholds | as usual |
| Port (defined by VIS) | Extension counts for history without depending on EXT | `ExtensionCountProvider`, implemented by EXT |
| Port (defined by VIS) | What must happen when a visit is voided: delete its photo (CHK), suppress its alerts (NOT) | `VisitLifecycleHandler.onVoided`, implemented by CHK and NOT |
| Port (defined by INT) | Visit existence for INT's rules | `VisitStateReader`, implemented by VIS |
| Called by | CHK, EXT, TIME, DASH, CAND (port), PRIV | `recordCheckIn`, `getOpenVisit`, `hasOpenVisit`, `listOpen`, `purge` |

Open questions: none.

## 4. Approach
1. Table and constraints first; the constraints carry the main guarantees.
2. `recordCheckIn` and `checkOut` with row locking and idempotency.
3. Corrections and void with the lifecycle port.
4. History query, then screens, then CSV export.

## 5. Risks and mitigations
| Risk | Mitigation |
|---|---|
| Two modules need to react to a void | A small port with registered handlers in the composition root; same transaction, so no half state |
| Extension counts needed in history, but EXT depends on VIS | Port instead of a cross-import (no cycle) |
| CSV opened in a spreadsheet executes formulas | Cell neutralisation tested with hostile values (EC-SEC-06) |
| Corrections undermine trust in history | Reason required, original kept in `visit_correction` and audit, shown in the UI |

## 6. Size and order
Wave 2, size L. After INT; CHK, EXT and TIME all need it.
