#!/usr/bin/env bash
# Actual PostgreSQL execution on a brand-new disposable local cluster, never a supplied DB URL.
set -euo pipefail
cd "$(dirname "$0")/../.."
if [[ $(id -u) == 0 ]]; then echo 'Run as a non-root local user with PostgreSQL server binaries; no remote DB supported.' >&2; exit 2; fi
if command -v pg_config >/dev/null; then export PATH="$(pg_config --bindir):$PATH"; fi
for bin in initdb pg_ctl psql; do command -v "$bin" >/dev/null || { echo "Missing PostgreSQL executable: $bin" >&2; exit 2; }; done
root=$(mktemp -d); trap 'pg_ctl -D "$root/data" -m immediate stop >/dev/null 2>&1 || true; rm -rf "$root"' EXIT
mkdir "$root/socket"
initdb -D "$root/data" -A trust -U qc_stage_fixture >/dev/null
pg_ctl -D "$root/data" -l "$root/server.log" -o "-h '' -k '$root/socket' -p 55437" -w start >/dev/null
# Explicit host/socket/db/user; strip external psql startup files.
psql -X -v ON_ERROR_STOP=1 -h "$root/socket" -p 55437 -U qc_stage_fixture -d postgres \
 -f tests/intelligence/native-stage-db/bootstrap.sql \
 -f supabase/migrations/20261201150000_intelligence_bip_native_stage.sql \
 -f tests/intelligence/native-stage-db/qualify.sql \
 -f tests/intelligence/native-stage-db/bootstrap-configuration.sql \
 -f supabase/migrations/20261201160000_intelligence_bip_native_configuration_approval.sql \
 -f tests/intelligence/native-stage-db/qualify-configuration.sql
