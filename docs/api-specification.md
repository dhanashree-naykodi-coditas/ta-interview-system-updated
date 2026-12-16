# API Specification

| | |
|---|---|
| Phase | 5 — Technology Stack & Architecture |
| Status | **v0.2 — approved at gate G2 on 2026-12-15.** |
| Scope of this file | Conventions that apply to every endpoint (SC-6) and the endpoint catalogue. In Phase 6 each module's `design.md` becomes the single home for its endpoints' exact request and response shapes; the shapes are written once as zod schemas in `packages/contracts`, and an OpenAPI document is generated from them for testing and review. |
| Related | [architecture.md](architecture.md) §4 · [security-design.md](security-design.md) · ADR-0012 |

> **Phase 6 note.** From Phase 6 request and response shapes per endpoint live in the owning module's `design.md`. Where this file and a module design differ, the module design wins; the differences are listed in CR-002 (`process/change-control.md`). This file keeps the conventions, the error catalogue and the endpoint index.

## 1. Style

- REST over HTTPS, JSON bodies, base path `/api/v1`. The web app is served from the same origin, so there is no CORS configuration.
- Names: JSON properties in `camelCase`; paths in `kebab-case`; ids are UUIDs.
- Instants are ISO 8601 UTC strings (`2026-12-15T09:30:00Z`). A *day* parameter is an office-zone calendar date (`2026-12-15`). Durations are whole minutes.
- Additive changes (new optional fields, new endpoints) stay in `v1`; anything else means `v2`.
- Unknown request fields are rejected (422), so a typo is never silently ignored.
- Status codes: 200 OK, 201 Created (with `Location`), 204 No Content, 304 Not Modified, 400 malformed request, 401 not signed in, 403 forbidden or CSRF failure, 404 not found, 409 conflict with current state, 413 too large, 415 wrong media type, 422 validation failed, 429 rate limited, 500 server error, 503 not ready.

## 2. Errors (SC-6)

Every error is `application/problem+json` (RFC 9457), with these members:

```json
{
  "type": "https://<app>/problems/extension_limit_reached",
  "title": "Extension limit reached",
  "status": 409,
  "code": "extension_limit_reached",
  "detail": "This interview has already been extended twice.",
  "requestId": "7f3c…",
  "fieldErrors": [ { "field": "durationMinutes", "code": "out_of_range", "message": "Must be between 5 and 480." } ]
}
```

`code` is the stable, machine-readable value the UI switches on; `detail` is safe to show. `fieldErrors` appears only for 422. 5xx responses carry only a generic `detail` and the `requestId`; the cause is in the log.

| Code | Status | Meaning |
|---|---|---|
| `unauthenticated` | 401 | No valid session (also after expiry) |
| `invalid_credentials` | 401 | Wrong username or password, **or** account temporarily locked (deliberately not distinguished) |
| `password_change_required` | 403 | Sign-in succeeded but the password must be changed first |
| `csrf_failed` | 403 | Missing or wrong CSRF token |
| `not_found` | 404 | No such record (also used for records the caller may not see) |
| `validation_failed` | 422 | Body or query invalid; see `fieldErrors` |
| `idempotency_key_required` / `idempotency_key_reused` | 400 / 422 | Header missing; same key with a different body |
| `version_conflict` | 409 | The record changed since it was read (stale `version`) |
| `confirmation_required` | 409 | Warnings must be acknowledged (§4) |
| `invalid_state` | 409 | The action is not allowed in the record's current state; `detail` names it (not expected, not IN, already cancelled …) |
| `extension_limit_reached` | 409 | Two extensions already used |
| `duplicate_interview` | 409 | Same candidate, interviewer and start (BR-I-05) |
| `name_in_use` | 409 | An active interviewer already has this name, ignoring case (added in M2, CR-004) |
| `candidate_has_open_visit` | 409 | Merge or second check-in blocked (BR-C-02, BR-D-03) |
| `notice_not_shown` | 409 | Photo upload without the notice tick (BR-P-01) |
| `invalid_subscription` | 422 | Push subscription refused: host not allowed, malformed keys or more than 10 browsers (added in M4, CR-006) |
| `payload_too_large`, `unsupported_media_type` | 413, 415 | Photo larger than 1 MB or not JPEG |
| `rate_limited` | 429 | `Retry-After` header set |
| `internal_error`, `not_ready` | 500, 503 | Generic |

## 3. Authentication and CSRF

- Sign in with `POST /auth/login`; the server sets a session cookie named `__Host-session` (`HttpOnly; Secure; SameSite=Strict; Path=/`). The token is random, 256-bit; only its hash is stored.
- `GET /auth/session` returns the user and a **CSRF token**. Every non-GET request must send it in the `X-CSRF-Token` header. The `Origin` header must match the site's origin as well.
- Idle timeout and absolute lifetime are in [security-design.md](security-design.md) §3. After expiry every call returns 401 `unauthenticated`; the UI keeps any form data and shows a sign-in prompt (FR-AUTH-03).
- There is **one role**, so after authentication no endpoint distinguishes users, except that actions are recorded under the caller's identity. Operator tasks are not in the API at all (FR-AUTH-07).

## 4. Idempotency, concurrency and warnings

- **`Idempotency-Key: <uuid>`** is required on every POST that creates something or changes state: the UI makes one per user intent and reuses it on retry. A repeat returns the original status and body (header `Idempotent-Replay: true`). Keys last 24 hours.
- **`version`**: editable records return `version`; `PATCH` and state changes that depend on it send the value back. A stale value gives 409 `version_conflict` with the current record.
- **Confirmable warnings.** Some situations warn but must not block (DEC-16, BR-C-04, BR-D-02). The endpoint answers 409 `confirmation_required` with `warnings: [{ "code": "interviewer_overlap", "interviewIds": [...] }]` and does nothing. The client shows the warnings and resends the same request with `"confirm": ["interviewer_overlap"]`. The server re-evaluates and accepts only the codes it actually warned about. Warning codes: `interviewer_overlap`, `candidate_overlap`, `possible_duplicate_candidate`, `early_check_in`, `interview_in_past` (the last also needs `reason`).

## 5. Pagination and filtering

List endpoints with unbounded size use cursor pagination: `?limit=50&cursor=…` (default 50, maximum 200); the response has `items` and `nextCursor`. Filters are plain query parameters, combinable. Day views are not paginated (≤ 200 rows, NFR-PERF-01).

## 6. Endpoint catalogue

Owner = module that implements it. All endpoints except those marked *public* need a session.

### Platform

| Method and path | Purpose |
|---|---|
| `GET /healthz` (*public*) | Process is up. |
| `GET /readyz` (*public*) | Database reachable, worker heartbeat recent, clock drift small. No details beyond pass/fail. |
| `GET /settings/public` (SET) | Office time zone, thresholds and constants the UI needs (15 min, 2, 60, 5). |

### AUTH

| Method and path | Purpose | Notes |
|---|---|---|
| `POST /auth/login` (*public*) | Start a session | Body `username`, `password`. Rate limited. Generic failure. |
| `POST /auth/logout` | End the session | Also removes this browser's push subscription (ADR-0008). |
| `GET /auth/session` | Current user, CSRF token, `mustChangePassword`, `serverTime` (the server's clock, so the browser's idle countdown does not depend on the user's own clock) | |
| `POST /auth/change-password` | Change own password | Body `currentPassword`, `newPassword`. Ends other sessions. |

### INT

| Method and path | Purpose |
|---|---|
| `GET /interviewers`, `POST /interviewers`, `PATCH /interviewers/{id}` | Managed interviewer list (FR-INT-09); deactivate with `active: false`. |
| `POST /interviews` | Create. Body: `candidateId`, `interviewerId`, `assignedTaId?`, `start`, `durationMinutes`, `round?`, `location?`, `notes?`, `reason?`, `confirm?`. Returns the interview and any acknowledged warnings. |
| `GET /interviews/{id}` | One interview with its extensions and visit summary. |
| `PATCH /interviews/{id}` | Edit while Expected (FR-INT-03). Needs `version`. |
| `POST /interviews/{id}/cancel` | Body `reason`. Expected only (BR-I-01). |
| `POST /interviews/{id}/reschedule` | Body `start`, `durationMinutes?`, `reason`. Creates the linked new interview (BR-I-02). |
| `POST /interviews/{id}/delay` | Body `minutes`, `reason`. While the candidate is IN (BR-I-03). |
| `POST /interviews/conflicts` | Dry-run overlap check for the form, before saving (read-only despite POST; no idempotency key). |

### CAND

| Method and path | Purpose |
|---|---|
| `GET /candidates?q=` | Search by name, email or phone (FR-CAND-02). |
| `POST /candidates` | Create; `409 confirmation_required` with `possible_duplicate_candidate` if likely duplicates exist. |
| `GET /candidates/{id}`, `PATCH /candidates/{id}` | Read and edit (needs `version`). |
| `POST /candidates/{id}/merge` | Body `intoId`, `reason`. Blocked while either has an open visit. |

### CHK and VIS (front desk)

| Method and path | Owner | Purpose |
|---|---|---|
| `GET /check-in/search?q=&date=` | CHK | Candidates matching the text, with that day's interviews. |
| `GET /check-in/expected?date=` | CHK | The day's Expected interviews (default today) with masked contact details (CR-005). |
| `POST /interviews/{id}/check-in` | CHK → VIS | Body `noticeShown?` (boolean), `confirm?: ["early_check_in"]`. Never carries a photo. Returns 201 for a new visit, or 200 with `alreadyCheckedIn: true` for a repeat (CR-005). |
| `PUT /visits/{id}/photo` | CHK | Body is the JPEG (`image/jpeg`, ≤ 1 MB). Only if `notice_shown`. Replaces an existing photo. |
| `GET /visits/{id}/photo` | CHK | Returns the image; `Cache-Control: no-store`; each view audited. 404 once purged. |
| `POST /interviews/{id}/check-out` | VIS | Valid only from IN; repeat is a no-op returning the same result. |
| `POST /visits/{id}/corrections` | VIS | Body `kind` (`check_in_time`, `check_out_time`, `reopen`, `void`), `reason` (at least 3 characters), and `checkedInAt` or `checkedOutAt` for the time kinds (CR-005). |
| `GET /visits?from=&to=&candidateId=&interviewerId=&cursor=` | VIS | History (FR-HIST-01/02) with scheduled vs actual duration and extension count. |
| `GET /visits/export.csv?from=&to=&interviewerId=` | VIS | CSV export, streamed, audited; cells starting with `= + - @` are prefixed to prevent spreadsheet formula injection. |

### EXT

| Method and path | Purpose |
|---|---|
| `POST /interviews/{id}/extensions` | Body `reason?`, `confirm?`. Adds 15 minutes (FR-EXT-01…06). Returns the interview with the new `effectiveEnd`, `extensionsUsed`, `extensionsRemaining`. Errors: `invalid_state` (not IN), `extension_limit_reached`. |

### DASH

| Method and path | Purpose |
|---|---|
| `GET /dashboard/day?date=&interviewerId=&status=` | One call per refresh: rows, summary counts, open alerts, "still IN from an earlier day" banner, server time, `ETag` (304 when unchanged). |

Row shape (abridged):

```json
{
  "interviewId": "…", "candidate": { "id": "…", "name": "A. Candidate", "email": "…", "phone": "…" },
  "interviewer": { "id": "…", "name": "…" },
  "start": "2026-12-15T04:30:00Z", "scheduledEnd": "2026-12-15T05:30:00Z", "effectiveEnd": "2026-12-15T05:45:00Z",
  "durationMinutes": 60, "status": "IN",
  "visit": { "id": "…", "checkedInAt": "…", "checkedOutAt": null },
  "extensionsUsed": 1, "extensionsRemaining": 1,
  "flags": { "overrun": true, "minutesOver": 4, "late": false, "noCheckIn": false },
  "alert": { "state": "sent", "acknowledged": false },
  "actions": { "checkIn": false, "extend": true, "checkOut": true, "cancel": false }
}
```

`actions` is advisory, computed by the server from the same rules the action endpoints enforce, so the UI never duplicates a rule.

### NOT

| Method and path | Purpose |
|---|---|
| `GET /push/public-key` | VAPID public key for the browser to subscribe. |
| `GET /push/subscriptions/mine` | This user's subscriptions and their status (FR-NOT-11). |
| `POST /push/subscriptions` | Register this browser (re-binds it to the caller if another user had it). |
| `DELETE /push/subscriptions/{id}` | Remove. |
| `POST /push/test` | Send the caller a test notification (FR-NOT-13). Rate limited. |
| `GET /alerts?open=true` | Open alerts with delivery state (FR-NOT-12). |
| `POST /alerts/{id}/acknowledge` | Mark seen. |

### AUD

| Method and path | Purpose |
|---|---|
| `GET /audit?actorId=&action=&targetType=&targetId=&from=&to=&cursor=` | Browse the audit log (FR-AUD-04). Read-only; there is no write endpoint. |

## 7. Operator command-line tool (not an API)

`node dist/cli.js <command>`, run on the server with access to the database (FR-AUTH-07, FR-PRIV-04). Every command prompts for the operator's name, is audited with that name and the operating-system user, and never prints a password except the one-time password it just generated.

| Command | Effect |
|---|---|
| `user create --username U --name N` | Creates the account with a random one-time password that must be changed at first sign-in. |
| `user deactivate --username U` | Deactivates; ends sessions; deletes push subscriptions. |
| `user reset-password --username U` | New one-time password; ends sessions; clears lockout. |
| `candidate erase --id ID` | Anonymises the candidate, deletes their photos, scrubs personal values in audit (database-design §7). |
| `photo delete --visit ID` | Deletes a photo before its expiry. |
| `vapid generate` | Prints a new VAPID key pair for the platform's secret store. |

## 8. Rate limits (proposed)

| Scope | Limit |
|---|---|
| `POST /auth/login` | 10 per minute per IP, plus the per-account lockout (5 failures → 15 minutes) |
| `PUT /visits/{id}/photo` | 10 per minute per user |
| `POST /push/test` | 3 per minute per user |
| `GET /visits/export.csv` | 2 per minute per user (a large streamed query) |
| Everything else | 300 per minute per user |

## 9. Testing the contract

Contract tests in Phase 9 call each endpoint with valid, invalid and conflicting input and check status, `code` and shape against the zod schemas. Concurrency tests fire parallel `POST /interviews/{id}/extensions` and parallel check-ins and assert the invariants in [database-design.md](database-design.md) §4.
