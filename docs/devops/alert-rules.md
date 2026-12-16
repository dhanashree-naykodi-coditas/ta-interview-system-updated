# Alert rules and log events

| | |
|---|---|
| Phase | 8 (definitions written with the platform), 10 (wired to a monitoring service) |
| Status | v0.1, draft. Approval is with the M0 review (G5) |
| Related | [../architecture.md](../architecture.md) section 13 · [../modules/PLAT/tasks.md](../modules/PLAT/tasks.md) T-PLAT-08 · [../requirements/requirements.md](../requirements/requirements.md) NFR-OBS-01 |
| Covers | NFR-OBS-01, AC-NFR-OBS-01-1 |

These are the **definitions** the monitoring set-up must implement. The hosting and monitoring service are not chosen yet (OQ-30), so the rules are written against two portable signals: the health endpoints and the structured log events. Phase 10 turns them into real alerts. Until then `/readyz` is the one signal that is already testable.

## 1. Log events that exist today

Every log line is one JSON object with `level`, `time`, `service`, and, inside a request, `requestId` and `userId`. Personal data, passwords, tokens, cookies, push keys, photo bytes and bodies never appear (redacted, TC-PLAT-09).

| `event` | Level | From | Meaning |
|---|---|---|---|
| `server.started`, `server.stopping` | info | API | Process lifecycle |
| `http.request` | info | API | One per request: `method`, `route` (pattern, never the URL), `status`, `durationMs` |
| `http.unhandled_error` | error | API | A request failed unexpectedly; `err` has name, code and stack frames, not row data |
| `health.not_ready` | error | API | `/readyz` failed; `reason` is `worker_never_beat`, `worker_heartbeat_stale` or `database` |
| `health.clock_drift` | warn | API | Application and database clocks differ by more than 5 seconds; `driftMs` |
| `worker.started`, `worker.stopped` | info | Worker | Process lifecycle; `worker.started` lists the tasks |
| `worker.task_failed` | error | Worker | A task threw; `task` names it. The loop carries on |
| `worker.heartbeat_failed` | error | Worker | The heartbeat write failed (usually the database is down) |
| `event.subscriber_failed` | error | Either | A post-commit event subscriber threw; the action itself had already committed |

Events the later modules add, named now so the rules below can refer to them (NOT, TIME and PRIV define them in their own designs):

| `event` | From | Meaning |
|---|---|---|
| `notification.delivery_failed` | NOT | A push attempt failed; `attempt`, `status` |
| `notification.delivery_exhausted` | NOT | Retries used up; the alert will show only in the on-screen missed list |
| `notification.sent` | NOT | A push was accepted by the push service |
| `retention.run_completed` | PRIV | The daily purge finished; `purged` counts per table |
| `retention.run_failed` | PRIV | The purge failed |

## 2. Alert rules

| ID | Alert | Signal | Fires when | Severity | First response |
|---|---|---|---|---|---|
| AL-01 | Application not ready | `GET /readyz` from outside | non-200 for 2 minutes in a row | Critical during office hours, otherwise Warning | Read `health.not_ready.reason` in the log; follow the runbook for that reason |
| AL-02 | Worker not running | `health.not_ready` with `reason=worker_heartbeat_stale` or `worker_never_beat` | at least one in 2 minutes | Critical | Restart the worker; overrun alerts are not being sent while it is down |
| AL-03 | Database unreachable | `health.not_ready` with `reason=database`, or `worker.heartbeat_failed` | any, 2 minutes | Critical | Check the database host; the application returns "service unavailable" and writes nothing partial |
| AL-04 | Errors rising | `http.request` with `status>=500`, or `http.unhandled_error` | more than 5 in 5 minutes | High | Search the log by `requestId` |
| AL-05 | Worker task failing | `worker.task_failed` | same `task` fails 3 ticks in a row | High | Check the `err` frames for that task |
| AL-06 | Push deliveries failing | `notification.delivery_failed` | more than 3 in 10 minutes, or any `notification.delivery_exhausted` | High | Check the push service status and the VAPID configuration; TA are using the on-screen missed list meanwhile |
| AL-07 | Oldest pending alert too old | the `notification` table: oldest `pending` row's age | over 120 seconds (the target is 60) | High | Same as AL-02 or AL-06 |
| AL-08 | Retention not running | `retention.run_completed` | none in 26 hours, or any `retention.run_failed` | Medium | Run the retention job by hand; expired photos and history are being kept past their limit |
| AL-09 | Clock drift | `health.clock_drift` | any in 10 minutes | Medium | Fix time synchronisation on the application host; business time comes from the database, so this is a warning |
| AL-10 | Back-up not taken | the platform's backup report (Phase 10) | no successful backup in 26 hours | High | See the back-up runbook (RPO 24 hours, DEC-41) |
| AL-11 | Disk or connection exhaustion | platform metrics (Phase 10) | database disk over 80%, or pool waiting over 30 seconds | Medium | Scale or clean up before it becomes AL-03 |

## 3. Notes

- **Alerts about the alerting.** AL-01, AL-02 and AL-07 are the safety net for the whole notification feature. Because the product's job is to tell a person that an interview overran, a silent worker is the worst failure, so these three must reach a person who is awake during office hours.
- **Log-derived metrics.** AL-04 to AL-08 count log events. The monitoring service needs only to parse JSON lines; no metrics library is added to the application (ADR-0013 keeps dependencies minimal).
- **Testing.** AC-NFR-OBS-01-1 is tested in two parts: now, `/readyz` reports a stopped worker and an unreachable database (`apps/api/src/http/health.test.ts`); in staging (Phase 11), the alert for each failure actually arrives at the on-call destination (TC-PLAT-09).
