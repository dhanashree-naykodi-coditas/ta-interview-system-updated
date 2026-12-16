# ADR-0004: PostgreSQL, Kysely, database-enforced invariants and the database clock

| | |
|---|---|
| Status | Accepted (gate G2, 2026-12-15) |
| Date | 2026-12-15 |
| Gate | G2 |
| Related | NFR-DATA-01, NFR-TIME-01, NFR-REL-02, SC-2, SC-8, [database-design.md](../database-design.md) |

## Context

Several rules must hold even under concurrent requests and retries: two extensions at most, one check-in per interview, one open visit per candidate, one alert per interview and effective end. The worker needs a safe work queue. Time must be consistent across app instances and the worker. Hosting is undecided, so the database must be available as a managed service almost anywhere.

## Options considered

| Option | Pros | Cons |
|---|---|---|
| **PostgreSQL 17 with Kysely (typed SQL) and its built-in migrator** | Partial unique indexes, check constraints, `SKIP LOCKED`, `timestamptz`; transparent SQL; no extra migration tool | Hand-written SQL for complex queries |
| PostgreSQL with Prisma | Productive modelling | Hides locking; partial unique indexes and raw SQL in migrations are awkward; extra engine/runtime |
| PostgreSQL with Drizzle | Close to Kysely | Equally valid; chosen tool is a preference, not a requirement |
| MySQL / SQL Server | Widely hosted | No partial unique indexes (workarounds needed); weaker fit for the invariants |
| SQLite | Zero setup | Cannot serve several app instances and a separate worker safely |
| App server clock for `now` | Easy to test | Instances can disagree by seconds; worker and app could differ |

## Decision

- **PostgreSQL 17**, one database, one schema, extension `pg_trgm` only.
- **Kysely** with `pg`, migrations as Kysely migration files (forward-only, expand-then-contract). Table types generated from the schema.
- Business invariants are **constraints** (listed in the database design §4); application code checks first for good messages.
- Every state-changing operation runs in one transaction that locks the interview row first.
- **The database clock is the single time source** (`now()` in the transaction). A `Clock` interface lets tests supply a fixed time.
- Three database roles: migrator, app, retention (database design §1).

## Consequences

- An invariant violated by a coding mistake becomes a database error, mapped to a clean 409, instead of bad data.
- Tests that matter (concurrency, constraints) must run against a real PostgreSQL; Docker Compose provides it locally and in CI.
- Managed PostgreSQL must allow `pg_trgm` (common); otherwise the application-side fallback applies.
- Time-dependent tests need the `Clock` abstraction used consistently; any direct `now()` in a module is a review finding.

## Review trigger

A managed database that cannot meet these features; a need for multi-region use.
