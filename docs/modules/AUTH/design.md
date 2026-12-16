# AUTH — Authentication & Access: Design

| | |
|---|---|
| Phase | 6 |
| Status | v0.1, approved at G3 on 2026-12-16 and at G4 on 2026-12-16 (design and security review) |
| Version | v0.1 |
| Gate | G4 |
| Related | [spec.md](spec.md) · [../../security-design.md](../../security-design.md) §3 to §5 · [../../database-design.md](../../database-design.md) · ADR-0009 |

> Single home for this module's tables, endpoints and operations. Baseline columns are in database-design §3; this file is authoritative where they differ.

## 1. Overview and boundaries
AUTH owns `app_user` and `session`. It provides the request pipeline hooks (authenticate, CSRF, deny-by-default registration) used by every route, and the operator command harness. It stores no roles.

## 2. Data
**`app_user`**: `id uuid`, `username text` (stored lower-case; unique index on it), `display_name text`, `password_hash text`, `must_change_password bool default true`, `active bool default true`, `failed_attempts int default 0`, `locked_until timestamptz null`, `last_login_at timestamptz null`, `password_changed_at timestamptz`, `created_at`, `deactivated_at null`, `version int`.

**`session`**: `id bytea` (SHA-256 of the cookie token, primary key), `user_id`, `csrf_token text` (random, returned to the browser; added to the baseline), `created_at`, `last_activity_at`, `idle_expires_at`, `absolute_expires_at`, `revoked_at null`, `ip inet`, `user_agent text` (truncated to 200). Indexes: `(user_id)`, `(absolute_expires_at)`.

Expired and revoked sessions are deleted after 7 days by the worker.

## 3. Operations
| Operation | Behaviour |
|---|---|
| `signIn(username, password, ip, ua)` | Looks up the user (case-insensitive). Unknown user: computes a dummy hash and returns the generic failure. Locked: returns the generic failure without incrementing. Wrong password: increments `failed_attempts`; at the limit sets `locked_until` (and audits `auth.locked`). Success: resets counters, creates a session with a new random 256-bit token, audits `auth.login_succeeded`, rehashes the password if parameters are outdated. |
| `signOut(session)` | Revokes the session; audits `auth.logout`. The route handler for `POST /auth/logout` also passes the optional `pushEndpoint` from the request body to NOT's `unsubscribeEndpoint`, so that browser's subscription is removed (ADR-0008); routes sit above modules, so AUTH does not import NOT. |
| `authenticate(request)` | Pipeline hook. Hashes the cookie token, loads the session and user; rejects if revoked, expired (idle or absolute), user inactive. Extends `idle_expires_at` (at most once a minute) unless the request carries `X-Background-Poll: 1` and is a GET. Sets the actor on the request context. |
| `verifyCsrf(request)` | Pipeline hook for non-GET: header `X-CSRF-Token` must equal the session's value (constant-time compare) and `Origin` must equal `APP_ORIGIN`. |
| `changePassword(user, current, new)` | Verifies current, applies policy, stores the hash, clears `must_change_password`, revokes the user's other sessions, audits. |
| `purgeExpiredSessions(now)` | Worker and PRIV: deletes sessions revoked or expired more than 7 days ago. |
| `listActiveUsers()` | `{ id, displayName }` of active users, for the "assigned TA" dropdown. |
| `createUser`, `deactivateUser`, `resetPassword` | Operator commands only (§6). |
| `registerRoute(spec)` | The only way routes are registered; wraps handlers in `authenticate` and `verifyCsrf` unless `public: true`. |

**Password policy** (`checkPassword`): length 12–128 by Unicode code points; not in the common-password list (a list of at least 1 000 entries, source and licence chosen in T-AUTH-02); not equal to the username (case-insensitive); not equal to the current password; no composition rules.

**Hash format:** PHC string `$argon2id$v=19$m=19456,t=2,p=1$<salt>$<hash>`, 16-byte salt, 32-byte hash, produced by Node's built-in `crypto.argon2` (fallback `@node-rs/argon2`, RV-ARCH-05). Comparison with `timingSafeEqual`.

**Session cookie:** `__Host-session=<token>; HttpOnly; Secure; SameSite=Strict; Path=/`; no `Max-Age` (a session cookie). The token is 32 random bytes, base64url. Only the SHA-256 is stored.

**Sequence: sign in and use**

```mermaid
sequenceDiagram
    participant B as Browser
    participant A as App (AUTH hooks)
    participant DB as PostgreSQL
    B->>A: POST /auth/login {username, password}
    A->>DB: load user, check lock
    A->>A: verify Argon2id
    A->>DB: reset counters, insert session (token hash)
    A-->>B: 200 + Set-Cookie
    B->>A: GET /auth/session
    A-->>B: user, csrfToken, idleExpiresAt, absoluteExpiresAt, mustChangePassword
    B->>A: POST /... with X-CSRF-Token
    A->>DB: session lookup, extend idle expiry
```

## 4. API
Shapes as in api-specification §6 (AUTH) plus:

| Method and path | Purpose | Notes |
|---|---|---|
| `GET /users` | Active users `{ id, displayName }` | For the assigned-TA field. Session required. (Added to the baseline.) |

`GET /auth/session` response: `{ user: { id, username, displayName }, csrfToken, idleExpiresAt, absoluteExpiresAt, mustChangePassword }`. While `mustChangePassword` is true every endpoint except `GET /auth/session`, `POST /auth/change-password`, `POST /auth/logout` answers 403 `password_change_required`.

**Idle warning (RV-G4-08).** The server counts requests, not mouse movement, so the UI shows the idle-timeout warning two minutes before `idleExpiresAt` regardless of activity on the page. **Stay signed in** calls `GET /auth/session` without `X-Background-Poll`, which counts as user activity and extends the idle expiry; the dashboard's background polling still does not (DEC-34).

Validation: username and password present, strings, bounded length (password ≤ 128). Errors: `invalid_credentials` (401), `validation_failed` (422), `rate_limited` (429), `password_change_required` (403), `csrf_failed` (403).

## 5. Events
| Event | Payload | Consumer |
|---|---|---|
| `user.deactivated` | `{ userId }` | Wake-up only (DASH). Correctness does not depend on it (ADR-0006). |

**Port:** `UserLifecycleHandler.onDeactivated(tx, userId)`, defined in AUTH and implemented by NOT (which deletes that user's push subscriptions). `deactivateUser` calls every registered handler inside its transaction, so deactivation and subscription removal are atomic and AUTH never imports NOT (a later wave).

## 6. Operator command harness (FR-AUTH-07)
- Entry: `node dist/cli.js <group> <command> [options]`. The harness refuses to run unless `DATABASE_URL` is set.
- Prompts for **operator name** (not empty, 2–100 characters). Records `operator.command` with the name, the operating-system user, the command and arguments (secrets omitted).
- Commands registered by AUTH: `user create --username U --name N`, `user deactivate --username U`, `user reset-password --username U` (also clears the failed-attempt counter and any lock, so it is the way to unblock a locked account early), `user list`. One-time passwords are 20 random characters from an unambiguous alphabet, printed once to the terminal only, never logged or stored in plain form.
- Other modules register their own commands through the same `registerCommand` function.

## 7. Errors and exception handling
Generic failure for credential problems; no hint whether the user exists or is locked. Hash computation failure → 500. A request with a malformed cookie is treated as unauthenticated. Every 401 for a protected route is logged at `info` with the route and request id (EC-SEC-02).

## 8. Security and privacy
As security-design §3 to §5. Additionally: the session `ip` and `user_agent` are kept for 7 days after the session ends for incident review and are not shown in the UI; `csrf_token` is not a secret from the browser but is never logged.

## 9. Performance
One indexed lookup per request. Hashing costs about 50–100 ms per sign-in (design target: sign-in ≤ 500 ms at p95). The 1-per-minute throttle on `last_activity_at` updates keeps session writes low.

## 10. Alternatives considered
JWT sessions, third-party identity provider, bcrypt, MFA now (see ADR-0009).

## Implementation notes (M1, 2026-12-16)

Where the built code differs from the design above. Details and reasons are in [review.md](review.md) section 5.

- Route handlers are in `apps/api/src/http/routes/auth.ts`, and the cookie reader and `createAuthenticate` hook are in `apps/api/src/http/auth-hook.ts`; modules may not import `http/`.
- `authenticate({token, backgroundPoll})` returns the whole session (user, csrf token, `mustChangePassword`, both expiry instants), so `GET /auth/session` needs one query.
- The command registry is `platform/commands.ts`; the runner is `cli/operator.ts`, which writes the `operator.command` audit row before the command runs. Auth commands are in `modules/auth/internal/commands.ts`.
- A write with no `Origin` header is accepted when the CSRF token is correct (RV-M1-04).
- `listUsersForOperator` serves `user list`; it never returns a password hash.
- `purgeExpiredSessions` exists and is tested; the PRIV retention job calls it, so there is no separate worker task.
