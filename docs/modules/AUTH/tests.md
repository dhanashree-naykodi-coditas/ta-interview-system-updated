# AUTH — Authentication & Access: Tests

| | |
|---|---|
| Phase | 6 |
| Status | v0.1, approved at G3 on 2026-12-16 |
| Version | v0.1 |
| Gate | G3 |
| Related | [spec.md](spec.md) · [tasks.md](tasks.md) · [../../requirements/acceptance-criteria.md](../../requirements/acceptance-criteria.md) |

| ID | Scenario | Covers: | Level | Steps | Expected result |
|---|---|---|---|---|---|
| TC-AUTH-01 | Route inventory | AC-FR-AUTH-01-1, EC-SEC-02 | integration | Enumerate all registered routes; call each non-public one with no cookie | Every one answers 401; only `/healthz`, `/readyz`, `/auth/login` are public |
| TC-AUTH-02 | One role | AC-FR-AUTH-02-1 | API | Two different users call the same set of in-app endpoints | Same outcomes; no endpoint inspects a role |
| TC-AUTH-03 | Operator tasks absent from API | AC-FR-AUTH-02-2 | API | Search routes for create-user, reset-password, erase | None exist |
| TC-AUTH-04 | Schema and uniqueness | AC-FR-AUTH-04-1 | database | Insert two usernames differing only by case | Second rejected |
| TC-AUTH-05 | Idle and absolute expiry | AC-FR-AUTH-03-1 | integration (fake clock) | Advance 61 minutes with no user request; advance 12 hours with activity | First: 401; second: 401 at 12 h regardless of activity |
| TC-AUTH-06 | Polling does not extend, user action does | AC-FR-AUTH-03-1 | integration (fake clock) | Poll with `X-Background-Poll: 1` for 2 hours; then a normal request at 50 minutes in another session | Polled session expires after 60 min idle; the normal request extends |
| TC-AUTH-07 | Password policy | AC-FR-AUTH-06-1 | unit | 11 chars; 129 chars; common password; username; current password; valid 12-char | First five rejected with specific reasons; last accepted |
| TC-AUTH-08 | Hash format and verification | AC-FR-AUTH-06-1 | unit | Hash, verify right and wrong, rehash outdated parameters | PHC string with the documented parameters; wrong fails; rehash upgrades |
| TC-AUTH-09 | Lockout | AC-FR-AUTH-05-1, EC-SEC-03 | integration | 5 wrong passwords then the right one; wait 15 minutes (fake clock); try again | Locked at 5; right password refused while locked and lock not extended; works after 15 min; `auth.locked` audited |
| TC-AUTH-10 | Generic failure and timing | AC-FR-AUTH-05-1 | integration | Wrong password, unknown user, locked user | Identical status, body and (within tolerance) response time |
| TC-AUTH-11 | Session cookie attributes and new token per sign-in | AC-FR-AUTH-03-1 | API | Sign in twice | `__Host-` cookie with `HttpOnly; Secure; SameSite=Strict`; different token each time; only hash stored |
| TC-AUTH-12 | Forced password change | AC-FR-AUTH-06-2 | API | Sign in with a one-time password; call other endpoints; change password | 403 `password_change_required` until changed; then normal; other sessions revoked |
| TC-AUTH-13 | Active users list | AC-FR-AUTH-02-1 | API | Deactivate a user; call `GET /users` | Deactivated user absent |
| TC-AUTH-14 | Deactivation is immediate | AC-FR-AUTH-04-1, EC-SEC-09 | integration | User holds a session; operator deactivates; user calls an endpoint | 401 at once; sessions revoked; subscriptions removed |
| TC-AUTH-15 | CSRF | AC-FR-AUTH-02-1 | API | POST without token; with wrong token; wrong `Origin` | 403 `csrf_failed` each time |
| TC-AUTH-16 | Operator harness audits | AC-FR-AUTH-07-1 | integration | Run any command | `operator.command` row with operator name and OS user; no secret in it |
| TC-AUTH-17 | Create and reset produce one-time passwords | AC-FR-AUTH-07-1, EC-SEC-08 | integration | `user create`; `user reset-password` | Password printed once; user must change at sign-in; lockout cleared; sessions revoked |
| TC-AUTH-18 | Operator tool works only with server access | AC-FR-AUTH-07-1 | manual / review | Inspect: no network listener, needs database URL | Confirmed in review; recorded in `review.md` |
| TC-AUTH-19 | Session expires mid-action | EC-SEC-01, AC-FR-AUTH-03-1 | UI + e2e | Fill the check-in dialog, expire the session, submit | Sign-in dialog; input preserved; resubmit succeeds exactly once |
| TC-AUTH-20 | Idle warning | AC-FR-AUTH-03-1 | UI | Wait until 2 minutes before idle expiry with the page active | Dialog with "Stay signed in"; keyboard operable; extends the session |

## Coverage check
All nine criteria and the five edge cases are covered. Security-level checks (headers, cookie scan) are in the Phase 9 security test plan.
