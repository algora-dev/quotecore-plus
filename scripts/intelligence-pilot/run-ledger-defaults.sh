#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/../.."
work=$(mktemp -d); trap 'rm -rf "$work"' EXIT
export NODE_TYPES_ROOT="${NODE_TYPES_ROOT:-$PWD/node_modules/@types}"
"${TSC:-tsc}" --target ES2022 --module commonjs --moduleResolution node --strict --esModuleInterop --skipLibCheck --typeRoots "$NODE_TYPES_ROOT" --types node --rootDir . --outDir "$work" tests/convergence/r65b391b-ledger-defaults.test.ts tests/convergence/r65b371-native-mount.test.ts
node --test "$work/tests/convergence/r65b391b-ledger-defaults.test.js" "$work/tests/convergence/r65b371-native-mount.test.js"
