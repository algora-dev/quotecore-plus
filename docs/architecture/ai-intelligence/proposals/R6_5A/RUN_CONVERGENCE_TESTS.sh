#!/usr/bin/env bash
# Run from repository root. Pure source test, no server packages/DB required.
set -euo pipefail
repo=$(pwd); work=$(mktemp -d); trap 'rm -rf "$work"' EXIT
export NODE_PATH="${NODE_PATH:-$(npm root -g)}:$repo/node_modules"
export REPO="$repo" WORK="$work"
mkdir -p "$work/src/app" "$work/src/tests"
cp -a "$repo/app/lib" "$work/src/app/"
cp -a "$repo/tests/convergence" "$work/src/tests/"
node <<'JS'
const ts=require('typescript'),fs=require('fs'),path=require('path');
const w=process.env.WORK,r=process.env.REPO;
const names=['ComponentType','MeasurementType','InputMode','WasteType','PitchType','MeasurementSystem','normalizeMeasurementSystem','PricingStrategy'];
const f=ts.createSourceFile('types.ts',fs.readFileSync(path.join(r,'app/lib/types.ts'),'utf8'),ts.ScriptTarget.Latest,true);
const selected=f.statements.filter(n=>(ts.isTypeAliasDeclaration(n)||ts.isFunctionDeclaration(n))&&n.name&&names.includes(n.name.text));
if(selected.length!==names.length)throw Error('shared pricing/measurement type declarations changed');
// Copy exact declarations and the exact normalizeMeasurementSystem implementation.
// Omit unrelated generated DB aliases; no pricing or assistant logic is stubbed.
fs.writeFileSync(path.join(w,'src/app/lib/types.ts'),selected.map(n=>n.getText(f)).join('\n')+'\n');
// The real runModelLoop imports these modules only for types. Extract the exact
// declarations to avoid installing the unrelated server SDK/DB dependency graph.
// SupabaseClient is an unused opaque external type in this isolated test.
function extractInterfaces(relative,names,prefix='') {
 const f=ts.createSourceFile(relative,fs.readFileSync(path.join(r,relative),'utf8'),ts.ScriptTarget.Latest,true);
 const nodes=f.statements.filter(n=>ts.isInterfaceDeclaration(n)&&names.includes(n.name.text));
 if(nodes.length!==names.length)throw Error('Smart Assistant interfaces changed: '+relative);
 fs.writeFileSync(path.join(w,'src',relative),prefix+nodes.map(n=>n.getText(f)).join('\n')+'\n');
}
extractInterfaces('app/lib/assistant/llmClient.ts',['LlmMessage','LlmToolCall','LlmToolSchema','ChatTurnInput','ChatTurnResult']);
extractInterfaces('app/lib/smart-assistant/orchestrator.ts',['RegisteredTool','ToolContext'],"import type { LlmToolSchema } from '../assistant/llmClient';\ntype SupabaseClient = unknown;\n");
fs.writeFileSync(path.join(w,'tsconfig.json'),JSON.stringify({compilerOptions:{target:'ES2022',module:'commonjs',moduleResolution:'node',strict:true,esModuleInterop:true,skipLibCheck:true,typeRoots:[process.env.NODE_TYPES_ROOT||path.join(r,'node_modules/@types')],types:['node'],rootDir:path.join(w,'src'),outDir:path.join(w,'compiled'),baseUrl:path.join(w,'src'),paths:{'@/*':['*']},resolveJsonModule:true},include:['src/tests/convergence/*.test.ts','src/app/lib/smart-assistant/v2/domain.test.ts']}));
JS
"${TSC:-tsc}" -p "$work/tsconfig.json" --pretty false
mkdir -p "$work/compiled/node_modules/@"; ln -s "$work/compiled/app" "$work/compiled/node_modules/@/app"
node --test "$work"/compiled/tests/convergence/*.test.js
node --test "$work"/compiled/app/lib/smart-assistant/v2/domain.test.js
