#!/usr/bin/env bash
# R7.0 source measurement + legacy handoff qualification.
# Synthetic disposable PostgreSQL only, no remote credentials or DB URL.
set -euo pipefail
cd "$(dirname "$0")/../.."
if command -v pg_config >/dev/null; then export PATH="$(pg_config --bindir):$PATH"; fi
for bin in initdb pg_ctl psql; do command -v "$bin" >/dev/null || { echo "Missing PostgreSQL executable: $bin" >&2; exit 2; }; done
if [[ $(id -u) == 0 ]]; then echo 'Run as a non-root local user.' >&2; exit 2; fi
root=$(mktemp -d); trap 'pg_ctl -D "$root/data" -m immediate stop >/dev/null 2>&1 || true; rm -rf "$root"' EXIT
mkdir "$root/socket"
initdb -D "$root/data" -A trust -U qc_fixture >/dev/null
pg_ctl -D "$root/data" -l "$root/server.log" -o "-h '' -k '$root/socket' -p 55447" -w start >/dev/null
p=(psql -X -v ON_ERROR_STOP=1 -h "$root/socket" -p 55447 -U qc_fixture -d postgres)
"${p[@]}" -f tests/intelligence/reviewed-roof-handoff-db/bootstrap.sql -f tests/intelligence/source-measurement-handoff-db/extend-synthetic-schema.sql -f supabase/migrations/20261116100000_quote_measurement_imports.sql -f supabase/migrations/20261202120000_intelligence_reviewed_roof_handoff.sql -f supabase/migrations/20261202130000_intelligence_reviewed_roof_mutation_guard.sql -f supabase/migrations/20261205170000_intelligence_source_measurement_handoff.sql -f tests/intelligence/reviewed-roof-handoff-db/qualify.sql -f tests/intelligence/source-measurement-handoff-db/qualify.sql
