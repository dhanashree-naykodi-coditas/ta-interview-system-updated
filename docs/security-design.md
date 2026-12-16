# Security and Privacy Design

| | |
|---|---|
| Phase | 5 — Technology Stack & Architecture |
| Status | **v0.2 — design approved at gate G2 on 2026-12-15.** The full security and privacy review was done for gate G4 ([g4-review.md](g4-review.md)) and approved on 2026-12-16. |
| Baseline | OWASP ASVS Level 1 (NFR-SEC-01), plus the privacy rules in BR-P-01 to BR-P-03 |
| Related | [architecture.md](architecture.md) · [database-design.md](database-design.md) · [api-specification.md](api-specification.md) · ADR-0009 · ADR-0010 |

## 1. What is protected

| Asset | Why it matters | Where |
|---|---|---|
| Candidate name, email, phone | Personal data of people outside the company | `candidate` table, API responses, audit values, CSV exports |
| Candidate photos | Image of a person; treated as sensitive even though there is no face matching (DEC-05) | `photo` table, 7 days |
| TA credentials and sessions | The only control in front of the data (DEC-06, no MFA) | `app_user`, `session` |
| Push subscriptions | Their keys allow sending messages to a user's browser | `push_subscription` |
| Audit and visit history | Accountability and correctness | `audit_record`, `visit` |
| Secrets | Database URL, VAPID private key, photo encryption key | Platform secret store |
| Alert delivery | An overrun that nobody hears about | worker, push services |

**Trust boundaries:** browser ↔ edge proxy ↔ app; app/worker ↔ database; worker ↔ third-party push services; operator ↔ server. The browser, the push endpoint URLs it supplies and everything in request bodies are untrusted.

## 2. Main threats and controls

| Threat | Control | Where |
|---|---|---|
| Password guessing, credential stuffing | 12-character minimum, common-password deny list, Argon2id, lockout after 5 failures for 15 min, IP rate limit, generic failure message | §3 |
| Stolen session cookie | `HttpOnly; Secure; SameSite=Strict; __Host-` cookie, hashed token at rest, idle and absolute expiry, revocation on password change, deactivation and sign-out | §3 |
| Cross-site request forgery | CSRF token header + `Origin` check + `SameSite=Strict` | §5 |
| Cross-site scripting | React output escaping, no `dangerouslySetInnerHTML`, strict CSP without inline scripts, lint rule | §5 |
| SQL injection | Parameterised queries only (Kysely); lint rule bans raw SQL strings built from input | §5 |
| Unauthorised access to a route | Deny by default: a route is public only if registered with an explicit flag; tests assert every route returns 401 without a session | §4 |
| Server-side request forgery through push endpoints | A subscription is accepted only if its endpoint is `https` and its host is on an allow-list of known push services | §5 |
| Malicious upload | Only `image/jpeg`, ≤ 1 MB, checked by signature; never executed; served as `image/jpeg` with `nosniff`; stored encrypted | §5, §6 |
| CSV formula injection | Prefix risky leading characters in exported cells | §5 |
| Data leak through logs or errors | Redaction list; no bodies or query values in access logs; generic 5xx messages with a request id | §7 |
| Data leak through push messages | Payload shows first name, interviewer, minutes over — never contact details (BR-N-06); payload is end-to-end encrypted by the protocol | §6 |
| Photo exposure | No public or guessable URL; authenticated endpoint; `no-store`; every view audited; automatic deletion after 7 days | §6 |
| Tampering with history | Audit table append-only by database permission; corrections create new records with reasons | §4 |
| Insider misuse (one role) | Every action attributed and audited; the most destructive tasks (accounts, erasure) are with the operator outside the UI | §4 |
| Replay and double submission | Idempotency keys; natural idempotency of check-in/out | architecture §7 |
| Denial of service | Rate limits, request size limits, small result sets, one slow-query review in Phase 9; the platform edge applies network-level limits | §5 |
| Vulnerable dependencies | Lockfile, audit in CI, small dependency set, review before each release | §8 |
| Lost or stolen device left signed in | Idle timeout; sign-out; operator can deactivate the account (ends sessions at once) | §3 |

## 3. Authentication and sessions (FR-AUTH-01 to 07, ADR-0009)

**Passwords**
- Minimum 12, maximum 128 characters; no composition rules (they do not help); rejected if on a bundled list of the most common passwords, equal to the username, or equal to the previous password.
- Stored as **Argon2id** (memory 19 MiB, 2 passes, 1 lane, 16-byte random salt, 32-byte output: the OWASP minimum profile), using Node's built-in implementation, in a self-describing string so parameters can be raised later and old hashes upgraded at next sign-in.
- The operator creates accounts and resets with a random one-time password; the user must change it at first sign-in. Nothing is sent by email (there is no mail channel).
- An unknown username still costs one hash computation, so response time does not reveal which usernames exist.

**Lockout (DEC-29):** after **5** consecutive failures the account is locked for **15 minutes**; a successful sign-in resets the counter. Lockout is stored in `app_user`. The message is the same for wrong password, unknown user and locked account.

**Sessions**
- Opaque random 256-bit token in the `__Host-session` cookie; the database stores only its SHA-256.
- **Absolute lifetime 12 hours** (as you chose, DEC-29). **Idle timeout 60 minutes**, counted from the last user-initiated request. *Confirmed (DEC-34):* the dashboard's background polling does **not** extend the session, so an unattended screen signs out after an hour instead of staying open all day; push alerts keep working regardless (architecture §10).
- A new token on every sign-in (no session fixation). Sign-out, password change and deactivation revoke sessions immediately; password change revokes the user's other sessions.
- A session that expires mid-action returns 401; the UI keeps the unsaved form, prompts to sign in again and lets the user resubmit (the idempotency key makes this safe).

**No multi-factor authentication in release 1 (DEC-29).** Residual risk: a guessed or phished password gives full access. Compensating controls: long passwords, lockout, short idle timeout, a one-hour exposure for a stolen session, immediate deactivation by the operator, audit of every action, and no way to export more than visit history. A second factor (authenticator app) can be added later without redesign; it is listed for review at G4.

## 4. Authorisation and audit (BR-R-01)

- **Deny by default.** Routes are registered through one function that requires the route to say `public: true` or else it is wrapped in the authentication check. A test enumerates all registered routes and asserts that every non-public route answers 401 without a session.
- **One role.** Every signed-in user may do every in-app action. The matrix in BR-R-01 is therefore about who may *not* use the UI: account management, password resets, erasure and early photo deletion belong to the operator.
- **Operator tool:** runs only on the server with database credentials, has no network listener, requires the operator's name, and is audited (actor type `operator`, with the operating-system user). Access to the server is the control; DevOps defines who has it (Phase 10).
- **Audit coverage** is the list in BR-A-01. Audit writes are part of the business transaction, so an action cannot succeed without its record. The application's database role cannot update or delete audit rows.
- **Sensitive actions** that stay with every TA user and therefore matter most for review (G4): merge candidates, correct a visit, view photos, export CSV, read the audit log. Each records who and why. Whether this separation is enough is a G4 review item (RV-01 for the push limit; the one-role consequence is item 3 in the open-questions "consequences" list).

## 5. Web and API hardening

- **Headers** (set by `@fastify/helmet` and the static handler): `Content-Security-Policy: default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' blob:; connect-src 'self'; worker-src 'self'; object-src 'none'; frame-ancestors 'none'; base-uri 'self'; form-action 'self'`; `Strict-Transport-Security: max-age=31536000; includeSubDomains`; `X-Content-Type-Options: nosniff`; `Referrer-Policy: no-referrer`; `Permissions-Policy: camera=(self), microphone=(), geolocation=()`; `Cross-Origin-Opener-Policy: same-origin`; `Cache-Control: no-store` on API responses with personal data.
- **CSRF:** token from `GET /auth/session` sent as `X-CSRF-Token` on every non-GET; `Origin` must equal the site; cookies are `SameSite=Strict`.
- **Input:** every request validated against zod schemas, unknown fields rejected, string lengths bounded, JSON body limit 64 KB (photo route 1 MB). Phone numbers normalised with libphonenumber; emails lower-cased and trimmed.
- **Output:** React escapes text; no raw HTML rendering; error messages never echo input.
- **SQL:** Kysely's parameterised queries only. A lint rule forbids `sql.raw` and string-built queries outside the migration folder.
- **Push endpoints (SSRF):** `POST /push/subscriptions` accepts an endpoint only if it is `https`, has no credentials, uses port 443, and its host is on a configurable allow-list (default: Google FCM, Mozilla autopush, Apple web push, Windows notification service). The worker's HTTP client does not follow redirects and has a 10-second timeout.
- **Photo upload:** body must be JPEG by signature (`FF D8 FF`), ≤ 1 MB, uploaded only for a visit with `notice_shown`; one upload per visit at a time.
- **CSV export:** cells beginning with `=`, `+`, `-`, `@`, tab or carriage return are prefixed with `'`; response is `text/csv` with `Content-Disposition: attachment`.
- **Rate limits:** as in [api-specification.md](api-specification.md) §8.
- **Errors:** problem format; no stack traces; unexpected exceptions are logged with the request id and returned as generic 500.

## 6. Data protection and privacy

| Principle | Implementation |
|---|---|
| **Encryption in transit** | HTTPS only, TLS 1.2 or higher at the edge; HSTS; internal database connection uses TLS when the platform provides it. Camera and Web Push need HTTPS anyway (NFR-SEC-01). |
| **Encryption at rest** | Database storage encryption is a platform requirement (Phase 10). Photos are additionally encrypted by the application with **AES-256-GCM**, a fresh random nonce per photo, and a key identifier stored with each row, so database dumps and backups do not expose images. The key lives in the secret store; rotating it means using a new key id for new photos, and old ones age out within 7 days. |
| **Minimisation** (NFR-PRIV-01) | Candidate: name plus email or phone. No date of birth, address, documents, or any applicant-tracking data. Photo optional. No face template or biometric data exists (DEC-05). |
| **Notice and consent** (BR-P-01) | The TA sees a notice before the camera opens (purpose, 7-day retention) and ticks that it was shown; the tick is stored with the visit. A candidate who declines is checked in without a photo. *Whether this is a sufficient legal basis is unknown (DEC-17); legal review is required before G4.* |
| **Purpose and access** | Photos are used only to help the TA pick the candidate; the TA can view a photo while it exists; each view is audited. There is no export or bulk download of photos. |
| **Retention** (BR-P-03) | Photos 7 days; visits, audit and notification log 1 year; candidate records when no interview is inside the window. Enforced by the worker and recorded in `retention_run`. |
| **Erasure and access requests** (FR-PRIV-04) | Operator command; anonymises rather than orphans history. Procedure document in Phase 10 (OQ-27). |
| **Push notification content** (BR-N-06) | First name, interviewer, minutes over. Protocol-level encryption between our server and the browser; the push services see only ciphertext and the endpoint. |
| **Staff data** (RV-G4-07) | Username, display name, and the IP address and user agent in sessions and audit rows are personal data of TA staff. Sessions are purged after expiry; audit rows, with their IP, after one year; the account row is kept while audit rows or visits reference it, and the operator can remove it once nothing does. The user guide carries a short staff privacy statement (Phase 11). |
| **Logs** | No contact details, photos, passwords, tokens or cookies; see §7. |
| **Backups** | Encrypted by the platform; retention period and re-scrubbing after restore are Phase 10 decisions (EC-PRV-03). |

**Questions for your legal or privacy team before G4** (OQ-25): Is an on-screen notice plus the TA's tick a valid basis for capturing a candidate's photo? Is 7 days a justified retention? Is the one-year retention for history and audit acceptable? Which law applies (India's DPDP Act, GDPR, both)? Do candidates have a right to a copy of the photo and visit record, and how do they ask?

## 7. Logging and monitoring of security events

- **Never logged:** passwords, session tokens, CSRF tokens, cookies, push keys, photo bytes, email, phone, request or response bodies.
- **Always logged** (as events with request id and user id): sign-in success and failure, lockout, sign-out, CSRF failure, rate-limit hit, forbidden or not-found on id probing, photo view, export, every operator command, worker delivery failures, configuration errors.
- **Alert candidates** for DevOps (Phase 10): a burst of sign-in failures, any lockout, repeated 4xx from one IP, delivery failures above a threshold, worker heartbeat gap.

## 8. Supply chain and build

- Exact versions in the lockfile; `npm ci` in CI; `npm audit` and an update review at least monthly and before every release; no critical or high findings open at release (NFR-SEC-01).
- `web-push` is MPL-2.0 (file-level copyleft); documented, unmodified use only.
- Production image from a pinned minimal Node base image, non-root user, no build tools, read-only file system apart from a temp directory; image scanned in CI.
- Secrets are never in the repository (`.gitignore` already excludes `.env*`, keys, dumps, photos); a pre-commit or CI secret scan is added in Phase 8 (NFR-SEC-03).

## 9. Security verification plan

| Check | When |
|---|---|
| Route inventory test (every non-public route needs a session) | Phase 8, in CI |
| Contract tests for validation, CSRF and idempotency | Phase 8/9 |
| Concurrency tests for extension limit, check-in, check-out | Phase 9 |
| Lockout, session expiry and revocation tests | Phase 9 |
| Header and cookie scan against a running instance | Phase 9 |
| Dependency and image scan | Every build |
| ASVS L1 checklist walk-through and manual penetration pass | Phase 7 (design) and Phase 9 (build) |
| Privacy review including photo handling and erasure rehearsal | G4 and UAT |

## 10. Decisions and residual risks

| # | Item | State |
|---|---|---|
| 1 | No MFA (DEC-29) | Accepted by you; reviewed again at G4 |
| 2 | Idle timeout 60 min, background polling does not extend it | Confirmed (DEC-34) |
| 3 | One role: every TA user can merge, correct, view photos, export, read audit | Accepted (DEC-07, DEC-20); G4 review |
| 4 | Push-only alerts (DEC-04, RV-01) | Accepted deviation |
| 5 | Legal basis for photos unknown (DEC-17) | Blocks G4 until reviewed |
| 6 | Hosting, edge TLS and database encryption depend on the platform (DEC-18) | Phase 10 requirements |
| 7 | Audit is append-only but scrubbable for erasure | Accepted at G2; confirmed again at G4 |
