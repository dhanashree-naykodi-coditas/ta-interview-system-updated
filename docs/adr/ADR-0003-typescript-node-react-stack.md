# ADR-0003: TypeScript on Node.js with Fastify, React and Vite

| | |
|---|---|
| Status | Accepted (gate G2, 2026-12-15) |
| Date | 2026-12-15 |
| Gate | G2 |
| Related | OQ-35 (answered, DEC-28), NFR-MNT-01, [technology-stack.md](../technology-stack.md) |

## Context

You chose TypeScript on Node.js for the backend and a React single-page app for the web. The system needs an HTTP API, a background worker, an operator command-line tool and a browser app that uses the camera and receives push messages. Everything must share request and response definitions to avoid drift.

## Options considered

| Option | Pros | Cons |
|---|---|---|
| **Fastify 5 + zod + React 19 + Vite, shared `contracts` package** | One language everywhere; contracts shared by server and browser; small, fast, well-maintained; first-class schema validation and logging | Fastify ecosystem is smaller than Express |
| Express | Most familiar | No built-in validation or typed route model; more hand-assembly for security defaults |
| NestJS | Opinionated structure, DI | A second structure on top of our module rules; decorators and indirection for a small system |
| Python (FastAPI) or Java (Spring Boot) backend | Mature | Not your preference; a second language next to the React app |
| Server-rendered pages instead of a SPA | Fewer moving parts | You chose React; the live dashboard, camera and push opt-in suit a SPA |

## Decision

- Node.js 24 LTS, TypeScript in strict mode.
- **Fastify 5** with `@fastify/cookie`, `@fastify/helmet`, `@fastify/rate-limit`, `@fastify/static`.
- **zod** schemas in `packages/contracts` used by server validation and browser forms.
- **React 19** built with **Vite**, **React Router**, **TanStack Query**; hand-written CSS and native elements, no component kit in release 1.
- npm workspaces as the package manager (already installed).

## Consequences

- One toolchain, one set of types from database to screen (Kysely table types → zod → React).
- Few runtime dependencies (10 server, 4 browser; see the stack document).
- Versions listed in the stack document come from the registry and are untested; the first implementation task is a toolchain smoke test, including whether lint and test tools support the TypeScript major version now on the registry.
- Choosing no UI kit means accessibility work (focus, labels, contrast, keyboard) is ours; this is intended and tested (NFR-USE-02).

## Review trigger

A failed toolchain smoke test; the screen count growing enough that a component kit would pay off.
