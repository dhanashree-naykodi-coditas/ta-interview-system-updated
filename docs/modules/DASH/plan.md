# DASH — Dashboard: Plan

| | |
|---|---|
| Phase | 6 |
| Status | v0.1, approved at G3 on 2026-12-16 |
| Version | v0.1 |
| Gate | G3 |
| Related | [spec.md](spec.md) · [design.md](design.md) · [tasks.md](tasks.md) · [tests.md](tests.md) · [../../ui-design.md](../../ui-design.md) |

## 1. Objectives
The home screen: the day's interviews at a glance with status, time left or over, alert state and the right action on each row, kept fresh without reloads, usable on a desk and on a phone.

## 2. Scope
**In scope:** FR-DASH-01 to FR-DASH-11, FR-NOT-09, FR-NOT-12; the day-view endpoint and its read model; the dashboard screen, banners, filters, summary, polling, in-app overrun indicator and missed-alert list.

**Out of scope:** owning or changing any data (it only reads); the actions themselves (CHK, EXT, VIS, INT); the alert pipeline (NOT).

## 3. Dependencies
| Depends on | For what | Contract |
|---|---|---|
| INT | The day's interviews | `INT.listForDay` |
| CAND | Names, email, phone | `CAND.getMany` |
| VIS | Visits | `VIS.visitsFor` |
| EXT | Extension counts | `EXT.usedFor` |
| TIME | Flags and minutes, stale-IN list | `TIME.timeFacts`, `staleOpenVisits` |
| NOT | Open alerts, per-row alert state, subscription status | `NOT.listOpenAlerts`, `alertStatesFor`, `listMine` |
| SET, AUTH | Zone, poll interval; session | as usual |
| Called by | the browser only | |

Open questions: none.

## 4. Approach
1. The read model and endpoint with fixtures, so the UI can be built against a stable shape.
2. Table and cards with all states (loading, empty, error, stale).
3. Filters in the URL, summary counts, row actions through the existing dialogs.
4. Polling with ETag, banners, live announcements, title badge.
5. Responsive and accessibility pass at 360, 768 and 1280 px.

## 5. Risks and mitigations
| Risk | Mitigation |
|---|---|
| Stale data acted on | Every action is validated on the server; the row refreshes on any conflict (EC-CON-03) |
| Polling load grows with users | One cheap request per user every 10 s, ETag, paused when the tab is hidden; at 20 users about 2 requests a second |
| Highlight relies on colour only | Icon, word "Overrun" and border (ui-design §3); automated contrast and axe checks |
| Dashboard becomes a place for business rules | It only displays server-computed flags and `actions`; a review rule and tests forbid local decisions |

## 6. Size and order
Wave 4, size L. After TIME and NOT; the last user-facing module.
