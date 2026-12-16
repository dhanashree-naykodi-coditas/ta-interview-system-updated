# Local database backup (development)

| | |
|---|---|
| Phase | 10 (interim, development only) |
| Status | v0.1. Applies to the local dev database only (DEC-47 to DEC-49) |
| Related | [../adr/ADR-0014-hosting-and-deployment-model.md](../adr/ADR-0014-hosting-and-deployment-model.md) · NFR-REC-01 (deferred) |

This is the simple approach for your machine. It is **not** the production backup plan: production targets (RPO and RTO), storage, encryption and a restore drill are decided before deployment (NFR-REC-01, TC-PLAT-20).

The dev database is the container `ta-interview-postgres` (`npm run db:up`, port 55432). Dev data is synthetic only.

## Back up

```powershell
docker exec ta-interview-postgres pg_dump -U postgres -d ta_interview -Fc > ta_interview.dump
```

Keep dumps outside the repository (the `.gitignore` also excludes `*.dump`). They hold whatever is in the dev database, so treat them as private even though the data is synthetic.

## Restore

Into a scratch database, to check a dump or look at old data:

```powershell
docker exec ta-interview-postgres createdb -U postgres ta_restore_check
docker exec -i ta-interview-postgres pg_restore -U postgres -d ta_restore_check --no-owner < ta_interview.dump
docker exec ta-interview-postgres dropdb -U postgres ta_restore_check
```

Over the dev database itself, stop the app first, then drop and recreate `ta_interview` before the restore (the roles `ta_app`, `ta_migrator` and `ta_retention` live in the cluster and are kept). Starting again from nothing is also fine: `npm run db:down`, remove the container's volume, `npm run db:up`, then `node apps/api/dist/migrate.js`.

## Checked

Dump and restore into a scratch database were run on 2026-12-16 (about 33 KB; the candidate and interview rows came back). A restore does not re-apply erasures made after the dump; that matters only in production (EC-PRV-03).
