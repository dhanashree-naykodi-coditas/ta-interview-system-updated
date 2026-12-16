# TIME — Interview Time Tracking: Plan

| | |
|---|---|
| Phase | 6 |
| Status | v0.1, approved at G3 on 2026-12-16 |
| Version | v0.1 |
| Gate | G3 |
| Related | [spec.md](spec.md) · [design.md](design.md) · [tasks.md](tasks.md) · [tests.md](tests.md) |

## 1. Objectives
One place that answers every question that depends on "now": how long is left, is it overrun, was the candidate late, is it a possible no-show, is someone still IN from an earlier day, how long did the visit last. All on the server clock, never in the browser.

## 2. Scope
**In scope:** FR-TIME-02, FR-TIME-03, FR-INT-07, FR-INT-08, FR-OUT-05; the pure calculation functions, the facts read for rows, the overrun scan used by the worker, the stale-IN list.

**Out of scope:** storing anything (TIME owns no table); sending alerts (NOT); the stored effective end (INT) and extensions (EXT); the banners and the table (DASH).

## 3. Dependencies
| Depends on | For what | Contract |
|---|---|---|
| INT | Schedule and effective end | `INT.getMany` |
| VIS | Visit times | `VIS.visitsFor`, `VIS.listOpen` |
| SET | Late threshold, office time zone | `SET.get` |
| Shared code | Pure functions used by VIS history too | `packages/contracts/time.ts` |
| Called by | NOT (worker), DASH | `timeFacts`, `scanOverruns`, `staleOpenVisits` |

Open questions: OQ-24 (alert latency target) only sets the worker tick length (an environment value).

## 4. Approach
Write the pure functions with table-driven tests first (the clock is a parameter, so every edge case is a test row), then the readers around them, then the scan.

## 5. Risks and mitigations
| Risk | Mitigation |
|---|---|
| The rule exists twice (scan and display) and drifts | One function `isOverrun`; the scan uses it; contract tests run the same cases through both paths |
| Browser countdown mistaken for logic | The API returns `serverNow` and computed minutes; the UI only formats them |
| Worker restart or clock jump skips an overrun | The scan looks at database state, not at events, so it catches up on the next tick (EC-TIME-02) |
| Day boundary and time zone errors | Office-zone day computed in one function from SET; tested around midnight |

## 6. Size and order
Wave 3, size M. After INT, VIS and EXT; NOT and DASH depend on it.
