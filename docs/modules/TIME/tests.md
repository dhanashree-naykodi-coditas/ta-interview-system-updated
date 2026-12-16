# TIME — Interview Time Tracking: Tests

| | |
|---|---|
| Phase | 6 |
| Status | v0.1, approved at G3 on 2026-12-16 |
| Version | v0.1 |
| Gate | G3 |
| Related | [spec.md](spec.md) · [tasks.md](tasks.md) · [../../requirements/acceptance-criteria.md](../../requirements/acceptance-criteria.md) |

All unit rows use a fake clock passed as the `now` argument.

| ID | Scenario | Covers: | Level | Steps | Expected result |
|---|---|---|---|---|---|
| TC-TIME-01 | Actual duration | AC-FR-TIME-02-1 | unit | Check-in 10:05, check-out 10:50; and still IN at 10:30 | 45 min; 25 min (uses `now`) |
| TC-TIME-02 | Overrun rule boundaries | AC-FR-TIME-03-1, BR-T-04 | unit | End 11:00; now 10:59:59, 11:00:00, 11:00:01; visit closed; interview cancelled | Overrun only for open visit and `now > end` (strict); never when closed or cancelled |
| TC-TIME-03 | Remaining and over minutes | FR-DASH-06 | unit | 10 min before end; 7 min after | 10 remaining; 7 over; rounding up |
| TC-TIME-04 | Late flag | AC-FR-INT-07-1, EC-CHK-06 | unit | Start 10:00; check in 10:12, 10:04, 10:05:59, 10:06 | 12 min late flagged; 4 not; 5 not (threshold is "more than 5"); 6 flagged; effective end unchanged in all cases |
| TC-TIME-05 | No-check-in flag | AC-FR-INT-08-1, EC-SCH-08 | unit | Scheduled, no visit, now after end; with a voided visit; with a visit | Flagged (status still Expected); voided counts as none; with a visit not flagged |
| TC-TIME-06 | Office day and midnight | EC-TIME-03, EC-TIME-04 | unit | 23:30 IST and 00:30 IST; a different zone setting; the day range | Each belongs to its own day; range bounds are exact; zone change moves the boundary |
| TC-TIME-07 | One clock per response | EC-TIME-01 | integration | Facts for ten interviews while the application server clock is shifted | All values use the database `now`; `serverNow` returned; no use of the app server clock |
| TC-TIME-08 | Scan finds due overruns only | AC-FR-TIME-03-1 | integration | Open visits: past end and checked in before it; past end and checked in after it; before end; closed | Only the first is returned (DEC-33) |
| TC-TIME-09 | Overrun is detected with the browser closed | AC-FR-TIME-03-1, EC-NOT-02 | integration (worker) | No client connected; pass the effective end; stop the worker across the end, restart | Server flags it on the next tick and the API and notification log show it; after restart it is found once |
| TC-TIME-10 | Stale IN banner | AC-FR-OUT-05-1, EC-OUT-01 | integration | Visit open since yesterday; open the dashboard today | Listed with hours open; no check-out happened |
| TC-TIME-11 | Client countdown uses the server offset | EC-TIME-01 | unit (UI) | Browser clock 10 minutes fast | Displayed remaining time matches the server's; no action is enabled or disabled by the local clock |

## Coverage check
All five acceptance criteria and EC-TIME-01 to 04 are covered. The same cases run through the pure functions and the scan (parity test T-TIME-06).
