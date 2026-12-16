# M5 review: Dashboard and Privacy & Retention (DASH, PRIV)

| | |
|---|---|
| Phase | 8 (implementation), self-review for gate G5 |
| Status | In review. Approval is yours; I am the only author and reviewer (DEC-37), so this is a first pass and not an independent review |
| Date | 2026-12-16 |
| Scope | The essentials only, as you asked: the day view (`GET /dashboard/day`, the screen, filters, overrun highlight, open-alert banner, extend and check-out from the row) and the daily retention run. Erasure, access export and the runbook are not built (RV-M5-01) |
| Related | [tasks.md](tasks.md) · [tests.md](tests.md) · [../PRIV/tasks.md](../PRIV/tasks.md) · [../../process/change-control.md](../../process/change-control.md) (CR-007) |

## 1. Result

The dashboard shows each day's interviews with name, email, phone, interviewer, time, duration and status, highlights overruns in words as well as colour, and offers only the actions the server allows. The retention run removes expired photos, old closed interviews with everything that refers to them, unreferenced candidates, old audit rows, ended sessions and old idempotency keys, in that order, and never touches an interview whose candidate is still IN.

There is no Critical finding. The High finding (erasure and access export not built, RV-M5-01) and the retention-role read access (RV-M5-02) were fixed afterwards on `feature/priv-erasure-export` (CR-008); see the table.

## 2. What was checked

- 9 integration tests for the day read model against PostgreSQL (statuses, overrun with and without an extension, late and not arrived, filters and the summary, cancelled rows, another day and the office-zone default, actions at each stage, open alerts).
- 8 screen tests with an axe check, and the existing App tests moved to a valid empty day.
- 8 integration tests for retention on old and recent data: ordering, the open-visit case, the audit record, a repeat run, the dry run, the once-a-day schedule, a run already in progress, and what the retention role may not do.
- The whole API suite (619 tests) and web suite (149) pass. The full `npm run ci` result is in the closing message of the M5 turn.

## 3. Findings

| ID | Severity | Finding | Status |
|---|---|---|---|
| RV-M5-01 | High | **`candidate erase`, `candidate export` and the operator runbook (T-PRIV-04, 05, 07) are not built.** FR-PRIV-04 and DEC-42 say erasure and photo-access requests go through the operator tool. Without them a request cannot be fulfilled. Left out because you asked for the essentials only | Resolved on `feature/priv-erasure-export`: `candidate erase`, `candidate export`, `retention run` and a drafted runbook, with tests (privacy.test.ts, commands.test.ts) |
| RV-M5-02 | Medium | **The retention role can read candidate contact details.** `0005_candidate` grants it table-level `SELECT` on `candidate`, but PRIV design section 6 and the database design say it cannot. It cannot insert or update (tested). The fix is a column-level grant or a view, with a migration | Open |
| RV-M5-03 | Medium | The dashboard and retention screens and the worker were not run in a real browser or as a real process in this session; the tests use jsdom and the database | Open; check by hand |
| RV-M5-04 | Low | No `ETag` or `304`, no live announcements for screen readers, no earlier-day "still IN" banner, no live countdown (T-DASH-03, 05, 06, 07). The screen polls every `dashboard_poll_seconds` instead | Open |
| RV-M5-05 | Low | A retention dry run counts interviews only, one batch. The worker calls `retention.tick` with the worker host's clock, not the database's | Accepted |
| RV-M5-06 | Low | There is no operator command for a retention run yet; it runs from the worker daily after `retention_run_hour`. No last-success signal for monitoring (T-PRIV-06) | Open for Phase 10 |
| RV-M5-07 | Low | Alerts are deleted with their interviews, so `retention_notification_days` is not applied on its own | Accepted (same default, 365) |
| RV-M5-08 | Low | Dashboard timing (p95 400 ms, NFR-PERF-01) was not measured | Open; measure in Phase 9 |

## 4. Things worth knowing

- The dashboard does not decide anything: statuses, overrun and `actions` are computed on the server from VIS, TIME and EXT, and each write endpoint still checks again.
- Retention is skipped, with a warning in the worker log, when `DATABASE_URL_RETENTION` is not set.
- A run is claimed under a database lock and marked `running`; a second worker, or a second tick the same day, does nothing.
