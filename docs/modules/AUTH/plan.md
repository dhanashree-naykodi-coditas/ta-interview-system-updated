# AUTH — Authentication & Access: Plan

| | |
|---|---|
| Phase | 6 |
| Status | v0.1, approved at G3 on 2026-12-16 |
| Version | v0.1 |
| Gate | G3 |
| Related | [spec.md](spec.md) · [design.md](design.md) · [tasks.md](tasks.md) · [tests.md](tests.md) |

## 1. Objectives
Prove who the user is, keep sessions safe, resist guessing, give every other module a trustworthy "current user", and provide the operator command-line harness for account management.

## 2. Scope
**In scope:** FR-AUTH-01 to FR-AUTH-07; sign-in, sign-out, change password, session lifecycle, CSRF token, lockout, deny-by-default routing, active-user list for assignment, operator command harness and the user commands.

**Out of scope:** MFA (DEC-29, review again at G4), single sign-on, self-service password reset, role administration (one role).

## 3. Dependencies
| Depends on | For what | Contract |
|---|---|---|
| AUD | Audit sign-in events and account changes | `AUD.record` |
| SET | Session and lockout values | `SET.get` |
| Called by | all modules | `requireUser` in the request pipeline; `listActiveUsers` |
| Publishes | `user.deactivated` | consumed by NOT (removes subscriptions) |

Open questions: none. OQ-39 is answered (DEC-29, DEC-34).

## 4. Approach
1. Password hashing and policy as a pure, heavily tested unit.
2. Tables, then the session service, then the pipeline hooks (authenticate, CSRF, deny-by-default).
3. Sign-in with lockout, then sign-out and change-password.
4. Operator harness and commands.
5. UI: sign-in, forced password change, session-expiry dialog, idle warning.
6. Route-inventory test last, run in CI for the rest of the project.

## 5. Risks and mitigations
| Risk | Mitigation |
|---|---|
| `crypto.argon2` is new in Node 24 (RV-ARCH-05) | Smoke test in the toolchain task; fallback to `@node-rs/argon2` behind the same function |
| Password only, no MFA | Compensating controls in the security design; revisit at G4 |
| Operator access to the server is the real control for accounts | Phase 10 defines who has it; commands are audited |
| Idle timeout surprises users | Warning two minutes before expiry; form data preserved (ui-design §6 F11) |

## 6. Size and order
Wave 0, size M. After AUD and SET; everything else needs `requireUser`.
