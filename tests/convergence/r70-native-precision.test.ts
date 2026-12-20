import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {parsePdfPaths,proposalBoundaryProvenance,type PdfPaths,type XY,type PdfEvidence} from '../../app/lib/intelligence/structured-geometry/pdf-evidence';
import {parseDossier} from '../../app/lib/intelligence/structured-geometry/roof-recognition';
import {roofProposalReview} from '../../app/lib/intelligence/structured-geometry/roof-proposal-review';
import {proposalVertices,parseProposalCorrection} from '../../app/lib/intelligence/structured-geometry/roof-proposal-correction';
import {preparePdfPrecision,recoverRoofProposal,validatePrecisionMoves,samePdfGeometryForPrecisionRefresh} from '../../app/lib/intelligence/structured-geometry/roof-proposal-continuity';
import {autoCalibration,nextCalibration,type AgentCalibration} from '../../app/lib/intelligence/owner-pilot/agent-calibration';

import {initialState} from '../../app/lib/intelligence/owner-pilot/core';
import {prepareAgentMaterialPreviewWithSvgs} from '../../app/lib/intelligence/roofing/agent-material-plan';
import {buildRoofReview} from '../../app/lib/intelligence/structured-geometry/roof-review-view';

const sourceHash='c'.repeat(64),near=(a:number,b:number,tolerance=1e-8)=>assert.ok(Math.abs(a-b)<tolerance,`${a} != ${b}`);
function gable(delta=.02,pitches=[25,25],width=.3):PdfPaths{
 const a:XY=[60,10],b:XY=[60+delta,110],outline:XY[]=[[10,10],[110,10],[110,110],[10,110]],faces:XY[][]=[[[10,10],a,b,[10,110]],[a,[110,10],[110,110],b]];
 return {schemaVersion:1,sourceHash,page:1,width:200,height:200,engine:'synthetic source',paths:[],candidateCount:0,omitted:{},truncated:false,
  topology:{schemaVersion:1,segmentCount:1,cells:[],issues:[],held:false,unclosed:false,lines:[{ref:'ridge',a,b,style:'solid',precision:{basis:'pdf-stroke-width',declaredWidth:width,transform:[1,0,0,1,0,0],widthPoints:width}}]},
  roofProposal:{outline,outlineRefs:['source'],faces,lines:[{a,b,refs:['ridge'],connected:true,preferred:true}],reviewRequired:true,
   connectivity:{tolerancePoints:1,axisTolerancePoints:1,toleranceMetres:null,runs:[{run:0,a,b,aConnected:true,bConnected:true}],joins:[]},
   fallEvidence:faces.map((_,face)=>({face,pitch:pitches[face],downhill:face===0?180:0,shaftRef:`arrow-${face}`,headRef:`head-${face}`,labelPoint:[20,20]}))}};
}
function hip():PdfPaths{
 const p=gable(),outline=p.roofProposal!.outline,apex:XY=[60.02,59.99];
 const faces=outline.map((a,i)=>[a,outline[(i+1)%4],apex]),lines=outline.map((a,i)=>({a,b:apex,refs:[`hip-${i}`],connected:true,preferred:true}));
 p.roofProposal={outline,outlineRefs:['source'],faces,lines,reviewRequired:true,connectivity:{tolerancePoints:1,axisTolerancePoints:1,toleranceMetres:null,runs:lines.map((l,run)=>({run,a:l.a,b:l.b,aConnected:true,bConnected:true})),joins:[]},fallEvidence:[270,0,90,180].map((downhill,face)=>({face,pitch:30,downhill,shaftRef:`arrow-${face}`,headRef:`head-${face}`,labelPoint:[20,20]}))};
 p.topology!.lines=lines.map(l=>({ref:l.refs[0],a:l.a,b:l.b,style:'solid',precision:{basis:'pdf-stroke-width',declaredWidth:.3,transform:[1,0,0,1,0,0],widthPoints:.3}}));p.topology!.segmentCount=4;return p;
}
const calibration=(p:PdfPaths,denominator=100):AgentCalibration=>({sourceHash:p.sourceHash,page:p.page,denominator,method:'provisional',refs:[],version:1});
const gaps=(r:NonNullable<ReturnType<typeof roofProposalReview>>)=>r.consistency.edges.filter(e=>e.gap>1e-6);

test('PDF fall arrows drive full sheet quantities even when a shared edge cannot be joined',()=>{
 const p=gable(.8,[18,36],.1),agentCalibration=calibration(p);
 const state={...initialState('Gable test','Roof covering'),source:{hash:sourceHash,name:'synthetic.pdf',bytes:1},
  pdfNativePage:p.page,pdfEvidence:{document:p,agentCalibration},
  dossier:{schemaVersion:1 as const,sourceHash,pageCount:1,truncated:false,engine:'Synthetic source',pages:[]},estimatingAgent:{version:1 as const,sourceHash,mode:'native' as const,
   stage:'review' as const,page:1,tried:[1],group:null,receipts:[],revision:1,message:'Synthetic'}};
 const view=buildRoofReview(state)!;
 assert.equal(view.sheetFaces?.length,2);
 assert.ok(view.edges.some(edge=>edge.physical===null));
 const {plan,nativeSvgs}=prepareAgentMaterialPreviewWithSvgs(state,{
  version:1,sourceHash,componentId:'11111111-1111-4111-8111-111111111111',componentRevision:'d'.repeat(64),
  profile:{id:'Synthetic sheets',coverMm:760,leftLapMm:0,rightLapMm:0,cutGapMm:5,endAllowanceMm:0,
   maxLengthMm:25000,lengthIncrementMm:1,allowEndForEnd:false,rulesConfirmed:true},stockMode:'bank-first',confirmed:true});
 assert.equal(plan.status,'prepared',plan.reason);
 assert.equal(plan.geometryBasis,'measured-pdf-faces');
 assert.equal(plan.provisional,true);
 assert.deepEqual(plan.groups[0].faceIds,['proposal-1','proposal-2']);
 near(plan.purchase!.netRoofAreaM2,view.faces.reduce((area,face)=>area+face.gross!,0));
 assert.ok(nativeSvgs['pdf-faces']?.includes('<svg'));
});

test('source-bounded gable recovery fixes rounding and preserves topology, source and native plane validation',async()=>{
 const p=gable(),original=JSON.stringify(p),cal=calibration(p),before=roofProposalReview(p,undefined,undefined,cal)!;
 assert.ok(gaps(before).length);const result=await recoverRoofProposal(p,undefined,cal);assert.equal(result.receipt.status,'applied',result.receipt.reason);
 const after=roofProposalReview(p,undefined,result.correction,cal)!;
 assert.equal(gaps(after).length,0);assert.equal(after.placement!.maxGap,0);near(after.projected!,before.projected!);
 assert.deepEqual(after.edges.map(e=>[e.kind,e.faces]),before.edges.map(e=>[e.kind,e.faces]));assert.deepEqual(after.fall,before.fall);
 assert.equal(result.receipt.movements.length,2);for(const m of result.receipt.movements){near(m.after[0],60.01);near(m.after[1],m.before[1]);assert.ok(m.boundFraction<1);}
 assert.ok(p.roofProposal!.outline.every(a=>after.proposal.outline.some(b=>a.join()===b.join())));assert.equal(JSON.stringify(p),original);
 assert.equal(result.receipt.commercialAuthorized,false);assert.equal(after.commercialAuthorized,false);
});

test('four-face hip cycle recovers an interior junction without changing the original corners',async()=>{
 const p=hip(),cal=calibration(p),before=roofProposalReview(p,undefined,undefined,cal)!;assert.ok(gaps(before).length);
 const out=await recoverRoofProposal(p,undefined,cal);assert.equal(out.receipt.status,'applied',out.receipt.reason);assert.equal(out.receipt.movements.length,1);
 near(out.receipt.movements[0].after[0],60);near(out.receipt.movements[0].after[1],60);
 const after=roofProposalReview(p,undefined,out.correction,cal)!;assert.equal(gaps(after).length,0);assert.equal(after.edges.filter(e=>e.kind==='hip').length,4);assert.deepEqual(after.fall,before.fall);
});

test('independent face offsets preserve different-pitch eave heights',async()=>{
 const p=gable(.02,[15,30]),cal=calibration(p),result=await recoverRoofProposal(p,undefined,cal);assert.equal(result.receipt.status,'applied',result.receipt.reason);
 const after=roofProposalReview(p,undefined,result.correction,cal)!,doc=after.placement!.groupResults[0].result.document;
 const left=doc.faces[0].outer.find(v=>Math.abs(v[0]-10*.0254*100/72)<1e-9)!,right=doc.faces[1].outer.find(v=>Math.abs(v[0]-110*.0254*100/72)<1e-9)!;
 assert.ok(Math.abs(left[2]-right[2])>.1,'Different pitches must not be forced onto a common eave datum.');assert.equal(gaps(after).length,0);assert.deepEqual(after.fall.map(f=>f.pitch),[15,30]);
});

test('missing precision, excessive displacement, incomplete directions and open connections stay local holds',async()=>{
 const missing=gable();delete missing.topology!.lines[0].precision;
 const excessive=gable(.8,[25,25],.1),partial=gable(),open=gable();partial.roofProposal!.fallEvidence!.pop();open.roofProposal!.connectivity!.runs[0].bConnected=false;
 for(const [name,p,pattern] of [['missing',missing,/stroke-width/],['excessive',excessive,/source-stroke/],['open',open,/Open roof/]] as const){const r=await recoverRoofProposal(p,undefined,calibration(p));assert.equal(r.receipt.status,'held',`${name}: ${r.receipt.reason}`);assert.equal(r.correction,undefined);assert.match(r.receipt.reason,pattern);}
 assert.equal((await recoverRoofProposal(missing,undefined,calibration(missing))).receipt.code,'missing-source-precision');assert.equal((await recoverRoofProposal(excessive,undefined,calibration(excessive))).receipt.code,undefined);
 const incomplete=await recoverRoofProposal(partial,undefined,calibration(partial));assert.notEqual(incomplete.receipt.status,'applied');assert.equal(incomplete.correction,undefined);assert.ok(roofProposalReview(partial,undefined,undefined,calibration(partial))!.edges.some(e=>e.kind==='uncertain'));
});

test('consistent source is unchanged; existing owner edits and their directions are never overwritten',async()=>{
 const p=gable(0),cal=calibration(p),r=await recoverRoofProposal(p,undefined,cal);assert.equal(r.receipt.status,'not-needed');assert.equal(r.correction,undefined);
 const imperfect=gable(),v=proposalVertices(imperfect).findIndex(v=>v[0]===60&&v[1]===10),owner=parseProposalCorrection(imperfect,{sourceHash,page:1,moves:[{vertex:v,point:[60.05,10]}],directions:[]});
 const e:PdfEvidence={document:imperfect,agentCalibration:calibration(imperfect),proposalCorrection:owner},out=await preparePdfPrecision(e);
 assert.equal(out.precisionRecovery!.status,'owner-preserved');assert.deepEqual(out.proposalCorrection,owner);assert.equal(await preparePdfPrecision(out),out);
});

test('reopen is idempotent; stale source is recomputed and cannot replay old automatic coordinates',async()=>{
 const p=gable(),first=await preparePdfPrecision({document:p,agentCalibration:calibration(p)});assert.equal(first.precisionRecovery!.status,'applied');assert.equal(await preparePdfPrecision(first),first);
 const reopened=JSON.parse(JSON.stringify(first)) as PdfEvidence;assert.deepEqual(await preparePdfPrecision(reopened),first);
 const changed=gable(.08),refreshed=await preparePdfPrecision({...first,document:changed});assert.equal(refreshed.precisionRecovery!.status,'applied');assert.notEqual(refreshed.precisionRecovery!.inputFingerprint,first.precisionRecovery!.inputFingerprint);assert.notDeepEqual(refreshed.proposalCorrection,first.proposalCorrection);near(refreshed.precisionRecovery!.movements[0].after[0],60.04);
 delete changed.topology!.lines[0].precision;const held=await preparePdfPrecision({...first,document:changed});assert.equal(held.precisionRecovery!.status,'held');assert.equal(held.proposalCorrection,undefined);
});

test('scale changes preserve source coordinates and scale lengths, areas, 3D and source-relative precision bands',async()=>{
 const p=hip(),one=await preparePdfPrecision({document:p,agentCalibration:calibration(p)}),two=await preparePdfPrecision({...one,agentCalibration:calibration(p,200)});assert.equal(two.precisionRecovery!.status,'applied');assert.deepEqual(two.proposalCorrection,one.proposalCorrection);
 const a=roofProposalReview(p,undefined,one.proposalCorrection,one.agentCalibration)!,b=roofProposalReview(p,undefined,two.proposalCorrection,two.agentCalibration)!;
 near(b.projected!,a.projected!*4);near(two.precisionRecovery!.maxMovementMetres,one.precisionRecovery!.maxMovementMetres*2);near(two.precisionRecovery!.maxMovementPoints,one.precisionRecovery!.maxMovementPoints);near(b.connectivity!.toleranceMetres!,a.connectivity!.toleranceMetres!*2);
 for(let i=0;i<a.edges.length;i++){near(b.edges[i].projected!,a.edges[i].projected!*2);near(b.edges[i].physical!,a.edges[i].physical!*2);}
 for(let i=0;i<a.faceMeasurements.length;i++)near(b.faceMeasurements[i].surface!,a.faceMeasurements[i].surface!*4);
 const da=a.placement!.groupResults[0].result.document,db=b.placement!.groupResults[0].result.document;for(let f=0;f<da.faces.length;f++)for(let i=0;i<da.faces[f].outer.length;i++)for(let k=0;k<3;k++)near(db.faces[f].outer[i][k],da.faces[f].outer[i][k]*2);
 assert.equal(gaps(a).length,0);assert.equal(gaps(b).length,0);
});

test('independent movement validator rejects moved outline, off-boundary node and out-of-stroke correction',()=>{
 const p=gable(),r=roofProposalReview(p,undefined,undefined,calibration(p))!,vertices=proposalVertices(p),ridge=vertices.findIndex(v=>v[0]===60&&v[1]===10);
 const c=(vertex:number,point:XY)=>({sourceHash,page:1,moves:[{vertex,point}],directions:[]});
 assert.throws(()=>validatePrecisionMoves(p,r,c(0,[10.01,10])),/outline corners/);assert.throws(()=>validatePrecisionMoves(p,r,c(ridge,[60,10.01])),/original boundary/);assert.throws(()=>validatePrecisionMoves(p,r,c(ridge,[60.2,10])),/source-stroke/);
 const within=c(ridge,[60.03,10]);assert.equal(validatePrecisionMoves(p,r,within).length,1);assert.ok(gaps(roofProposalReview(p,undefined,within,calibration(p))!).length,'Being inside a source band alone must not bypass native continuity.');
});

const fixture=process.env.QC_R70_ROOF_PATHS,dossier=process.env.QC_REAL_ROOF_DOSSIER;
test('fresh private PDF: automatic source-only recovery, metadata validation, source-bound review and legacy hold',{skip:!fixture||!dossier},async()=>{
 const raw=JSON.parse(readFileSync(fixture!,'utf8')),p=parsePdfPaths(raw,raw.sourceHash,raw.page),d=parseDossier(JSON.parse(readFileSync(dossier!,'utf8')),p.sourceHash),cal=autoCalibration(p,d)!;
 const out=await preparePdfPrecision({document:p,agentCalibration:cal},d);assert.equal(out.precisionRecovery!.status,'applied',out.precisionRecovery!.reason);assert.equal(out.precisionRecovery!.afterGapCount,0);assert.ok(out.precisionRecovery!.maxBoundFraction<1);
 const before=roofProposalReview(p,d,undefined,cal)!,after=roofProposalReview(p,d,out.proposalCorrection,cal)!;near(after.projected!,before.projected!);assert.deepEqual(after.edges.map(e=>[e.kind,e.faces]),before.edges.map(e=>[e.kind,e.faces]));assert.equal(after.placement!.maxGap,0);
 assert.equal(proposalBoundaryProvenance(p)!.purpose,'unconfirmed');assert.match(proposalBoundaryProvenance(p)!.description,/catchments/);
 const reopened={...out,document:parsePdfPaths(JSON.parse(JSON.stringify(p)),p.sourceHash,p.page)};assert.deepEqual(await preparePdfPrecision(reopened,d),out);
 const doubled=await preparePdfPrecision({...out,agentCalibration:nextCalibration(p,{...cal,denominator:cal.denominator*2,method:'provisional',refs:[]},cal)},d);assert.deepEqual(doubled.proposalCorrection,out.proposalCorrection);const twice=roofProposalReview(p,d,doubled.proposalCorrection,doubled.agentCalibration)!;near(twice.projected!,after.projected!*4);assert.equal(twice.placement!.maxGap,0);
 const legacy=structuredClone(raw);for(const l of legacy.topology.lines)delete l.precision;delete legacy.roofProposal.boundaryProvenance;const old=parsePdfPaths(legacy,p.sourceHash,p.page),oldResult=await preparePdfPrecision({document:old,agentCalibration:cal},d);assert.equal(oldResult.precisionRecovery!.status,'held');assert.match(oldResult.precisionRecovery!.reason,/stroke-width/);assert.equal(oldResult.proposalCorrection,undefined);assert.equal(proposalBoundaryProvenance(old)!.purpose,'unconfirmed');
 assert.equal(samePdfGeometryForPrecisionRefresh(old,p),true);assert.equal(oldResult.precisionRecovery!.code,'missing-source-precision');
 const changed=structuredClone(p);changed.roofProposal!.faces[0][0][0]+=.0001;assert.equal(samePdfGeometryForPrecisionRefresh(old,changed),false);assert.equal(samePdfGeometryForPrecisionRefresh(old,{...p,page:p.page+1}),false);assert.equal(samePdfGeometryForPrecisionRefresh(old,{...p,sourceHash:'0'.repeat(64)}),false);
 const bad=structuredClone(raw);bad.topology.lines.find((l:any)=>l.precision).precision.widthPoints*=10;assert.throws(()=>parsePdfPaths(bad,p.sourceHash,p.page),/precision/);
 const semantic=structuredClone(raw);semantic.roofProposal.boundaryProvenance.purpose='verified-roof-boundary';assert.throws(()=>parsePdfPaths(semantic,p.sourceHash,p.page),/provenance/);
});
