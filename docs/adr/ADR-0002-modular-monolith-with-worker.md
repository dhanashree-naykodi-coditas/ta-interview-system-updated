# ADR-0002: Modular monolith with one worker

| | |
|---|---|
| Status | Accepted (gate G2, 2026-12-15) |
| Date | 2026-12-15 |
| Gate | G2 |
| Related | DD-08, NFR-MNT-01, NFR-SCAL-01, [architecture.md](../architecture.md) §3 |

## Context

The brief asks for no unnecessary services or infrastructure. The scale is one office, up to about 200 interviews a day and 20 concurrent users. The twelve modules need clear boundaries so they can be specified, built and tested one wave at a time, and the dependency graph must stay free of cycles. Alerts must be produced by a process that does not depend on a browser.

## Options considered

| Option | Pros | Cons |
|---|---|---|
| **One codebase, one deployable app plus one worker; modules enforced by folder rules and tooling** | Simple to run, test, deploy and debug; real transactions across modules; boundaries still explicit | Boundaries are kept by tooling and review, not by the network |
| Microservices per module | Hard boundaries | Distributed transactions for check-in/extension, many deployables, far beyond the need |
| Unstructured single app | Fastest start | Boundaries erode; modules cannot be specified or tested independently |
| App only, scheduler inside the app process | One process fewer | Overrun detection stops when the app restarts or scales; ties alerts to web traffic (see ADR-0007) |

## Decision

A **modular monolith**: one repository (npm workspaces), one image, started as the **app** (HTTP) or the **worker** (scheduled work). Each module has a public `index.ts` and an `internal/` folder. dependency-cruiser fails the build if a module is imported other than through its index, imports a later build wave, or reads another module's tables (reviewed, since table access cannot be seen by import analysis alone). The web app and shared `contracts` package are separate workspaces.

## Consequences

- One transaction can span the modules of a use case (check-in writes visit and audit atomically).
- Extracting a module later is possible because it has a narrow interface.
- Table ownership is a review rule; the module `design.md` lists each module's tables, and a lint check looks for table names in the wrong module folder.
- The boundary rules must be configured in the first implementation task, before any module exists.

## Review trigger

Revisit if a second team takes over a module, or load requires separate scaling of a module.
