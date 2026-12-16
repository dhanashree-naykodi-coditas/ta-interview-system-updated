# ADR-0014: Host-neutral containers and one database until hosting is decided

| | |
|---|---|
| Status | Accepted at G2 (2026-12-15) as provisional; finalised in Phase 10 once OQ-30 is answered |
| Date | 2026-12-15 |
| Gate | G2 |
| Related | DEC-18, OQ-30, NFR-AVAIL-01, NFR-REC-01, NFR-SEC-01, NFR-SEC-03, [architecture.md](../architecture.md) §14 |

## Context

Hosting is not decided (DEC-18), yet HTTPS is mandatory because the camera and Web Push need a secure context. The design needs two long-running processes (app and worker), one PostgreSQL, secrets, migrations, backups and health checks.

## Options considered

| Option | Pros | Cons |
|---|---|---|
| **One container image, two commands (app, worker), one PostgreSQL, TLS and secrets supplied by the platform** | Runs on AWS, Azure, GCP, a VM with Docker, or on-premises; identical in every environment | The platform choice still has to be made |
| A specific cloud's platform-native services (functions, managed queues, schedulers) | Less to operate | Locks the design to one cloud before the decision; scheduled functions suit the worker poorly |
| Kubernetes from the start | Powerful | Operational weight not justified at this scale |
| Single VM, processes started by hand | Cheapest | Weak recovery and rollout practice |

## Decision

- **One image**, built once and promoted through development → QA → staging/UAT → production; start commands `server`, `worker`, and `cli` for the operator.
- **Environment variables** for configuration, validated at start-up; **secrets** from the platform's secret store: database URL, VAPID private key, photo encryption key, session and CSRF settings.
- **TLS** terminates at the platform edge; the app trusts forwarded headers only from configured proxies.
- **Migrations** run as a separate pre-deployment step with the migrator role; backward-compatible so rollback of the app image is possible.
- **Database:** managed PostgreSQL 17 (or equivalent) with storage encryption, daily backups (RPO 24 h, RTO 4 h are proposals, OQ-34), point-in-time recovery if the platform offers it.
- Local development: Docker Compose for PostgreSQL only; apps run with Node.

## Consequences

- Phase 10 can map this directly onto whichever platform is chosen and list exactly what DevOps must provide.
- The design assumes a platform restart policy and health probes for the app and the worker.
- One app instance and one worker are enough; running more of either is safe.

## Review trigger

Answer to OQ-30; a platform that cannot provide any of the above (for example no managed PostgreSQL).
