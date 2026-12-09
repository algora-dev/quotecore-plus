import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {join} from 'node:path';
import {initialState,type State,type Scan} from '../../app/lib/intelligence/owner-pilot/core';
import {candidateGroups,type EstimatingAgent} from '../../app/lib/intelligence/owner-pilot/estimating-agent';
import {confirmImageCalibration} from '../../app/lib/intelligence/owner-pilot/agent-intake';
import {ensureJobSources} from '../../app/lib/intelligence/owner-pilot/job-sources';
import {parsePdfPaths} from '../../app/lib/intelligence/structured-geometry/pdf-evidence';
import {parseDossier} from '../../app/lib/intelligence/structured-geometry/roof-recognition';
import {ownerCalibration} from '../../app/lib/intelligence/owner-pilot/agent-calibration';
import {scopeText} from '../../app/lib/intelligence/roofing/intake-scope';
import {agentCandidateRoof} from '../../app/lib/intelligence/roofing/agent-candidate';
import {prepareAgentRoofReview,restoredAgentRoof,parseAgentRoofReview,agentGeometryFingerprint,agentReviewSource,type AgentRoofReviewV1} from '../../app/lib/intelligence/roofing/agent-review';
import {availableRoofSources,canonicalRoof} from '../../app/lib/intelligence/roofing/canonical-review';
import {prepareProposalCosts,executeCostReview,costPreview,nativeHandoffPlan,type CostJob,type CostLibrary,type CostPreview} from '../../app/lib/intelligence/roofing/native-cost-review';
import {reviewedHandoff,parseReviewedHandoffName} from '../../app/lib/intelligence/roofing/reviewed-handoff';

const company='11111111-1111-4111-8111-111111111111',actor='22222222-2222-4222-8222-222222222222',jobId='33333333-3333-4333-8333-333333333333',collection='44444444-4444-4444-8444-444444444444',product='55555555-5555-4555-8555-555555555555',destination='66666666-6666-4666-8666-666666666666';
const at='2026-12-04T12:00:00.000Z',hash='a'.repeat(64),now=Date.parse(at),fixtures=process.env.QC_PLAN_REVIEW_FIXTURES!;
const copy=<T>(v:T):T=>JSON.parse(JSON.stringify(v));
const near=(a:number,b:number)=>assert.ok(Math.abs(a-b)<1e-7,`${a} != ${b}`);
const agent=(sourceHash=hash,page:number|null=1,extraction:EstimatingAgent['extraction']='image'):EstimatingAgent=>({version:1,sourceHash,mode:'agent',extraction,stage:'review',page,tried:page?[page]:[],group:null,receipts:[],message:'Prepared',revision:4,reviewPreparedAt:at});
function imageState(status:'provisional'|'owner-confirmed'='owner-confirmed',pdf=false):State{
 const sourceHash=pdf?'b'.repeat(64):hash,page=pdf?3:1;
 const scan:Scan={requestId:'image-fixture',model:'gpt-6.2-sol',at,sourceHash,imageHash:hash,ruleVersions:[],usage:{input:0,output:0},geometry:{faces:[{name:'A',points:[{x:100,y:100},{x:200,y:100},{x:200,y:140},{x:100,y:140}],pitch:Math.atan(.5)*180/Math.PI},{name:'B',points:[{x:100,y:140},{x:200,y:140},{x:200,y:180},{x:100,y:180}],pitch:Math.atan(.5)*180/Math.PI}],edges:[{kind:'ridge',points:[{x:100,y:140},{x:200,y:140}]}],notes:['Openings are not established.'],dimension:{points:[{x:100,y:100},{x:200,y:100}],metres:10,label:'10 m'}}};
 return {...initialState('Image roof',scopeText(['covering','flashings'],'')),source:{name:pdf?'raster.pdf':'roof.png',bytes:100,hash:sourceHash,...(!pdf?{kind:'image' as const}:{})},plan:{page,hash,bytes:100,width:1000,height:800,...(pdf?{renderFrame:{sourceHash,page,width:2000,height:1600,rotation:0}}:{})},attempts:[{id:'image-fixture',started:at,state:'completed',scan}],calibration:{points:[{x:100,y:100},{x:200,y:100}],metres:10},scanCalibration:{sourceHash,imageHash:hash,page,status,version:1,reason:status==='provisional'?'Image-read dimension needs confirmation.':'Owner confirmed the known dimension.'},estimatingAgent:agent(sourceHash,page)};
}
function cadState(format:'dxf'|'ifc'='dxf'):State{
 return {...initialState('Native CAD roof',scopeText(['covering'],'')),structured:{source:{name:`roof.${format}`,format,hash,bytes:100},...(format==='dxf'?{selectedLayer:'ROOF'}:{}),document:{schemaVersion:1,format,sourceHash:hash,engine:'Native fixture',units:'INSUNITS=6; metres per unit 1',origin:[0,0,0],inventory:{faces:2},layers:format==='dxf'?{ROOF:2}:{},issues:[],faces:[{id:'a',sourceRefs:[format==='dxf'?'DXF:1:ROOF':'IFC:roof-a'],outer:[[0,0,0],[10,0,0],[10,4,2],[0,4,2]],holes:[]},{id:'b',sourceRefs:[format==='dxf'?'DXF:2:ROOF':'IFC:roof-b'],outer:[[0,4,2],[10,4,2],[10,8,0],[0,8,0]],holes:[]}]}},estimatingAgent:agent(hash,null,'cad')};
}
function pdfState():State{
 const raw=JSON.parse(readFileSync(join(fixtures,'hip-paths.json'),'utf8')),dr=JSON.parse(readFileSync(join(fixtures,'hip-dossier.json'),'utf8'));
 const document=parsePdfPaths(raw,raw.sourceHash,1),dossier=parseDossier(dr,raw.sourceHash),ids=candidateGroups(document)[0].ids;
 return {...initialState('Legacy synthetic hip',scopeText(['covering'],'')),source:{name:'hip.pdf',hash:document.sourceHash,bytes:1},pdfNativePage:1,pdfEvidence:{document,agentCalibration:ownerCalibration(document,{sourceHash:document.sourceHash,page:1,confirmed:true,method:'owner-scale',denominator:72/.0254/100},undefined,ids)},dossier,estimatingAgent:{...agent(document.sourceHash,1,'native'),mode:'native',group:0}};
}
function library():CostLibrary{return {currency:'NZD',collection:{id:collection,company_id:company,name:'Default',is_bootstrap:true,currency:'NZD'},rows:[{id:product,company_id:company,collection_id:collection,name:'Roof covering',component_type:'main',measurement_type:'area',is_active:true,is_system:false,pricing_setup_practice:false,sold_by:'area',default_material_rate:12,default_labour_rate:8,default_waste_type:'none',default_waste_percent:0,default_waste_fixed:0,default_pitch_type:'rafter',pricing_strategy:'per_unit'}]};}
function harness(state:State){
 let job:CostJob={id:jobId,revision:4,state},lib=library(),writes=0;
 const ports={authorize:async()=>{},read:async()=>copy(job),readLibrary:async()=>copy(lib),cas:async(base:CostJob,next:State)=>{assert.equal(base.revision,job.revision);writes++;job={...job,revision:job.revision+1,state:copy(next)};return copy(job);}};
 const preview=async()=>{const result=await executeCostReview(company,actor,{action:'roof-cost-agent-preview',revision:job.revision},ports,now);assert('agentReviewPreview'in result&&result.agentReviewPreview);return result.agentReviewPreview;};
 const confirm=async(p:CostPreview)=>executeCostReview(company,actor,{action:'roof-cost-agent-confirm',revision:job.revision,approved:true,fingerprint:p.fingerprint},ports,now+1000);
 return {ports,preview,confirm,get:()=>copy(job),set:(s:State)=>{job={...job,state:s};},lib:()=>lib,setLibrary:(next:CostLibrary)=>{lib=next},writes:()=>writes};
}

test('provisional image geometry can prepare native costs but cannot create the final owner review',async()=>{
 const s=imageState('provisional'),before=JSON.stringify(s),prepared=prepareProposalCosts(company,actor,{id:jobId,revision:4,state:s},library());
 assert(prepared.estimate);near(prepared.estimate.lines[0].physical.value!,80*Math.sqrt(1.25));assert.equal(prepared.commercialAuthorized,false);
 assert(prepared.held.some(h=>h.requirement==='ridge'));assert.equal(agentCandidateRoof(s)!.edges[0].physical,null);
 assert.throws(()=>prepareAgentRoofReview(s,actor,at),/confirmed current image calibration/);
 const h=harness(s);await assert.rejects(h.preview(),/confirmed current image calibration/);assert.equal(h.writes(),0);assert.equal(JSON.stringify(s),before);
});

test('confirmed image -> explicit owner review -> save/reopen -> native draft plan preserves actual scan source',async()=>{
 const provisional=imageState('provisional');const s={...provisional,...confirmImageCalibration(provisional,{sourceHash:hash,imageHash:hash,page:1,confirmed:true,points:provisional.calibration!.points,metres:10})};
 const h=harness(s),before=JSON.stringify(s.attempts),preview=await h.preview();
 assert.equal(preview.source,'scan');assert.equal(preview.agentSourceReview?.source,'scan');assert.equal(h.writes(),0);assert.equal(preview.quantityApproved,false);assert.equal(preview.commercialAuthorized,false);
 await h.confirm(preview);const saved=h.get(),receipt=saved.state.agentRoofReview!;assert.equal(receipt.version,2);assert.equal(agentReviewSource(receipt),'scan');assert.equal(saved.state.roofCostReview!.source,'scan');
 assert.deepEqual(availableRoofSources(saved.state),['scan']);assert.equal(canonicalRoof(saved.state,'scan').source,'scan');assert.throws(()=>canonicalRoof(saved.state,'pdf'),/exact reviewed/);
 const opened=await executeCostReview(company,actor,{action:'roof-cost-read-reviewed',revision:saved.revision,source:'scan'},h.ports,now+10000);assert('preview'in opened&&opened.preview);assert.equal(opened.preview.fingerprint,preview.fingerprint);
 const plan=reviewedHandoff(opened.preview,destination),native=nativeHandoffPlan(opened.preview,h.lib());assert.equal(parseReviewedHandoffName(plan.sourceName).source,'scan');near(plan.lines[0].line_data.entries.reduce((n,e)=>n+e.value,0),80*Math.sqrt(1.25));assert.equal(plan.lines[0].line_data.entries.length,opened.preview.lines[0].physical.features.length);assert.equal(native[0].native.material_cost,preview.lines[0].materialCost);
 assert.equal(JSON.stringify(saved.state.attempts),before);assert.equal(h.writes(),1);
});

test('ordinary calibrated legacy scan cannot enter commercial review or forge the explicit scan handoff marker',async()=>{
 const s=imageState();delete s.estimatingAgent;delete s.scanCalibration;
 assert.throws(()=>costPreview(company,actor,{id:jobId,revision:4,state:s},'scan',library(),{sourceFingerprint:'x',selections:[]}),/explicitly reviewed/);
 const h=harness(imageState()),preview=await h.preview(),{agentSourceReview:_,...unreviewed}=preview;
 assert.throws(()=>reviewedHandoff(unreviewed,destination),/explicit owner-reviewed/);assert.throws(()=>nativeHandoffPlan(unreviewed,h.lib()),/explicitly reviewed/);
 assert.throws(()=>reviewedHandoff({...preview,agentSourceReview:{...preview.agentSourceReview!,actor:company}},destination),/explicit owner-reviewed/);
});

test('native CAD quantities and explicit owner receipt remain a model source through saved native handoff',async()=>{
 const s=cadState(),before=JSON.stringify(s.structured),prepared=prepareProposalCosts(company,actor,{id:jobId,revision:4,state:s},library());
 assert(prepared.estimate);near(prepared.estimate.lines[0].physical.value!,80*Math.sqrt(1.25));
 const h=harness(s),p=await h.preview();assert.equal(p.source,'model');await h.confirm(p);
 const saved=h.get(),receipt=parseAgentRoofReview(saved.state.agentRoofReview);assert.equal(receipt.version,2);assert.equal(receipt.page,null);assert.equal(agentReviewSource(receipt),'model');assert.equal(saved.state.roofCostReview!.source,'model');
 assert.deepEqual(availableRoofSources(saved.state),['model']);assert.equal(canonicalRoof(saved.state,'model').sourceHash,hash);assert.throws(()=>canonicalRoof(saved.state,'scan'),/exact reviewed/);
 const opened=await executeCostReview(company,actor,{action:'roof-cost-read-reviewed',revision:5,source:'model'},h.ports);assert('preview'in opened&&opened.preview);assert.equal(opened.preview.fingerprint,p.fingerprint);
 assert.equal(parseReviewedHandoffName(reviewedHandoff(opened.preview,destination).sourceName).source,'model');assert.equal(JSON.stringify(saved.state.structured),before);
});

test('IFC native agent preparation and receipt restoration keep the existing qualification boundary',async()=>{
 const prior=process.env.QC_INTELLIGENCE_IFC_QUALIFIED;try{
  process.env.QC_INTELLIGENCE_IFC_QUALIFIED='false';const s=cadState('ifc');assert.equal(agentCandidateRoof(s),null);assert.throws(()=>prepareProposalCosts(company,actor,{id:jobId,revision:4,state:s},library()),/unavailable/);assert.throws(()=>prepareAgentRoofReview(s,actor,at),/not qualified/);
  process.env.QC_INTELLIGENCE_IFC_QUALIFIED='true';const h=harness(s),p=await h.preview();assert.equal(p.source,'model');await h.confirm(p);const saved=h.get().state;assert.equal(restoredAgentRoof(saved,actor)!.source,'model');
  process.env.QC_INTELLIGENCE_IFC_QUALIFIED='false';assert.throws(()=>restoredAgentRoof(saved,actor),/not qualified/);assert.deepEqual(availableRoofSources(saved),[]);
 }finally{if(prior===undefined)delete process.env.QC_INTELLIGENCE_IFC_QUALIFIED;else process.env.QC_INTELLIGENCE_IFC_QUALIFIED=prior;}
});

test('image page, render frame, calibration, pitch, source and actor changes cannot replay owner review',()=>{
 const s=imageState('owner-confirmed',true),base={...s,agentRoofReview:prepareAgentRoofReview(s,actor,at)};
 const mutations:((s:State)=>void)[]=[
  s=>{s.source!.hash='c'.repeat(64)},s=>{s.plan!.hash='c'.repeat(64)},s=>{s.plan!.page++},
  s=>{s.plan!.renderFrame!.rotation=90},s=>{s.plan!.renderFrame!.width+=1},s=>{s.plan!.width+=1},
  s=>{s.scanCalibration!.version++},s=>{s.scanCalibration!.status='provisional'},s=>{s.calibration!.metres*=2},
  s=>{s.attempts[0].scan!.geometry.faces[0].pitch=20},s=>{s.scope+='\nChanged scope'},s=>{s.waste=10}
 ];
 for(const change of mutations){const copyState=copy(base);change(copyState);assert.throws(()=>restoredAgentRoof(copyState,actor));assert.deepEqual(availableRoofSources(copyState),[]);}
 assert.throws(()=>restoredAgentRoof(base,company),/actor/);assert.equal(restoredAgentRoof(copy(base),actor)!.source,'scan');
});

test('CAD source, exact layer, units, geometry and reconstruction bind the review',()=>{
 const s=cadState(),base={...s,agentRoofReview:prepareAgentRoofReview(s,actor,at)};
 const mutations:((s:State)=>void)[]=[s=>{s.structured!.source.hash='b'.repeat(64)},s=>{s.structured!.selectedLayer='OTHER'},s=>{s.structured!.document!.units='Changed units'},s=>{s.structured!.document!.engine+=' changed'},s=>{s.structured!.document!.faces[0].outer[1][0]+=1}];
 for(const change of mutations){const mutated=copy(base);change(mutated);assert.throws(()=>restoredAgentRoof(mutated,actor));}
 const progress=copy(base);progress.estimatingAgent!.revision++;progress.estimatingAgent!.message='Changed progress';assert.equal(restoredAgentRoof(progress,actor)!.inputFingerprint,base.agentRoofReview.geometryFingerprint);
});

test('multi-file final review requires the chosen primary source and binds its retained file identity',()=>{
 const s=ensureJobSources(cadState());const receipt=prepareAgentRoofReview(s,actor,at);assert.equal(receipt.sourceFileId,'legacy');
 const saved={...s,agentRoofReview:receipt};assert.equal(restoredAgentRoof(saved,actor)!.source,'model');
 const wrong=copy(saved);wrong.jobSources!.primaryId='different-source';assert.throws(()=>prepareAgentRoofReview(wrong,actor,at),/primary/);assert.throws(()=>restoredAgentRoof(wrong,actor),/primary/);
 const renamed=copy(saved);renamed.jobSources!.files[0].id='another-file';renamed.jobSources!.activeId='another-file';renamed.jobSources!.primaryId='another-file';assert.throws(()=>restoredAgentRoof(renamed,actor),/changed/);
});

test('R6.7 version-one saved PDF receipt replays its recorded fingerprint without rewriting it',()=>{
 const s=pdfState();
 // Captured by executing the frozen R6.7 /work source, not this implementation.
 const receipt:AgentRoofReviewV1={version:1,kind:'owner-reviewed-native-candidate',sourceHash:'3a95fd992e39a22cd3da06e45b8bd6283fca3bbda3a37a0c4fb1292d7e751c53',page:1,geometryFingerprint:'d247c9f084567cbde5f283cc120ec5b22dbe2a67636c1053dcb387871970ad3a',actor,at,candidateAcknowledged:true,absoluteAccuracyVerified:false,quantityApproved:false,commercialAuthorized:false};
 const saved={...s,agentRoofReview:receipt},before=JSON.stringify(saved),roof=restoredAgentRoof(saved,actor)!;
 assert.equal(roof.source,'pdf');assert.equal(roof.inputFingerprint,receipt.geometryFingerprint);assert.equal(agentReviewSource(receipt),'pdf');assert.equal(JSON.stringify(saved),before);assert.deepEqual(availableRoofSources(saved),['pdf']);
 const next=prepareAgentRoofReview(s,actor,at);assert.equal(next.version,2);assert.equal(next.source,'pdf');assert.equal(next.geometryFingerprint,agentGeometryFingerprint(s));assert.notEqual(next.geometryFingerprint,receipt.geometryFingerprint);
 assert.throws(()=>parseAgentRoofReview({...receipt,source:'scan'}),/legacy/);assert.throws(()=>parseAgentRoofReview({...next,quantityApproved:true}),/authority/);
});
