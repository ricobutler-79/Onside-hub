#!/usr/bin/env bash
# Runs the database security tests against a throwaway database.
# Needs a Postgres you can create databases on, e.g. the local Supabase one:
#   DATABASE_ADMIN_URL=postgresql://postgres:postgres@127.0.0.1:54322/postgres npm run test:db
set -euo pipefail
cd "$(dirname "$0")/.."

ADMIN_URL="${DATABASE_ADMIN_URL:-postgresql://postgres:postgres@127.0.0.1:54322/postgres}"
TEST_DB="onside_hub_test_$$"
TEST_URL="$(printf %s "$ADMIN_URL" | sed -E "s#/[^/?]*(\?|$)#/${TEST_DB}\1#")"

psql "$ADMIN_URL" -qc "create database ${TEST_DB}" >/dev/null
trap 'psql "$ADMIN_URL" -qc "drop database if exists ${TEST_DB}" >/dev/null' EXIT

# Plain Postgres needs stand-ins for Supabase's auth and storage schemas.
psql "$TEST_URL" -q -v ON_ERROR_STOP=1 -f supabase/tests/_local_supabase_stubs.sql >/dev/null
for migration in supabase/migrations/*.sql; do
  psql "$TEST_URL" -q -v ON_ERROR_STOP=1 -f "$migration" >/dev/null
done
psql "$TEST_URL" -q -v ON_ERROR_STOP=1 -f supabase/tests/security.test.sql
