#!/usr/bin/env bash
# Stage an untouched cumulative review archive to a NEW local directory only.
# No dependency install, deployment, database connection, credential access or provider call.
set -euo pipefail
hardeninghere=$(cd "$(dirname "$0")" && pwd)
pilothere=$(cd "$hardeninghere/../R6_5B375" && pwd)
settingshere=$(cd "$pilothere/../R6_5B374" && pwd)
convergencehere=$(cd "$settingshere/../R6_5B373" && pwd)
rescanhere=$(cd "$convergencehere/../R6_5B372" && pwd)
nativehere=$(cd "$rescanhere/../R6_5B371" && pwd)
workstationhere=$(cd "$nativehere/../R6_5B37" && pwd)
unifiedhere=$(cd "$workstationhere/../R6_5B363D" && pwd)
matchhere=$(cd "$unifiedhere/../R6_5B363C" && pwd)
stagehere=$(cd "$matchhere/../R6_5B363B" && pwd)
newhere=$(cd "$stagehere/../R6_5B363A" && pwd)
here=$(cd "$newhere/../R6_5B362" && pwd)
repo=$(cd "$here/../../../../.." && pwd)
pricing="$here/../R6_5A2"
measurement="$here/../R6_5B1"
[[ "$#" == 1 && "$1" == /* ]] || { echo 'Usage: bash PREPARE_ISOLATED_APP.sh /absolute/new/empty-path (must not exist)' >&2; exit 2; }
output=$(realpath -m -- "$1")
[[ ! -e "$output" && ! -L "$output" && "$output" != "$repo" && "$output" != "$repo/"* && "$repo" != "$output/"* ]] || { echo 'Destination must be new and outside the source tree' >&2; exit 2; }
[[ -d "$(dirname "$output")" ]] || { echo 'Destination parent must exist' >&2; exit 2; }
work=$(mktemp -d); trap 'rm -rf "$work"' EXIT
verify() {
 python3 - "$1" "$2" "$3" "$4" <<'PY'
import sys,json,hashlib,pathlib
folder,patch,root,stage=pathlib.Path(sys.argv[1]),sys.argv[2],pathlib.Path(sys.argv[3]),sys.argv[4]
m=json.loads((folder/'candidate-manifest.json').read_text())
assert hashlib.sha256((folder/patch).read_bytes()).hexdigest()==m['patch_sha256'],'Patch bytes differ'
for name,hashes in m['changes'].items():
 p=root/name; actual=hashlib.sha256(p.read_bytes()).hexdigest() if p.is_file() else None
 assert actual==hashes[stage],f'{stage} hash mismatch: {name}'
print(f'{folder.name} {stage}: verified {len(m["changes"])} file identities')
PY
}
verify "$pricing" native-pricing-review.patch "$repo" before
mkdir "$work/repo"
(cd "$repo" && tar --exclude='./node_modules' --exclude='./.git' --exclude='./.next' --exclude='./playwright-report' --exclude='./test-results' -cf - .) | (cd "$work/repo" && tar -xf -)
cd "$work/repo"
patch --batch --forward --fuzz=0 --binary -p1 < "$pricing/native-pricing-review.patch"
verify "$pricing" native-pricing-review.patch "$work/repo" after
verify "$measurement" measurement-review.patch "$work/repo" before
patch --batch --forward --fuzz=0 --binary -p1 < "$measurement/measurement-review.patch"
verify "$measurement" measurement-review.patch "$work/repo" after
verify "$here/../R6_5B2" plan-recovery-review.patch "$work/repo" before
patch --batch --forward --fuzz=0 --binary -p1 < "$here/../R6_5B2/plan-recovery-review.patch"
verify "$here/../R6_5B2" plan-recovery-review.patch "$work/repo" after
verify "$here/../R6_5B22" measurement-evidence-review.patch "$work/repo" before
patch --batch --forward --fuzz=0 --binary -p1 < "$here/../R6_5B22/measurement-evidence-review.patch"
verify "$here/../R6_5B22" measurement-evidence-review.patch "$work/repo" after
verify "$here/../R6_5B3" geometry-completeness-review.patch "$work/repo" before
patch --batch --forward --fuzz=0 --binary -p1 < "$here/../R6_5B3/geometry-completeness-review.patch"
verify "$here/../R6_5B3" geometry-completeness-review.patch "$work/repo" after
verify "$here/../R6_5B32" component-quantity-review.patch "$work/repo" before
patch --batch --forward --fuzz=0 --binary -p1 < "$here/../R6_5B32/component-quantity-review.patch"
verify "$here/../R6_5B32" component-quantity-review.patch "$work/repo" after
verify "$here/../R6_5B33" pdf-vector-review.patch "$work/repo" before
patch --batch --forward --fuzz=0 --binary -p1 < "$here/../R6_5B33/pdf-vector-review.patch"
verify "$here/../R6_5B33" pdf-vector-review.patch "$work/repo" after
verify "$here/../R6_5B34" dimension-geometry-review.patch "$work/repo" before
patch --batch --forward --fuzz=0 --binary -p1 < "$here/../R6_5B34/dimension-geometry-review.patch"
verify "$here/../R6_5B34" dimension-geometry-review.patch "$work/repo" after
verify "$here/../R6_5B35" source-association-review.patch "$work/repo" before
patch --batch --forward --fuzz=0 --binary -p1 < "$here/../R6_5B35/source-association-review.patch"
verify "$here/../R6_5B35" source-association-review.patch "$work/repo" after
verify "$here/../R6_5B351" evidence-reasoning-review.patch "$work/repo" before
patch --batch --forward --fuzz=0 --binary -p1 < "$here/../R6_5B351/evidence-reasoning-review.patch"
verify "$here/../R6_5B351" evidence-reasoning-review.patch "$work/repo" after
verify "$here/../R6_5B36" measurement-recovery-review.patch "$work/repo" before
patch --batch --forward --fuzz=0 --binary -p1 < "$here/../R6_5B36/measurement-recovery-review.patch"
verify "$here/../R6_5B36" measurement-recovery-review.patch "$work/repo" after
verify "$here/../R6_5B361" measurement-pilot-review.patch "$work/repo" before
patch --batch --forward --fuzz=0 --binary -p1 < "$here/../R6_5B361/measurement-pilot-review.patch"
verify "$here/../R6_5B361" measurement-pilot-review.patch "$work/repo" after
verify "$here" material-bridge-review.patch "$work/repo" before
patch --batch --forward --fuzz=0 --binary -p1 < "$here/material-bridge-review.patch"
verify "$here" material-bridge-review.patch "$work/repo" after
verify "$newhere" quantity-ledger-review.patch "$work/repo" before
patch --batch --forward --fuzz=0 --binary -p1 < "$newhere/quantity-ledger-review.patch"
verify "$newhere" quantity-ledger-review.patch "$work/repo" after
verify "$stagehere" material-scenarios-review.patch "$work/repo" before
patch --batch --forward --fuzz=0 --binary -p1 < "$stagehere/material-scenarios-review.patch"
verify "$stagehere" material-scenarios-review.patch "$work/repo" after
verify "$matchhere" library-matching-review.patch "$work/repo" before
patch --batch --forward --fuzz=0 --binary -p1 < "$matchhere/library-matching-review.patch"
verify "$matchhere" library-matching-review.patch "$work/repo" after
verify "$unifiedhere" unified-review.patch "$work/repo" before
patch --batch --forward --fuzz=0 --binary -p1 < "$unifiedhere/unified-review.patch"
verify "$unifiedhere" unified-review.patch "$work/repo" after
verify "$workstationhere" workstation-review.patch "$work/repo" before
patch --batch --forward --fuzz=0 --binary -p1 < "$workstationhere/workstation-review.patch"
verify "$workstationhere" workstation-review.patch "$work/repo" after
verify "$nativehere" native-mount-review.patch "$work/repo" before
patch --batch --forward --fuzz=0 --binary -p1 < "$nativehere/native-mount-review.patch"
verify "$nativehere" native-mount-review.patch "$work/repo" after
verify "$rescanhere" rescan-evidence-review.patch "$work/repo" before
patch --batch --forward --fuzz=0 --binary -p1 < "$rescanhere/rescan-evidence-review.patch"
verify "$rescanhere" rescan-evidence-review.patch "$work/repo" after
verify "$convergencehere" configurable-rescan-review.patch "$work/repo" before
patch --batch --forward --fuzz=0 --binary -p1 < "$convergencehere/configurable-rescan-review.patch"
verify "$convergencehere" configurable-rescan-review.patch "$work/repo" after
verify "$settingshere" settings-reread-review.patch "$work/repo" before
patch --batch --forward --fuzz=0 --binary -p1 < "$settingshere/settings-reread-review.patch"
verify "$settingshere" settings-reread-review.patch "$work/repo" after
verify "$pilothere" pilot-intake-review.patch "$work/repo" before
patch --batch --forward --fuzz=0 --binary -p1 < "$pilothere/pilot-intake-review.patch"
verify "$pilothere" pilot-intake-review.patch "$work/repo" after
verify "$hardeninghere" hardening-review.patch "$work/repo" before
patch --batch --forward --fuzz=0 --binary -p1 < "$hardeninghere/hardening-review.patch"
verify "$hardeninghere" hardening-review.patch "$work/repo" after

# Exclusive directory creation: never merge into or overwrite a checkout.
mkdir -- "$output"
(cd "$work/repo" && tar -cf - .) | (cd "$output" && tar -xf -)
# Ready marker is not a live build or integration approval.
printf '%s\n' 'B376 exact staged patch identities verified. Isolated source only; no build, auth, database, provider or commercial approval.' > "$output/B376_ISOLATED_SOURCE_READY.txt"
printf 'Created isolated candidate source: %s\n' "$output"
