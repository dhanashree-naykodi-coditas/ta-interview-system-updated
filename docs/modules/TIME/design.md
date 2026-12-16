# TIME — Interview Time Tracking: Design

| | |
|---|---|
| Phase | 6 |
| Status | v0.1, approved at G3 on 2026-12-16 and at G4 on 2026-12-16 (design review) |
| Version | v0.1 |
| Gate | G4 |
| Related | [spec.md](spec.md) · [../../architecture.md](../../architecture.md) §9 · ADR-0004 · ADR-0007 |

> Single home for TIME's operations and calculations. TIME owns no tables and no endpoints; DASH and NOT expose what TIME computes.

## 1. Overview and boundaries
TIME reads INT and VIS through their public functions and computes derived facts. It writes nothing. It publishes one wake-up event.

## 2. Pure functions (`packages/contracts/time.ts`)
Shared by the server, the worker and VIS history so the rule exists once. Every function takes `now` as an argument; none reads a clock.

| Function | Definition |
|---|---|
| `actualMinutes(visit, now)` | `floor(((visit.checkedOutAt ?? now) − visit.checkedInAt) / 60 s)` |
| `isOverrun(interview, visit, now)` | `visit` open and not voided, interview `scheduled`, `now > interview.effectiveEnd` |
| `overrunMinutes(...)` | If overrun, `ceil((now − effectiveEnd) / 60 s)` else 0 |
| `remainingMinutes(...)` | If open and not overrun, `ceil((effectiveEnd − now) / 60 s)` |
| `lateMinutes(interview, checkedInAt)` | `max(0, floor((checkedInAt − scheduledStart)/60 s))` (VIS calls this at check-in) |
| `isLate(visit, threshold)` | `visit.lateMinutes > threshold` |
| `isNoCheckIn(interview, visit, now)` | `scheduled`, no non-voided visit, `now > effectiveEnd` |
| `isDueForAlert(interview, visit, now)` | `isOverrun` and `visit.checkedInAt < interview.effectiveEnd` (BR-N-01 as amended by CR-001). |
| `officeDay(instant, zone)` and `dayRange(date, zone)` | Office-zone calendar day and its UTC bounds (BR-T-06), using `Intl.DateTimeFormat` with the zone name |

## 3. Operations
| Operation | Behaviour |
|---|---|
| `timeFacts(interviewIds, now?)` | Loads `INT.getMany` and `VIS.visitsFor`, takes one `now` from the database for the whole call, returns for each interview `{ state, overrun, overrunMinutes, remainingMinutes, late, lateMinutes, noCheckIn, actualMinutes }` plus `serverNow`. Used by DASH. |
| `scanOverruns(now)` | `VIS.listOpen()` (the open set is small, at most a few dozen) → `INT.getMany(interviewIds)` → keep those with `isDueForAlert` → returns `[{ visitId, interviewId, effectiveEnd, assignedTaId }]`. Called by NOT inside the worker tick. Reads database state only, so a restart or missed tick is recovered on the next run (EC-TIME-02). Raises `overrun.detected` for new items (wake-up only; NOT does not rely on it). |
| `staleOpenVisits(now)` | `VIS.listOpen()` joined with interviews whose start is before `dayRange(today).from`; returns visit, interview, candidate id and hours open. Used by DASH for the banner (FR-OUT-05). |

## 4. Browser behaviour
The facts response carries `serverNow`. The UI computes `offset = serverNow − Date.now()` once per response and uses `Date.now() + offset` only to tick a displayed countdown between polls. It never decides, hides or enables an action from the local clock (EC-TIME-01). The next poll replaces the displayed values.

## 5. Events
`overrun.detected { interviewId, visitId, effectiveEnd }`, a wake-up for DASH.

## 6. Errors, security, performance
No errors of its own; a failure to read INT or VIS surfaces as the caller's error. No personal data is handled beyond ids. `timeFacts` for one day's rows is two indexed queries; `scanOverruns` is two small queries per tick (target < 20 ms).

## 7. Alternatives considered
Storing `overrun` as a flag on the visit (updated by the worker; stale between ticks and a second source of truth); doing the scan as one SQL statement across `visit`, `interview` and `alert` (architecture §9 allows it as a performance shortcut, but the port-based version keeps module ownership and the open set is tiny, so it is chosen here; if profiling ever disagrees it is a design change with an ADR note).
