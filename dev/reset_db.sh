#!/usr/bin/env bash
# LOCAL ONLY: rebuild the test database from scratch with content and one admin (admin / admin-pass-123).
set -euo pipefail
cd "$(dirname "$0")/.."
DB="${PGDATABASE:-portal}"
psql -U postgres -d postgres -q -c "drop database if exists $DB with (force)" -c "create database $DB"
psql -U postgres -d "$DB" -q -v ON_ERROR_STOP=1 -f dev/supabase_shim.sql -f db/schema.sql -f db/schema_part2.sql -f db/schema_part3.sql -f db/seed_content.sql $(ls db/patch_*.sql 2>/dev/null | sed "s/^/-f /") -c "select public._apply_function_grants()" 2>&1 | grep -v NOTICE || true
psql -U postgres -d "$DB" -q -v ON_ERROR_STOP=1 <<'SQL'
select set_config('primora.allow_user_create','on',false);
with u as (insert into auth.users(email, encrypted_password) values ('admin@users.primora.app', extensions.crypt('admin-pass-123', extensions.gen_salt('bf'))) returning id)
insert into public.profiles(id, username, full_name, role, must_change_password) select id, 'admin', 'Portal Admin', 'admin', false from u;
SQL
psql -U postgres -d "$DB" -qc "update public.settings set value='true' where key='ai_mock'"
rm -rf "dev/.storage-$DB"
echo "Local database $DB ready. Admin login: admin / admin-pass-123"
