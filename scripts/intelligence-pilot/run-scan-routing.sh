#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/../.."
work=$(mktemp -d); trap 'rm -rf "$work"' EXIT
export NODE_PATH="${NODE_PATH:-$(npm root -g)}:$PWD/node_modules" NODE_TYPES_ROOT="${NODE_TYPES_ROOT:-$PWD/node_modules/@types}" WORK="$work" REPO="$PWD"
python3 tests/structured-geometry/generate_roof_plan_review.py "$work"
python3 tests/structured-geometry/generate_scan_routing.py "$work"
for name in hip raster hybrid ambiguous annotation unsupported; do
 python3 services/intelligence-geometry/pdf_dossier.py "$work/$name.pdf" > "$work/$name-dossier.json"
 if [ "$name" = unsupported ]; then
  if python3 services/intelligence-geometry/pdf_paths.py "$work/$name.pdf" 1:roof > "$work/$name-paths.json"; then echo "Unsupported fixture unexpectedly extracted" >&2; exit 1; fi
 else python3 services/intelligence-geometry/pdf_paths.py "$work/$name.pdf" 1:roof > "$work/$name-paths.json"; fi
done
mkdir -p "$work/src/app" "$work/src/tests/convergence"
cp -a app/lib "$work/src/app/"
cp tests/convergence/r65-scan-routing.test.ts "$work/src/tests/convergence/"
node <<'JS'
const fs=require('fs'),ts=require('typescript'),path=require('path');const w=process.env.WORK,r=process.env.REPO;
const names=['ComponentType','MeasurementType','InputMode','WasteType','PitchType','MeasurementSystem','normalizeMeasurementSystem','PricingStrategy'];const f=ts.createSourceFile('types.ts',fs.readFileSync(path.join(r,'app/lib/types.ts'),'utf8'),ts.ScriptTarget.Latest,true);const selected=f.statements.filter(n=>(ts.isTypeAliasDeclaration(n)||ts.isFunctionDeclaration(n))&&n.name&&names.includes(n.name.text));if(selected.length!==names.length)throw Error('shared type declarations changed');fs.writeFileSync(path.join(w,'src/app/lib/types.ts'),selected.map(n=>n.getText(f)).join('\n')+'\n');
fs.writeFileSync(path.join(w,'tsconfig.json'),JSON.stringify({compilerOptions:{target:'ES2022',module:'commonjs',moduleResolution:'node',strict:true,esModuleInterop:true,skipLibCheck:true,typeRoots:[process.env.NODE_TYPES_ROOT],types:['node'],rootDir:'src',outDir:'compiled',baseUrl:'src',paths:{'@/*':['*']},resolveJsonModule:true},include:['src/tests/convergence/r65-scan-routing.test.ts']}));
JS
"${TSC:-tsc}" -p "$work/tsconfig.json" --pretty false
mkdir -p "$work/compiled/node_modules/@"; ln -s "$work/compiled/app" "$work/compiled/node_modules/@/app"
QC_PLAN_REVIEW_FIXTURES="$work" node --test "$work/compiled/tests/convergence/r65-scan-routing.test.js"
