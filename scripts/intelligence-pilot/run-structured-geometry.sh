#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/../.."
work=$(mktemp -d); trap 'rm -rf "$work"' EXIT
export NODE_PATH="${NODE_PATH:-$(npm root -g)}:$PWD/node_modules"
export NODE_TYPES_ROOT="${NODE_TYPES_ROOT:-$PWD/node_modules/@types}"
python3 tests/structured-geometry/test_extract.py
python3 tests/structured-geometry/generate.py "$work"
python3 tests/structured-geometry/export.py "$work" > "$work/geometry.json"
"${TSC:-tsc}" --target ES2022 --module commonjs --moduleResolution node --strict --esModuleInterop --skipLibCheck --typeRoots "$NODE_TYPES_ROOT" --types node --rootDir . --outDir "$work/compiled" tests/convergence/r65b381-structured-geometry.test.ts tests/convergence/r65b377-owner-pilot.test.ts
QC_STRUCTURED_FIXTURES="$work/geometry.json" node --test "$work/compiled/tests/convergence/r65b381-structured-geometry.test.js" "$work/compiled/tests/convergence/r65b377-owner-pilot.test.js"
if [[ "${QC_REQUIRE_IFC_QUALIFICATION:-false}" == true ]]; then python3 tests/structured-geometry/ifc_qualification.py "$work/ifc.json"; else echo 'IFC kernel gate NOT run; requires installed IfcOpenShell and QC_REQUIRE_IFC_QUALIFICATION=true'; fi
