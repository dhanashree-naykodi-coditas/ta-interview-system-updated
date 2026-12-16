# DASH — Dashboard: Tests

| | |
|---|---|
| Phase | 6 |
| Status | v0.1, approved at G3 on 2026-12-16 |
| Version | v0.1 |
| Gate | G3 |
| Related | [spec.md](spec.md) · [tasks.md](tasks.md) · [../../requirements/acceptance-criteria.md](../../requirements/acceptance-criteria.md) |

| ID | Scenario | Covers: | Level | Steps | Expected result |
|---|---|---|---|---|---|
| TC-DASH-01 | Day boundary in the office zone | AC-FR-DASH-01-1, EC-TIME-03 | integration | Interviews at 23:30 and 00:30 IST and on adjacent days; open with no date | Only today's interviews (office zone) listed; each on its own day |
| TC-DASH-02 | Row content | AC-FR-DASH-02-1 | API + UI | Any interview | Name, email, phone, interviewer, date, start–end, duration and status all present on the row and the card |
| TC-DASH-03 | Status labels | AC-FR-DASH-03-1, EC-SCH-02, EC-SCH-04 | integration + UI | Expected, IN, OUT, cancelled, rescheduled | Labels are exactly Expected, IN, OUT; cancelled and rescheduled are distinct, hidden under Active, shown under All; rescheduled shows the link; never counted as Expected |
| TC-DASH-04 | Combined filters survive reload | AC-FR-DASH-04-1 | UI | Select interviewer X and status IN; reload; use the back button | Only matching rows; filters restored from the URL; invalid URL values ignored |
| TC-DASH-05 | Summary counts match rows | AC-FR-DASH-07-1 | integration | Mixed day; with and without the status filter | Counts equal matching rows; counts do not change with the status filter; clicking a count sets the filter |
| TC-DASH-06 | Actions per state | AC-FR-DASH-09-1 | API + UI | Expected, IN with 0 and 2 extensions, OUT | Expected: Check in only; IN: Extend (until 2) and Check out; OUT: none; the UI never shows an action the server flagged false |
| TC-DASH-07 | Overrun highlight and extension | AC-FR-DASH-05-1, AC-FR-DASH-05-2 | UI | IN past its end; extend so the end is in the future | Row has icon, the word "Overrun", border and tint; contrast checked; after extension all disappear at the next refresh |
| TC-DASH-08 | Remaining and over time update | AC-FR-DASH-06-1, EC-TIME-01 | UI (fake timers) | IN row with a browser clock 10 minutes off; wait across polls | Shows server-based minutes; ticks between polls without reload; local clock never changes a decision |
| TC-DASH-09 | Required states | AC-FR-DASH-11-1 | UI | Loading, empty day, failed load, failed refresh after data | Skeleton after 300 ms; empty message with link; error with retry and request id; stale data is marked by the banner, not shown as current |
| TC-DASH-10 | Responsive widths | AC-FR-DASH-10-1 | UI (Playwright) | 360, 768 and 1280 px; also 320 px and 200 % zoom | No horizontal page scroll; table or cards as designed; every action reachable; targets at least 44 px on phones |
| TC-DASH-11 | Keyboard and screen reader basics | NFR-USE-02 | UI + axe | Tab through the page; axe scan; manual NVDA pass per release | Logical order, visible focus, labelled controls, table semantics, no axe violations |
| TC-DASH-12 | Payload privacy and caching | FR-DASH-02, EC-PRV-05 | API | Inspect response headers and body | `Cache-Control: private, no-cache`; no photo data or URL; no notes |
| TC-DASH-13 | Refresh within the interval | AC-FR-DASH-08-1 | e2e (two sessions) | User A checks a candidate in; user B's dashboard stays open | B's row updates within 15 s without reload; polling pauses when hidden and refreshes on return |
| TC-DASH-14 | Stalled updates banner and recovery | AC-FR-DASH-08-2, EC-NET-03 | UI (network blocked) | Block the API for 35 s, restore | Banner "Not updating since HH:MM" after three failures; data kept; banner clears on recovery |
| TC-DASH-15 | In-app overrun indicator | AC-FR-NOT-09-1 | UI | Keep the dashboard open while an interview crosses its end | Row highlight, live-region message, title badge, in addition to the push |
| TC-DASH-16 | Missed-alert list | AC-FR-NOT-12-1, EC-NOT-13 | integration + UI | Unacknowledged alert; open the dashboard; acknowledge | Listed in the banner with delivery state; each row shows its alert state (sent, failed, no subscribers, sent to all); acknowledging removes it |
| TC-DASH-17 | Stale-IN banner | AC-FR-OUT-05-1, EC-OUT-01 | integration + UI | Visit open since yesterday | Banner lists it; no automatic check-out |
| TC-DASH-18 | Stale row action | EC-CON-03, EC-NET-01 | e2e | Check in a candidate in session A; press Check in on the old row in B; also act while offline | B gets the server's message and the row refreshes; offline action shows an error and is not queued |
| TC-DASH-19 | Session expiry on the dashboard | EC-NET-06 | e2e | Leave the tab overnight; expire the session | Sign-in dialog keeps filters; date rolls over on refresh; no stale action succeeds |

## Coverage check
All 15 acceptance criteria are covered. Performance of the endpoint (NFR-PERF-01) is measured in Phase 9 with realistic volumes.
