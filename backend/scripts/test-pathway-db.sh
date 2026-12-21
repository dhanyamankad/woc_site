#!/usr/bin/env bash

set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"

INITDB="$(find /usr/lib/postgresql -path '*/bin/initdb' \
    | sort -V | tail -n 1)"

if [[ -z "$INITDB" ]]; then
    echo "PostgreSQL server tools not found."
    exit 1
fi

BIN="$(dirname "$INITDB")"
TEST_DIR="$(mktemp -d /tmp/woc-db-test.XXXXXX)"

cleanup() {
    "$BIN/pg_ctl" -D "$TEST_DIR/data" \
        -m immediate -w stop >/dev/null 2>&1 || true
    rm -rf "$TEST_DIR"
}

trap cleanup EXIT

mkdir -p "$TEST_DIR/socket"

echo "===== INITIALISING ISOLATED TEST DATABASE ====="

"$BIN/initdb" \
    -D "$TEST_DIR/data" \
    -U woc_test_admin \
    -A trust \
    --no-locale \
    > "$TEST_DIR/init.log"

"$BIN/pg_ctl" \
    -D "$TEST_DIR/data" \
    -l "$TEST_DIR/postgres.log" \
    -o "-c listen_addresses='' -k $TEST_DIR/socket -p 55432" \
    -w start

export PGHOST="$TEST_DIR/socket"
export PGPORT=55432
export PGUSER=woc_test_admin
export PGDATABASE=postgres
export PGSSLMODE=disable

unset PGPASSWORD PGSERVICE PGSERVICEFILE PGOPTIONS

echo "===== CREATING TEST-ONLY SUPABASE ROLE STUBS ====="

psql -X -v ON_ERROR_STOP=1 <<'SQL'
CREATE ROLE anon NOLOGIN;
CREATE ROLE authenticated NOLOGIN;
CREATE ROLE service_role NOLOGIN BYPASSRLS;

CREATE SCHEMA auth;

CREATE TABLE auth.users (
    id uuid PRIMARY KEY
);

GRANT USAGE ON SCHEMA public
TO anon, authenticated, service_role;
SQL

echo "===== EXECUTING ALL MIGRATIONS ====="

for migration in "$ROOT"/supabase/migrations/*.sql; do
    echo "Testing: $(basename "$migration")"

    psql -X -v ON_ERROR_STOP=1 \
        -f "$migration" >/dev/null

    echo "PASS: $(basename "$migration")"
done

echo "===== DATABASE STRUCTURE ====="

psql -X -v ON_ERROR_STOP=1 <<'SQL'
SELECT name, slug FROM public.domains ORDER BY name;

SELECT code, name FROM public.pathways ORDER BY code;

SELECT tablename, rowsecurity
FROM pg_tables
WHERE schemaname='public'
ORDER BY tablename;
SQL

if [[ -f "$ROOT/backend/tests/pathway-db.sql" ]]; then
    echo "===== PATHWAY INTEGRATION TESTS ====="

    psql -X -v ON_ERROR_STOP=1 \
        -f "$ROOT/backend/tests/pathway-db.sql"
fi

echo "SUCCESS: ALL MIGRATIONS PASSED"
