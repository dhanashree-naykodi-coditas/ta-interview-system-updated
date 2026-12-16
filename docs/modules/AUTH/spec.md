# AUTH — Authentication & Access: Specification

| | |
|---|---|
| Phase | 6 |
| Status | v0.1, approved at G3 on 2026-12-16 |
| Version | v0.1 |
| Gate | G3 |
| Related | [plan.md](plan.md) · [design.md](design.md) · [tests.md](tests.md) |

## 1. Requirements owned
| ID | Priority | Module-specific clarification |
|---|---|---|
| FR-AUTH-01 | Must | MS-AUTH-01: routes are protected by default; a route is public only if registered with `public: true` (only `/healthz`, `/readyz`, `/auth/login`). Static web files are public (they contain no data). |
| FR-AUTH-02 | Must | MS-AUTH-02: no role field exists; "TA User" is every active account. Operator tasks are not reachable through the API. |
| FR-AUTH-03 | Must | MS-AUTH-03: idle timeout 60 minutes on user-initiated requests, absolute 12 hours (DEC-29, DEC-34). MS-AUTH-04: requests marked as background polling do not extend the session. MS-AUTH-05: the session response gives both expiry instants so the UI can warn 2 minutes before. |
| FR-AUTH-04 | Must | MS-AUTH-06: usernames are 3–64 characters from `a-z 0-9 . _ -`, compared case-insensitively; display name 1–100 characters. MS-AUTH-07: deactivation revokes all sessions and publishes `user.deactivated` in the same transaction. |
| FR-AUTH-05 | Must | MS-AUTH-08: 5 consecutive failures lock the account for 15 minutes (settings); attempts while locked are refused without extending the lock; counters reset on success; per-IP rate limit 10 sign-in attempts a minute. MS-AUTH-09: one generic failure message for wrong password, unknown user and locked account. |
| FR-AUTH-06 | Must | MS-AUTH-10: 12–128 characters; rejected if on the common-password list, equal to the username or equal to the current password; Argon2id; one-time passwords (created or reset by the operator) force a change before anything else works. |
| FR-AUTH-07 | Must | MS-AUTH-11: AUTH owns the command-line harness (operator name prompt, audit, command registry). Other modules register their own commands: SET `setting`, PRIV `candidate erase`, CHK `photo delete`, NOT `vapid generate`. |

## 2. Requirements supported
FR-NOT-04 (user deactivation removes subscriptions), FR-AUD-01 (actor identity), FR-INT-01 (list of users for "assigned TA").

## 3. Business rules applied
BR-R-01, BR-A-01 (sign-in events audited), BR-A-03 (no credentials in logs).

## 4. Acceptance criteria
AC-FR-AUTH-01-1, AC-FR-AUTH-02-1, AC-FR-AUTH-02-2, AC-FR-AUTH-03-1, AC-FR-AUTH-04-1, AC-FR-AUTH-05-1, AC-FR-AUTH-06-1, AC-FR-AUTH-06-2, AC-FR-AUTH-07-1.

## 5. Workflows
1. **Sign in:** username and password → generic failure or session cookie + CSRF token → if `mustChangePassword`, the only usable route is change-password.
2. **Operation with a session:** pipeline loads session by token hash → checks active user, expiry → extends idle expiry if user-initiated → attaches actor.
3. **Session expiry mid-action:** request returns 401; UI keeps form data and asks to sign in again; resubmission uses the same idempotency key.
4. **Operator creates or resets:** command prompts for operator name → generates a one-time password, prints it once → user must change it at first sign-in.
5. **Deactivate:** command → sessions revoked → event → NOT removes subscriptions.

## 6. Edge cases covered
EC-SEC-01 (session expires mid-check-in), EC-SEC-02 (unauthenticated request), EC-SEC-03 (repeated failures), EC-SEC-08 (forgotten password), EC-SEC-09 (user leaves while signed in).

## 7. Out of scope
MFA, SSO, user self-service reset, roles.

## 8. Open questions
None.
