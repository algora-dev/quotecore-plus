import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {join} from 'node:path';
import {initialState} from '../../app/lib/intelligence/owner-pilot/core';
import {parsePdfPaths,type PdfPaths} from '../../app/lib/intelligence/structured-geometry/pdf-evidence';
import {parseDossier} from '../../app/lib/intelligence/structured-geometry/roof-recognition';
import {roofProposalReview} from '../../app/lib/intelligence/structured-geometry/roof-proposal-review';
import {requirementReview} from '../../app/lib/intelligence/roofing/requirements';
import {proposalRequirementsRoof} from '../../app/lib/intelligence/roofing/proposal-requirements';
import {candidateGroups,type EstimatingAgent} from '../../app/lib/intelligence/owner-pilot/estimating-agent';
import {provisionalCalibration,ownerCalibration,calibrationChange,calibrationReadyForHandoff,scaledProposalConnectivity,effectiveAgentCalibration,calibrationAssessment,type AgentCalibration} from '../../app/lib/intelligence/owner-pilot/agent-calibration';

const fixtures=process.env.QC_PLAN_REVIEW_FIXTURES!;
const near=(a:number,b:number)=>assert.ok(Math.abs(a-b)<=Math.max(1e-10,Math.abs(b)*1e-9),`${a} != ${b}`);
function fixture(name:string){const raw=JSON.parse(readFileSync(join(fixtures,`${name}-paths.json`),'utf8'));return {raw,p:parsePdfPaths(raw,raw.sourceHash,raw.page),d:parseDossier(JSON.parse(readFileSync(join(fixtures,`${name}-dossier.json`),'utf8')),raw.sourceHash)};}
function syntheticGap():PdfPaths{
 const k=100*.0254/72,move=.18/k,band=.20/k;
 return {schemaVersion:1,sourceHash:'a'.repeat(64),page:1,width:200,height:200,paths:[],candidateCount:0,omitted:{},engine:'synthetic source geometry',truncated:false,
  roofProposal:{reviewRequired:true,outline:[[0,0],[100,0],[100,100],[0,100]],outlineRefs:['synthetic-outline-a','synthetic-outline-b'],lines:[{a:[50,move],b:[50,100],refs:['1:1:1','1:1:2'],connected:true,preferred:true}],faces:[[[0,0],[50,0],[50,100],[0,100]],[[50,0],[100,0],[100,100],[50,100]]],connectivity:{basis:'source-relative',referenceMetresPerPoint:k,tolerancePoints:band,axisTolerancePoints:band,toleranceMetres:.20,runs:[{run:0,a:[50,0],b:[50,100],aConnected:true,bConnected:true}],joins:[{run:0,end:'a',point:[50,0],method:'supported-axis-extension'}]}}};
}
const confirmed=(p:PdfPaths,denominator:number,previous?:AgentCalibration,ids?:string[])=>ownerCalibration(p,{sourceHash:p.sourceHash,page:p.page,method:'owner-scale',denominator,confirmed:true},previous,ids);
test('180 mm inferred connection and its 200 mm drawing band scale together without altering source joins',()=>{
 const p=syntheticGap(),source=JSON.stringify(p),a=confirmed(p,100),b=confirmed(p,200,a),c=confirmed(p,100,b);
 const x=scaledProposalConnectivity(p,a)!,y=scaledProposalConnectivity(p,b)!,z=scaledProposalConnectivity(p,c)!;
 near(x.joins[0].movementMetres,.18);near(y.joins[0].movementMetres,.36);near(y.joins[0].bandMetres,.40);near(z.joins[0].movementMetres,.18);
 assert.ok(x.joins[0].withinSourceBand&&y.joins[0].withinSourceBand&&z.joins[0].withinSourceBand);
 assert.deepEqual(x.joins[0].point,y.joins[0].point);assert.deepEqual(x.joins[0].from,y.joins[0].from);assert.equal(JSON.stringify(p),source);
 assert.deepEqual(calibrationChange(p,a,b),{linearFactor:2,areaFactor:4,preserveSourceGeometry:true,preserveConnections:true,recompute:['quantities','purchase-quantities','pricing','review']});
 assert.equal(b.version,2);assert.equal(c.version,3);
});
test('native projected faces grow quadratically, edges linearly, and return exactly to the original calibration',()=>{
 const p=syntheticGap(),a=roofProposalReview(p,undefined,undefined,confirmed(p,100))!,b=roofProposalReview(p,undefined,undefined,confirmed(p,200))!,c=roofProposalReview(p,undefined,undefined,confirmed(p,100))!;
 assert.equal(a.proposal.faces.length,b.proposal.faces.length);assert.equal(a.edges.length,b.edges.length);near(b.projected!,a.projected!*4);near(c.projected!,a.projected!);
 a.edges.forEach((e,i)=>{near(b.edges[i].projected!,e.projected!*2);near(c.edges[i].projected!,e.projected!);assert.deepEqual(b.edges[i].faces,e.faces);});
});
test('provisional PDF scale prepares conditional quantities and never qualifies handoff',()=>{
 const p=syntheticGap(),working=provisionalCalibration(p,'No independent scale evidence'),r=roofProposalReview(p,undefined,undefined,working)!;
 assert.equal(working.denominator,100);assert.equal(working.method,'provisional');assert.equal(working.status,'provisional');assert.equal(r.calibrationStatus,'provisional');assert.equal(r.calibrationVerified,false);assert.ok(r.projected!>0);assert.equal(calibrationReadyForHandoff(p,working),false);
 const actual=confirmed(p,200,working);assert.equal(actual.version,2);assert.equal(calibrationReadyForHandoff(p,actual),true);assert.equal(actual.status,'owner-confirmed');assert.equal(actual.refs.length,0);
});
test('source hash, page, frame and selected drawing view bind every newly saved calibration',()=>{
 const {p}=fixture('dashed-overhang'),gs=candidateGroups(p);assert.ok(gs.length>1);const c=confirmed(p,100,undefined,gs[0].ids);
 assert.ok(effectiveAgentCalibration(p,c,gs[0].ids)!>0);assert.equal(effectiveAgentCalibration(p,c,gs[1].ids),null);assert.equal(effectiveAgentCalibration({...p,page:p.page+1},c,gs[0].ids),null);assert.equal(effectiveAgentCalibration({...p,width:p.width+1},c,gs[0].ids),null);assert.equal(effectiveAgentCalibration({...p,sourceHash:'b'.repeat(64)},c,gs[0].ids),null);
 assert.throws(()=>calibrationChange(p,c,confirmed(p,200,undefined,gs[1].ids),gs[0].ids),/same source frame and view/);
});
test('unsupported coordinate frames cannot become provisional metric drawings',()=>{
 const {raw,p}=fixture('hip');assert.throws(()=>parsePdfPaths({...raw,coordinateFrame:{units:'pdf-points',origin:'bottom-left',rotation:90,userUnit:1,crop:'media-box'}},raw.sourceHash,raw.page),/coordinate frame/);
 assert.throws(()=>provisionalCalibration({...p,coordinateFrame:{...p.coordinateFrame!,rotation:90} as never}),/coordinate frame/);
});
test('choosing a valid exact group produces its quantities even when alternatives remain',()=>{
 const {p,d}=fixture('overhang'),gs=candidateGroups(p);assert.equal(gs.length,2);
 for(let group=0;group<gs.length;group++){
  const calibration=confirmed(p,72/.0254/100,undefined,gs[group].ids),agent:EstimatingAgent={version:1,sourceHash:p.sourceHash,mode:'native',stage:'review',page:p.page,tried:[p.page],group,receipts:[],message:'test',revision:1};
  const state={...initialState('Synthetic competing groups','Roof covering'),source:{hash:p.sourceHash,name:'synthetic.pdf',bytes:1},dossier:d,pdfNativePage:p.page,pdfEvidence:{document:p,agentCalibration:calibration},estimatingAgent:agent};
  const roof=proposalRequirementsRoof(state)!;assert.ok(roof);near(roof.quantities.find(q=>q.basis==='projected-area')!.value!,gs[group].unionPoints2/10000);assert.equal(roof.quantityApproved,false);assert.equal(roof.commercialAuthorized,false);assert.equal(roof.faces.length,gs[group].ids.length);assert.equal('selection' in state.pdfEvidence,false);
 }
});
test('independent dimension association can resolve a chosen closed-path group without conflating another view',()=>{
 const {p,d}=fixture('overhang'),g=candidateGroups(p)[0],points=p.paths.filter(x=>g.ids.includes(x.id)).flatMap(x=>x.ring),x=Math.min(...points.map(v=>v[0])),y=Math.min(...points.map(v=>v[1]));
 const span=(ref:string,a:[number,number],b:[number,number],metres:number)=>({label:String(metres*1000),metres,a,b,ref,tickRefs:[ref+'a',ref+'b']});
 const evidence={...p,calibrationObservations:{scales:[],notToScale:false,incomplete:false,dimensions:[span('x',[x,y],[x+100,y],1),span('y',[x,y],[x,y+100],1)]}};
 const dossier={...d,pages:d.pages.map(page=>({...page,hits:[],status:'text' as const}))};
 assert.equal(calibrationAssessment(evidence,dossier).calibration,null);
 const assessed=calibrationAssessment(evidence,dossier,g.ids).calibration;assert.equal(assessed?.status,'verified');near(assessed!.denominator,72/.0254/100);
});
test('shared-plane discrepancy holds only affected physical edge groups, preserving independently measured face areas',()=>{
 const p=syntheticGap();p.roofProposal!.fallEvidence=[{face:0,pitch:25,downhill:180,shaftRef:'1:1:1',headRef:'fall-left',labelPoint:[20,20]},{face:1,pitch:25,downhill:.1,shaftRef:'1:1:2',headRef:'fall-right',labelPoint:[80,20]}];
 let previousArea:number|undefined,previousGap:number|undefined;
 for(const denominator of [100,200]){
  const cal=confirmed(p,denominator),review=roofProposalReview(p,undefined,undefined,cal)!;
  const state={...initialState('Synthetic continuity check','Roof covering'),source:{hash:p.sourceHash,name:'synthetic.pdf',bytes:1},pdfNativePage:1,pdfEvidence:{document:p,agentCalibration:cal},estimatingAgent:{version:1 as const,sourceHash:p.sourceHash,mode:'native' as const,stage:'review' as const,page:1,tried:[1],group:null,receipts:[],message:'test',revision:1}};
  const roof=proposalRequirementsRoof(state)!,surface=roof.quantities.find(q=>q.basis==='gross-surface')!.value!,shared=review.consistency.edges.findIndex(e=>e.faces.length===2);
  assert.ok(surface>0);assert.ok(shared>=0);assert.ok(review.consistency.edges[shared].gap>1e-6);assert.ok(review.edges[shared].physical!>0,'Observed edge remains available in drawing review');assert.equal(roof.edges[shared].physical,null,'Unreconciled shared elevation cannot become an eligible priced edge');assert.ok(roof.edgeGroupHeld!.includes(roof.edges[shared].kind));const ridge=requirementReview(roof).find(r=>r.id==='ridge')!;assert.equal(ridge.quantity,null);assert.equal(ridge.observedQuantity?.basis,'projected-length');near(ridge.observedQuantity!.value!,review.edges[shared].projected!);assert.match(ridge.reason,/physical length and pricing remain held/);assert.ok(roof.edges.some(e=>e.physical!==null),'Unaffected perimeter lengths remain usable');const total=review.componentTotals.find(t=>t.kind==='ridge')!;assert.equal(total.physicalKnown,0,'Legacy aggregate agrees with canonical and guided review physical holds');assert.equal(total.physical,0);assert.equal(total.projectedKnown,1);near(total.projected,review.edges[shared].projected!);
  if(previousArea!==undefined)near(surface,previousArea*4);if(previousGap!==undefined)near(review.consistency.edges[shared].gap,previousGap*2);previousArea=surface;previousGap=review.consistency.edges[shared].gap;
 }
});
test('private retained roof scale repro preserves all source joins when privately supplied',{skip:!process.env.QC_REAL_ROOF_PATHS||!process.env.QC_REAL_ROOF_DOSSIER},()=>{
 const raw=JSON.parse(readFileSync(process.env.QC_REAL_ROOF_PATHS!,'utf8')),p=parsePdfPaths(raw,raw.sourceHash,raw.page),d=parseDossier(JSON.parse(readFileSync(process.env.QC_REAL_ROOF_DOSSIER!,'utf8')),raw.sourceHash);
 const a=confirmed(p,100),b=confirmed(p,200,a),x=scaledProposalConnectivity(p,a)!,y=scaledProposalConnectivity(p,b)!,r1=roofProposalReview(p,d,undefined,a)!,r2=roofProposalReview(p,d,undefined,b)!;
 assert.equal(r1.proposal.faces.length,10);assert.equal(x.joins.length,34);assert.equal(y.joins.length,34);assert.ok(y.joins.every(j=>j.withinSourceBand));near(r2.projected!,r1.projected!*4);x.joins.forEach((j,i)=>near(y.joins[i].movementMetres,j.movementMetres*2));assert.deepEqual(r1.proposal,r2.proposal);
 const state={...initialState('Private regression','Roof covering'),source:{hash:p.sourceHash,name:'private.pdf',bytes:1},dossier:d,pdfNativePage:p.page,pdfEvidence:{document:p,agentCalibration:a},estimatingAgent:{version:1 as const,sourceHash:p.sourceHash,mode:'native' as const,stage:'review' as const,page:p.page,tried:[p.page],group:null,receipts:[],message:'test',revision:1}};
 const roof=proposalRequirementsRoof(state)!;near(roof.quantities.find(q=>q.basis==='gross-surface')!.value!,r1.faceMeasurements.reduce((sum,f)=>sum+f.surface!,0));
 r1.consistency.edges.forEach((edge,i)=>{if(edge.gap>1e-6){assert.equal(roof.edges[i].physical,null);assert.ok(roof.edgeGroupHeld!.includes(roof.edges[i].kind));}});
 assert.ok(roof.edges.some(e=>e.physical!==null),'Unaffected physical edges remain available');
});
