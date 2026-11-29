#!/usr/bin/env bash
# Isolated review only. No deployment, provider, database, or source mutation.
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
work=$(mktemp -d); trap 'rm -rf "$work"' EXIT
export NODE_PATH="${NODE_PATH:-$(npm root -g)}:$repo/node_modules"
export NODE_TYPES_ROOT="${NODE_TYPES_ROOT:-$repo/node_modules/@types}"
if [[ -z "${TSC:-}" && -x "$repo/node_modules/.bin/tsc" ]]; then export TSC="$repo/node_modules/.bin/tsc"; fi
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
node tests/pricing-r65a/generate-manual-harness.cjs
bash "$here/../R6_5A/RUN_ISOLATED_TESTS.sh"
bash "$here/../R6_5A/RUN_CONVERGENCE_TESTS.sh"
node scripts/test-pricing-strategies.mjs
# Direct additional native suites, outside the established cumulative count.
"${TSC:-tsc}" --target ES2022 --module commonjs --moduleResolution node --strict --esModuleInterop --skipLibCheck --typeRoots "$NODE_TYPES_ROOT" --types node --rootDir . --outDir "$work/native" \
 app/lib/takeoff/calibrationRecompute.test.ts app/lib/takeoff/calibration.test.ts app/lib/takeoff/calibrationCodec.test.ts \
 app/lib/takeoff/precision/precisionGeometry.test.ts app/lib/takeoff/precision/precisionEditor.test.ts app/lib/takeoff/precision/touchOutlines.test.ts app/lib/takeoff/precision/precisionWorkedExamples.test.ts
node --test "$work/native"/app/lib/takeoff/calibration{Recompute,,Codec}.test.js "$work/native"/app/lib/takeoff/precision/{precisionGeometry,precisionEditor,touchOutlines,precisionWorkedExamples}.test.js

# Optional independent actual PDF parser benchmark; no production dependency.
if python3 -c 'import fitz' 2>/dev/null; then
  "${TSC:-tsc}" --target ES2022 --module commonjs --moduleResolution node --strict --esModuleInterop --skipLibCheck --typeRoots "$NODE_TYPES_ROOT" --types node --rootDir . --outDir "$work/pdf" tests/convergence/r65b2-recovery.test.ts tests/convergence/r65b22-review.test.ts
  python3 tests/plan-r65b2/pdf-oracle.py > "$work/fixtures.json"
  node tests/plan-r65b2/check-pdf-oracle.cjs "$work/pdf/app/lib/takeoff" "$work/fixtures.json"
  python3 tests/plan-r65b22/pdf-gap-oracle.py > "$work/gaps.json"
  node tests/plan-r65b2/check-pdf-oracle.cjs "$work/pdf/app/lib/takeoff" "$work/gaps.json"
  python3 tests/plan-r65b22/review-demo-fixture.py > "$work/demo.json"
  node tests/plan-r65b22/build-review-demo.cjs "$work/pdf/app/lib/takeoff" "$work/demo.json" "$work/demo.html"
  if [[ -n "${REVIEW_DEMO_OUT:-}" ]]; then cp "$work/demo.html" "$REVIEW_DEMO_OUT"; fi
else
  echo 'Independent PDF oracle skipped: optional PyMuPDF not installed'
fi

# Optional independent polygon-set oracle (research only; no production dependency).
if python3 -c 'import shapely' 2>/dev/null; then
  "${TSC:-tsc}" --target ES2022 --module commonjs --moduleResolution node --strict --esModuleInterop --skipLibCheck --typeRoots "$NODE_TYPES_ROOT" --types node --rootDir . --outDir "$work/coverage" tests/convergence/r65b3-completeness.test.ts
  python3 tests/plan-r65b3/coverage-oracle.py > "$work/coverage-fixtures.json"
  node tests/plan-r65b3/check-coverage-oracle.cjs "$work/coverage/app/lib/takeoff" "$work/coverage-fixtures.json"
else
  echo 'Independent geometry oracle skipped: optional Shapely not installed'
fi

# Independent component-line and 3D face quantity oracles.
"${TSC:-tsc}" --target ES2022 --module commonjs --moduleResolution node --strict --esModuleInterop --skipLibCheck --typeRoots "$NODE_TYPES_ROOT" --types node --rootDir . --outDir "$work/components" tests/convergence/r65b32-components.test.ts tests/convergence/r65b32-face-quantity.test.ts
node tests/plan-r65b32/check-face-oracle.cjs "$work/components/app/lib/takeoff"
if python3 -c 'import shapely' 2>/dev/null; then
  python3 tests/plan-r65b32/line-oracle.py > "$work/line-fixtures.json"
  node tests/plan-r65b32/check-line-oracle.cjs "$work/components/app/lib/takeoff" "$work/line-fixtures.json"
else
  echo 'Independent line oracle skipped: optional Shapely not installed'
fi
node <<'JS'
const ts=require('typescript'),fs=require('fs');const p='app/components/takeoff/MeasurementEvidenceReview.tsx';
const r=ts.transpileModule(fs.readFileSync(p,'utf8'),{fileName:p,compilerOptions:{jsx:ts.JsxEmit.ReactJSX,target:ts.ScriptTarget.ES2022},reportDiagnostics:true});
const errors=r.diagnostics.filter(d=>d.category===ts.DiagnosticCategory.Error);if(errors.length){console.log(errors);process.exit(1)}console.log('React review TSX transpile syntax check passed; not full typecheck or browser validation');
JS

# Actual bundled worker parser, independent source geometry oracle and public plan audit.
"${TSC:-tsc}" --target ES2022 --module commonjs --moduleResolution node --strict --esModuleInterop --skipLibCheck --typeRoots "$NODE_TYPES_ROOT" --types node --rootDir . --outDir "$work/pdf33" tests/convergence/r65b33-pdf-vectors.test.ts app/lib/takeoff/calibrationRecovery.ts app/lib/takeoff/headlessMeasurement.ts app/lib/takeoff/measurementReviewDisplay.ts
node tests/plan-r65b33/audit-demo.cjs "$work/pdf33/app/lib/takeoff" "$work/public-plan-audit.html"
if [[ -n "${PUBLIC_PLAN_AUDIT_OUT:-}" ]]; then cp "$work/public-plan-audit.html" "$PUBLIC_PLAN_AUDIT_OUT"; fi
if python3 -c 'import fitz' 2>/dev/null; then
 python3 tests/plan-r65b33/pdf-fixtures.py "$work/pdf33-fixtures"
 node tests/plan-r65b33/check-worker.mjs "$work/pdf33/app/lib/takeoff" "$work/pdf33-fixtures" public/pdf.worker.min.mjs
else
 echo 'Actual bundled worker oracle skipped: optional PyMuPDF not installed'
fi
node <<'JS'
const ts=require('typescript'),fs=require('fs');const p='app/components/PdfPagePicker.tsx';const r=ts.transpileModule(fs.readFileSync(p,'utf8'),{fileName:p,compilerOptions:{jsx:ts.JsxEmit.ReactJSX,target:ts.ScriptTarget.ES2022},reportDiagnostics:true});const errors=r.diagnostics.filter(d=>d.category===ts.DiagnosticCategory.Error);if(errors.length){console.log(errors);process.exit(1)}console.log('Picker TSX syntax passed; not full SDK typecheck or browser validation');
JS

# B34 independent physical geometry oracle and actual public schematic audit.
"${TSC:-tsc}" --target ES2022 --module commonjs --moduleResolution node --strict --esModuleInterop --skipLibCheck --typeRoots "$NODE_TYPES_ROOT" --types node --rootDir . --outDir "$work/physical" tests/convergence/r65b34-dimension-geometry.test.ts
node tests/plan-r65b34/audit-physical-demo.cjs "$work/physical/app/lib/takeoff" "$work/physical-demo.html"
if [[ -n "${PHYSICAL_DEMO_OUT:-}" ]]; then cp "$work/physical-demo.html" "$PHYSICAL_DEMO_OUT"; fi
if python3 -c 'import shapely' 2>/dev/null; then
 python3 tests/plan-r65b34/physical-oracle.py > "$work/physical-fixtures.json"
 node tests/plan-r65b34/check-physical-oracle.cjs "$work/physical/app/lib/takeoff" "$work/physical-fixtures.json"
else
 echo 'Independent B34 physical oracle skipped: optional Shapely not installed'
fi
node <<'JS'
const ts=require('typescript'),fs=require('fs');for(const p of ['app/components/takeoff/DimensionGeometryReview.tsx','app/components/takeoff/MeasurementEvidenceReview.tsx']){const d=ts.transpileModule(fs.readFileSync(p,'utf8'),{fileName:p,compilerOptions:{jsx:ts.JsxEmit.ReactJSX,target:ts.ScriptTarget.ES2022},reportDiagnostics:true}).diagnostics.filter(x=>x.category===ts.DiagnosticCategory.Error);if(d.length){console.error(d);process.exit(1)}console.log(p+' TSX syntax passed; not full React typecheck or browser validation');}
JS

# B35 independent, actual bundled PDF worker association benchmark; fixture-only
# topology registration, no production dependency or verified raster claim.
"${TSC:-tsc}" --target ES2022 --module commonjs --moduleResolution node --strict --esModuleInterop --skipLibCheck --typeRoots "$NODE_TYPES_ROOT" --types node --rootDir . --outDir "$work/association" tests/convergence/r65b35-source-association.test.ts
if python3 -c 'import fitz' 2>/dev/null; then
 python3 tests/plan-r65b35/source-fixtures.py "$work/source-fixtures"
 node tests/plan-r65b35/check-worker.mjs "$work/association/app/lib/takeoff" "$work/source-fixtures" public/pdf.worker.min.mjs "$work/source-examples.json"
 python3 tests/plan-r65b35/build-demo.py "$work/source-fixtures/plans.pdf" "$work/source-examples.json" "$work/source-demo.html"
 if [[ -n "${SOURCE_DEMO_OUT:-}" ]]; then cp "$work/source-demo.html" "$SOURCE_DEMO_OUT"; fi
else
 echo 'B35 actual PDF worker association oracle skipped: optional PyMuPDF not installed'
fi
node <<'JS'
const ts=require('typescript'),fs=require('fs');for(const p of ['app/components/takeoff/DimensionSourceReview.tsx','app/components/takeoff/MeasurementEvidenceReview.tsx']){const d=ts.transpileModule(fs.readFileSync(p,'utf8'),{fileName:p,compilerOptions:{jsx:ts.JsxEmit.ReactJSX,target:ts.ScriptTarget.ES2022},reportDiagnostics:true}).diagnostics.filter(x=>x.category===ts.DiagnosticCategory.Error);if(d.length){console.error(d);process.exit(1)}console.log(p+' TSX syntax passed; not full React typecheck or browser validation');}
JS

# B351 expanded assembly regression and B36 recovery/qualification candidate.
"${TSC:-tsc}" --target ES2022 --module commonjs --moduleResolution node --strict --esModuleInterop --skipLibCheck --typeRoots "$NODE_TYPES_ROOT" --types node --rootDir . --outDir "$work/recovery" tests/convergence/r65b36-recovery.test.ts tests/convergence/r65b36-investigation.test.ts
node --test "$work/recovery"/tests/convergence/r65b36-*.test.js
python3 "$here/../R6_5B36/qualify_measurement_eval.py" --self-test
python3 "$here/../R6_5B351/assembly-fixtures.py" "$work/assembly"
node tests/plan-r65b35/check-worker.mjs "$work/association/app/lib/takeoff" "$work/assembly" public/pdf.worker.min.mjs
python3 tests/plan-r65b36/fragment-fixtures.py "$work/fragments"
node tests/plan-r65b36/check-worker.mjs "$work/recovery/app/lib/takeoff" "$work/fragments" public/pdf.worker.min.mjs
node <<'JS'
const ts=require('typescript'),fs=require('fs'),p='app/components/takeoff/MeasurementRecoveryReview.tsx';const d=ts.transpileModule(fs.readFileSync(p,'utf8'),{fileName:p,compilerOptions:{jsx:ts.JsxEmit.ReactJSX,target:ts.ScriptTarget.ES2022},reportDiagnostics:true}).diagnostics.filter(x=>x.category===ts.DiagnosticCategory.Error);if(d.length)throw Error(JSON.stringify(d));console.log('Recovery UI TSX syntax passed (not mounted).');
JS

# B361 pilot: mock transport only, synthetic source crops, optional browser.
"${TSC:-tsc}" --target ES2022 --module commonjs --moduleResolution node --strict --esModuleInterop --skipLibCheck --typeRoots "$NODE_TYPES_ROOT" --types node --rootDir . --outDir "$work/pilot" tests/convergence/r65b361-pilot.test.ts scripts/intelligence-pilot/run-pilot.ts
node --test "$work/pilot/tests/convergence/r65b361-pilot.test.js"
QC_PILOT_DEMO_DIR="$work/pilot-demo" python3 scripts/intelligence-pilot/test_prepare_sources.py
if [[ -f "$work/pilot-demo/packet.json" ]]; then
 python3 scripts/intelligence-pilot/build_review.py "$work/pilot-demo" "$work/pilot-demo.html"
 if python3 -c 'import playwright' 2>/dev/null && [[ -x /usr/bin/chromium ]]; then python3 scripts/intelligence-pilot/test_review.py "$work/pilot-demo.html"; else echo 'Standalone Chromium review skipped: optional dependency'; fi
 if [[ -n "${PILOT_DEMO_OUT:-}" ]]; then cp "$work/pilot-demo.html" "$PILOT_DEMO_OUT"; fi
else echo 'Raster OCR fixture not available; offline browser test skipped'; fi

# R6.5B362: actual native offcut solver, no pricing adapter or provider.
"${TSC:-tsc}" --target ES2022 --module commonjs --moduleResolution node --strict --esModuleInterop --skipLibCheck --typeRoots "$NODE_TYPES_ROOT" --types node --rootDir . --outDir "$work/material" tests/convergence/r65b362-material-review.test.ts
node --test "$work/material/tests/convergence/r65b362-material-review.test.js"
if [[ -n "${LOT7_CASES:-}" ]]; then node "$here/run-lot7.cjs" "$work/material/app/lib/takeoff" "$LOT7_CASES" "${LOT7_OUT:-$work/lot7-material-results.json}"; fi

# B363A: protected quantity ledger and multi-library read-only association review.
"${TSC:-tsc}" --target ES2022 --module commonjs --moduleResolution node --strict --esModuleInterop --skipLibCheck --typeRoots "$NODE_TYPES_ROOT" --types node --rootDir . --outDir "$work/ledger" tests/convergence/r65b363a-ledger.test.ts
node --test "$work/ledger/tests/convergence/r65b363a-ledger.test.js"
if [[ -n "${LOT7_CASES:-}" ]]; then node "$newhere/run-lot7-ledger.cjs" "$work/ledger/app/lib/intelligence/quantities" "$LOT7_CASES" "${LOT7_LEDGER_OUT:-$work/lot7-ledger.json}"; fi

# B363B: compare material methods, naming audit, optional private real-project replay.
"${TSC:-tsc}" --target ES2022 --module commonjs --moduleResolution node --strict --esModuleInterop --skipLibCheck --typeRoots "$NODE_TYPES_ROOT" --types node --rootDir . --outDir "$work/scenarios" tests/convergence/r65b363b-material-scenarios.test.ts
node --test "$work/scenarios/tests/convergence/r65b363b-material-scenarios.test.js"
if [[ -n "${LOT7_CASES:-}" ]]; then node "$stagehere/run-lot7-material-scenarios.cjs" "$work/scenarios" "$LOT7_CASES" "${LOT7_SCENARIOS_OUT:-$work/lot7-scenarios.json}"; fi

# B363C matching/readiness tests, native catalogue shapes with mocked access.
"${TSC:-tsc}" --target ES2022 --module commonjs --moduleResolution node --strict --esModuleInterop --skipLibCheck --typeRoots "$NODE_TYPES_ROOT" --types node --rootDir . --outDir "$work/matching" tests/convergence/r65b363c-library-matching.test.ts
node --test "$work/matching/tests/convergence/r65b363c-library-matching.test.js"
if [[ -n "${LOT7_CASES:-}" ]]; then node "$matchhere/run-lot7-matching.cjs" "$work/matching" "$LOT7_CASES" "${LOT7_MATCHING_OUT:-$work/lot7-matching.json}"; fi

# B363D unified review, fresh host inputs, selection and stale invalidation.
"${TSC:-tsc}" --target ES2022 --module commonjs --moduleResolution node --strict --esModuleInterop --skipLibCheck --typeRoots "$NODE_TYPES_ROOT" --types node --rootDir . --outDir "$work/unified" tests/convergence/r65b363d-unified-review.test.ts
node --test "$work/unified/tests/convergence/r65b363d-unified-review.test.js"
node <<'JS'
const ts=require('typescript'),fs=require('fs');for(const p of ['app/components/intelligence/UnifiedQuantityReview.tsx','app/lib/smart-assistant/library-workflow/intelligence-review.server.ts']){const d=ts.transpileModule(fs.readFileSync(p,'utf8'),{fileName:p,compilerOptions:{jsx:ts.JsxEmit.ReactJSX,target:ts.ScriptTarget.ES2022},reportDiagnostics:true}).diagnostics.filter(x=>x.category===ts.DiagnosticCategory.Error);if(d.length)throw Error(JSON.stringify(d));console.log(p+' syntax passed; full application typecheck and mount not performed');}
JS
if [[ -n "${LOT7_CASES:-}" ]]; then node "$unifiedhere/run-lot7-unified.cjs" "$work/unified" "$LOT7_CASES" "${LOT7_UNIFIED_OUT:-$work/lot7-unified.json}"; fi

# B37 actual review boundary and optional isolated browser-to-engine test.
"${TSC:-tsc}" --target ES2022 --module commonjs --moduleResolution node --strict --esModuleInterop --skipLibCheck --typeRoots "$NODE_TYPES_ROOT" --types node --rootDir . --outDir "$work/workstation" tests/convergence/r65b37-workstation.test.ts
node --test "$work/workstation/tests/convergence/r65b37-workstation.test.js"
if python3 -c 'import playwright' 2>/dev/null && [[ -x /usr/bin/chromium ]]; then
 python3 "$workstationhere/test-workstation.py" "$work/workstation"
 if [[ -n "${LOT7_CASES:-}" ]]; then python3 "$workstationhere/test-workstation.py" "$work/workstation" "$LOT7_CASES"; fi
else echo 'Workstation browser tests skipped: optional dependencies'; fi

# R6.5B371 read-only native mount core, mock auth/DB ports; no SDK build claim.
"${TSC:-tsc}" --target ES2022 --module commonjs --moduleResolution node --strict --esModuleInterop --skipLibCheck --typeRoots "$NODE_TYPES_ROOT" --types node --rootDir . --outDir "$work/native-mount" tests/convergence/r65b371-native-mount.test.ts
node --test "$work/native-mount/tests/convergence/r65b371-native-mount.test.js"
node <<'JS'
const ts=require('typescript'),fs=require('fs');for(const p of ['app/components/intelligence/UnifiedQuantityReview.tsx','app/lib/smart-assistant/library-workflow/native-review-pilot.server.ts','app/(auth)/[workspaceSlug]/quotes/[id]/intelligence-review/page.tsx']){const d=ts.transpileModule(fs.readFileSync(p,'utf8'),{fileName:p,compilerOptions:{jsx:ts.JsxEmit.ReactJSX,target:ts.ScriptTarget.ES2022},reportDiagnostics:true}).diagnostics.filter(x=>x.category===ts.DiagnosticCategory.Error);if(d.length)throw Error(JSON.stringify(d));console.log(p+' syntax passed; SDK build and real mount not performed');}
JS

# R6.5B372 strict rescan gate and local artifact verification.
"${TSC:-tsc}" --target ES2022 --module commonjs --moduleResolution node --strict --esModuleInterop --skipLibCheck --typeRoots "$NODE_TYPES_ROOT" --types node --rootDir . --outDir "$work/rescan" tests/convergence/r65b372-rescan.test.ts
node --test "$work/rescan/tests/convergence/r65b372-rescan.test.js"

# R6.5B373 configurable review tolerance and source-directed investigation.
"${TSC:-tsc}" --target ES2022 --module commonjs --moduleResolution node --strict --esModuleInterop --skipLibCheck --typeRoots "$NODE_TYPES_ROOT" --types node --rootDir . --outDir "$work/convergence373" tests/convergence/r65b373-convergence.test.ts
node --test "$work/convergence373/tests/convergence/r65b373-convergence.test.js"

# B374 scoped settings and source-region reread execution; operator only.
"${TSC:-tsc}" --target ES2022 --module commonjs --moduleResolution node --strict --esModuleInterop --skipLibCheck --typeRoots "$NODE_TYPES_ROOT" --types node --rootDir . --outDir "$work/settings374" tests/convergence/r65b374-settings-reread.test.ts app/lib/intelligence/quantities/private-evidence-files.ts
node --test "$work/settings374/tests/convergence/r65b374-settings-reread.test.js"
if python3 -c 'import fitz' 2>/dev/null; then
 node scripts/intelligence-pilot/test-reread-regions.cjs "$work/settings374"
else echo 'B374 actual region oracle skipped: optional PyMuPDF unavailable'; fi

# B375 intake, source proofs, private reviewed publication.
"${TSC:-tsc}" --target ES2022 --module commonjs --moduleResolution node --strict --esModuleInterop --skipLibCheck --typeRoots "$NODE_TYPES_ROOT" --types node --rootDir . --outDir "$work/intake375" tests/convergence/r65b375-intake.test.ts scripts/intelligence-pilot/publish-reviewed-snapshot.ts
node --test "$work/intake375/tests/convergence/r65b375-intake.test.js"
node --check scripts/intelligence-pilot/accept-native-intake.cjs
node <<'JS'
const ts=require('typescript'),fs=require('fs');for(const p of ['app/components/intelligence/PilotJobIntake.tsx','app/(auth)/[workspaceSlug]/quotes/[id]/summary/page.tsx','app/(auth)/[workspaceSlug]/quotes/[id]/intelligence-review/page.tsx','app/lib/smart-assistant/library-workflow/native-review-pilot.server.ts']){const d=ts.transpileModule(fs.readFileSync(p,'utf8'),{fileName:p,compilerOptions:{jsx:ts.JsxEmit.ReactJSX,target:ts.ScriptTarget.ES2022},reportDiagnostics:true}).diagnostics.filter(x=>x.category===ts.DiagnosticCategory.Error);if(d.length)throw Error(JSON.stringify(d));console.log(p+' syntax passed; no SDK build or live browser mount');}
JS

# B376 recovery, publication and ordinary takeoff reservation.
"${TSC:-tsc}" --target ES2022 --module commonjs --moduleResolution node --strict --esModuleInterop --skipLibCheck --typeRoots "$NODE_TYPES_ROOT" --types node --rootDir . --outDir "$work/hardening376" tests/convergence/r65b376-hardening.test.ts
node --test "$work/hardening376/tests/convergence/r65b376-hardening.test.js"
node <<'JS'
const ts=require("typescript"),fs=require("fs");for(const p of ["app/(auth)/[workspaceSlug]/quotes/[id]/intelligence-review/page.tsx", "app/(auth)/[workspaceSlug]/quotes/[id]/takeoff/actions.ts", "app/(auth)/[workspaceSlug]/quotes/[id]/takeoff/page.tsx", "app/api/takeoff/ai-scan-v3/route.ts", "app/api/takeoff/calibration/route.ts", "app/api/takeoff/scan-jobs/route.ts", "app/components/PdfPagePicker.tsx", "app/components/intelligence/PilotJobIntake.tsx", "app/lib/intelligence/quantities/pilot-intake.ts", "app/lib/intelligence/quantities/pilot-publication.ts", "app/lib/intelligence/quantities/pilot-recovery.ts", "app/lib/intelligence/quantities/pilot-takeoff-guard.ts", "app/lib/smart-assistant/library-workflow/native-review-pilot.server.ts", "app/lib/takeoff/pdfPageHints.ts", "app/lib/takeoff/pdfPickerSession.ts"]){const d=ts.transpileModule(fs.readFileSync(p,"utf8"),{fileName:p,compilerOptions:{jsx:ts.JsxEmit.ReactJSX,target:ts.ScriptTarget.ES2022},reportDiagnostics:true}).diagnostics.filter(x=>x.category===ts.DiagnosticCategory.Error);if(d.length)throw Error(JSON.stringify(d));console.log(p+" syntax passed; full SDK build and live runtime unqualified");}
JS
