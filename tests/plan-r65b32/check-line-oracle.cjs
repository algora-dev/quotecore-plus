const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const {compareComponentLines}=require(path.resolve(process.argv[2],'componentCompleteness.js'));
const fixtures=JSON.parse(fs.readFileSync(process.argv[3],'utf8'));
const frame={quoteId:'q',viewId:'v',rasterSha256:'a'.repeat(64),scanRevision:'s',calibrationRevision:'c',componentEvidenceRevision:'e',scene:{pageId:'p',imageRevision:'i',frameKey:'f',sourceWidth:1000,sourceHeight:800}};
const plan={identity:{documentHash:'b'.repeat(64),pageIndex:0,pageId:'p',imageRevision:'i',viewId:'v'},sourceWidth:1000,sourceHeight:800,view:{x:0,y:0,width:1000,height:800}};
const p=([x,y])=>({x,y});let max=0,checks=0;const t=performance.now();
for(const [i,x] of fixtures.entries()){
 const refs=x.ref.map(([a,b],j)=>({id:'ref'+j,p1:p(a),p2:p(b)}));
 const shapes=x.scan.map(([a,b],j)=>({id:'s'+j,label:'',kind:'ridges',points:[p(a),p(b)],issues:[]}));
 const evidence={frame,revision:'e',expectedPlan:plan,plan:{...plan,labels:[],segments:refs,complete:true},layers:[{id:'roof',completeKinds:['ridges']}],references:refs.map(s=>({segmentId:s.id,layerId:'roof',kind:'ridges'})),scanLayers:shapes.map(s=>({shapeId:s.id,layerId:'roof'}))};
 const r=compareComponentLines(frame,shapes,evidence);assert.equal(r.state,'compared',`case ${i}: ${r.reason}`);const m=r.metrics.find(m=>m.kind==='ridges');
 const actual=[m.referencePx,m.scanSummedPx,m.matchedReferencePx,m.missingPx,m.extraPx,m.duplicateExcessPx];
 for(let j=0;j<actual.length;j++){const err=Math.abs(actual[j]-x.expected[j]);assert.ok(err<1e-6,`case ${i} field ${j}: ${actual[j]} vs ${x.expected[j]}`);max=Math.max(max,err);checks++;}
}
console.log(`GEOS independent synthetic line oracle: ${fixtures.length} cases, ${checks} scalar checks passed; max absolute discrepancy ${max.toExponential(4)} px; candidate evaluation ${(performance.now()-t).toFixed(1)} ms (oracle generation excluded)`);
