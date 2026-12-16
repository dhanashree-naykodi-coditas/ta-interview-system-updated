# Technology Stack

| | |
|---|---|
| Phase | 5 — Technology Stack & Architecture |
| Status | **v0.2 — approved at gate G2 on 2026-12-15.** Package versions are still untested (RV-ARCH-05). |
| Inputs | Your answers: TypeScript on Node.js, React single-page app, no MFA, local Git first (DEC-28 to DEC-30); the requirements; this machine's tooling |
| Related | [architecture.md](architecture.md) · ADR-0003 (stack) · ADR-0004 (database) |

## 1. Summary

| Layer | Choice | Why in one line |
|---|---|---|
| Language | **TypeScript** on **Node.js 24 LTS** | Your preference (OQ-35); one language for server, worker, operator tool and web app; Node 24 is installed here. |
| Server framework | **Fastify 5** | Small, fast, built-in schema validation hooks and structured logging; plugins cover cookies, headers, rate limits and static files. |
| Validation and shared types | **Zod** in a shared `contracts` package | One definition of every request and response, used by server and browser. |
| Database | **PostgreSQL 17** | Constraints, partial unique indexes, `SKIP LOCKED` and transactional DDL carry the invariants (NFR-DATA-01) and the worker's queue. |
| Data access | **Kysely** + `pg` | Typed SQL, explicit transactions and locks, migrations included; no hidden queries. |
| Web app | **React 19**, **Vite**, **React Router**, **TanStack Query** | Your preference; Query gives polling, caching and retries for the dashboard. |
| Push | **`web-push`** library, VAPID keys | Implements the Web Push protocol and payload encryption (RFC 8030, 8291, 8292). |
| Passwords | Argon2id via **Node's built-in `crypto.argon2`** | No dependency; OWASP-recommended algorithm. |
| Photos | AES-256-GCM via Node's built-in `crypto` | No dependency. |
| Tests | **Vitest**, **Playwright**, Testing Library | Unit and integration with a real PostgreSQL; end-to-end with a fake camera. |
| Quality | **ESLint** + typescript-eslint, **Prettier**, **dependency-cruiser** | Style, static analysis, and enforcement of module boundaries. |
| Packaging | **Docker** image (one image, two commands) | Host-neutral until OQ-30 is answered. |

## 2. Versions

Taken from the npm registry on 2026-12-15 (`npm view`). **None is installed or tested yet.** Phase 8 pins exact versions in a lockfile and starts with a toolchain smoke test. Two things to check first: that the lint and test tools support the TypeScript major version the registry now lists as `latest`, and that `crypto.argon2` (added in Node 24.7) is stable enough for our use; if it is not, the fallback is `@node-rs/argon2`.

| Package | Registry version | Licence | Role |
|---|---|---|---|
| typescript | **6.0.3** (7.0.2 is the registry's latest but is outside typescript-eslint's supported range, RV-G4-12) | Apache-2.0 | language (dev) |
| @types/node | 26.6.12 | MIT | types (dev); match the Node line actually deployed |
| fastify | 5.12.10 | MIT | server |
| @fastify/cookie | 11.1.5 | MIT | session cookie |
| @fastify/helmet | 13.2.1 | MIT | security headers |
| @fastify/rate-limit | 11.3.0 | MIT | rate limits |
| @fastify/static | 11.0.0 | MIT | serve built web files |
| zod | 4.6.7 | MIT | validation, shared types |
| kysely | 0.29.9 | MIT | SQL builder and migrator |
| pg | 8.23.1 | MIT | PostgreSQL driver |
| kysely-codegen | 0.20.0 | MIT | generate table types from the schema (dev) |
| web-push | 4.0.0 | **MPL-2.0** | Web Push sending |
| libphonenumber-js | 1.13.18 | MIT | phone normalisation to E.164 (BR-D-01) |
| react, react-dom | 19.3.1 | MIT | UI |
| react-router | 8.5.4 | MIT | routing |
| @tanstack/react-query | 5.108.7 | MIT | server state, polling |
| vite, @vitejs/plugin-react | 8.4.4, 6.3.1 | MIT | build and dev server (dev) |
| vitest | 5.1.2 | MIT | tests (dev) |
| @testing-library/react, user-event, dom; jsdom | 16.3.3, 14.6.15, 10.4.2; 31.3.0 | MIT | component tests for the web app (dev). axe-core runs inside them for accessibility rules (contrast is left to the browser tests, which jsdom cannot do) |
| @playwright/test | 1.66.0 | Apache-2.0 | end-to-end tests (dev) |
| @axe-core/playwright (with axe-core) | 4.14.1 | **MPL-2.0** | automated accessibility checks (dev only, never shipped) |
| esbuild | 0.28.2 | MIT | bundles the API, worker and migrate command (dev; it was already a transitive dependency of tsx and vite) |
| eslint, typescript-eslint | 10.17.0, 8.76.0 | MIT | static analysis (dev) |
| prettier | 3.10.3 | MIT | formatting (dev) |
| dependency-cruiser | 18.9.1 | MIT | module boundary checks (dev) |
| tsx | 4.23.16 | MIT | run TypeScript in development (dev) |

Runtime dependencies: **10 on the server** (fastify, its four plugins, zod, kysely, pg, web-push, libphonenumber-js) and **4 in the browser** (react, react-dom, react-router, react-query), plus zod through the shared contracts package. Everything else is dev-only or built in. `web-push` is licensed MPL-2.0 (file-level copyleft): using it unmodified as a dependency is fine; the dependency review (Phase 7) records it.

*Not installed on this machine:* pnpm, yarn, Maven, .NET, Go. The plan uses **npm workspaces** (npm 11.12 is installed), so no extra tool is needed. PostgreSQL 17.10 and Docker are installed for local development.

## 3. Alternatives considered

Full reasoning is in the ADRs. In short:

| Decision | Chosen | Main alternatives | Why not them |
|---|---|---|---|
| Language | TypeScript / Node | Python (FastAPI); Java (Spring Boot) | Your stated preference; Python would add a second language for the web app; Java is heavier to run and not needed at this scale. |
| Server | Fastify | Express; NestJS | Express has no built-in validation or typed plugins and a weaker default security story. NestJS adds a framework and decorators layer that the module rules already replace. |
| Data access | Kysely | Prisma; Drizzle; raw `pg` | Prisma hides locking and generates its own engine/runtime; its migrations would not express partial unique indexes naturally. Drizzle is a reasonable peer; Kysely's explicit SQL and built-in migrator won on transparency. Raw `pg` loses type safety. |
| Database | PostgreSQL | MySQL; SQLite; managed NoSQL | Partial unique indexes, `SKIP LOCKED`, `timestamptz` and strong constraints are what we rely on. SQLite cannot serve a separate worker and several app instances. |
| Web app | React SPA | Server-rendered pages with small JS | You chose React. The dashboard's live view, camera and push opt-in suit a SPA. |
| Refresh | Polling | WebSocket / Server-Sent Events | ADR-0011. |
| Queue | Database table | Redis/BullMQ; RabbitMQ; SQS | An extra service for ≤ 200 alerts a day; PostgreSQL does it with `SKIP LOCKED`. |
| Photo storage | PostgreSQL (encrypted) | S3-compatible store; local disk | Hosting is undecided; the database keeps photos transactional with the visit, backed up with it, and removed with a plain delete (ADR-0010). |
| Sessions | Server-side rows + cookie | JWT | Instant revocation on deactivation (FR-AUTH-04) and no token in browser storage. |
| UI components | Hand-written CSS + native elements | Component kit (MUI, Chakra, Radix) | Fewer dependencies and full control of accessibility (WCAG AA) for a small number of screens. Add one only if screens multiply. |

## 4. Camera, push and browser support

- **Camera:** the standard `getUserMedia` API, available in current Chrome, Edge, Safari and Firefox, in a secure context only (HTTPS, or `localhost` in development). No library.
- **Web Push:** supported in current Chrome, Edge and Firefox on desktop and Android, and in Safari on macOS 13+ and on iOS/iPadOS 16.4+ **only for a web app added to the Home Screen**. A TA user on an iPhone or iPad must install the app to the Home Screen to receive alerts; this goes into the user guide (OQ-31).
- **Service worker:** a single hand-written file served from the site root; no caching library, because the app needs the network anyway.
- Browser support follows NFR-USE-03: the latest two versions of Chrome, Edge, Safari and Firefox.

## 5. Conventions this stack sets (for Phase 8)

- Strict TypeScript (`strict`, `noUncheckedIndexedAccess`), no `any` without a comment.
- File and folder names in `kebab-case`; types and React components in `PascalCase`; database names in `snake_case`; API JSON in `camelCase`.
- Formatting by Prettier, lint by ESLint, both checked in CI; boundary rules by dependency-cruiser.
- Tests next to the code (`*.test.ts`); integration tests use a real PostgreSQL started with Docker Compose, never a mock of the database.
- Conventional Commits and branch names as in [git-workflow.md](process/git-workflow.md).

## 6. Local development environment

Docker Desktop and PostgreSQL 17 are present on this machine. Plan: `docker compose up` for PostgreSQL only, run the API and Vite dev server with Node directly; `localhost` counts as a secure context, so camera and push can be tried without a certificate. PostgreSQL 14 is also installed on this machine; the project database runs in its own Docker container on a dedicated port so the two cannot be confused.
