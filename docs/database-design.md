# Database Design

| | |
|---|---|
| Phase | 5 — Technology Stack & Architecture |
| Status | **v0.2 — approved at gate G2 on 2026-12-15.** |
| Scope of this file | Conventions, the table catalogue, the constraints that carry the business invariants, indexes, roles and retention. In Phase 6 each module's `design.md` becomes the single home for its own tables; this file then keeps only conventions and the index (see [documentation-standards.md](process/documentation-standards.md)). |
| Related | [architecture.md](architecture.md) · [security-design.md](security-design.md) · ADR-0004 |

> **Phase 6 note.** From Phase 6 the column-level definitions of each table live in the owning module's `design.md`. Where this file and a module design differ, the module design wins; the differences are listed in CR-002 (`process/change-control.md`).

## 1. Conventions (SC-8)

| Topic | Rule |
|---|---|
| Engine | PostgreSQL 17. One database, one schema (`public`), one extension: `pg_trgm` (name search and duplicate similarity). If the host does not allow it, the fallback is an application-side comparison (the data set is small). |
| Names | `snake_case`, singular table names. |
| Keys | `uuid` primary keys from `gen_random_uuid()`: not guessable, safe to put in URLs. Foreign keys are always declared. |
| Time | `timestamptz`, always UTC; `created_at` and `updated_at` default to the database `now()` (NFR-TIME-01). No stored local dates: the office-zone day is computed in queries (BR-T-06). |
| Enumerations | `text` with a `CHECK` list (easier to migrate than native enums). |
| Concurrency | Editable records carry `version int not null default 1`, increased on every update. |
| Deletes | Hard deletes only by retention jobs. Visits are *voided*, not deleted. Candidates are *anonymised*. |
| Money, floats | None. |
| Migrations | Kysely migration files, forward-only, run before deployment, expand-then-contract so the previous version still runs against the new schema. Each file is reviewed for locking and run time (Phase 10). |
| Database roles | `ta_migrator` (DDL, used only by the migration step); `ta_app` (app, worker, operator tool: DML, but **no update or delete on `audit_record`**); `ta_retention` (retention jobs: the only role that may delete from `audit_record` and may scrub personal values in it). Separation is enforced with `GRANT`s, not by convention. |

## 2. Entity relationships

```mermaid
erDiagram
    app_user ||--o{ session : has
    app_user ||--o{ push_subscription : owns
    candidate ||--o{ interview : has
    interviewer ||--o{ interview : conducts
    app_user |o--o{ interview : "assigned TA"
    interview ||--o| visit : "checked in as"
    visit ||--o{ visit_correction : corrected_by
    visit ||--o| photo : may_have
    interview ||--o{ extension : extended_by
    interview ||--o{ alert : overrun_alerts
    alert ||--o{ alert_delivery : delivered_as
    push_subscription ||--o{ alert_delivery : target
    interview |o--o| interview : "rescheduled to"
```

## 3. Table catalogue

Owner = the module that alone writes the table (module breakdown, principle 2). Column lists are the baseline; Phase 6 refines them.

### AUTH

| Table | Key columns | Notes |
|---|---|---|
| `app_user` | `id`, `username`, `display_name`, `password_hash`, `must_change_password`, `active`, `failed_attempts`, `locked_until`, `created_at`, `deactivated_at`, `version` | Unique index on `lower(username)`. `password_hash` is Argon2id in a self-describing string. Lockout state lives here. The module breakdown's *LoginAttempt* is realised by these counters plus audit events (no separate table). |
| `session` | `id` (SHA-256 of the cookie token), `user_id`, `created_at`, `last_activity_at`, `expires_at`, `revoked_at`, `ip`, `user_agent` | Only the hash of the token is stored, so a database leak does not yield usable sessions. |

### SET

| Table | Key columns | Notes |
|---|---|---|
| `setting` | `key` (PK), `value jsonb`, `updated_by`, `updated_at` | Non-secret values only: office zone, thresholds (60 min, 5 min), retention periods, notification text. Constants (15 min, maximum 2) are in code. Secrets come from the environment. |

### CAND

| Table | Key columns | Notes |
|---|---|---|
| `candidate` | `id`, `full_name`, `email`, `email_norm`, `phone`, `phone_e164`, `merged_into_id`, `anonymised_at`, `created_by`, `created_at`, `updated_at`, `version` | `CHECK (anonymised_at IS NOT NULL OR email_norm IS NOT NULL OR phone_e164 IS NOT NULL)` (BR-D-04). Indexes: `email_norm`, `phone_e164`, GIN trigram on `lower(full_name)`. A merged record keeps its row and points to the survivor. |

### INT

| Table | Key columns | Notes |
|---|---|---|
| `interviewer` | `id`, `name`, `email` (optional), `active`, `created_at`, `updated_at`, `version` | Deactivated interviewers stay referenced by past interviews. |
| `interview` | `id`, `candidate_id`, `interviewer_id`, `assigned_ta_id` (null), `scheduled_start`, `scheduled_duration_min`, `effective_end`, `status`, `cancel_reason`, `rescheduled_from_id`, `rescheduled_to_id`, `round`, `location`, `notes`, `created_by`, `created_at`, `updated_at`, `version` | See constraints below. |

### VIS

| Table | Key columns | Notes |
|---|---|---|
| `visit` | `id`, `interview_id`, `candidate_id`, `checked_in_at`, `checked_in_by`, `checked_out_at`, `checked_out_by`, `notice_shown`, `early_confirmed`, `late_minutes`, `voided_at`, `voided_by`, `void_reason`, `version` | Times come from the database clock (BR-O-02). See constraints below. |
| `visit_correction` | `id`, `visit_id`, `corrected_by`, `corrected_at`, `reason` (not null), `before jsonb`, `after jsonb` | Shown in the history; the same event is also in the audit log. |

### CHK

| Table | Key columns | Notes |
|---|---|---|
| `photo` | `visit_id` (PK, FK), `content_type`, `ciphertext bytea`, `nonce`, `key_id`, `size_bytes`, `created_by`, `created_at`, `expires_at` | One photo per visit. `CHECK (size_bytes <= 1048576)`. Encrypted by the application before insert (ADR-0010). Index on `expires_at`. Photo bytes live in their own table so ordinary queries never read them. |

### EXT

| Table | Key columns | Notes |
|---|---|---|
| `extension` | `id`, `interview_id`, `seq`, `extended_by`, `extended_at`, `old_end`, `new_end`, `reason` | `UNIQUE (interview_id, seq)` and `CHECK (seq IN (1, 2))`. |

### NOT

| Table | Key columns | Notes |
|---|---|---|
| `push_subscription` | `id`, `user_id`, `endpoint`, `p256dh`, `auth`, `label`, `status` (`active`, `expired`, `revoked`), `created_at`, `last_success_at`, `last_failure_at` | `UNIQUE (endpoint)`: one user per browser profile (DD-06). The two key columns are secrets: not logged, not returned by the API. |
| `alert` | `id`, `interview_id`, `visit_id`, `effective_end`, `state` (`pending`, `sent`, `failed`, `no_subscribers`, `suppressed`), `recipient_mode` (`assigned`, `all`, `fallback`), `created_at`, `resolved_at`, `acknowledged_by`, `acknowledged_at` | `UNIQUE (visit_id, effective_end)`: at most one alert per effective end of a visit (FR-NOT-03). Keyed by visit, not only by interview, so a check-in that was voided and redone still alerts if it overruns (RV-ARCH-01). |
| `alert_delivery` | `id`, `alert_id`, `subscription_id`, `user_id`, `state` (`pending`, `sending`, `sent`, `failed`, `gone`, `cancelled`), `attempts`, `next_attempt_at`, `lease_until`, `last_status`, `last_error`, `sent_at` | This table **is** the delivery log (FR-NOT-07): channel (always Web Push), recipient, time, outcome. `last_error` holds a short code, never message content. |

### AUD

| Table | Key columns | Notes |
|---|---|---|
| `audit_record` | see §5 | Append-only by permission. |

### PRIV and platform

| Table | Key columns | Notes |
|---|---|---|
| `retention_run` | `id`, `started_at`, `finished_at`, `counts jsonb`, `outcome` | What was purged, when. |
| `idempotency_record` | `user_id`, `key`, `endpoint`, `request_hash`, `status_code`, `response jsonb`, `created_at` | `PRIMARY KEY (user_id, key)`. Same key with a different request body → 422. Purged after 24 hours. Replaces the per-module "idempotency key" ownership listed for EXT in the module breakdown: one mechanism for all modules (SC-6). |
| `worker_heartbeat` | `name` (PK), `last_seen_at`, `info jsonb` | Read by `/readyz`. |
| `kysely_migration` | managed by the migrator | |

## 4. Invariants as constraints (NFR-DATA-01)

These are the rules that must hold even if application code is wrong.

```sql
-- interview
CHECK (scheduled_duration_min BETWEEN 5 AND 480)                      -- BR-I-06
CHECK (effective_end > scheduled_start)
CHECK (status IN ('scheduled','cancelled','rescheduled'))
CHECK ((status = 'cancelled') = (cancel_reason IS NOT NULL))
UNIQUE (candidate_id, interviewer_id, scheduled_start) WHERE status = 'scheduled'   -- BR-I-05

-- visit
UNIQUE (interview_id) WHERE voided_at IS NULL                         -- one check-in per interview (BR-C-07)
UNIQUE (candidate_id) WHERE checked_out_at IS NULL AND voided_at IS NULL  -- one open visit per candidate (BR-C-02)
CHECK (checked_out_at IS NULL OR checked_out_at >= checked_in_at)
CHECK ((voided_at IS NULL) = (void_reason IS NULL))

-- visit consistency (RV-G4-10): visit.candidate_id cannot differ from its interview's candidate
FOREIGN KEY (interview_id, candidate_id) REFERENCES interview (id, candidate_id) DEFERRABLE INITIALLY DEFERRED   -- needs UNIQUE (id, candidate_id) on interview; deferred so a merge can re-point both tables in one transaction

-- extension
UNIQUE (interview_id, seq)
CHECK (seq IN (1, 2))                                                 -- maximum two (BR-E-02)

-- alert
UNIQUE (visit_id, effective_end)                                      -- one alert per end (BR-N-01)

-- push_subscription
UNIQUE (endpoint)

-- candidate
CHECK (anonymised_at IS NOT NULL OR email_norm IS NOT NULL OR phone_e164 IS NOT NULL)   -- BR-D-04
```

Rules that need more than a column constraint are enforced in a transaction with the interview row locked first (architecture §7): cancel only when no visit exists; check-in only when `status = 'scheduled'`; extension only while the visit is open; merge blocked while either candidate has an open visit (BR-D-03).

## 5. Audit record shape (SC-4)

| Column | Meaning |
|---|---|
| `id` | `bigint generated always as identity`: gives a total order |
| `occurred_at` | database clock |
| `actor_type` | `user`, `operator` or `system` |
| `actor_id`, `actor_label` | the user id and the username at that time; for the operator, the operating-system user and the supplied operator name |
| `action` | dotted name, for example `visit.checked_in`, `extension.granted`, `candidate.merged` |
| `target_type`, `target_id` | what was changed |
| `before`, `after` | `jsonb` with only the fields that changed. Contact details appear here when they are what changed, so erasure must scrub them (§7). |
| `request_id` | correlates with the application log |
| `ip` | client address of the request (not for system actions) |

Indexes: `(occurred_at)`, `(target_type, target_id)`, `(actor_id, occurred_at)`. The list of audited actions is BR-A-01. Hash-chaining the rows for tamper evidence is **not** in this design unless OQ-34 asks for it.

## 6. Indexes

| Index | Serves |
|---|---|
| `interview (scheduled_start)` | Day view (FR-DASH-01) |
| `interview (interviewer_id, scheduled_start)`, `(candidate_id, scheduled_start)` | Overlap detection (BR-I-04), interviewer filter, candidate history |
| `interview (effective_end) WHERE status = 'scheduled'` | Overrun scan |
| `visit (checked_in_at) WHERE checked_out_at IS NULL AND voided_at IS NULL` | The "IN" list, overrun scan, stale-IN banner |
| `visit (checked_in_at)` and `(candidate_id, checked_in_at)` | History and export filters |
| `candidate (email_norm)`, `(phone_e164)`, GIN trigram `(lower(full_name))` | Search (FR-CAND-02), duplicates (FR-CAND-03) |
| `alert_delivery (next_attempt_at) WHERE state IN ('pending','sending')` | Worker claim |
| `alert (state) WHERE resolved_at IS NULL` | Missed-alert list |
| `photo (expires_at)` | Retention purge |
| `session (user_id)`, `(expires_at)` | Revocation, cleanup |
| `audit_record` as in §5 | Audit browsing (FR-AUD-04) |

At the proposed volume (≤ 200 interviews a day, so about 75 000 interviews a year inside a one-year window) every query above is an index lookup; there is no partitioning or caching.

## 7. Retention and erasure (SC-7, FR-PRIV-03)

Each data module exposes its own purge or anonymise operation. PRIV runs them in order and logs the counts in `retention_run`. The worker runs the job once a day under an advisory lock.

| Data | Rule (BR-P-03) | Operation owner |
|---|---|---|
| `photo` | delete at `expires_at` (7 days after capture) | CHK |
| `interview`, `visit`, `visit_correction`, `extension` | delete when the interview's scheduled start is older than 1 year, **unless a visit is still open** (EC-PRV-02) | INT, VIS, EXT |
| `alert`, `alert_delivery` | delete after 1 year | NOT |
| `audit_record` | delete after 1 year, by `ta_retention` only | AUD |
| `candidate` | delete, or anonymise if still referenced, when it has no interview inside the window | CAND |
| `session`, `idempotency_record` | delete after expiry (sessions) or 24 hours | AUTH, platform |

**Erasure on request** (FR-PRIV-04, operator tool): the candidate row is anonymised (`full_name` replaced, contacts cleared, `anonymised_at` set); photos for their visits are deleted; personal values in `audit_record.before/after` for that candidate are scrubbed by `ta_retention` and the scrub itself is audited. The visit history stays, now pointing to an anonymous record, so counts and durations remain consistent.

**Review points raised by this design** (for the Phase 7 security and privacy review):
- Audit is append-only for the application but must be scrubbable for erasure: handled by the separate role; the privacy review confirms this is acceptable.
- Backups keep data after it has been purged. The backup retention period and a re-run of erasures after a restore are Phase 10 work (EC-PRV-03). The erasure command also writes a line to the application log stream so a restore can be re-scrubbed.

## 8. Sizing and capacity

Photo: at most 200 a day × 7 days × about 100 KB ≈ 140 MB at any time. Everything else is a few hundred thousand small rows after a year. Autovacuum defaults are sufficient; the `photo` table is the one to watch after purges. A single small PostgreSQL instance is adequate (NFR-SCAL-01); the numbers are re-checked against OQ-05 when you give volumes.
