-- Database roles and the application database (docs/database-design.md section 7, ADR-0004).
-- Run once by a database administrator, connected as a superuser to the maintenance database:
--   psql -v ON_ERROR_STOP=1 -v dbname=ta_interview -v migrator_pw=... -v app_pw=... -v retention_pw=... -f db/roles.sql
-- Passwords come from the platform's secret store; none is stored in this repository.
--
--   ta_migrator   owns the schema; used only by the migration step
--   ta_app        used by the API, the worker and the operator tool; cannot change or delete audit rows
--   ta_retention  used only by the retention job and the erasure command; the only role that may delete audit rows

SELECT format('CREATE ROLE ta_migrator LOGIN PASSWORD %L', :'migrator_pw')
  WHERE NOT EXISTS (SELECT FROM pg_roles WHERE rolname = 'ta_migrator') \gexec
SELECT format('CREATE ROLE ta_app LOGIN PASSWORD %L', :'app_pw')
  WHERE NOT EXISTS (SELECT FROM pg_roles WHERE rolname = 'ta_app') \gexec
SELECT format('CREATE ROLE ta_retention LOGIN PASSWORD %L', :'retention_pw')
  WHERE NOT EXISTS (SELECT FROM pg_roles WHERE rolname = 'ta_retention') \gexec

SELECT format('CREATE DATABASE %I OWNER ta_migrator', :'dbname')
  WHERE NOT EXISTS (SELECT FROM pg_database WHERE datname = :'dbname') \gexec

\connect :dbname

REVOKE ALL ON DATABASE :"dbname" FROM PUBLIC;
GRANT CONNECT ON DATABASE :"dbname" TO ta_app, ta_retention, ta_migrator;

-- pg_trgm serves name search (FR-CAND-02); it is a trusted extension, created here so the migrator needs no superuser rights.
CREATE EXTENSION IF NOT EXISTS pg_trgm;

REVOKE ALL ON SCHEMA public FROM PUBLIC;
ALTER SCHEMA public OWNER TO ta_migrator;
GRANT USAGE ON SCHEMA public TO ta_app, ta_retention;
