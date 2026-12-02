#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/../.."
work=$(mktemp -d); trap 'rm -rf "$work"' EXIT
export NODE_PATH="${NODE_PATH:-$(npm root -g)}:$PWD/node_modules"
export NODE_TYPES_ROOT="${NODE_TYPES_ROOT:-$PWD/node_modules/@types}"
python3 tests/structured-geometry/test_b382.py
python3 tests/structured-geometry/generate_b382.py "$work"
python3 tests/structured-geometry/export_b382.py "$work" > "$work/geometry.json"
"${TSC:-tsc}" --target ES2022 --module commonjs --moduleResolution node --strict --esModuleInterop --skipLibCheck --typeRoots "$NODE_TYPES_ROOT" --types node --rootDir . --outDir "$work/compiled" tests/convergence/r65b382-reconstruction.test.ts
QC_B382_FIXTURES="$work/geometry.json" node --test "$work/compiled/tests/convergence/r65b382-reconstruction.test.js"
