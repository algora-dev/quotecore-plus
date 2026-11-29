const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const {reconstructDimensionGeometry}=require(path.join(process.argv[2],'dimensionGeometry.js'));
const cases=JSON.parse(fs.readFileSync(process.argv[3],'utf8'));let checks=0,max=0;const modes={};
const close=(a,b,label)=>{const err=Math.abs(a-b);assert.ok(Number.isFinite(a)&&err<1e-7,`${label}: ${a} != ${b}`);max=Math.max(max,err);checks++;};
for(const c of cases){const r=reconstructDimensionGeometry(c.binding,c.input),e=c.expected;assert.equal(r.state,'roof_candidate',`${c.id}: ${JSON.stringify(r.findings)}`);modes[c.mode]=(modes[c.mode]??0)+1;
 for(const [key,v] of [['planM2',e.plan],['grossM2',e.gross],['openingM2',e.opening],['netM2',e.net],['openingCount',e.openingCount]])close(r.totals[key],v,`${c.id} ${key}`);
 assert.equal(r.edges.length,e.edges.length,`case ${c.id} edge count`);const used=new Set();
 for(const edge of e.edges){const dist=(a,b)=>Math.hypot(a.x-b[0],a.y-b[1],a.z-b[2]);const match=r.edges.find(x=>dist(x.a,edge.a)<1e-7&&dist(x.b,edge.b)<1e-7||dist(x.a,edge.b)<1e-7&&dist(x.b,edge.a)<1e-7);assert.ok(match&&!used.has(match.id),`case ${c.id} unmatched edge ${JSON.stringify(edge)}`);used.add(match.id);assert.equal(match.kind,edge.kind);assert.equal(match.faces.length,edge.faces);close(match.lengthM,edge.length,`${c.id} edge`);}
 // Adverse independent source conflict: no quantities permitted.
 const bad=structuredClone(c.input);const d=bad.dimensions.at(-1);d.text=d.cite.raw='999 m';const held=reconstructDimensionGeometry(c.binding,bad);assert.equal(held.state,'held');assert.equal(held.totals,null);
}
console.log(JSON.stringify({cases:cases.length,modes,scalarChecks:checks,adverseDimensionCases:cases.length,maxAbsoluteError:max}));
