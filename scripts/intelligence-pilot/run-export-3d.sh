#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/../.."
work=$(mktemp -d); trap 'rm -rf "$work"' EXIT
export NODE_PATH="${NODE_PATH:-$(npm root -g)}:$PWD/node_modules" NODE_TYPES_ROOT="${NODE_TYPES_ROOT:-$PWD/node_modules/@types}" WORK="$work" REPO="$PWD"
python3 tests/structured-geometry/generate_export_3d.py "$work"
python3 services/intelligence-geometry/pdf_dossier.py "$work/drawing-set.pdf" > "$work/dossier.json"
python3 services/intelligence-geometry/pdf_paths.py "$work/drawing-set.pdf" 1 > "$work/paths.json"
mkdir -p "$work/src/app" "$work/src/tests/convergence"
cp -a app/lib "$work/src/app/"
cp tests/convergence/r65-export-3d.test.ts "$work/src/tests/convergence/"
node <<'JS'
const fs=require('fs'),ts=require('typescript'),path=require('path');const w=process.env.WORK,r=process.env.REPO;
const names=['ComponentType','MeasurementType','InputMode','WasteType','PitchType','MeasurementSystem','normalizeMeasurementSystem','PricingStrategy'];const f=ts.createSourceFile('types.ts',fs.readFileSync(path.join(r,'app/lib/types.ts'),'utf8'),ts.ScriptTarget.Latest,true);const selected=f.statements.filter(n=>(ts.isTypeAliasDeclaration(n)||ts.isFunctionDeclaration(n))&&n.name&&names.includes(n.name.text));if(selected.length!==names.length)throw Error('shared type declarations changed');fs.writeFileSync(path.join(w,'src/app/lib/types.ts'),selected.map(n=>n.getText(f)).join('\n')+'\n');
fs.writeFileSync(path.join(w,'tsconfig.json'),JSON.stringify({compilerOptions:{target:'ES2022',module:'commonjs',moduleResolution:'node',strict:true,esModuleInterop:true,skipLibCheck:true,typeRoots:[process.env.NODE_TYPES_ROOT],types:['node'],rootDir:'src',outDir:'compiled',baseUrl:'src',paths:{'@/*':['*']},resolveJsonModule:true},include:['src/tests/convergence/r65-export-3d.test.ts']}));
JS
"${TSC:-tsc}" -p "$work/tsconfig.json" --pretty false
mkdir -p "$work/compiled/node_modules/@"; ln -s "$work/compiled/app" "$work/compiled/node_modules/@/app"
QC_EXPORT_3D_FIXTURES="$work" node --test "$work/compiled/tests/convergence/r65-export-3d.test.js"
python3 tests/structured-geometry/verify_export_workbook.py "$work"
