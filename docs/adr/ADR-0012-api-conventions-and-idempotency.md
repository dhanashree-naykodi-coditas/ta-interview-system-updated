# ADR-0012: REST/JSON API, problem-format errors, idempotency keys and confirmable warnings

| | |
|---|---|
| Status | Accepted (gate G2, 2026-12-15) |
| Date | 2026-12-15 |
| Gate | G2 |
| Related | SC-6, SC-8, FR-INT-02, FR-CHK-09, FR-EXT-04, DEC-16, BR-C-07, BR-E-05, [api-specification.md](../api-specification.md) |

## Context

Retries are expected (network failures, expired sessions, double clicks). Some situations must warn without blocking (overlaps, early check-in, likely duplicates). The UI should not duplicate business rules, and errors need a stable machine-readable shape.

## Options considered

| Option | Pros | Cons |
|---|---|---|
| **REST/JSON; RFC 9457 problem errors with a stable `code`; `Idempotency-Key` header stored in the same transaction; two-step `confirmation_required` for warnings; `actions` flags computed by the server** | Standard, simple to test and document; one idempotency mechanism for all modules; rules live only on the server | Clients must handle the confirmation round trip |
| GraphQL | Flexible reads | Larger surface and tooling for a small, fixed set of screens |
| RPC/tRPC | End-to-end types | Ties the API to one client; weaker as a documented contract |
| Per-module idempotency (e.g. a key column on `extension`) | Local | Different rules in each module; the module breakdown assigned this to EXT, now generalised |
| Warnings as ordinary success with a `warnings` list | One round trip | The user cannot decline before data is saved |

## Decision

As specified in [api-specification.md](../api-specification.md): base path `/api/v1`; zod schemas in `packages/contracts` generate the OpenAPI document; errors as problem JSON with `code` and `requestId`; **idempotency** via a table keyed by (user, key) written in the business transaction, replaying the stored response for 24 hours; optimistic concurrency with `version`; **confirmable warnings** as 409 `confirmation_required` and a resend with `confirm`.

## Consequences

- A retried or double-submitted request cannot create a second interview, check-in or extension.
- Overlap, early check-in and duplicate warnings behave the same everywhere and are enforced server-side (a client cannot skip them by omitting a field; it must name the warnings it saw).
- The extension limit still has its own database constraint as the last line of defence (database design §4).
- The idempotency table is platform code, so the EXT module spec drops its own key (noted in the database design).

## Review trigger

A second API consumer with different needs; a need for bulk operations.
