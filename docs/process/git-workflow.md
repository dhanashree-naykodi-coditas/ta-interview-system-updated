# Git Workflow and Conventions

| | |
|---|---|
| Status | Draft v0.1 (Phase 4, in review) |
| Repository state | Local Git repository on `main` with feature branches and gate tags. The code goes to GitHub when you are ready (DEC-48); there is no remote and no CI yet. GitHub Actions can be added later and would run `npm run ci`. |
| Assistant rule | I commit or push only when you ask me to. |

## 1. Branching

Trunk-based, with short-lived branches.

| Branch | Purpose |
|---|---|
| `main` | Always in a state that passes checks. Protected once a host exists: no direct pushes. |
| `feature/<code>-<slug>` | A module feature, e.g. `feature/ext-extension-limit` |
| `fix/<code>-<slug>` | A defect fix |
| `docs/<slug>` | Documentation-only change |
| `chore/<slug>` | Tooling, dependencies, CI |

Branches live for days, not weeks. One module per branch where possible.

## 2. Commits

[Conventional Commits](https://www.conventionalcommits.org/) with the module code as scope:

```
type(scope): short imperative subject

Why, if not obvious.

Refs: FR-EXT-03, T-EXT-04
Co-Authored-By: <assistant> (when the assistant wrote it)
```

Types: `feat`, `fix`, `docs`, `test`, `refactor`, `perf`, `build`, `ci`, `chore`. Scope: lower-case module code (`ext`, `int`, `not`) or `docs`, `ci`, `deps`. Subject at most 72 characters. Every commit that implements a requirement cites its ID in `Refs:`.

## 3. Pull requests

- Title follows the commit format.
- Description lists: requirement/task IDs, what changed, how it was tested, and whether specs, design and tests were updated.
- Checks must pass: tests, lint and static analysis, `python tools/check_docs.py`.
- At least one review before merge (see OQ-41 for who reviews). Merge by squash so each PR is one commit on `main`.
- A PR that changes behaviour without changing the spec is rejected, unless it is a defect fix to match an existing spec.

## 4. Versions and tags

- Semantic Versioning: `0.x.y` until the first production release, then `1.0.0`.
- Tags: `vX.Y.Z` for builds; `gate-G1` … `gate-G8` on the commit where each gate was approved, so any gate's documents can be recovered exactly.

## 5. Things that never go into the repository

Secrets, credentials, push private keys, real candidate data, photos, database dumps. Local configuration uses environment variables with an `.env.example` that has dummy values. A secret scan runs in CI (NFR-SEC-03).
