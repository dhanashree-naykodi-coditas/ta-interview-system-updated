# SET — Settings & Configuration: Design

| | |
|---|---|
| Phase | 6 |
| Status | v0.1, approved at G3 on 2026-12-16 and at G4 on 2026-12-16 (design review) |
| Version | v0.1 |
| Gate | G4 |
| Related | [spec.md](spec.md) · [../../architecture.md](../../architecture.md) §14 · [../../database-design.md](../../database-design.md) · ADR-0014 |

> Single home for the environment variables, constants and settings keys of the whole system.

## 1. Overview and boundaries
Three sources, strictly separated:

| Kind | Where | Changes by | Examples |
|---|---|---|---|
| **Constants** | `packages/contracts/constants.ts` | code change + change request | `EXTENSION_MINUTES = 15`, `MAX_EXTENSIONS = 2`, photo max size 1 MB |
| **Environment configuration** | environment variables (secrets from the platform's secret store) | deployment | database URL, push keys |
| **Settings** | table `setting` | operator command | time zone, thresholds, retention, session values |

## 2. Environment configuration
Validated at start-up by one zod schema. Missing or invalid values stop the process; error text names the variable, never its value.

| Variable | Secret | Purpose |
|---|---|---|
| `DATABASE_URL` | yes | App, worker and operator tool connection (role `ta_app`) |
| `DATABASE_URL_RETENTION` | yes | Role `ta_retention`; set only where retention runs (worker) and for operator erasure |
| `DATABASE_URL_MIGRATOR` | yes | Role `ta_migrator`; set only in the migration step |
| `APP_ORIGIN` | no | The exact site origin (for the CSRF `Origin` check, cookie settings, links) |
| `PORT` | no | HTTP port of the app |
| `TRUST_PROXY` | no | Proxy addresses whose `X-Forwarded-*` headers are trusted |
| `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY` | private key: yes | Web Push signing |
| `VAPID_SUBJECT` | no | Contact for the push services (`mailto:` or `https:` of the organisation, not a person) |
| `PUSH_HOST_ALLOWLIST` | no | Allowed push endpoint host suffixes (default list in security design §5) |
| `PHOTO_KEYS` | yes | `keyId:base64key` pairs, comma separated; `PHOTO_ACTIVE_KEY_ID` selects the key for new photos |
| `WORKER_TICK_SECONDS` | no | Worker cycle, default 10 (OQ-24) |
| `WEB_ROOT` | no | Directory of the built web app, served from the API's origin (T-PLAT-16). Unset: API only. The container image sets it |
| `LOG_LEVEL` | no | Default `info` |
| `NODE_ENV` | no | `production` in deployed environments |

## 3. Settings (table `setting`)
`key text primary key, value jsonb, updated_by text, updated_at timestamptz`. One schema per key, with bounds; unknown keys are rejected.

| Key | Default | Bounds | Used by |
|---|---|---|---|
| `office_time_zone` | `Asia/Kolkata` | valid IANA name | everywhere (BR-T-01) |
| `early_check_in_minutes` | 60 | 15–240 | CHK (BR-C-04) |
| `late_flag_minutes` | 5 | 1–60 | TIME (FR-INT-07) |
| `session_idle_minutes` | 60 | 15–480 | AUTH (DEC-34) |
| `session_absolute_hours` | 12 | 1–24 | AUTH (DEC-29) |
| `lockout_failures` | 5 | 3–10 | AUTH (DEC-29) |
| `lockout_minutes` | 15 | 5–120 | AUTH (DEC-29) |
| `retention_photo_days` | 7 | 1–30 | PRIV, CHK (DEC-11) |
| `retention_history_days` | 365 | 30–1825 | PRIV (DEC-10) |
| `retention_audit_days` | 365 | 30–1825 | PRIV (DEC-10) |
| `retention_notification_days` | 365 | 30–1825 | PRIV (DEC-26) |
| `push_title_template`, `push_body_template` | see below | ≤ 120 characters, placeholders from a fixed list | NOT (BR-N-06) |
| `dashboard_poll_seconds` | 10 | 5–60 | DASH (ADR-0011) |
| `retention_run_hour` | 2 | 0–23 | PRIV (office-zone hour at which the daily retention job starts) |

Push text defaults: title `Interview overrun`; body `{firstName} with {interviewer} is {minutesOver} min over`. Allowed placeholders: `firstName`, `interviewer`, `minutesOver`, `time`. Anything else is rejected, so contact details cannot be added.

## 4. Operations
| Operation | Result | Notes |
|---|---|---|
| `loadEnv()` | typed config object | Called once at start-up |
| `get(key)` | typed value | In-memory cache, refreshed every 60 seconds |
| `getAll()` | object of all settings | For the public endpoint (public subset only) |
| `set(tx, key, value, actor)` | void | Validates, stores, audits (`setting.changed` with old and new value); used only by the operator tool |

## 5. API
| Method and path | Purpose |
|---|---|
| `GET /settings/public` | Returns `{ officeTimeZone, extensionMinutes, maxExtensions, earlyCheckInMinutes, lateFlagMinutes, dashboardPollSeconds, sessionIdleMinutes }`. Read-only; requires a session. |

(The api-specification baseline lists this endpoint as public; the design makes it session-only, because nothing needs it before sign-in. Baseline updated.)

## 6. Operator command
`setting set --key K --value V` and `setting list`. Value is parsed as JSON. Output shows old and new values.

## 7. Errors
Invalid environment → process exit code 1 with a list of variable names. Invalid setting value → command refuses, nothing stored. Reading an unset key returns its default.

## 8. Security and privacy
No secret is ever stored in `setting`. Environment values are never logged or returned by any endpoint. The `VAPID_SUBJECT` must be an organisational contact, not a personal address.

## 9. Alternatives considered
A settings screen (not needed for release 1; adds permission questions with a single role); all values in environment variables (settings that operators may want to change would require redeployment).

## Implementation notes (M1, 2026-12-16)

- `setting set` and `setting list` register through `platform/commands.ts`, not through AUTH, because SET may not call AUTH. They are in `modules/set/internal/commands.ts`.
- `SettingsService.set` returns `{before, after}` so the command can show the change.
