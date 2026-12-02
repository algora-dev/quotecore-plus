#!/usr/bin/env bash
# Run from cumulative repository root. Requires local Node 22, TypeScript,
# @types/node, and no app runtime. Optional NODE_TYPES_ROOT and TSC overrides.
set -euo pipefail
repo=$(pwd); work=$(mktemp -d); trap 'rm -rf "$work"' EXIT
export NODE_PATH="${NODE_PATH:-$(npm root -g)}:$repo/node_modules"
export REPO="$repo" WORK="$work"
node <<'JS'
const ts=require('typescript'),fs=require('fs'),path=require('path');
const repo=process.env.REPO, work=process.env.WORK;
const source=ts.createSourceFile('types.ts',fs.readFileSync(path.join(repo,'app/lib/types.ts'),'utf8'),ts.ScriptTarget.Latest,true);
const names=['ComponentType','MeasurementType','InputMode','WasteType','PitchType'];
const nodes=source.statements.filter(n=>ts.isTypeAliasDeclaration(n)&&names.includes(n.name.text));
if(nodes.length!==names.length)throw Error('pricing aliases changed');
fs.writeFileSync(path.join(work,'pricing-types.d.ts'),nodes.map(n=>n.getText(source)).join('\n')+'\n');
const root=process.env.NODE_TYPES_ROOT||path.join(repo,'node_modules/@types');
fs.writeFileSync(path.join(work,'tsconfig.json'),JSON.stringify({compilerOptions:{target:'ES2022',module:'commonjs',moduleResolution:'node',strict:true,esModuleInterop:true,skipLibCheck:true,typeRoots:[root],types:['node'],rootDir:repo,outDir:path.join(work,'compiled'),baseUrl:work,paths:{'@/app/lib/types':['pricing-types.d.ts']}},exclude:[path.join(repo,'app/lib/intelligence/owner-pilot/server.ts')],include:['tests/intelligence/*.test.ts','app/lib/intelligence/**/*.ts','app/lib/takeoff/calibrationCandidates.test.ts','app/lib/takeoff/calibrationCoordinates.test.ts'].map(x=>path.join(repo,x))}));
JS
"${TSC:-tsc}" -p "$work/tsconfig.json" --pretty false
node --test "$work"/compiled/tests/intelligence/*.test.js
node --test "$work"/compiled/app/lib/takeoff/calibrationCandidates.test.js "$work"/compiled/app/lib/takeoff/calibrationCoordinates.test.js
