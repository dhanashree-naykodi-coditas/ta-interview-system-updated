#!/bin/sh
# Development database bootstrap: runs once when the Docker volume is first created.
# The passwords are local development values (see .env.example), never used outside a developer machine.
set -e
psql -v ON_ERROR_STOP=1 -U postgres -d postgres \
  -v dbname=ta_interview \
  -v migrator_pw=ta_dev_migrator \
  -v app_pw=ta_dev_app \
  -v retention_pw=ta_dev_retention \
  -f /opt/ta/roles.sql
