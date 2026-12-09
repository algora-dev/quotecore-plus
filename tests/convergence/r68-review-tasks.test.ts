import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {join} from 'node:path';
import {initialState,type State} from '../../app/lib/intelligence/owner-pilot/core';
import {parsePdfPaths} from '../../app/lib/intelligence/structured-geometry/pdf-evidence';
import {parseDossier} from '../../app/lib/intelligence/structured-geometry/roof-recognition';
import {ownerCalibration,provisionalCalibration,nextCalibration} from '../../app/lib/intelligence/owner-pilot/agent-calibration';
import {candidateGroups,type EstimatingAgent} from '../../app/lib/intelligence/owner-pilot/estimating-agent';
import {scopeText} from '../../app/lib/intelligence/roofing/intake-scope';
import {prepareProposalCosts,type CostLibrary} from '../../app/lib/intelligence/roofing/native-cost-review';
import {makeBusinessPreference,prepareBusinessMemory,type ChecklistPreference} from '../../app/lib/intelligence/owner-pilot/business-memory';
import {applyReviewPresentation,buildReviewTasks,recordReviewTaskResolution,validateReviewTaskAction,reviewSourceFingerprint,type ReviewTasksInput,type ReviewTaskActionRequest} from '../../app/lib/intelligence/owner-pilot/review-tasks';

const company='11111111-1111-4111-8111-111111111111',actor='22222222-2222-4222-8222-222222222222',jobId='33333333-3333-4333-8333-333333333333',collection='44444444-4444-4444-8444-444444444444',product='55555555-5555-4555-8555-555555555555';
const at='2026-12-04T12:00:00.000Z',fixtures=process.env.QC_PLAN_REVIEW_FIXTURES!;
const copy=<T>(v:T):T=>JSON.parse(JSON.stringify(v));
function hip():State{
 const raw=JSON.parse(readFileSync(join(fixtures,'hip-paths.json'),'utf8')),dr=JSON.parse(readFileSync(join(fixtures,'hip-dossier.json'),'utf8'));
 const document=parsePdfPaths(raw,raw.sourceHash,1),dossier=parseDossier(dr,raw.sourceHash),ids=candidateGroups(document)[0].ids;
 const agent:EstimatingAgent={version:1,sourceHash:document.sourceHash,mode:'native',stage:'review',page:1,tried:[1],group:0,receipts:[],message:'Prepared',revision:4};
 return {...initialState('Synthetic hip',scopeText(['covering'],'')),source:{name:'hip.pdf',hash:document.sourceHash,bytes:1},pdfNativePage:1,pdfEvidence:{document,agentCalibration:ownerCalibration(document,{sourceHash:document.sourceHash,page:1,confirmed:true,method:'owner-scale',denominator:72/.0254/100},undefined,ids)},dossier,estimatingAgent:agent};
}
const preference:ChecklistPreference={kind:'checklist',key:'delivery-access',category:'watch-out',title:'Check delivery access',guidance:'Inspect the site access notes and agree a delivery method.',requirement:null,profileFamily:null};
function memory(p:ChecklistPreference=preference){return prepareBusinessMemory([{record:makeBusinessPreference(company,actor,'66666666-6666-4666-8666-666666666666',p,'company',100),revokedAt:null}],{companyId:company,userId:actor,nowMs:1000});}
const input=(state=hip(),extra:Partial<ReviewTasksInput>={}):ReviewTasksInput=>({state,jobId,revision:4,actorId:actor,...extra});
function request(packet:ReturnType<typeof buildReviewTasks>,taskId:string,actionId:string,note?:string):ReviewTaskActionRequest{return {packetFingerprint:packet.fingerprint,taskId,actionId,...(note?{note}:{})};}
function priced(state:State,zero=false){
 const lib:CostLibrary={currency:'NZD',collection:{id:collection,company_id:company,name:'Default',is_bootstrap:true,currency:'NZD'},rows:[{id:product,company_id:company,collection_id:collection,name:'Roof covering',component_type:'main',measurement_type:'area',is_active:true,is_system:false,pricing_setup_practice:false,sold_by:'area',default_material_rate:zero?0:12,default_labour_rate:8,default_waste_type:'none',default_waste_percent:0,default_waste_fixed:0,default_pitch_type:'rafter',pricing_strategy:'per_unit'}]};
 const prepared=prepareProposalCosts(company,actor,{id:jobId,revision:4,state},lib);
 return {...state,estimatingAgent:{...state.estimatingAgent!,prepared,componentOptions:prepared.componentOptions}};
}

test('provisional scale creates a specific current remedy without mutating or approving native geometry',()=>{
 const s=hip(),pdf=s.pdfEvidence!;pdf.agentCalibration=provisionalCalibration(pdf.document,'Independent dimensions were unavailable.',pdf.agentCalibration,candidateGroups(pdf.document)[0].ids);
 const original=JSON.stringify(s),packet=buildReviewTasks(input(s)),task=packet.tasks.find(t=>t.id==='calibration:current')!;
 assert.equal(task.status,'held');assert.match(task.found,/provisional 1:100/);assert(task.how.some(s=>/endpoints/.test(s)));assert(task.actions.some(a=>a.kind==='calibrate'));
 assert.equal(packet.commercialAuthorized,false);assert.equal(JSON.stringify(s),original);
 assert.throws(()=>recordReviewTaskResolution(packet,request(packet,task.id,'acknowledge_check'),actor,at),/remedy/);
 assert.throws(()=>recordReviewTaskResolution(packet,request(packet,task.id,'calibrate'),actor,at),/business check/);
});

test('confirmed native hip quantity removes calibration hold; missing pitch instead creates geometry remedies',()=>{
 const s=hip(),packet=buildReviewTasks(input(s));assert(!packet.tasks.some(t=>t.kind==='calibration'));
 const changed=copy(s);changed.dossier!.pages.forEach(p=>{p.hits=p.hits.filter(h=>h.kind!=='pitch')});
 const held=buildReviewTasks(input(changed));assert(held.tasks.some(t=>t.id==='geometry:pitch'));assert(!held.tasks.some(t=>t.id==='quantity:covering'));
 assert(held.tasks.find(t=>t.id==='geometry:pitch')!.actions.some(a=>a.kind==='edit_geometry'));
});

test('CAD models use their native metre geometry rather than being forced through PDF calibration',()=>{
 const s=initialState('CAD roof',scopeText(['covering'],''));s.structured={source:{name:'roof.dxf',bytes:1,hash:'a'.repeat(64),format:'dxf'},document:{schemaVersion:1,format:'dxf',sourceHash:'a'.repeat(64),engine:'fixture',units:'metres',origin:[0,0,0],faces:[{id:'face-1',sourceRefs:['CAD roof'],outer:[[0,0,0],[10,0,0],[10,5,2],[0,5,2]],holes:[]}],inventory:{faces:1},layers:{roof:1},issues:[]}};
 const packet=buildReviewTasks(input(s));assert(!packet.tasks.some(t=>t.kind==='calibration'));assert(!packet.tasks.some(t=>t.id==='geometry:unavailable'));assert(!packet.tasks.some(t=>t.id==='quantity:covering'));
});

test('image review requests its real dimension without implying a PDF ratio',()=>{
 const s=initialState('Image',scopeText(['covering'],''));s.source={kind:'image',name:'roof.png',bytes:1,hash:'a'.repeat(64)};s.plan={page:1,bytes:1,hash:s.source.hash,width:800,height:600};
 const packet=buildReviewTasks(input(s));const task=packet.tasks.find(t=>t.id==='calibration:image')!;
 assert.match(task.found,/image/);assert(!task.found.includes('1:100'));assert(task.actions.some(a=>a.kind==='calibrate'));
});

test('multiple files need one measurement source and retain separate support-file problems',()=>{
 const s=hip(),sources=[{id:'plan',name:'Plan.pdf',kind:'pdf',status:'prepared',sourceHash:s.source!.hash},{id:'elevation',name:'Elevation.pdf',kind:'pdf',status:'failed',sourceHash:'b'.repeat(64),issues:['Unable to inspect this file']}];
 const ambiguous=buildReviewTasks(input(s,{sources}));assert(ambiguous.tasks.some(t=>t.id==='source:choose'));
 const selected=buildReviewTasks(input(s,{sources:[{...sources[0],isPrimary:true},sources[1]]}));assert(!selected.tasks.some(t=>t.id==='source:choose'));
 const support=selected.tasks.find(t=>t.id==='source:elevation')!;assert.equal(support.status,'needs-review');assert.equal(support.sourceHash,'b'.repeat(64));assert.equal(support.actions[0].sourceId,'elevation');
 const wrong=buildReviewTasks(input(s,{sources:[{...sources[1],isPrimary:true},sources[0]]}));assert(wrong.tasks.some(t=>t.id==='geometry:unavailable'));
});

test('page coverage advice does not become a primary-source blocker when current native measurements exist',()=>{
 const s=priced(hip());s.estimatingAgent!.issues=[{code:'page-coverage',message:'Other retained drawing pages may contain additional roof scope.'}];
 const sources=[{id:'plan',name:'Plan.pdf',kind:'pdf',status:'prepared',isPrimary:true,sourceHash:s.source!.hash,issues:['Other retained drawing pages may contain additional roof scope.']}];
 const packet=buildReviewTasks(input(s,{sources})),source=packet.tasks.find(t=>t.id==='source:plan')!;
 assert.equal(source.status,'needs-review');assert.equal(source.priority,'review');assert.match(source.reason,/Current measurements are available/);
 assert(packet.tasks.some(t=>t.id.startsWith('issue:page-coverage:')&&t.status==='needs-review'));
 assert(!packet.tasks.some(t=>t.kind==='source'&&t.status==='held'));assert(packet.tasks.some(t=>t.id==='estimate:review'));
});

test('recovered processor history is advisory while provisional calibration remains a separate non-dismissible hold',()=>{
 const s=hip(),pdf=s.pdfEvidence!;pdf.agentCalibration=provisionalCalibration(pdf.document,'Independent dimensions were unavailable.',pdf.agentCalibration,candidateGroups(pdf.document)[0].ids);
 const sources=[{id:'plan',name:'Plan.pdf',kind:'pdf',status:'needs-review',isPrimary:true,sourceHash:s.source!.hash,issues:['Native inspection was unavailable during an earlier attempt.']}];
 const packet=buildReviewTasks(input(s,{sources})),source=packet.tasks.find(t=>t.id==='source:plan')!,calibration=packet.tasks.find(t=>t.id==='calibration:current')!;
 assert.equal(source.status,'needs-review');assert(source.actions.some(a=>a.kind==='inspect_plan'));assert.equal(calibration.status,'held');
 assert.throws(()=>recordReviewTaskResolution(packet,request(packet,source.id,'inspect_source'),actor,at),/business check/);
 assert.throws(()=>recordReviewTaskResolution(packet,request(packet,calibration.id,'calibrate'),actor,at),/business check/);
});

test('a failed primary source without current usable measurements remains held, including a stale source mismatch',()=>{
 const s=initialState('Failed source',scopeText(['covering'],''));s.source={name:'roof.pdf',hash:'a'.repeat(64),bytes:1};
 const source={id:'plan',name:'roof.pdf',kind:'pdf',status:'failed',isPrimary:true,sourceHash:s.source.hash,issues:['Native inspection failed and no fallback result is available.']};
 const packet=buildReviewTasks(input(s,{sources:[source]})),task=packet.tasks.find(t=>t.id==='source:plan')!;
 assert.equal(task.status,'held');assert.equal(task.priority,'blocker');assert.match(task.reason,/not supplied a usable measurement basis/);assert(packet.tasks.some(t=>t.id==='geometry:unavailable'));
 const stale=buildReviewTasks(input(hip(),{sources:[source]}));assert.equal(stale.tasks.find(t=>t.id==='source:plan')!.status,'held');
});

test('usual business item becomes an actionable scope reminder, never a new measured or priced fact',()=>{
 const s=hip(),m=memory({...preference,category:'usual-item',requirement:'lifting'}),before=JSON.stringify(s);
 const packet=buildReviewTasks(input(s,{memory:m})),task=packet.tasks.find(t=>t.kind==='business')!;
 assert.equal(task.status,'needs-review');assert.match(task.found,/not in the requested scope/);assert(task.actions.some(a=>a.kind==='edit_scope'));
 assert.equal(JSON.stringify(s),before);assert.equal(s.roofScopeHistory,undefined);assert.equal(s.estimatingAgent?.prepared,undefined);
});

test('native priced coverage resolves the presence check but never a work-method instruction or final estimate review',()=>{
 const s=priced(hip()),usual=memory({...preference,category:'usual-item',requirement:'covering'}),packet=buildReviewTasks(input(s,{memory:usual}));
 assert.ok(s.estimatingAgent?.prepared?.estimate,JSON.stringify(s.estimatingAgent?.prepared?.held));
 const task=packet.tasks.find(t=>t.kind==='business')!;assert.equal(task.status,'resolved');assert.match(task.resolutionSummary!,/final estimate review/);assert(!task.actions.some(a=>a.kind==='acknowledge_check'));
 assert.equal(packet.tasks.find(t=>t.id==='estimate:review')!.status,'needs-review');
 const work=buildReviewTasks(input(s,{memory:memory({...preference,category:'work-method',requirement:'covering'})}));assert.equal(work.tasks.find(t=>t.kind==='business')!.status,'needs-review');
});

test('zero rate remains a native product hold even when the owner checks a business reminder',()=>{
 const s=priced(hip(),true),packet=buildReviewTasks(input(s,{memory:memory()})),hold=packet.tasks.find(t=>t.id==='component:covering')!;
 assert.equal(hold.status,'held');assert(hold.actions.some(a=>a.kind==='choose_component'));assert(!hold.actions.some(a=>a.kind==='acknowledge_check'));
 const check=packet.tasks.find(t=>t.kind==='business')!,resolutions=recordReviewTaskResolution(packet,request(packet,check.id,'acknowledge_check'),actor,at);
 const after=buildReviewTasks(input(s,{memory:memory(),resolutions,revision:5}));assert.equal(after.tasks.find(t=>t.id===hold.id)!.status,'held');assert.equal(after.tasks.find(t=>t.id===check.id)!.status,'resolved');
});

test('changed scale cannot let a stale priced item satisfy a remembered usual-item check',()=>{
 const s=priced(hip()),m=memory({...preference,category:'usual-item',requirement:'covering'}),p=s.pdfEvidence!;
 p.agentCalibration=nextCalibration(p.document,{...p.agentCalibration!,denominator:p.agentCalibration!.denominator*2},p.agentCalibration,candidateGroups(p.document)[0].ids);
 const packet=buildReviewTasks(input(s,{memory:m}));
 assert.equal(packet.tasks.find(t=>t.id==='estimate:stale')!.status,'held');
 assert.equal(packet.tasks.find(t=>t.kind==='business')!.status,'needs-review');
 assert(!packet.tasks.some(t=>t.id==='estimate:review'));
});

test('business receipts survive their save revision but cannot replay against changed scale, source, scope, rule or actor',()=>{
 const state=hip(),m=memory(),packet=buildReviewTasks(input(state,{memory:m})),task=packet.tasks.find(t=>t.kind==='business')!;
 const resolutions=recordReviewTaskResolution(packet,request(packet,task.id,'acknowledge_check'),actor,at);
 assert.equal(buildReviewTasks(input(state,{memory:m,resolutions,revision:5})).tasks.find(t=>t.id===task.id)!.status,'resolved');
 const variants:State[]=[];
 const scale=copy(state),p=scale.pdfEvidence!;p.agentCalibration=nextCalibration(p.document,{...p.agentCalibration!,denominator:p.agentCalibration!.denominator*2},p.agentCalibration,candidateGroups(p.document)[0].ids);variants.push(scale);
 const source=copy(state);source.source!.hash='c'.repeat(64);variants.push(source);
 const scope=copy(state);scope.scope+='\nAdditional instructions: Check gutters.';variants.push(scope);
 const geometry=copy(state);geometry.pdfEvidence!.document.topology!.cells[0].ring[0][0]+=.1;variants.push(geometry);
 for(const changed of variants)assert.equal(buildReviewTasks(input(changed,{memory:m,resolutions})).tasks.find(t=>t.id===task.id)!.status,'needs-review');
 assert.equal(buildReviewTasks(input(state,{memory:memory({...preference,guidance:'Updated access method.'}),resolutions})).tasks.find(t=>t.id===task.id)!.status,'needs-review');
 assert.equal(buildReviewTasks(input(state,{memory:m,resolutions,actorId:'different-actor'})).tasks.find(t=>t.id===task.id)!.status,'needs-review');
 assert.throws(()=>recordReviewTaskResolution(packet,request(packet,task.id,'acknowledge_check'),'different-actor',at),/actor/);
});

test('not-applicable requires a reason and exact current packet; invented remedies and stale requests are rejected',()=>{
 const packet=buildReviewTasks(input(hip(),{memory:memory()})),task=packet.tasks.find(t=>t.kind==='business')!;
 assert.throws(()=>recordReviewTaskResolution(packet,request(packet,task.id,'not_applicable'),actor,at),/explain/);
 const saved=recordReviewTaskResolution(packet,request(packet,task.id,'not_applicable','Customer arranges all delivery.'),actor,at);assert.equal(saved[0].decision,'not-applicable');assert.equal(saved[0].commercialAuthorized,false);
 assert.throws(()=>validateReviewTaskAction(packet,{...request(packet,task.id,'inspect_source'),packetFingerprint:'a'.repeat(64)}),/changed/);
 assert.throws(()=>validateReviewTaskAction(packet,request(packet,task.id,'approve_everything')),/remedy/);
 assert.throws(()=>validateReviewTaskAction(packet,{...request(packet,task.id,'acknowledge_check'),quantityApproved:true}));
});

test('model guidance can explain and reorder exact native tasks but cannot drop holds or invent actions or approvals',()=>{
 const packet=buildReviewTasks(input(priced(hip(),true),{memory:memory()}));
 const presentation={packetFingerprint:packet.fingerprint,items:[...packet.tasks].reverse().map(t=>({taskId:t.id,explanation:'Open the current native review and use the available remedy.',actionId:t.actions[0].id}))};
 const view=applyReviewPresentation(packet,presentation);assert.equal(view.fingerprint,packet.fingerprint);assert.deepEqual(view.counts,packet.counts);assert.deepEqual(view.tasks.map(t=>t.id),presentation.items.map(i=>i.taskId));
 for(const t of view.tasks){assert.equal(t.status,packet.tasks.find(p=>p.id===t.id)!.status);assert.equal(t.guidance!.origin,'model');}
 assert.throws(()=>applyReviewPresentation(packet,{...presentation,items:presentation.items.slice(1)}),/complete/);
 assert.throws(()=>applyReviewPresentation(packet,{...presentation,items:presentation.items.map((i,n)=>n?i:{...i,actionId:'approve_quote'})}),/permitted/);
 assert.throws(()=>applyReviewPresentation(packet,{...presentation,items:presentation.items.map((i,n)=>n?i:{...i,status:'resolved'})}));
 assert.throws(()=>applyReviewPresentation(packet,{...presentation,packetFingerprint:'b'.repeat(64)}),/changed/);
});

test('review-source identity ignores reasoning progress and request revisions but includes supporting source roles',()=>{
 const s=hip(),before=reviewSourceFingerprint(s),changed=copy(s);changed.estimatingAgent!.revision++;changed.estimatingAgent!.message='A different progress message';
 changed.reviewedAt=at;changed.reviewNote='Reviewed';changed.pdfEvidence!.review={note:'Inspected',at};
 assert.equal(reviewSourceFingerprint(changed),before);
 const sources=[{id:'plan',name:'roof.pdf',kind:'pdf',status:'prepared',sourceHash:s.source!.hash,isPrimary:true,role:'roof-plan'}];
 assert.equal(reviewSourceFingerprint(s,sources),reviewSourceFingerprint(s,[{...sources[0],status:'inspected'}]));
 assert.notEqual(reviewSourceFingerprint(s,sources),reviewSourceFingerprint(s,[{...sources[0],role:'detail'}]));
});
