# ADR-0009: Local accounts, server-side sessions, Argon2id, no MFA in release 1

| | |
|---|---|
| Status | Accepted (gate G2, 2026-12-15) |
| Date | 2026-12-15 |
| Gate | G2 |
| Related | DEC-06, DEC-20, DEC-29, OQ-39, FR-AUTH-01 to 07, NFR-SEC-01, [security-design.md](../security-design.md) §3 |

## Context

You chose local accounts (no single sign-on), one role, an operator who manages accounts outside the app, and no multi-factor authentication in release 1. There is no email channel for password reset. Sign-in is the only control in front of candidate data.

## Options considered

| Option | Pros | Cons |
|---|---|---|
| **Server-side sessions in the database; opaque token in an `HttpOnly` cookie; Argon2id from Node's built-in `crypto`** | Instant revocation (deactivation, password change); no token in browser storage; no extra dependency | A database read per request (cheap) |
| JWT access tokens | Stateless | Cannot revoke before expiry without a deny-list; tokens end up in browser storage or need refresh logic |
| Third-party identity (Auth0, Cognito) | Hardened, MFA included | Not chosen (DEC-06); extra vendor and cost |
| bcrypt or scrypt | Older and widely used | Argon2id is the current OWASP first choice; Node 24 provides it |
| `@node-rs/argon2` | Stable library | An extra native dependency, kept as the fallback if the built-in is not stable enough |

## Decision

- Passwords: 12 to 128 characters, deny list of common passwords, Argon2id (19 MiB, 2 passes, 1 lane), parameters stored in the hash string; rehash on sign-in when parameters change.
- Lockout: 5 failures, 15 minutes, generic failure message (DEC-29).
- Sessions: 256-bit random token, hash stored; cookie `__Host-session; HttpOnly; Secure; SameSite=Strict`; absolute lifetime 12 hours; idle timeout 60 minutes on user-initiated requests (confirmed, DEC-34; see security design §3).
- CSRF token in `X-CSRF-Token` plus `Origin` check.
- Accounts are created, deactivated and reset only by the operator tool; passwords it issues are one-time and must be changed at first sign-in.
- **No MFA in release 1.** Compensating controls are listed in the security design; the second factor is a candidate addition after G4.

## Consequences

- No password reset by users: a forgotten password needs the operator, which is slow but removes a whole attack surface.
- Sessions can be cut off immediately when a person leaves.
- Raising hash parameters later needs no migration.
- Because there is only a password in front of the data, the security review at G4 revisits the MFA decision.

## Review trigger

An incident, an audit finding, or a decision to adopt company SSO.
