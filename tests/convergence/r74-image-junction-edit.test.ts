import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {initialState,measure,type Geometry,type Plan,type Scan,type Source,type State} from '../../app/lib/intelligence/owner-pilot/core';
import {currentImageCandidate} from '../../app/lib/intelligence/owner-pilot/source-engine-adapters';
import {imageBinding,prepareJunctionSplit,type ImageJunctionDecision} from '../../app/lib/intelligence/owner-pilot/image-junction-decisions';
import {clearSplitFacePitches,prepareImagePitchCorrection} from '../../app/lib/intelligence/owner-pilot/image-corrections';
import {imageRoofReview} from '../../app/lib/intelligence/owner-pilot/image-scale-evidence';
import {currentPageScan} from '../../app/lib/intelligence/owner-pilot/page-image-binding';
import {digest} from '../../app/lib/intelligence/policy/approval';
import {agentCandidateRoof} from '../../app/lib/intelligence/roofing/agent-candidate';
import {currentMaterialPurchase,prepareAgentMaterialPlan,type AgentMaterialSettings} from '../../app/lib/intelligence/roofing/agent-material-plan';
import {cutListQuotePatch} from '../../app/lib/intelligence/owner-pilot/cut-list-quote';
import {buildDraft,parseDraft} from '../../app/lib/smart-assistant/v2/draft-plan';
import {scopeText} from '../../app/lib/intelligence/roofing/intake-scope';
import {prepareProposalCosts,type CostLibrary} from '../../app/lib/intelligence/roofing/native-cost-review';
import {buildRoofReview} from '../../app/lib/intelligence/structured-geometry/roof-review-view';
import {eaveLaneCandidates} from '../../app/lib/takeoff/offcuts/core/eaveLaneCandidates';
import {validateDraft} from '../../app/lib/takeoff/offcuts/core/editing';
import {rootSheetLedger} from '../../app/lib/takeoff/offcuts/core/purchaseLedger';
import {renderSvg} from '../../app/lib/takeoff/offcuts/ui/svg';
import type {Draft} from '../../app/lib/takeoff/offcuts/core/types';
import {DEFAULT_PROFILE,DEFAULT_SETTINGS,type SolveRequest,type RoofFace} from '../../app/lib/takeoff/offcuts/core/types';

const source:Source={name:'Local plan',hash:'a'.repeat(64),bytes:10};
const plan:Plan={page:1,hash:'b'.repeat(64),bytes:20,width:900,height:600};
const p=(x:number,y:number)=>({x,y});
const geometry:Geometry={
 faces:[
  {name:'A',points:[p(5,5),p(205,5),p(205,200),p(5,200)],pitch:28},
  {name:'Independent',points:[p(300,5),p(500,5),p(500,200),p(300,200)],pitch:39},
 ],
 edges:[{kind:'barge',points:[p(5,5),p(205,5)]},{kind:'gutter',points:[p(300,5),p(500,5)]}],
 notes:[],dimension:null,
};
const scan:Scan={requestId:'scan',model:'saved',at:'2026-12-23T00:00:00Z',sourceHash:source.hash,imageHash:plan.hash,ruleVersions:[],geometry,usage:null};
const binding=imageBinding(source,plan,scan);
const base={...binding,faceId:'scan-face-1',edgeIds:['scan-edge-1','scan-edge-2'] as [string,string],actor:'owner',at:scan.at};
const calibration={points:[p(5,5),p(205,5)],metres:5};

test('accept or redraw a ridge with stable child IDs and pending inherited pitch',()=>{
 const before=JSON.stringify(geometry);
 for(const x of [100,125]){
  const data=prepareJunctionSplit(geometry,plan,base.faceId,p(x,5),p(x,200));
  const decision:ImageJunctionDecision={...base,...data,kind:'split-ridge'};
  const otherJunction={...base,edgeIds:['scan-edge-3','scan-edge-4'] as [string,string],kind:'dismiss' as const};
  const resolved=currentImageCandidate(source,plan,scan,undefined,[otherJunction,decision]);
  assert.equal(resolved.decisions.length,2);
  assert.deepEqual(resolved.faceIds,['scan-face-1a','scan-face-1b','scan-face-2']);
  assert.deepEqual(resolved.pendingFaceIds,['scan-face-1a','scan-face-1b']);
  assert.deepEqual(resolved.geometry.faces.map(f=>f.pitch),[28,28,39]);
  assert.deepEqual(resolved.geometry.faces[2],geometry.faces[1]);
  assert.equal(measure(resolved.pricingGeometry,calibration).surface,measure(geometry,calibration).surface);
  assert.equal(resolved.geometry.edges.at(-1)?.kind,'ridge');
 }
 assert.throws(()=>prepareJunctionSplit(geometry,plan,base.faceId,p(100,50),p(100,200)),/boundary/);
 assert.equal(JSON.stringify(geometry),before);
});

test('exclude one face from price and keep it visible; stale decisions cannot apply to another scan',()=>{
 const exclusion:ImageJunctionDecision={...base,kind:'exclude-face'};
 const resolved=currentImageCandidate(source,plan,scan,undefined,[exclusion]);
 assert.equal(resolved.geometry.faces.length,2);
 assert.deepEqual(resolved.excludedFaceIds,['scan-face-1']);
 assert.deepEqual(resolved.pricingFaceIds,['scan-face-2']);
 assert.deepEqual(resolved.pricingEdgeIds,['scan-edge-2']);
 assert.equal(currentImageCandidate(source,plan,{...scan,requestId:'new'},undefined,[exclusion]).excludedFaceIds.length,0);
 const dismissed=currentImageCandidate(source,plan,scan,undefined,[{...base,kind:'dismiss'}]);
 assert.deepEqual(dismissed.geometry,geometry);
 assert.deepEqual(dismissed.pricingFaceIds,['scan-face-1','scan-face-2']);
});

test('bounded registration considers opposing ridge faces and honours locked offsets',()=>{
 const edge={id:'common-ridge',kind:'ridge' as const,a:p(0,0),b:p(5000,0)};
 const valley={id:'valley',kind:'valley' as const,a:p(0,0),b:p(500,500)};
 const donor={id:'donor',flow:p(0,1),boundary:[edge,valley],laneOffsetMm:0} as RoofFace;
 const receiver={id:'receiver',flow:p(0,-1),boundary:[edge],laneOffsetMm:0} as RoofFace;
 const request={faces:[donor,receiver],profile:{...DEFAULT_PROFILE,coverMm:760},settings:DEFAULT_SETTINGS} as SolveRequest;
 assert.deepEqual(eaveLaneCandidates(request),[
  {donorId:'donor',receiverId:'receiver',offset:300},
  {donorId:'donor',receiverId:'receiver',offset:190},
 ]);
 assert.deepEqual(eaveLaneCandidates({...request,faces:[donor,{...receiver,laneOffsetLocked:true}]}),[]);
});

const company='11111111-1111-4111-8111-111111111111',actor='22222222-2222-4222-8222-222222222222';
const collection='33333333-3333-4333-8333-333333333333',component='44444444-4444-4444-8444-444444444444';
const row={id:component,company_id:company,collection_id:collection,name:'Corrugate .40g',component_type:'main',
 is_active:true,is_system:false,pricing_setup_practice:false,default_material_rate:9,default_labour_rate:6,
 default_waste_percent:0,default_waste_fixed:0,default_waste_type:'none',pricing_strategy:'per_unit',
 default_pitch_type:'rafter',measurement_type:'area',sold_by:'area',cover_width_mm:760};
const library:CostLibrary={currency:'NZD',collection:{id:collection,company_id:company,is_bootstrap:true,currency:'NZD'},rows:[row]};
const componentRevision=digest(row);
const jobId='74642f0b-2575-49cb-bad4-c7f5b5fa8d06';
const near=(actual:number|null|undefined,expected:number,tolerance=1e-7)=>assert.ok(actual!=null&&Math.abs(actual-expected)<tolerance,`${actual} != ${expected}`);

test('junction edits reach native proposal costs and restoring drops only the split child pitches',()=>{
 const state:State={...initialState('Local plan',scopeText(['covering'],'')),source,plan,calibration,
  attempts:[{id:scan.requestId,started:scan.at,state:'completed',scan}],
  scanCalibration:{...binding,status:'owner-confirmed',version:1,reason:'Known span'},
  estimatingAgent:{version:1,sourceHash:source.hash,mode:'native',extraction:'image',stage:'review',page:plan.page,
   tried:[plan.page],group:null,receipts:[],message:'Prepared',revision:1}};
 const excluded:State={...state,imageJunctionDecisions:[{...base,kind:'exclude-face'}]};
 const roof=agentCandidateRoof(excluded);
 assert.deepEqual(roof?.faces.map(f=>f.id),['scan-face-2']);
 const expected=measure({...geometry,faces:[geometry.faces[1]]},calibration).surface;
 assert.ok(expected!==null);
 near(prepareProposalCosts(company,actor,{id:jobId,revision:1,state:excluded},library)
  .estimate?.lines.find(line=>line.requirement==='covering')?.physical.value,expected);
 const split:State={...state,imageJunctionDecisions:[{...base,...prepareJunctionSplit(geometry,plan,base.faceId,p(100,5),p(100,200)),kind:'split-ridge'}]};
 split.pdfEvidence={document:{schemaVersion:1,sourceHash:source.hash,page:plan.page,width:plan.width,height:plan.height,
  paths:[],candidateCount:0,omitted:{},engine:'synthetic',truncated:false,footprintProposal:{schemaVersion:1,
   reviewRequired:true,commercialAuthorized:false,sourceRotation:0,scaleRestriction:null,
   pitchEvidence:[{page:1,degrees:22,label:'Elevation A'},{page:2,degrees:35,label:'Elevation B'}],
   scaleBar:{a:[10,10],b:[110,10],metres:5,denominator:100,refs:['bar']},
   existingLabel:[10,10],proposedLabel:[20,20],full:{ring:[[5,5],[500,5],[500,200],[5,200]],refs:['outline']},
   addition:{ring:[[5,5],[205,5],[205,200],[5,200]],refs:['addition']}}}};
 const original=[{faceId:'scan-face-1',pitch:28},{faceId:'scan-face-2',pitch:39}];
 const correction=prepareImagePitchCorrection(split,{...binding,confirmed:true,evidence:'Confirmed faces',
  faces:[...original,{faceId:'scan-face-1a',pitch:22},{faceId:'scan-face-1b',pitch:35}]},actor,scan.at);
 assert.ok(imageRoofReview({...split,imagePitchCorrection:{...correction,faces:original}}).pitchIssue);
 assert.ok(imageRoofReview({...split,imagePitchCorrection:{...correction,faces:correction.faces.filter(f=>f.faceId!=='scan-face-2')}}).pitchIssue);
 assert.equal(imageRoofReview({...split,imagePitchCorrection:correction}).pitchIssue,null);
 assert.deepEqual(clearSplitFacePitches(correction,base.faceId)?.faces,original);
 assert.deepEqual(agentCandidateRoof({...split,imagePitchCorrection:correction})?.faces.map(f=>f.pitch),[22,35,39]);
 assert.deepEqual(agentCandidateRoof({...state,imagePitchCorrection:clearSplitFacePitches(correction,base.faceId)})?.faces,agentCandidateRoof(state)?.faces);
});

const retained=process.env.QC_TEST333_REPLAY;
test('Test 333 rev 22 prices the same excluded or split roof that the verified sheet plan covers',{skip:!retained},t=>{
 const {state:s,revision,id}=JSON.parse(readFileSync(retained!,'utf8')) as {state:State;revision:number;id:string};
 assert.equal(id,jobId);
 assert.equal(revision,22);
 const originalScan=currentPageScan(s)!;
 const originalGeometry=JSON.stringify(originalScan.geometry);
 const state:State={...s,scope:scopeText(['covering'],''),
  estimatingAgent:{...s.estimatingAgent!,componentSelections:undefined,componentSelectionMemoryRevision:undefined}};
 const hint=buildRoofReview(state)?.junctions?.find(j=>j.faceId==='scan-face-3');
 assert.ok(hint?.end);
 const binding=imageBinding(s.source!,s.plan!,originalScan);
 const decision={...binding,faceId:hint.faceId,edgeIds:hint.edgeIds,actor,at:originalScan.at};
 const toPixel=([x,y]:[number,number])=>({x,y:-y});
 const chord=prepareJunctionSplit(originalScan.geometry,s.plan!,hint.faceId,toPixel(hint.point),toPixel(hint.end));
 const split:State={...state,imageJunctionDecisions:[{...decision,...chord,kind:'split-ridge'}]};
 const pitchFaces=originalScan.geometry.faces.map((f,i)=>({faceId:'scan-face-'+(i+1),
  pitch:s.imagePitchCorrection?.faces.find(c=>c.faceId==='scan-face-'+(i+1))?.pitch??f.pitch!}));
 const corrected={...split,imagePitchCorrection:prepareImagePitchCorrection(split,{...binding,confirmed:true,evidence:'Confirmed on the drawing',
  faces:[...pitchFaces,{faceId:chord.childIds[0],pitch:22},{faceId:chord.childIds[1],pitch:35}]},actor,originalScan.at)};
 const excluded:State={...state,imageJunctionDecisions:[{...decision,kind:'exclude-face'}]};
 const settings:AgentMaterialSettings={version:1,sourceHash:s.source!.hash,componentId:component,componentRevision,
  profile:{id:'Test 333 corrugate',coverMm:760,maxLengthMm:25000,lengthIncrementMm:1,leftLapMm:0,rightLapMm:0,endAllowanceMm:0,
   cutGapMm:5,allowEndForEnd:true,rulesConfirmed:true},stockMode:'bank-first',straightRuns:{version:2,mode:'longest'},confirmed:true};
 const originalPlan=prepareAgentMaterialPlan(state,settings);
 assert.equal(originalPlan.status,'prepared',originalPlan.reason);
 assert.deepEqual(originalPlan.unplannedFaces,['F3']);
 assert.equal(originalPlan.newStockAllowances?.[0]?.faceId,'scan-face-3');
 near(originalPlan.newStockAllowances?.[0]?.areaM2,12.02,.005);
 assert.equal(originalPlan.purchase?.newSheets,34);
 near(originalPlan.purchase?.purchasedLinealM,106.11,.005);
 assert.equal(originalPlan.simplerLayout?.newSheets,32);
 near(originalPlan.simplerLayout?.purchasedLinealM,110.575,.001);
 assert.deepEqual(originalPlan.simplerLayout?.routes.map(({from,to})=>[from,to]).sort(),
  [['F4','F1'],['F4','F2'],['F5','F6'],['F6','F5']]);
 function verifyDonors(draft:Draft){
  const solution=draft.solution!;
  const demands=new Map(solution.demands.map(d=>[d.id,d.faceId]));
  const scraps=new Map(solution.offcuts.map(o=>[o.id,o]));
  const actual:Record<string,number>={};
  const fresh=new Set<string>();
  for(const placement of solution.placements){
   const destination=demands.get(placement.demandId)!;
   if(placement.kind==='new'){fresh.add(destination);continue;}
   const offcut=scraps.get(placement.offcutId!)!;
   assert.match(offcut.cutSetId??'',/:valley:lower:/);
   const route=offcut.sourceFaceId+'>'+destination;
   actual[route]=(actual[route]??0)+1;
  }
  assert.deepEqual(actual,{'scan-face-4>scan-face-1':4,'scan-face-4>scan-face-2':4,
   'scan-face-5>scan-face-3a':2,'scan-face-6>scan-face-3b':2});
  assert.ok(['scan-face-1','scan-face-2',...chord.childIds].every(face=>fresh.has(face)));
 }
 const pending=prepareAgentMaterialPlan(split,settings,Date.now,(_group,draft)=>{
  assert.deepEqual(validateDraft(draft).filter(issue=>issue.severity==='error'),[]);
  assert.ok(draft.solution&&rootSheetLedger(draft.solution).valid);
  const children=draft.faces.filter(face=>chord.childIds.includes(face.id));
  assert.equal(children.length,2);
  near(children[0].flow!.x*children[1].flow!.x+children[0].flow!.y*children[1].flow!.y,-1);
  verifyDonors(draft);
  const oldOverlay=renderSvg(draft,{phase:'solution',showSources:true});
  const installed=renderSvg(draft,{phase:'solution',installedOnly:true});
  assert.match(oldOverlay,/ - source offcut/);
  assert.doesNotMatch(installed,/ - source offcut/);
  assert.match(installed,/data-installed-face="scan-face-3a" data-material-role="offcut" clip-path="url\(#installed-face-/);
  assert.match(installed,/data-installed-face="scan-face-3b" data-material-role="offcut" clip-path="url\(#installed-face-/);
  assert.match(installed,/data-installed-face="scan-face-3b" data-material-role="(?:new-cut|filler)" clip-path="url\(#installed-face-/);
 });
 assert.equal(pending.status,'prepared',pending.reason);
 assert.deepEqual(pending.pendingPitchFaces,['F3a','F3b']);
 assert.deepEqual(pending.unplannedFaces??[],[]);
 assert.deepEqual(pending.newStockAllowances??[],[]);
 assert.notEqual(pending.inputFingerprint,originalPlan.inputFingerprint);
 near(pending.purchase?.purchasedLinealM,123.433);
 assert.equal(currentMaterialPurchase({...split,agentMaterialSettings:settings,agentMaterialPlan:pending},component,componentRevision),null);
 for(const [candidate,expectedArea,faceCount] of [[excluded,71.18,5],[corrected,83.38,7]] as const){
  const roof=agentCandidateRoof(candidate)!;
  const view=buildRoofReview(candidate)!;
  assert.equal(roof.faces.length,faceCount);
  const visibleGross=view.faces.filter(f=>!f.excluded).reduce((sum,f)=>sum+(f.gross??0),0);
  near(visibleGross,expectedArea,.005);
  near(roof.quantities.find(q=>q.basis==='gross-surface')?.value,visibleGross);
  const plan=prepareAgentMaterialPlan(candidate,settings,Date.now,(_group,draft)=>{
   assert.deepEqual(validateDraft(draft).filter(issue=>issue.severity==='error'),[]);
   assert.ok(draft.solution&&rootSheetLedger(draft.solution).valid);
   if(candidate===corrected)verifyDonors(draft);
  });
  assert.equal(plan.status,'prepared',plan.reason);
  assert.deepEqual(plan.unplannedFaces??[],[]);
  assert.deepEqual(plan.pendingPitchFaces??[],[]);
  assert.equal(plan.groups.flatMap(group=>group.faceIds).length,faceCount);
  const priced={...candidate,agentMaterialSettings:settings,agentMaterialPlan:plan};
  const purchase=currentMaterialPurchase(priced,component,componentRevision);
  assert.ok(purchase);
  if(candidate===corrected){
   near(purchase.purchasedLinealM,125.135);
   assert.equal(purchase.newSheets,36);
  }
  near(purchase.netRoofAreaM2,visibleGross);
  const withheld=prepareProposalCosts(company,actor,{id,revision,state:priced},library);
  assert.ok(!withheld.estimate?.lines.some(line=>line.requirement==='covering'));
  const substituted:State={...priced,estimatingAgent:{...priced.estimatingAgent!,componentSelections:[{
   requirement:'covering',libraryId:component,libraryRevision:componentRevision,origin:'owner',
   substitutedProfile:'tile',reason:'Confirmed corrugate as an alternative for this test job.',
  }]}};
  const costs=prepareProposalCosts(company,actor,{id,revision,state:substituted},library);
  const covering=costs.estimate?.lines.find(line=>line.requirement==='covering');
  assert.ok(covering?.materialPurchase,JSON.stringify(costs.held));
  near(covering.physical.value,visibleGross);
  if(candidate===corrected){
   const measuredState={...substituted,agentMaterialSettings:undefined,agentMaterialPlan:undefined};
   const measured:typeof covering|undefined=prepareProposalCosts(company,actor,{id,revision,state:measuredState},library).estimate?.lines.find(line=>line.requirement==='covering');
   assert.ok(measured);
   const context={company_id:company,currency:library.currency,bootstrap_collection_id:collection,collections:[library.collection]};
   const spec=parseDraft({customer_name:'Offline replay',job_name:'Test 333 measured covering',measurement_system:'metric',
    trade:'roofing',collection_id:collection,pitch_degrees:0,areas:[],components:[measured.nativeInput]},context,false);
   const line={...buildDraft(spec,context,library.rows,undefined,undefined,{sourceMeasurements:true}).children.components[0],
    measurement_import_line_id:component,component_library_id:component,cover_width_mm:760};
   const entries=line.entries!;
   const applied:NonNullable<ReturnType<typeof cutListQuotePatch>>=cutListQuotePatch(line,entries,purchase,measured.nativeInput)!;
   near(applied.fields.final_quantity,covering.nativeQuantity);
   const restored:NonNullable<ReturnType<typeof cutListQuotePatch>>=cutListQuotePatch({...line,...applied.fields},entries.map((entry,i)=>({...entry,...applied.entries[i]})),null,measured.nativeInput)!;
   near(restored.fields.final_quantity,measured.nativeQuantity);
   near(restored.fields.material_cost,measured.materialCost);
   near(restored.fields.labour_cost,measured.labourCost);
   assert.equal(restored.fields.labour_cost,applied.fields.labour_cost);
   assert.ok(restored.fields.material_cost<applied.fields.material_cost);
   assert.equal(restored.fields.calc_audit.materialPurchase,undefined);
   assert.deepEqual(restored.entries.map(entry=>entry.id),entries.map(entry=>entry.id));
  }
  t.diagnostic(`${faceCount} faces, ${visibleGross.toFixed(2)} m² priced, ${purchase.newSheets} new sheets, ${purchase.purchasedLinealM.toFixed(2)} lm`);
 }
 assert.deepEqual(buildRoofReview(split)?.faces.filter(f=>f.pendingPitch).map(f=>f.id),chord.childIds);
 assert.equal(imageRoofReview(corrected).pitchIssue,null);
 const correctedRoof=agentCandidateRoof(corrected)!;
 assert.deepEqual(correctedRoof.faces.filter(f=>chord.childIds.includes(f.id)).map(f=>f.pitch),[22,35]);
 assert.equal(correctedRoof.edges.filter(edge=>edge.kind==='ridge').length,agentCandidateRoof(state)!.edges.filter(edge=>edge.kind==='ridge').length+1);
 const restored={...corrected,imageJunctionDecisions:[],imagePitchCorrection:clearSplitFacePitches(corrected.imagePitchCorrection,decision.faceId)};
 assert.deepEqual(restored.imagePitchCorrection?.faces,pitchFaces);
 assert.deepEqual(agentCandidateRoof(restored)?.faces,agentCandidateRoof(state)?.faces);
 assert.equal(JSON.stringify(currentPageScan(s)!.geometry),originalGeometry);
});
