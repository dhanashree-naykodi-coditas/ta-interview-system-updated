# Architecture Decision Records

An ADR records one significant technical decision: the context, the options, the choice and its consequences. Use [the template](../templates/adr.md). Number ADRs in order, never reuse a number, and supersede instead of editing an accepted decision.

Status: ADR-0001 was accepted with Phase 4. ADR-0002 to ADR-0014 were accepted at gate G2 on 2026-12-15; ADR-0014 is provisional until hosting is chosen.

## Index

| ID | Decision | Phase | Status | Settles |
|---|---|---|---|---|
| ADR-0001 | [Documentation structure and conventions](ADR-0001-documentation-structure-and-conventions.md) | 4 | Accepted | |
| ADR-0002 | [Modular monolith with one worker](ADR-0002-modular-monolith-with-worker.md) | 5 | Accepted | DD-08 |
| ADR-0003 | [TypeScript on Node.js with Fastify, React and Vite](ADR-0003-typescript-node-react-stack.md) | 5 | Accepted | OQ-35, DEC-28 |
| ADR-0004 | [PostgreSQL, Kysely, database-enforced invariants and the database clock](ADR-0004-postgresql-kysely-constraints-and-clock.md) | 5 | Accepted | NFR-DATA-01, SC-2, SC-8 |
| ADR-0005 | [Derive IN and OUT from the visit record](ADR-0005-derived-status-model.md) | 5 | Accepted | DD-01, SC-1 |
| ADR-0006 | [Audit in the transaction, best-effort events, no outbox](ADR-0006-events-and-audit-without-outbox.md) | 5 | Accepted | DD-02, SC-4, SC-5 |
| ADR-0007 | [Separate worker that polls the database](ADR-0007-database-polling-worker.md) | 5 | Accepted | DD-04 |
| ADR-0008 | [Web Push as the only alert channel; subscription binding](ADR-0008-web-push-notifications.md) | 5 | Accepted | DD-06, DD-07, DEC-04 |
| ADR-0009 | [Local accounts, sessions, Argon2id, no MFA in release 1](ADR-0009-authentication-sessions-passwords.md) | 5 | Accepted | OQ-39, DEC-29 |
| ADR-0010 | [Encrypted photos in PostgreSQL for seven days](ADR-0010-photo-storage-and-encryption.md) | 5 | Accepted | DD-05 |
| ADR-0011 | [Dashboard refresh by polling with ETag](ADR-0011-dashboard-refresh-by-polling.md) | 5 | Accepted | DD-03 |
| ADR-0012 | [REST API, problem errors, idempotency, confirmable warnings](ADR-0012-api-conventions-and-idempotency.md) | 5 | Accepted | SC-6 |
| ADR-0013 | [Logging, audit and observability](ADR-0013-logging-audit-and-observability.md) | 5 | Accepted | FR-AUD-03, NFR-OBS-01 |
| ADR-0014 | [Host-neutral containers and one database](ADR-0014-hosting-and-deployment-model.md) | 5 and 10 | Accepted (provisional; local-only until deployment, DEC-47); final in Phase 10 | OQ-30 |

Update this list in the same change that adds or removes an ADR.
