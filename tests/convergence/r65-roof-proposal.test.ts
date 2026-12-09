import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {parsePdfPaths,pdfCandidates,parseSelection} from '../../app/lib/intelligence/structured-geometry/pdf-evidence';
import {parseDossier} from '../../app/lib/intelligence/structured-geometry/roof-recognition';
import {suggestedScanPage,routeExtractedPage} from '../../app/lib/intelligence/structured-geometry/scan-routing';
import {roofProposalReview} from '../../app/lib/intelligence/structured-geometry/roof-proposal-review';
import {faceLabelPoint} from '../../app/lib/intelligence/structured-geometry/roof-proposal-consistency';
import {classifyEdgeIncidence,type GeometryDocument} from '../../app/lib/intelligence/structured-geometry/core';
import {proposalHipKind,reconstructFromFallEvidence} from '../../app/lib/intelligence/structured-geometry/roof-proposal-planes';
import {parseProposalCorrection,proposalVertices,applyProposalCorrection} from '../../app/lib/intelligence/structured-geometry/roof-proposal-correction';
import {classifyOutlineVertices} from '../../app/lib/takeoff/outlineGeometry';
import type {PdfPaths,XY} from '../../app/lib/intelligence/structured-geometry/pdf-evidence';
const fixture=process.env.QC_REAL_ROOF_PATHS, dossier=process.env.QC_REAL_ROOF_DOSSIER;
const read=()=>JSON.parse(readFileSync(fixture!,'utf8'));
test('same plane seam is not a valley; sloping perimeter is a rake',()=>{
 assert.equal(classifyEdgeIncidence([{id:'a',hole:false,rise:1,parallel:0},{id:'b',hole:false,rise:-1,parallel:0}],true,true),'coplanar-seam');
 assert.equal(classifyEdgeIncidence([{id:'a',hole:false,rise:0,parallel:1}],false,false),'rake-candidate');
});
test('private Eccles Green regression: native candidate with source evidence, not commercial approval',{skip:!fixture||!dossier},()=>{
 const raw=read(),dRaw=JSON.parse(readFileSync(dossier!,'utf8')),p=parsePdfPaths(raw,raw.sourceHash,14),d=parseDossier(dRaw,p.sourceHash),r=roofProposalReview(p,d)!;
 assert.equal(suggestedScanPage(d),14);assert.equal(routeExtractedPage(p).status,'native-review');assert.equal(p.roofProposal!.faces.length,10);assert.equal(r.runs.length,17);assert.equal(p.roofProposal!.fallEvidence!.length,10);assert.equal(r.independent,true);assert.equal(r.commercialAuthorized,false);assert.ok(Math.abs(r.projected!-168.206)<.01);assert.ok(r.edges.some(e=>e.kind==='valley'));assert.ok(r.edges.some(e=>e.kind==='rake-candidate'));assert.equal(r.edges.filter(e=>e.kind==='broken_hip').length,4);assert.equal(r.edges.filter(e=>e.kind==='hip').length,4);assert.equal(r.edges.filter(e=>e.kind==='ridge').length,5);assert.equal(r.edges.filter(e=>e.kind==='valley').length,4);assert.equal(r.edges.filter(e=>e.kind==='uncertain').length,0);assert.equal(r.unrepresented.length,0);assert.ok(r.uncovered!<.0001);assert.equal(r.model?.selected,10);assert.ok(r.placement!.maxGap<.0011);assert.equal(r.model?.conditionalSurface,null);assert.ok(Math.abs(r.model!.metrics.faces.reduce((n,f)=>n+f.grossSurface,0)-185.595)<.01);
 assert.ok(pdfCandidates(p).every(x=>!x.id.startsWith('proposal-')));assert.throws(()=>parseSelection(p,{ids:['proposal-1'],denominator:100,reference:'Candidate'}));
});
test('private fixture rejects unknown source refs and false approval',{skip:!fixture},()=>{
 let raw=read();raw.roofProposal.lines[0].refs=['0:0:999999'];assert.throws(()=>parsePdfPaths(raw,raw.sourceHash,14),/Unknown proposal stroke/);
 raw=read();raw.roofProposal.reviewRequired=false;assert.throws(()=>parsePdfPaths(raw,raw.sourceHash,14),/review-only/);
 raw=read();raw.calibrationProposal.dimensions[0].a[0]+=1;assert.throws(()=>parsePdfPaths(raw,raw.sourceHash,14),/endpoints/);
 raw=read();raw.roofProposal.fallEvidence[0].downhill=(raw.roofProposal.fallEvidence[0].downhill+90)%360;assert.throws(()=>parsePdfPaths(raw,raw.sourceHash,14),/aligned/);
});

const outline:XY[]=[[0,0],[20,0],[20,10],[10,10],[10,20],[0,20]];
const corners=classifyOutlineVertices(outline.map(([x,y])=>({x,y})));
test('broken hip connects internal junctions; concave origin cannot be a hip; internal valley stays a valley',()=>{
 assert.equal(proposalHipKind('hip',[3,3],[6,7],outline,corners),'broken_hip');
 assert.equal(proposalHipKind('hip',[10,10],[6,7],outline,corners),'uncertain');
 assert.equal(proposalHipKind('hip',[0,0],[6,7],outline,corners),'hip');
 assert.equal(proposalHipKind('hip',[0,5],[6,7],outline,corners),'uncertain');
 assert.equal(proposalHipKind('valley',[3,3],[6,7],outline,corners),'valley');
 assert.equal(proposalHipKind('ridge',[3,3],[6,7],outline,corners),'ridge');
});
const hash='a'.repeat(64);
function sample(rings:XY[][],outer:XY[]):PdfPaths{return {schemaVersion:1,sourceHash:hash,page:1,width:100,height:100,paths:[],candidateCount:0,omitted:{},engine:'test',truncated:false,roofProposal:{outline:outer,outlineRefs:['source'],faces:rings,lines:[],reviewRequired:true},calibrationProposal:{denominator:72/.0254,reviewRequired:true,dimensions:[{label:'1000',metres:1,a:[0,0],b:[1,0],ref:'a',tickRefs:[]},{label:'1000',metres:1,a:[0,0],b:[0,1],ref:'b',tickRefs:[]}]}};}
const rectangle:XY[]=[[0,0],[10,0],[10,10],[0,10]];
const halves:XY[][]=[[[0,0],[5,0],[5,10],[0,10]],[[5,0],[10,0],[10,10],[5,10]]];
function correction(p:PdfPaths,directions:{face:number;pitch:number;downhill:number}[],moves:{vertex:number;point:XY}[]=[]){return parseProposalCorrection(p,{sourceHash:hash,page:1,moves,directions});}
test('concave mono-pitch outline: no fabricated valley, low edge eave, sides rake and high edge review',()=>{
 const p=sample([outline],outline),r=roofProposalReview(p,undefined,correction(p,[{face:0,pitch:15,downhill:270}]))!;
 assert.ok(r.edges.some(e=>e.kind==='rake-candidate'));assert.ok(r.edges.some(e=>e.kind==='eave-candidate'));assert.ok(r.edges.some(e=>e.kind==='high-edge-candidate'));assert.ok(r.edges.every(e=>!['hip','broken_hip','ridge','valley'].includes(e.kind)));assert.equal(r.model?.selected,1);
});
test('different pitch planes can connect at ridge, dogleg valley stays low; source gaps stay held',()=>{
 const p=sample(halves,rectangle);
 const high=roofProposalReview(p,undefined,correction(p,[{face:0,pitch:15,downhill:180},{face:1,pitch:30,downhill:0}]))!;
 assert.equal(high.edges.filter(e=>e.kind==='ridge').length,1);assert.equal(high.model?.conditionalSurface!==null,true);
 const low=roofProposalReview(p,undefined,correction(p,[{face:0,pitch:15,downhill:0},{face:1,pitch:30,downhill:180}]))!;
 assert.equal(low.edges.filter(e=>e.kind==='valley').length,1);
 const conflict=roofProposalReview(p,undefined,correction(p,[{face:0,pitch:15,downhill:90},{face:1,pitch:30,downhill:270}]))!;
 assert.ok(conflict.placement!.maxGap>1);assert.equal(conflict.model?.conditionalSurface,null);assert.equal(conflict.edges.filter(e=>e.kind==='uncertain').length,1);
});
test('uncalibrated and incomplete directions retain useful candidates without invented heights or metres',()=>{
 const p=sample(halves,rectangle);delete p.calibrationProposal;
 const r=roofProposalReview(p,undefined,correction(p,[{face:0,pitch:25,downhill:180}]))!;
 assert.equal(r.projected,null);assert.equal(r.model,null);assert.ok(r.edges.some(e=>e.kind==='eave-candidate'));assert.ok(r.edges.some(e=>e.kind==='uncertain'));assert.ok(r.edges.every(e=>e.physical===null&&e.projected===null));
});
test('partial or disconnected roof planes never invent common datum',()=>{
 const p=sample(halves,rectangle);const r=roofProposalReview(p,undefined,correction(p,[{face:0,pitch:25,downhill:180}]))!;
 assert.equal(r.model?.selected,1);assert.equal(r.placement?.complete,false);assert.equal(r.commercialAuthorized,false);
 const separated:GeometryDocument={schemaVersion:1,format:'pdf',sourceHash:hash,basis:'planar-linework',engine:'test',units:'m',origin:[0,0,0],faces:[0,20].map((x,i)=>({id:String(i),sourceRefs:['source'],outer:rectangle.map(v=>[v[0]+x,v[1],0]),holes:[]})),inventory:{},layers:{},issues:[]};
 const q=reconstructFromFallEvidence(separated,'test',[{face:0,pitch:25,downhill:180},{face:1,pitch:25,downhill:0}])!;assert.equal(q.groups,2);assert.equal(q.result.selected,1);assert.equal(q.complete,false);
});
test('owner correction is source-bound, moves shared nodes and noded perimeter together, recalculates without mutating source',()=>{
 const p=sample(halves,rectangle),before=JSON.stringify(p),vertex=proposalVertices(p).findIndex(v=>v[0]===5&&v[1]===0);
 const c=correction(p,[{face:0,pitch:25,downhill:180},{face:1,pitch:25,downhill:0}],[{vertex,point:[6,0]}]);
 const q=applyProposalCorrection(p,c);assert.equal(q.proposal.faces.filter(f=>f.some(v=>v[0]===6&&v[1]===0)).length,2);assert.ok(q.proposal.outline.some(v=>v[0]===6&&v[1]===0));
 assert.equal(roofProposalReview(p,undefined,c)!.commercialAuthorized,false);assert.equal(JSON.stringify(p),before);
 assert.throws(()=>parseProposalCorrection(p,{...c,page:2}),/match/);assert.throws(()=>parseProposalCorrection(p,{...c,moves:[{vertex,point:[-1,0]}]}));assert.throws(()=>parseProposalCorrection(p,{...c,moves:[{vertex,point:[0,10]}]}));assert.throws(()=>parseProposalCorrection(p,{...c,directions:[{face:0,pitch:NaN,downhill:0}]}));
});

test('private connected graph persists source-backed joins, preserves measurement totals and combines hip types',{skip:!fixture||!dossier},()=>{
 const raw=read(),p=parsePdfPaths(raw,raw.sourceHash,14),d=parseDossier(JSON.parse(readFileSync(dossier!,'utf8')),p.sourceHash),c=p.roofProposal!.connectivity!;
 assert.ok(c);assert.equal(c.runs.length,17);assert.ok(c.runs.every(g=>g.aConnected&&g.bConnected));assert.ok(Math.abs(c.toleranceMetres!-.15)<1e-9);assert.ok(c.joins.length>0);assert.ok(c.joins.some(j=>j.method==='supported-axis-extension'));
 const reopened=parsePdfPaths(JSON.parse(JSON.stringify(p)),p.sourceHash,p.page);assert.deepEqual(reopened.roofProposal!.connectivity,c);
 const r=roofProposalReview(reopened,d)!;const hips=r.componentTotals.find(t=>t.kind==='hip')!;assert.equal(hips.segments,8);assert.equal(hips.physicalKnown,0);assert.equal(hips.physical,0);assert.equal(hips.projectedKnown,8);assert.ok(Math.abs(hips.projected-21.1127)<.02);assert.ok(!r.componentTotals.some(t=>t.kind==='broken_hip'));assert.equal(r.faceMeasurements.length,10);assert.ok(Math.abs(r.faceMeasurements.reduce((n,f)=>n+f.surface!,0)-185.595)<.01);assert.equal(r.commercialAuthorized,false);
});
test('private graph rejects missing joins, over-limit movement and an invented scale',{skip:!fixture},()=>{
 let raw=read();raw.roofProposal.connectivity.joins.shift();assert.throws(()=>parsePdfPaths(raw,raw.sourceHash,14),/Missing inferred join/);
 raw=read();const c=raw.roofProposal.connectivity,j=c.joins[0];j.point[0]+=20;c.runs.find((g:any)=>g.run===j.run)[j.end]=j.point;assert.throws(()=>parsePdfPaths(raw,raw.sourceHash,14),/bounded source movement/);
 raw=read();raw.roofProposal.connectivity.toleranceMetres=.2;assert.throws(()=>parsePdfPaths(raw,raw.sourceHash,14),/number/);
});
test('partial classification does not erase enclosed faces, their projected areas or unrepresented runs',()=>{
 const p=sample(halves,rectangle);p.roofProposal!.lines=[{a:[2,0],b:[2,4],refs:['loose'],connected:false,preferred:true}];p.roofProposal!.connectivity={tolerancePoints:.15,axisTolerancePoints:.15,toleranceMetres:.15,runs:[{run:0,a:[2,0],b:[2,4],aConnected:true,bConnected:false}],joins:[]};
 const r=roofProposalReview(p,undefined,correction(p,[{face:0,pitch:25,downhill:180}]))!;
 assert.equal(r.faceMeasurements.length,2);assert.equal(r.faceMeasurements[0].projected,50);assert.ok(r.faceMeasurements[0].surface!>50);assert.equal(r.faceMeasurements[1].projected,50);assert.equal(r.faceMeasurements[1].surface,null);assert.equal(r.unrepresented.length,1);assert.ok(r.edges.some(e=>e.kind==='uncertain'));assert.equal(r.commercialAuthorized,false);
});

test('shared-edge consistency: numbered faces share one ID, both end junctions and direction evidence',()=>{
 const p=sample(halves,rectangle);p.roofProposal!.lines=[{a:[5,0],b:[5,10],refs:['ridge-source'],connected:true,preferred:true}];
 const r=roofProposalReview(p,undefined,correction(p,[{face:0,pitch:25,downhill:180},{face:1,pitch:25,downhill:0}]))!,a=r.consistency;
 const e=a.edges.find(e=>e.faces.length===2)!;assert.equal(e.kind,'ridge');assert.deepEqual(e.faces,[0,1]);assert.deepEqual(e.sourceRefs,['ridge-source']);assert.equal(e.sourceCoverage,1);assert.equal(e.conflicts.length,0);assert.ok(e.connections.every(c=>c.length===2));assert.deepEqual(e.faceFlow.map(f=>f.flow),['away','away']);
 const valley=roofProposalReview(p,undefined,correction(p,[{face:0,pitch:25,downhill:0},{face:1,pitch:25,downhill:180}]))!.consistency.edges.find(e=>e.faces.length===2)!;assert.equal(valley.id,e.id);assert.equal(valley.kind,'valley');assert.deepEqual(valley.faceFlow.map(f=>f.flow),['towards','towards']);
 assert.deepEqual(a.faces.map(f=>f.number),[1,2]);assert.deepEqual(a.faces.map(f=>f.neighbours),[[1],[0]]);assert.ok(a.faces.every(f=>f.edges.includes(e.id)&&f.pitch===25&&f.shape.length===4));assert.deepEqual(a.globalIssues,[]);
});
test('a plausible closed face cannot create a named component without a supporting run; nearby parallel lines are not support',()=>{
 const p=sample(halves,rectangle);p.roofProposal!.lines=[{a:[5.1,0],b:[5.1,10],refs:['parallel'],connected:true,preferred:true}];
 const r=roofProposalReview(p,undefined,correction(p,[{face:0,pitch:25,downhill:180},{face:1,pitch:25,downhill:0}]))!,e=r.consistency.edges.find(e=>e.faces.length===2)!;
 assert.equal(e.kind,'ridge');assert.ok(e.conflicts.some(s=>s.includes('source-run')));assert.equal(e.sourceCoverage,0);assert.ok(r.consistency.faces.every(f=>f.reviewEdges.includes(e.id)));assert.equal(r.faceMeasurements.length,2);assert.equal(r.componentTotals.find(t=>t.kind==='unresolved-geometry')?.physicalKnown,0);assert.ok(!r.componentTotals.some(t=>t.kind==='ridge'));assert.equal(r.commercialAuthorized,false);
 // A disconnected gap in the source cannot be masked by endpoint-only matches.
 p.roofProposal!.lines=[{a:[5,0],b:[5,4],refs:['a'],connected:true,preferred:true},{a:[5,6],b:[5,10],refs:['b'],connected:true,preferred:true}];
 const q=roofProposalReview(p,undefined,correction(p,[{face:0,pitch:25,downhill:180},{face:1,pitch:25,downhill:0}]))!;
 assert.ok(Math.abs(q.consistency.edges.find(e=>e.faces.length===2)!.sourceCoverage-.8)<1e-6);assert.ok(q.consistency.edges.find(e=>e.faces.length===2)!.conflicts.length);
});
test('shared line with one missing direction stays unknown; two contradictory directions flag both faces',()=>{
 const p=sample(halves,rectangle);p.roofProposal!.lines=[{a:[5,0],b:[5,10],refs:['source'],connected:true,preferred:true}];
 const partial=roofProposalReview(p,undefined,correction(p,[{face:0,pitch:25,downhill:0}]))!,e=partial.consistency.edges.find(e=>e.faces.length===2)!;
 assert.equal(e.kind,'uncertain');assert.ok(e.possibleKinds.includes('valley'));assert.ok(!e.possibleKinds.includes('ridge'));assert.ok(e.issues.some(i=>i.includes('missing')));assert.ok(partial.consistency.faces.every(f=>f.reviewEdges.includes(e.id)));
 const wrong=roofProposalReview(p,undefined,correction(p,[{face:0,pitch:25,downhill:90},{face:1,pitch:25,downhill:270}]))!,bad=wrong.consistency.edges.find(e=>e.faces.length===2)!;
 assert.equal(bad.kind,'uncertain');assert.ok(bad.issues.some(i=>i.includes('disagree')));assert.ok(bad.gap>1);assert.ok(wrong.consistency.faces.every(f=>f.reviewEdges.includes(bad.id)));assert.equal(wrong.model?.conditionalSurface,null);
});
test('open interior edge and uncovered outline held even though remaining face is measurable',()=>{
 const p=sample([halves[0]],rectangle),r=roofProposalReview(p,undefined,correction(p,[{face:0,pitch:25,downhill:180}]))!;
 assert.ok(r.consistency.globalIssues.some(i=>i.includes('uncovered')));assert.ok(r.consistency.edges.some(e=>e.conflicts.some(i=>i.includes('no neighbouring face'))));assert.equal(r.faceMeasurements[0].projected,50);assert.equal(r.componentTotals.find(t=>t.kind==='unresolved-geometry')?.physicalKnown,0);assert.ok(r.componentTotals.some(t=>t.kind==='eave-candidate'&&t.physicalKnown===1));
});
test('private fixture adjacency audit preserves all 31 edges and detects existing shared elevation discrepancies',{skip:!fixture||!dossier},()=>{
 const raw=read(),p=parsePdfPaths(raw,raw.sourceHash,14),d=parseDossier(JSON.parse(readFileSync(dossier!,'utf8')),p.sourceHash),r=roofProposalReview(p,d)!,a=r.consistency;
 assert.equal(a.faces.length,10);assert.equal(a.edges.length,31);assert.equal(a.edges.filter(e=>e.faces.length===2).length,17);assert.equal(a.edges.filter(e=>e.perimeter).length,14);assert.deepEqual(a.globalIssues,[]);assert.ok(a.edges.every(e=>e.conflicts.length===0&&e.sourceRefs.length>0));assert.ok(a.edges.some(e=>e.inferredJoins.length>0));assert.equal(a.edges.filter(e=>e.gap>1e-6).length,17);assert.ok(a.faces.every(f=>f.pitch===25&&f.downhill!==null&&f.neighbours.length>0));assert.equal(a.commercialAuthorized,false);
 const reopened=roofProposalReview(parsePdfPaths(JSON.parse(JSON.stringify(p)),p.sourceHash,p.page),d)!;assert.deepEqual(reopened.consistency,a);
});
test('a supported drawing line separating coplanar faces is not a roofing junction',()=>{
 const p=sample(halves,rectangle);p.roofProposal!.lines=[{a:[5,0],b:[5,10],refs:['decorative'],connected:true,preferred:true}];
 const r=roofProposalReview(p,undefined,correction(p,[{face:0,pitch:25,downhill:180},{face:1,pitch:25,downhill:180}]))!,e=r.consistency.edges.find(e=>e.faces.length===2)!;
 assert.equal(e.kind,'coplanar-seam');assert.ok(e.issues.some(i=>i.includes('drawing detail')));assert.ok(!r.componentTotals.some(t=>t.kind==='coplanar-seam'));assert.equal(r.faceMeasurements.length,2);
});
test('numbered face label stays within a concave shape instead of its empty notch',()=>{
 const concave:XY[]=[[0,0],[10,0],[10,10],[8,10],[8,2],[2,2],[2,10],[0,10]];
 const [x,y]=faceLabelPoint(concave);assert.ok(x>0&&x<10&&y>0&&y<10);assert.ok(y<2||x<2||x>8);
});
test('overlapping candidate faces keep geometry visible but hold named quantities',()=>{
 const p=sample([rectangle,halves[0]],rectangle),r=roofProposalReview(p)!;
 assert.equal(r.consistency.scopeConflict,true);assert.ok(r.consistency.globalIssues.some(i=>i.includes('overlap')));assert.equal(r.consistency.faces.length,2);assert.ok(r.componentTotals.every(t=>t.kind==='unresolved-geometry'&&t.physicalKnown===0));assert.equal(r.commercialAuthorized,false);
});

test('a closed shared edge with unrelated original stroke references is held',()=>{
 const p=sample(halves,rectangle);p.roofProposal!.lines=[{a:[5,0],b:[5,10],refs:['0:0:0'],connected:true,preferred:true}];p.topology={schemaVersion:1,cells:[],issues:[],held:false,unclosed:false,segmentCount:1,lines:[{ref:'0:0:0',a:[0,1],b:[10,1],style:'solid'}]};
 const r=roofProposalReview(p,undefined,correction(p,[{face:0,pitch:25,downhill:180},{face:1,pitch:25,downhill:0}]))!,e=r.consistency.edges.find(e=>e.faces.length===2)!;
 assert.equal(e.sourceCoverage,1);assert.ok(e.conflicts.some(i=>i.includes('referenced original strokes')));assert.ok(!r.componentTotals.some(t=>t.kind==='ridge'));assert.equal(r.faceMeasurements.length,2);
});
