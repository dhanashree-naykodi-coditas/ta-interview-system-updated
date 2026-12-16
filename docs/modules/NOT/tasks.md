# NOT — Notification Management: Tasks

| | |
|---|---|
| Phase | 6 |
| Status | v0.1, approved at G3 on 2026-12-16 |
| Version | v0.1 |
| Gate | G3 |
| Related | [design.md](design.md) · [tests.md](tests.md) |

| ID | Task | Implements: | Depends: | Test cases: | Status |
|---|---|---|---|---|---|
| T-NOT-01 | Migrations: `push_subscription`, `alert`, `alert_delivery`, indexes and the unique alert key | FR-NOT-03, FR-NOT-07 | T-INT-01, T-VIS-01 | TC-NOT-04 | Done |
| T-NOT-02 | Subscription operations and endpoints; endpoint allow-list; re-binding; `UserLifecycleHandler` and logout removal | FR-NOT-11, EC-NOT-10, EC-NOT-14 | T-NOT-01, T-AUTH-08 | TC-NOT-13, TC-NOT-16 | Done |
| T-NOT-03 | Push sender: payload, `Topic`, `tag`, TTL, outcome mapping, against a local fake push service | FR-NOT-04, FR-NOT-06, BR-N-06 | T-NOT-01, T-SET-04 | TC-NOT-09, TC-NOT-15 | Done |
| T-NOT-04 | Alert creation from `TIME.scanOverruns`: recipients, modes, deliveries, `ON CONFLICT DO NOTHING` | FR-NOT-01, FR-NOT-03, FR-NOT-05 | T-NOT-01, T-TIME-03, T-AUTH-07 | TC-NOT-01, TC-NOT-02, TC-NOT-04, TC-NOT-05, TC-NOT-08 | Done |
| T-NOT-05 | Delivery processing: claim with `SKIP LOCKED`, pre-send re-check and resolve, retry schedule, final states, alert state recomputation | FR-NOT-06, FR-NOT-08, FR-NOT-07, BR-N-02 | T-NOT-03, T-NOT-04, T-VIS-03 | TC-NOT-09, TC-NOT-10, TC-NOT-11, TC-NOT-12 | Done |
| T-NOT-06 | Worker loop, heartbeat, start-up catch-up, graceful shutdown, `/readyz` check | FR-NOT-02, EC-NOT-02 | T-NOT-05 | TC-NOT-03, TC-NOT-10 | Done |
| T-NOT-07 | `listOpenAlerts`, `alertStatesFor`, `acknowledge`, `onVoided`, endpoints | FR-NOT-08, EC-NOT-17 | T-NOT-05 | TC-NOT-12, TC-NOT-18 | Partial (list and acknowledge; alertStatesFor in M5) |
| T-NOT-08 | `sendTest` with rate limit and audit | FR-NOT-13 | T-NOT-03 | TC-NOT-14 | Done |
| T-NOT-09 | Service worker and settings screen (opt-in, status, test, limit text, iOS note); web app manifest and icons (standalone display) so the app can be added to the Home Screen, which iOS requires for push (RV-G4-11) | FR-NOT-04, FR-NOT-11 | T-NOT-02, T-NOT-08 | TC-NOT-03, TC-NOT-13 | Partial (service worker and Alerts screen; no manifest, iOS unsupported) |
| T-NOT-10 | Retention `purge(tx, interviewIds)`; operator command `vapid generate` | FR-PRIV-03, NFR-SEC-03 | T-NOT-01, T-AUTH-09 | TC-NOT-19 | Partial (vapid generate; purge in M5) |
| T-NOT-11 | Real-browser verification procedure for staging (Chrome, Edge, Firefox, Safari where supported), independent of application logs | FR-NOT-04, AC-FR-NOT-04-1 | T-NOT-09 | TC-NOT-06, TC-NOT-07 | Todo |