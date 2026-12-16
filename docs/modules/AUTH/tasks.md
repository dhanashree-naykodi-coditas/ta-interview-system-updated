# AUTH — Authentication & Access: Tasks

| | |
|---|---|
| Phase | 6 |
| Status | v0.1, approved at G3 on 2026-12-16 |
| Version | v0.1 |
| Gate | G3 |
| Related | [design.md](design.md) · [tests.md](tests.md) |

| ID | Task | Implements: | Depends: | Test cases: | Status |
|---|---|---|---|---|---|
| T-AUTH-01 | Migrations for `app_user` and `session` with indexes | FR-AUTH-04, FR-AUTH-06 | T-AUD-02 | TC-AUTH-04 | Done |
| T-AUTH-02 | Password module: Argon2id hash and verify, policy check, common-password list (source and licence recorded), rehash on parameter change | FR-AUTH-06 | — | TC-AUTH-07, TC-AUTH-08 | Done |
| T-AUTH-03 | Session service: create, load by token hash, idle and absolute expiry, throttled touch, revoke, cleanup | FR-AUTH-03 | T-AUTH-01, T-SET-04 | TC-AUTH-05, TC-AUTH-06 | Done |
| T-AUTH-04 | `registerRoute` with deny-by-default, authenticate and CSRF hooks, background-poll header rule | FR-AUTH-01, FR-AUTH-02, NFR-SEC-02 | T-AUTH-03 | TC-AUTH-01, TC-AUTH-02, TC-AUTH-03 | Done |
| T-AUTH-05 | `signIn` with lockout, dummy hash for unknown users, IP rate limit, audit | FR-AUTH-05, BR-A-01 | T-AUTH-02, T-AUTH-03 | TC-AUTH-09, TC-AUTH-10 | Done |
| T-AUTH-06 | Routes: login, logout, session, change-password; forced-change gate; contracts | FR-AUTH-03, FR-AUTH-06 | T-AUTH-05 | TC-AUTH-11, TC-AUTH-12 | Done |
| T-AUTH-07 | `GET /users` and `listActiveUsers` | FR-INT-01 | T-AUTH-04 | TC-AUTH-13 | Done |
| T-AUTH-08 | `deactivateUser` with session revocation, `user.deactivated` event, and the `UserLifecycleHandler` port (NOT implements it) | FR-AUTH-04 | T-AUTH-03 | TC-AUTH-14, TC-AUTH-15 | Done |
| T-AUTH-09 | Operator CLI harness: operator prompt, audit, `registerCommand` | FR-AUTH-07 | T-AUD-03 | TC-AUTH-16 | Done |
| T-AUTH-10 | Commands `user create`, `deactivate`, `reset-password`, `list`; one-time password generator | FR-AUTH-04, FR-AUTH-07, EC-SEC-08 | T-AUTH-08, T-AUTH-09 | TC-AUTH-17, TC-AUTH-18 | Done |
| T-AUTH-11 | UI: sign-in, forced change password, session-expiry dialog with preserved input, idle warning at 2 minutes | FR-AUTH-03, EC-SEC-01 | T-AUTH-06 | TC-AUTH-19, TC-AUTH-20 | Done (M1): sign-in, change-password, session dialogs; system fonts until the brand files arrive (RV-M1-11) |
| T-AUTH-12 | Route-inventory test (every non-public route answers 401 without a session) wired into CI | FR-AUTH-01, EC-SEC-02 | T-AUTH-04 | TC-AUTH-01 | Done |
