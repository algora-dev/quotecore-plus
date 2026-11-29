#!/usr/bin/env bash
# Owner-review candidate only. Copies the supplied baseline into a disposable directory.
# Requires Python 3, patch, tar, Node 22, TypeScript and local @types/node.
# No network, DB, provider, deployment or mutation of the supplied repository.
set -euo pipefail
here=$(cd "$(dirname "$0")" && pwd)
repo=$(cd "$here/../../../../.." && pwd)
work=$(mktemp -d); trap 'rm -rf "$work"' EXIT
export NODE_PATH="${NODE_PATH:-$(npm root -g)}:$repo/node_modules"
export NODE_TYPES_ROOT="${NODE_TYPES_ROOT:-$repo/node_modules/@types}"
if [[ -z "${TSC:-}" && -x "$repo/node_modules/.bin/tsc" ]]; then export TSC="$repo/node_modules/.bin/tsc"; fi
verify() {
 python3 - "$here" "$1" "$2" <<'PY'
import sys,json,hashlib,pathlib
here,root,stage=pathlib.Path(sys.argv[1]),pathlib.Path(sys.argv[2]),sys.argv[3]
m=json.loads((here/'candidate-manifest.json').read_text())
assert hashlib.sha256((here/'native-pricing-review.patch').read_bytes()).hexdigest()==m['patch_sha256'],'Patch bytes differ'
for name,hashes in m['changes'].items():
 p=root/name; actual=hashlib.sha256(p.read_bytes()).hexdigest() if p.is_file() else None
 assert actual==hashes[stage],f'{stage} hash mismatch: {name}'
print(f'Candidate {stage}: verified {len(m["changes"])} file identities')
PY
}
verify "$repo" before
mkdir "$work/repo"
(cd "$repo" && tar --exclude='./node_modules' --exclude='./.git' --exclude='./.next' --exclude='./playwright-report' --exclude='./test-results' -cf - .) | (cd "$work/repo" && tar -xf -)
cd "$work/repo"
patch --batch --forward --fuzz=0 --binary -p1 < "$here/native-pricing-review.patch"
verify "$work/repo" after
node tests/pricing-r65a/generate-manual-harness.cjs
bash "$here/../R6_5A/RUN_ISOLATED_TESTS.sh"
bash "$here/../R6_5A/RUN_CONVERGENCE_TESTS.sh"
node scripts/test-pricing-strategies.mjs
