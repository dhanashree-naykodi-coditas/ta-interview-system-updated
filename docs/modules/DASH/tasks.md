# DASH — Dashboard: Tasks

| | |
|---|---|
| Phase | 6 |
| Status | v0.1, approved at G3 on 2026-12-16 |
| Version | v0.1 |
| Gate | G3 |
| Related | [design.md](design.md) · [tests.md](tests.md) |

| ID | Task | Implements: | Depends: | Test cases: | Status |
|---|---|---|---|---|---|
| T-DASH-01 | Read model and `GET /dashboard/day` with filters, summary, `actions`, banners, ETag; contract and fixtures | FR-DASH-01, FR-DASH-02, FR-DASH-03, FR-DASH-04, FR-DASH-07, FR-DASH-09 | T-INT-09, T-TIME-02, T-EXT-05, T-NOT-07, T-CAND-03 | TC-DASH-01 to TC-DASH-06, TC-DASH-12 | Done |
| T-DASH-02 | Table and card layout, status badges, flags, empty, loading and error states | FR-DASH-02, FR-DASH-03, FR-DASH-10, FR-DASH-11 | T-DASH-01 | TC-DASH-09, TC-DASH-10, TC-DASH-11 | Done |
| T-DASH-03 | Overrun highlight, countdown with server offset, extension display | FR-DASH-05, FR-DASH-06 | T-DASH-02, T-TIME-05 | TC-DASH-07, TC-DASH-08 | Partial (overrun highlight and minutes over; no live countdown) |
| T-DASH-04 | Filters in the URL, summary counts as filters | FR-DASH-04, FR-DASH-07 | T-DASH-02 | TC-DASH-04, TC-DASH-05 | Done |
| T-DASH-05 | Polling with ETag, jitter, visibility pause, stale banner, recovery | FR-DASH-08 | T-DASH-01 | TC-DASH-13, TC-DASH-14 | Partial (polling, jitter, pause when hidden, stale banner; no ETag or 304) |
| T-DASH-06 | Live announcements, in-app overrun notice, title badge | FR-NOT-09, NFR-USE-02 | T-DASH-05 | TC-DASH-15 | Partial (title badge only; no live announcements) |
| T-DASH-07 | Open-alert banner with acknowledge, per-row alert state, push-not-enabled notice, stale-IN banner | FR-NOT-12, FR-OUT-05 | T-DASH-01, T-NOT-09 | TC-DASH-16, TC-DASH-17 | Partial (alert banner, acknowledge, push notice; no earlier-day banner) |
| T-DASH-08 | Row actions wired to the check-in, extend and check-out dialogs with refresh on success and on conflict | FR-DASH-09, EC-CON-03 | T-DASH-02, T-CHK-07, T-EXT-06, T-VIS-11 | TC-DASH-18 | Partial (extend and check out in dialogs; check in opens the interview page) |
| T-DASH-09 | Accessibility and responsive verification at 320, 360, 768 and 1280 px; axe in CI | FR-DASH-10, NFR-USE-02 | T-DASH-02 to T-DASH-08 | TC-DASH-10, TC-DASH-19 | Partial (axe in jsdom; not checked at four widths in a browser) |