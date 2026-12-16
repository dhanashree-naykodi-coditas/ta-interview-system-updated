# <CODE> — <Module name>: Design

| | |
|---|---|
| Phase | 6 |
| Status | Draft |
| Version | v0.1 |
| Gate | G4 |
| Related | [spec.md](spec.md) · [../../architecture.md](../../architecture.md) · [../../database-design.md](../../database-design.md) · [../../api-specification.md](../../api-specification.md) |

> This file is the **single home** for this module's tables, endpoints and events. Project-level documents index and link to it.

## 1. Overview and boundaries
<!-- Responsibilities, what the module exposes and what it never touches. -->

## 2. Workflows
<!-- Sequence diagrams (Mermaid) for the main flows and for the failure paths that need care: retries, concurrency, idempotency. -->

## 3. Data model
| Table | Columns (type, null, default) | Keys, constraints, indexes | Purpose |
|---|---|---|---|
| | | | |

Invariants enforced by the database: <!-- unique, check, foreign keys -->

Migrations: <!-- order, rollback or recovery -->

Retention and purge: <!-- what PRIV does with this data -->

## 4. API contracts
| Method and path | Purpose | Request | Response | Errors | Idempotency |
|---|---|---|---|---|---|
| | | | | | |

Validation rules: <!-- per field -->

## 5. Events
| Event | Published or consumed | Payload | Delivery notes |
|---|---|---|---|
| | | | |

## 6. Operations exposed to other modules
<!-- Names, parameters, result, errors. -->

## 7. Errors and exception handling
<!-- Error codes, user messages, what is logged, what is audited. -->

## 8. Security and privacy
<!-- Authorisation, personal data handled, logging restrictions, rate limits. -->

## 9. Performance and scalability
<!-- Expected volume, queries and indexes that matter, concurrency risks. -->

## 10. Alternatives considered
<!-- One line each, with links to research.md or an ADR. -->
