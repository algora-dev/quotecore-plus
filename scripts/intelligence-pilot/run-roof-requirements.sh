#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/../.."
work=$(mktemp -d); trap 'rm -rf "$work"' EXIT
export NODE_TYPES_ROOT="${NODE_TYPES_ROOT:-$PWD/node_modules/@types}"
python3 tests/structured-geometry/generate_b383.py "$work"
python3 services/intelligence-geometry/pdf_paths.py "$work/roof-evidence.pdf" 1 > "$work/paths.json"
"${TSC:-tsc}" --target ES2022 --module commonjs --moduleResolution node --strict --esModuleInterop --skipLibCheck --typeRoots "$NODE_TYPES_ROOT" --types node --rootDir . --outDir "$work/compiled" tests/convergence/r65b391a-requirements.test.ts
QC_B391_PATHS="$work/paths.json" node --test "$work/compiled/tests/convergence/r65b391a-requirements.test.js"
