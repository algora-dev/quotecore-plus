#!/usr/bin/env bash
# Disposable local PostgreSQL only. Never connects to a configured remote project.
set -euo pipefail
cd "$(dirname "$0")/../.."
if [[ $(id -u) == 0 ]]; then echo 'Run as a non-root local user with PostgreSQL server binaries.' >&2; exit 2; fi
if command -v pg_config >/dev/null; then export PATH="$(pg_config --bindir):$PATH"; fi
for bin in initdb pg_ctl psql; do command -v "$bin" >/dev/null || { echo "Missing PostgreSQL executable: $bin" >&2; exit 2; }; done
root=$(mktemp -d); trap 'pg_ctl -D "$root/data" -m immediate stop >/dev/null 2>&1 || true; rm -rf "$root"' EXIT
mkdir "$root/socket"
initdb -D "$root/data" -A trust -U qc_capacity_fixture >/dev/null
pg_ctl -D "$root/data" -l "$root/server.log" -o "-h '' -k '$root/socket' -p 55438" -w start >/dev/null
p=(psql -X -v ON_ERROR_STOP=1 -h "$root/socket" -p 55438 -U qc_capacity_fixture -d postgres)
"${p[@]}" -f tests/intelligence/custom-capacity-db/bootstrap.sql -f supabase/migrations/20261201170000_custom_billing_only_component_capacity.sql -f tests/intelligence/custom-capacity-db/qualify.sql
# Last slot: first transaction holds the company lock until commit; second must wait then fail.
"${p[@]}" >"$root/first.log" 2>&1 <<SQL &
BEGIN;
INSERT INTO component_library VALUES(100,'00000000-0000-4000-8000-000000000005',true,false);
\! touch '$root/ready'
SELECT pg_sleep(3);
COMMIT;
SQL
pid=$!
for _ in $(seq 1 100); do [[ -e "$root/ready" ]] && break; sleep .05; done
[[ -e "$root/ready" ]] || { cat "$root/first.log"; exit 1; }
if "${p[@]}" -v VERBOSITY=verbose -c "INSERT INTO component_library VALUES(101,'00000000-0000-4000-8000-000000000005',true,false)" >"$root/second.log" 2>&1; then echo 'Concurrent insert bypassed cap'; exit 1; fi
wait "$pid"; cat "$root/first.log" "$root/second.log"
grep -q 'P0010' "$root/second.log"
[[ $("${p[@]}" -Atc "SELECT company_component_count('00000000-0000-4000-8000-000000000005')") == 1 ]]
echo 'Concurrent last-slot check passed.'
