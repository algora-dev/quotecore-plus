#!/usr/bin/env bash
# Disposable local PostgreSQL only; never accepts remote database URLs.
set -euo pipefail
cd "$(dirname "$0")/../.."
if [[ $(id -u) == 0 ]]; then echo 'Run as a non-root local user with PostgreSQL server binaries.' >&2; exit 2; fi
if command -v pg_config >/dev/null; then export PATH="$(pg_config --bindir):$PATH"; fi
for bin in initdb pg_ctl psql; do command -v "$bin" >/dev/null || { echo "Missing PostgreSQL executable: $bin" >&2; exit 2; }; done
root=$(mktemp -d); trap 'pg_ctl -D "$root/data" -m immediate stop >/dev/null 2>&1 || true; rm -rf "$root"' EXIT
mkdir "$root/socket"
initdb -D "$root/data" -A trust -U qc_create_fixture >/dev/null
pg_ctl -D "$root/data" -l "$root/server.log" -o "-h '' -k '$root/socket' -p 55439" -w start >/dev/null
p=(psql -X -v ON_ERROR_STOP=1 -h "$root/socket" -p 55439 -U qc_create_fixture -d postgres)
"${p[@]}" -f tests/intelligence/native-stage-db/bootstrap.sql -f supabase/migrations/20261201150000_intelligence_bip_native_stage.sql -f tests/intelligence/native-stage-db/bootstrap-configuration.sql -f supabase/migrations/20261201160000_intelligence_bip_native_configuration_approval.sql -f tests/intelligence/native-stage-db/bootstrap-component-create.sql -f supabase/migrations/20261201170000_custom_billing_only_component_capacity.sql -f supabase/migrations/20261201180000_intelligence_bip_native_component_create.sql -f tests/intelligence/native-stage-db/prepare-component-create.sql -f tests/intelligence/native-stage-db/qualify-component-create.sql
# Race an ordinary writer holding the last available slot. Its commit must invalidate
# the stale reviewed identity snapshot, not allow a second creation.
"${p[@]}" >"$root/ordinary.log" 2>&1 <<SQL &
BEGIN;
INSERT INTO public.component_library(company_id,name,sku) VALUES('10000000-0000-4000-8000-000000000001','Ordinary component','OTHER');
\! touch '$root/ready'
SELECT pg_sleep(1);
COMMIT;
SQL
pid=$!
for _ in $(seq 1 100); do [[ -e "$root/ready" ]] && break; sleep .05; done
[[ -e "$root/ready" ]] || { cat "$root/ordinary.log"; exit 1; }
if "${p[@]}" -c 'SELECT public.create_bip_native_component(request) FROM qc_create_fixture.commits' >"$root/stale.log" 2>&1; then echo 'Stale identity/capacity snapshot accepted'; exit 1; fi
wait "$pid"; cat "$root/ordinary.log" "$root/stale.log"
grep -q 'Native component identity snapshot changed' "$root/stale.log"
[[ $("${p[@]}" -Atc 'SELECT count(*) FROM public.intelligence_bip_native_component_commits') == 0 ]]
"${p[@]}" -c 'DELETE FROM public.component_library'
rm "$root/ready"
# Exact simultaneous retry: both calls can complete but only one component and receipt.
"${p[@]}" >"$root/first.log" 2>&1 <<SQL &
BEGIN;
SET LOCAL ROLE service_role;
SELECT public.create_bip_native_component(request) FROM qc_create_fixture.commits;
\! touch '$root/ready'
SELECT pg_sleep(1);
COMMIT;
SQL
pid=$!
for _ in $(seq 1 100); do [[ -e "$root/ready" ]] && break; sleep .05; done
[[ -e "$root/ready" ]] || { cat "$root/first.log"; exit 1; }
"${p[@]}" -c 'SET ROLE service_role; SELECT public.create_bip_native_component(request) FROM qc_create_fixture.commits'
wait "$pid"; cat "$root/first.log"
[[ $("${p[@]}" -Atc 'SELECT count(*) FROM public.component_library') == 1 ]]
[[ $("${p[@]}" -Atc 'SELECT count(*) FROM public.intelligence_bip_native_component_commits') == 1 ]]
echo 'Native create transaction, ordinary-writer race and concurrent exact retry passed.'
