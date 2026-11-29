// Run the actual compiled TypeScript coverage engine against GEOS answers.
const assert=require('node:assert/strict');
const fs=require('node:fs');const path=require('node:path');const {performance}=require('node:perf_hooks');
const {compareGeometryCoverage}=require(path.join(process.argv[2],'geometryCompleteness.js'));
const {buildSourceToScene}=require(path.join(process.argv[2],'calibrationCoordinates.js'));
const f=JSON.parse(fs.readFileSync(process.argv[3],'utf8'));const m=buildSourceToScene(1000,800);
const frame={quoteId:'synthetic',viewId:'roof',rasterSha256:'a'.repeat(64),calibrationRevision:'cal',scanRevision:'scan',geometryEvidenceRevision:'e',scene:{pageId:'p',imageRevision:'i',frameKey:'f',sourceWidth:1000,sourceHeight:800,sceneWidth:m.sceneWidth,sceneHeight:m.sceneHeight,sourceToScene:m.transform,coordinateFrame:'takeoff-scene-v1',geometryVersion:1}};
const group=(points,id,role)=>({id,role,segments:points.map((p1,i)=>({id:`${id}:${i}`,p1,p2:points[(i+1)%points.length]}))});
let maxError=0,checks=0;const t=performance.now();
for(const x of f){const e={frame,revision:'e',scope:'single_nonoverlapping_layer',coverage:'complete',origin:'manual_reference',groups:[...x.reference.map((p,i)=>group(p,`r${i}`,'roof')),...x.opening.map((p,i)=>group(p,`o${i}`,'opening'))]};const s=x.scan.map((points,i)=>({id:`s${i}`,label:'scan',kind:'outline',points,issues:[]}));const r=compareGeometryCoverage(frame,s,e);assert.equal(r.state,'compared',`case ${x.id}: ${r.reason}`);for(const [k,v] of Object.entries(x.expected)){const error=Math.abs(r.metrics[k]-v);maxError=Math.max(maxError,error);assert.ok(error<=Math.max(1e-7,Math.abs(v)*1e-10),`case ${x.id}, ${k}: ${r.metrics[k]} vs ${v}`);checks++;}}
console.log(`GEOS independent synthetic coverage oracle: ${f.length} cases, ${checks} scalar checks passed; max absolute discrepancy ${maxError.toExponential(4)} px²; candidate evaluation ${(performance.now()-t).toFixed(1)} ms (including assertions; excludes oracle generation)`);
