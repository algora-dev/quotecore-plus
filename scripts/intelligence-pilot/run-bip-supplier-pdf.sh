#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/../.."
work=$(mktemp -d); trap 'rm -rf "$work"' EXIT
export NODE_TYPES_ROOT="${NODE_TYPES_ROOT:-$PWD/node_modules/@types}"
export QC_SYNTHETIC_SUPPLIER_PDF_DIR="$work/fixtures"
python3 scripts/intelligence-pilot/generate-supplier-pdf-fixtures.py "$QC_SYNTHETIC_SUPPLIER_PDF_DIR"
"${TSC:-tsc}" --target ES2022 --module commonjs --moduleResolution node --strict --esModuleInterop --skipLibCheck --typeRoots "$NODE_TYPES_ROOT" --types node --rootDir . --outDir "$work" tests/convergence/r65b394b-supplier-pdf.test.ts
node --test "$work/tests/convergence/r65b394b-supplier-pdf.test.js"
