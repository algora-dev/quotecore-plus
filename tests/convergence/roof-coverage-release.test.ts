import assert from 'node:assert/strict';
import {test} from 'node:test';
import {initialState,type Point,type State,type Scan} from '../../app/lib/intelligence/owner-pilot/core';
import {bindImageScaleObservations,buildImageScaleEvidence,imageRoofReview,nativeRoofReview} from '../../app/lib/intelligence/owner-pilot/image-scale-evidence';
import {ownerCalibration} from '../../app/lib/intelligence/owner-pilot/agent-calibration';
import {confirmImageCalibration,usePrintedImageScale} from '../../app/lib/intelligence/owner-pilot/agent-intake';
import {prepareImagePitchCorrection} from '../../app/lib/intelligence/owner-pilot/image-corrections';
import {buildReviewTasks,isHardTransferBlocker as serverBlocker} from '../../app/lib/intelligence/owner-pilot/review-tasks';
import {buildJobReadiness,isHardTransferBlocker as clientBlocker} from '../../app/lib/intelligence/owner-pilot/job-readiness';
import {eligibleMeasurementRoof,buildMeasurementPlan,syncMeasurementPlan} from '../../app/lib/intelligence/owner-pilot/unassigned-measurements';
import {nativeWorkspaceContext,workspaceResult} from '../../app/lib/intelligence/owner-pilot/native-workspace';
import {resolveSelectedPlanSelection} from '../../app/lib/intelligence/owner-pilot/native-workspace-helpers';
import {agentCandidateRoof} from '../../app/lib/intelligence/roofing/agent-candidate';
import {prepareAgentRoofReview,restoredAgentRoof,agentGeometryFingerprint} from '../../app/lib/intelligence/roofing/agent-review';
import {availableRoofSources,canonicalRoof} from '../../app/lib/intelligence/roofing/canonical-review';
import {scopeText} from '../../app/lib/intelligence/roofing/intake-scope';
import type {XY} from '../../app/lib/intelligence/structured-geometry/pdf-evidence';
import type {PdfFootprintProposal} from '../../app/lib/intelligence/structured-geometry/pdf-footprint';

const sourceHash='a'.repeat(64),imageHash='b'.repeat(64),page=3,revision=4,at='2026-12-01T00:00:00Z';
const jobId='10000000-0000-4000-8000-000000000001',actorId='20000000-0000-4000-8000-000000000001';
const scope={jobId,companyId:'30000000-0000-4000-8000-000000000001',quoteId:'40000000-0000-4000-8000-000000000001'};
const rect=(x:number,y:number,w:number,h:number):Point[]=>[{x,y},{x:x+w,y},{x:x+w,y:y+h},{x,y:y+h}];
const face=(points:Point[],name='Roof')=>({points,name,pitch:22});
const pdf=(ring:Point[]):XY[]=>ring.map(p=>[p.x*.8,640-p.y*.8]);
const full=rect(100,200,800,200),addition=rect(600,200,300,200);
const packet=(state:State)=>buildReviewTasks({state,jobId,revision,actorId});
const job=(state:State)=>({id:jobId,revision,state});
function fixture(){
 const source={hash:sourceHash,name:'Mixed plan.pdf',bytes:1024};
 const plan={hash:imageHash,page,width:1000,height:800,bytes:4096,renderFrame:{sourceHash,page,width:800,height:640,rotation:270}};
 const scan:Scan={requestId:'scan',sourceHash,imageHash,model:'synthetic',at,ruleVersions:[],usage:null,
  geometry:{faces:[face(full)],edges:[],notes:[],dimension:{points:[full[0],full[1]],metres:8,label:'8 m'}}};
 const state:State={...initialState('Long shed',scopeText(['covering'],'Whole roof')),source,plan,
  attempts:[{id:'attempt',started:at,state:'completed',scan,sourcePage:page}],calibration:{points:[full[0],full[1]],metres:8},
  scanCalibration:{sourceHash,imageHash,page,status:'owner-confirmed',version:1,reason:'Known roof dimension'},
  estimatingAgent:{version:1,sourceHash,mode:'native',stage:'review',page,extraction:'image',tried:[page],group:null,receipts:[],message:'Saved',revision,reviewPreparedAt:at}};
 const footprint:PdfFootprintProposal={schemaVersion:1,reviewRequired:true,commercialAuthorized:false,sourceRotation:270,
  scaleBar:{a:[560,32],b:[720,32],metres:160*100*.0254/72,denominator:100,refs:['bar']},scaleRestriction:null,pitchEvidence:[],
  existingLabel:[50,100],proposedLabel:[540,100],full:{ring:pdf(full),refs:['a','b','c','d']},addition:{ring:pdf(addition),refs:['e','f','g','h']}};
 function attach(){
  state.pdfEvidence={document:{schemaVersion:1,sourceHash,page,width:800,height:640,paths:[],candidateCount:0,omitted:{},engine:'synthetic',truncated:false,footprintProposal:footprint}};
 }
 function view(bounds={x:0,y:0,width:1000,height:800}){
  scan.geometry.dimension=null;
  const observations=bindImageScaleObservations(source,plan,{views:[{id:'roof',kind:'roof',label:'Proposed roof',bounds,denominator:100,notToScale:false,
   spans:[{kind:'scale-bar',label:'Scale bar',metres:footprint.scaleBar.metres,denominator:100,a:{x:700,y:760},b:{x:900,y:760}}]}]});
  scan.scaleEvidence=buildImageScaleEvidence(source,plan,scan,observations)!;
 }
 return {state,scan,footprint,attach,view};
}

test('padded and loose view boxes cannot veto an intact 800 by 200 roof or a rotated shed',()=>{
 const {state,scan,view}=fixture();
 assert.equal(imageRoofReview(state).coverageIssue,null);
 view();
 assert.equal(imageRoofReview(state).coverageIssue,null);
 assert.equal(imageRoofReview(state).canConfirmDetectedScale,true);
 const eligible=eligibleMeasurementRoof(job(state),packet(state));
 assert.ok(eligible);
 assert.equal(buildMeasurementPlan(scope,job(state),eligible).rows.length,1);
 assert.equal(prepareAgentRoofReview(state,actorId,at).source,'scan');
 scan.geometry.faces=[face([{x:40,y:50},{x:50,y:40},{x:750,y:740},{x:740,y:750}])];
 assert.equal(imageRoofReview(state).coverageIssue,null);
});

test('the independent rotated PDF outline outranks a narrowed view and a whole-roof model claim',()=>{
 const {state,scan,footprint,attach,view}=fixture();
 attach();
 assert.equal(imageRoofReview(state).footprintCoverage,1);
 assert.equal(imageRoofReview(state).coverageIssue,null);
 scan.geometry.faces=[face(addition)];
 scan.roofCoverage='whole-roof';
 view({x:599,y:199,width:302,height:202});
 const before=JSON.stringify(state),review=imageRoofReview(state);
 assert.equal(review.footprintCoverage,.375);
 assert.match(review.coverageIssue!,/37.5%.*uncovered/);
 assert.deepEqual(review.scaleBar,{a:{x:700,y:760},b:{x:900,y:760},metres:footprint.scaleBar.metres,denominator:100});
 assert.equal(JSON.stringify(state),before);
 state.plan!.renderFrame!.rotation=0;
 assert.equal(imageRoofReview(state).footprintCoverage,null);
 assert.match(imageRoofReview(state).coverageIssue!,/render frame/);
 assert.equal(imageRoofReview(state).canConfirmDetectedScale,false);
 state.plan!.renderFrame!.rotation=270;
 state.pdfEvidence!.document.page=4;
 assert.equal(imageRoofReview(state).footprintCoverage,null);
 state.pdfEvidence!.document.page=3;
 state.pdfEvidence!.document.sourceHash='c'.repeat(64);
 assert.equal(imageRoofReview(state).footprintCoverage,null);
});

test('slivers, equal-area displacement, oversized covers and omitted retained roof all stay held',()=>{
 const {state,scan,attach}=fixture();
 scan.geometry.faces=[face(rect(100,200,16,200)),face(rect(884,200,16,200))];
 scan.roofCoverage='whole-roof';
 assert.match(imageRoofReview(state).coverageIssue!,/uncovered/);
 attach();
 assert.ok(Math.abs(imageRoofReview(state).footprintCoverage!-.04)<1e-10);
 assert.match(imageRoofReview(state).coverageIssue!,/4.0%/);
 scan.geometry.faces=[face(rect(100,250,800,200))];
 assert.equal(imageRoofReview(state).footprintCoverage,.75);
 assert.match(imageRoofReview(state).coverageIssue!,/uncovered/);
 scan.geometry.faces=[face(rect(50,200,900,200))];
 assert.match(imageRoofReview(state).coverageIssue!,/beyond/);
 scan.geometry.faces=[face(rect(100,200,500,200)),face(addition)];
 assert.equal(imageRoofReview(state).coverageIssue,null);
 scan.geometry.notes=['Existing roof areas were not included in the scan.'];
 assert.match(imageRoofReview(state).coverageIssue!,/only part/);
});

test('partial or uncertain scans remain inspectable but no stale packet, direct or restored route can release them',async()=>{
 for(const coverage of ['partial','uncertain'] as const){
  const {state,scan}=fixture(),saved=prepareAgentRoofReview(state,actorId,at),oldPacket=packet(state);
  const oldEligible=eligibleMeasurementRoof(job(state),oldPacket)!;
  scan.roofCoverage=coverage;
  const review=packet(state),finding=review.tasks.find(t=>t.id==='geometry:coverage')!;
  assert.equal(clientBlocker,serverBlocker);
  assert.equal(clientBlocker(finding),true);
  assert.deepEqual(finding.actions.map(a=>a.kind),['inspect_plan']);
  assert.equal(agentCandidateRoof(state)!.quantities[0].value,16);
  assert.ok(agentGeometryFingerprint(state));
  assert.throws(()=>prepareAgentRoofReview(state,actorId,at));
  assert.throws(()=>restoredAgentRoof({...state,agentRoofReview:saved},actorId));
  assert.deepEqual(availableRoofSources(state),[]);
  assert.throws(()=>canonicalRoof(state,'scan'));
  for(const p of [undefined,oldPacket,review])assert.equal(eligibleMeasurementRoof(job(state),p),null);
  const plan=buildMeasurementPlan(scope,job(state),oldEligible);
  assert.equal(plan.rows.length,0);
  assert.ok(plan.held);
  const result=await syncMeasurementPlan(plan,{read:async()=>[],insert:async()=>assert.fail('unexpected insert'),update:async()=>assert.fail('unexpected update')});
  assert.equal(result.measuredTransferComplete,false);
  const selection=resolveSelectedPlanSelection(state);
  const context=nativeWorkspaceContext(job(state),review,[{id:'original',name:state.source!.name,kind:'pdf',status:'ready'}],[],selection);
  assert.equal(context.planSelection?.page,page);
  assert.equal(context.sources[0].name,'Mixed plan.pdf');
  assert.equal(context.findings.some(f=>f.id==='geometry:coverage'),true);
  const workspace=workspaceResult('trade',scope.quoteId,context,false);
  assert.equal(workspace.completion,'editable-workspace');
  assert.ok(workspace.takeoffHref?.endsWith('/takeoff'));
 }
});

test('scale restrictions and contradictory page pitches independently hold prior owner-confirmed measurements',()=>{
 const {state,attach,footprint,view}=fixture();attach();view();
 const original=prepareAgentRoofReview(state,actorId,at);
 assert.equal(imageRoofReview(state).canConfirmDetectedScale,true);
 footprint.scaleRestriction='Do not scale except for building control.';
 assert.equal(imageRoofReview(state).canConfirmDetectedScale,false);
 assert.throws(()=>restoredAgentRoof({...state,agentRoofReview:original},actorId),/building control/);
 assert.throws(()=>canonicalRoof(state,'scan'),/building control/);
 assert.equal(eligibleMeasurementRoof(job(state)),null);
 assert.ok(packet(state).tasks.filter(clientBlocker).some(t=>t.id==='calibration:restriction'));
 footprint.scaleRestriction=null;
 footprint.pitchEvidence=[{page:2,degrees:22,label:'Section'},{page:3,degrees:39,label:'Proposed'}];
 assert.match(imageRoofReview(state).pitchIssue!,/page 2 \(22°\).*page 3 \(39°\)/);
 assert.throws(()=>prepareAgentRoofReview(state,actorId,at),/pitch/);
 assert.equal(eligibleMeasurementRoof(job(state)),null);
 assert.ok(packet(state).tasks.filter(clientBlocker).some(t=>t.id==='geometry:pitch'));
 assert.equal(agentCandidateRoof(state)!.quantities[0].value,16);
});

test('an explicit printed scale override unlocks provisional measurements without releasing final approval',()=>{
 const {state,scan,attach,footprint}=fixture();attach();
 assert.throws(()=>usePrintedImageScale(state),/restricted drawing/);
 footprint.scaleRestriction='Do not scale except for building control.';
 const waiting={...state,calibration:null,scanCalibration:undefined};
 const bar=imageRoofReview(waiting).scaleBar!;
 const working={...waiting,...usePrintedImageScale(waiting)};
 const reopened=JSON.parse(JSON.stringify(working)) as State;
 assert.deepEqual(reopened.calibration,{points:[bar.a,bar.b],metres:bar.metres});
 assert.equal(reopened.scanCalibration?.status,'provisional');
 assert.equal(imageRoofReview(reopened).printedScaleInUse,true);
 assert.match(imageRoofReview(reopened).scaleIssue!,/provisional measurements/);
 assert.ok(agentCandidateRoof(reopened)?.quantities.some(q=>q.basis==='projected-area'&&q.value!>0));
 assert.equal(eligibleMeasurementRoof(job(reopened),packet(reopened)),null);
 assert.throws(()=>prepareAgentRoofReview(reopened,actorId,at),/provisional|scale/i);
 assert.equal(imageRoofReview({...reopened,calibration:{...reopened.calibration!,metres:bar.metres*2}}).printedScaleInUse,undefined);
 const verified={...reopened,...confirmImageCalibration(reopened,{sourceHash,imageHash,page,scanId:scan.requestId,confirmed:true,
  points:[full[0],full[1]],metres:8,independentEvidence:'On-site measurement between eave corners'})};
 assert.equal(verified.scanCalibration.printedOverride,undefined);
 assert.equal(imageRoofReview(verified).scaleIssue,null);
 assert.ok(eligibleMeasurementRoof(job(verified),packet(verified)));
});

test('independent scale and explicit face pitches clear only the holds supported by current evidence',()=>{
 const {state,scan,attach,footprint}=fixture();attach();
 footprint.scaleRestriction='Do not scale except for building control.';
 footprint.pitchEvidence=[{page:2,degrees:22,label:'Section'},{page:3,degrees:39,label:'Proposed'}];
 const waitingForScale=packet({...state,calibration:null,scanCalibration:undefined});
 assert.ok(waitingForScale.tasks.some(t=>t.id==='calibration:restriction'&&t.actions.some(a=>a.kind==='calibrate')));
 assert.ok(waitingForScale.tasks.some(t=>t.id==='geometry:pitch'&&t.actions.some(a=>a.kind==='edit_geometry')));
 assert.ok(!waitingForScale.tasks.some(t=>t.id==='geometry:unavailable'));
 const input={sourceHash,imageHash,page,scanId:scan.requestId,confirmed:true,points:[full[0],full[1]],metres:8,
  independentEvidence:'On-site measurement between the two eave corners'};
 const bar=imageRoofReview(state).scaleBar!;
 assert.throws(()=>confirmImageCalibration(state,{...input,points:[bar.a,bar.b]}),/independent dimension source/);
 assert.throws(()=>confirmImageCalibration(state,{...input,independentEvidence:''}),/independent dimension source/);
 assert.throws(()=>confirmImageCalibration(state,{...input,scanId:'stale'}),/independent dimension source/);
 assert.throws(()=>confirmImageCalibration(state,{...input,points:[{x:100,y:10},{x:500,y:10}]}),/independent dimension source/);
 Object.assign(state,confirmImageCalibration(state,input));
 assert.equal(imageRoofReview(state).scaleIssue,null);
 assert.match(imageRoofReview(state).scaleRestriction!,/building control/);
 assert.equal(imageRoofReview(state).canConfirmDetectedScale,false);
 assert.match(imageRoofReview({...state,calibration:{...state.calibration!,metres:9}}).scaleIssue!,/building control/);
 assert.ok(imageRoofReview(state).pitchIssue);
 const pitch={sourceHash,imageHash,page,scanId:scan.requestId,confirmed:true,evidence:'Checked the roof face against the section'};
 state.imagePitchCorrection=prepareImagePitchCorrection(state,{...pitch,faces:[]},actorId,at);
 assert.ok(imageRoofReview(state).pitchIssue);
 state.imagePitchCorrection=prepareImagePitchCorrection(state,{...pitch,faces:[{faceId:'scan-face-1',pitch:22}]},actorId,at);
 const review=imageRoofReview(state);
 assert.equal(review.pitchIssue,null);
 assert.equal(review.pitchEvidence.length,2);
 assert.ok(eligibleMeasurementRoof(job(state),packet(state)));
 scan.roofCoverage='partial';
 assert.match(imageRoofReview(state).coverageIssue!,/only part/);
 assert.equal(eligibleMeasurementRoof(job(state),packet(state)),null);
});

test('native pitch notes stay held until all native faces are explicitly corrected',()=>{
 const {state,attach,footprint}=fixture();attach();
 state.estimatingAgent!.extraction='native';
 state.pdfNativePage=page;
 const evidence=state.pdfEvidence!;
 const middle=rect(100,200,400,200),right=rect(500,200,400,200);
 evidence.document.roofProposal={reviewRequired:true,outline:pdf(full),outlineRefs:['a','b'],lines:[],
  faces:[pdf(middle),pdf(right)],fallEvidence:[]};
 footprint.pitchEvidence=[{page:2,degrees:22,label:'Section'},{page:3,degrees:39,label:'Roof'}];
 const correction={sourceHash,page,moves:[],directions:[{face:0,pitch:22,downhill:0}]};
 evidence.proposalCorrection=correction;
 assert.ok(nativeRoofReview(state).pitchIssue);
 evidence.proposalCorrection={...correction,directions:[...correction.directions,{face:1,pitch:39,downhill:180}]};
 const reviewed=nativeRoofReview(state);
 assert.equal(reviewed.pitchIssue,null);
 assert.equal(reviewed.coverageIssue,null);
 assert.equal(reviewed.pitchEvidence.length,2);
});

test('native-only restriction retains a manual review without inviting printed calibration or pricing',()=>{
 const {state,attach,footprint}=fixture();attach();
 state.estimatingAgent!.extraction='native';
 state.plan=null;state.pdfNativePage=page;state.attempts=[];state.calibration=null;delete state.scanCalibration;
 footprint.scaleRestriction='Do not scale except for building control.';
 const review=packet(state);
 assert.ok(review.tasks.some(t=>t.id==='calibration:restriction'&&serverBlocker(t)));
 assert.ok(review.tasks.some(t=>t.id==='geometry:unavailable'&&serverBlocker(t)));
 assert.ok(review.tasks.some(t=>t.id==='geometry:unavailable'&&t.actions.some(a=>a.label==='Open roof-face options')));
 assert.ok(!review.tasks.some(t=>t.actions.some(a=>a.kind==='calibrate')));
 const readiness=buildJobReadiness({packet:review,revision,agentCurrent:true,agentStage:'review',hasCandidate:false,hasPrice:false,scaleReady:false,provisional:true,primaryActive:true});
 assert.equal(readiness.canPrepareEstimate,false);
 assert.deepEqual(readiness.missingPreparation,[]);
 state.pdfEvidence!.selection={ids:['area'],reference:'Retained native paths',denominator:100};
 state.pdfEvidence!.document.paths=[{id:'area',operator:1,paint:'stroke',rgb:[0,0,0],ring:pdf(full),areaPoints2:102400,appearanceUnresolved:false}];
 assert.throws(()=>canonicalRoof(state,'pdf'),/building control/);
 const document=state.pdfEvidence!.document;
 const independent={sourceHash,page,confirmed:true,method:'owner-points',points:pdf(full).slice(0,2),metres:8};
 state.pdfEvidence!.agentCalibration=ownerCalibration(document,independent,undefined,['area']);
 assert.ok(nativeRoofReview(state,['area']).scaleIssue);
 state.pdfEvidence!.agentCalibration=ownerCalibration(document,{...independent,independentEvidence:'On-site eave measurement'},undefined,['area']);
 assert.equal(nativeRoofReview(state,['area']).scaleIssue,null);
 assert.ok(nativeRoofReview(state,[]).scaleIssue);
 footprint.pitchEvidence=[{page:2,degrees:22,label:'Section'},{page:3,degrees:39,label:'Roof'}];
 assert.ok(nativeRoofReview(state,['area']).pitchIssue);
 state.pdfEvidence!.document.paths[0].ring=pdf(addition);
 assert.equal(nativeRoofReview(state,['area']).footprintCoverage,.375);
 assert.throws(()=>canonicalRoof(state,'pdf'),/uncovered/);
});
