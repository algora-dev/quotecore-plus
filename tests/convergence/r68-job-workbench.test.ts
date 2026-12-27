import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {agentCandidateRoof} from '../../app/lib/intelligence/roofing/agent-candidate';
import React,{createElement} from 'react';
import {createRequire} from 'node:module';
import {renderToStaticMarkup} from 'react-dom/server';
import type {JobWorkbenchProps} from '../../app/components/intelligence/JobWorkbench';
import {initialState,type State} from '../../app/lib/intelligence/owner-pilot/core';
import {ownerCalibration,provisionalCalibration} from '../../app/lib/intelligence/owner-pilot/agent-calibration';
import {proposalRequirementsRoof} from '../../app/lib/intelligence/roofing/proposal-requirements';
import {requirementReview} from '../../app/lib/intelligence/roofing/requirements';
import {measurementReview} from '../../app/lib/intelligence/roofing/measurement-entries';
import {sourceWorkspace,emptySourceWorkspace} from '../../app/lib/intelligence/owner-pilot/job-sources';
import {ownerClientResult} from '../../app/lib/intelligence/owner-pilot/client-result';
import type {PdfPaths} from '../../app/lib/intelligence/structured-geometry/pdf-evidence';
import type {CostPreview} from '../../app/lib/intelligence/roofing/native-cost-review';
import type {ReviewTaskPacket} from '../../app/lib/intelligence/owner-pilot/review-tasks';

// Node markup verification has no stylesheet loader. The browser ESM bundle and
// separate DOM interaction harness verify the actual client module graph.
const require=createRequire(import.meta.url);require.extensions['.css']=()=>{};
Object.assign(globalThis,{React});
const {JobWorkbench}=require('../../app/components/intelligence/JobWorkbench') as typeof import('../../app/components/intelligence/JobWorkbench');
const {RevisionComparison}=require('../../app/components/intelligence/RoofEvidence') as typeof import('../../app/components/intelligence/RoofEvidence');

const hash='a'.repeat(64),uid='11111111-1111-4111-8111-111111111111';
function fixture():JobWorkbenchProps{
 const document:PdfPaths={schemaVersion:1,sourceHash:hash,page:1,width:300,height:300,paths:[],candidateCount:0,omitted:{},engine:'Synthetic source graph',truncated:false,roofProposal:{reviewRequired:true,outline:[[0,0],[100,0],[100,100],[0,100]],outlineRefs:['a','b'],lines:[{a:[50,0],b:[50,100],refs:['ridge'],connected:true,preferred:true}],faces:[[[0,0],[50,0],[50,100],[0,100]],[[50,0],[100,0],[100,100],[50,100]]],fallEvidence:[{face:0,pitch:25,downhill:180,shaftRef:'a',headRef:'b',labelPoint:[20,20]},{face:1,pitch:25,downhill:0,shaftRef:'c',headRef:'d',labelPoint:[80,20]}]}};
 const s:State={...initialState('Synthetic workbench','Roof covering'),source:{name:'source.pdf',hash,bytes:1},pdfNativePage:1,pdfEvidence:{document,agentCalibration:ownerCalibration(document,{sourceHash:hash,page:1,method:'owner-scale',denominator:100,confirmed:true})}};
 const candidate=proposalRequirementsRoof(s)!,physical=candidate.quantities.find(q=>q.basis==='gross-surface')!;
 const value=physical.value!,costs={direct:value*20,material:value*12,labour:value*8};
 const measurementEntries=measurementReview(candidate).requirements.find(r=>r.id==='covering')!.groups;
 const nativeInput={library_id:uid,entries:measurementEntries.map(g=>({quantity:g.physical,unit:g.unit,measurement:{version:1,sourceHash:hash,sourceFingerprint:candidate.inputFingerprint,requirement:g.requirement,groupId:g.id,label:g.label,allowanceBasis:g.allowanceBasis,originals:g.features}})),basis:'actual',pitch_type:'none',pitch_degrees:0,area_index:null,source:{kind:'intelligence',jobId:uid,source:'pdf' as const,sourceHash:hash,sourceFingerprint:candidate.inputFingerprint}};
 const line:CostPreview['lines'][number]={requirement:'covering',componentId:uid,componentRevision:'c'.repeat(64),name:'Synthetic library roof covering',nativeInput,measurementEntries,quantityUnit:'m2',requiredUnits:null,physical,nativeQuantity:value,pricedQuantity:value,materialRate:12,labourRate:8,wasteType:'none',wastePercent:0,materialCost:costs.material,labourCost:costs.labour,calculation:{fixture:'synthetic UI receipt; native costing is tested separately'},scopeDecision:null};
 s.estimatingAgent={version:1,sourceHash:hash,mode:'native',stage:'review',page:1,tried:[1],group:null,receipts:[],message:'Prepared',revision:1,prepared:{requirements:requirementReview(candidate).filter(r=>r.id==='covering'),held:[],selections:[],componentOptions:[],quotePreference:null,businessMemoryRevision:null,commercialAuthorized:false,estimate:{currency:'NZD',costs,lines:[line],jobRevision:1,commercialAuthorized:false}}};
 const preview:CostPreview={schemaVersion:1,company:uid,user:uid,jobId:uid,jobRevision:1,source:'pdf',sourceHash:hash,sourceFingerprint:candidate.inputFingerprint,sourceLocator:'Synthetic roof plan page 1',collectionId:uid,collectionRevision:'c'.repeat(64),currency:'NZD',selections:[],lines:[line],unresolved:[],costs,fingerprint:'f'.repeat(64),quantityApproved:false,commercialAuthorized:false,customerQuoteTotal:null,complete:false};
 const review:ReviewTaskPacket={version:1,jobId:uid,revision:1,actorId:uid,sourceFingerprint:'b'.repeat(64),fingerprint:'d'.repeat(64),tasks:[],counts:{held:0,needsReview:0,resolved:0},commercialAuthorized:false};
 return {state:s,revision:1,busy:false,live:true,review,candidate,preview,command:async()=>{},prepare:()=>{},resume:()=>{},openSource:async()=>'',openPlan:async()=>'',onReviewAction:()=>{},advanced:()=>{},reviewEstimate:()=>{},confirmReview:()=>{},handoff:()=>{}};
}
// QC023: approval remains in the customer-quote view; other checks select their real review stage.
const markup=(props:JobWorkbenchProps,initialReviewStage:JobWorkbenchProps['initialReviewStage']='quote')=>renderToStaticMarkup(createElement(JobWorkbench,{...props,initialReviewStage}));
function button(html:string,label:string){const found=html.match(new RegExp(`<button([^>]*)>${label}</button>`));assert.ok(found,`Missing ${label}`);return found[1];}
test('current source preview can be prepared but final approval starts unchecked',()=>{
 const html=markup(fixture());assert.doesNotMatch(button(html,'Prepare final review'),/disabled/);assert.match(button(html,'Save this review'),/disabled/);assert.match(html,/I reviewed the source drawing, calibration, included scope/);assert.match(html,/Synthetic library roof covering/);
});
test('a reopened mismatched covering cannot appear as a current recommendation or confirmable cost',()=>{
 const f=fixture(),agent=f.state.estimatingAgent!,prepared=agent.prepared!,line=prepared.estimate!.lines[0];
 f.state.dossier={schemaVersion:1,sourceHash:hash,pageCount:1,truncated:false,engine:'Offline',pages:[{page:1,status:'text',roles:['covering'],hits:[{kind:'covering',line:1,excerpt:'Concrete roof tiles to match existing',degrees:[]}]}]};
 line.name='Corrugate .40g';
 prepared.sheetProduct={version:1,componentId:uid,componentRevision:line.componentRevision,family:'corrugated',supported:true,coverMm:760,lineal:true};
 const stale=markup(f);
 assert.match(stale,/Refresh prices/);assert.match(stale,/match the existing roof/);
 assert.doesNotMatch(stale,/Corrugate \.40g|Best match/);
 assert.match(button(stale,'Prepare final review'),/disabled/);
 agent.componentSelections=[{requirement:'covering',origin:'owner',libraryId:uid,libraryRevision:line.componentRevision,substitutedProfile:'tile',reason:'Alternative for this job'}];
 const confirmed=markup(f);assert.match(confirmed,/Job-only substitution/);assert.match(confirmed,/Corrugate \.40g/);
 assert.doesNotMatch(button(confirmed,'Prepare final review'),/disabled/);
});
test('saved Test 333 keeps pending split-face pitches visible in the KPI',{skip:!process.env.QC_INTELLIGENCE_HYBRID_REPLAY},()=>{
 const rows=JSON.parse(readFileSync(process.env.QC_INTELLIGENCE_HYBRID_REPLAY!,'utf8')) as {state:State;revision:number}[];
 const row=rows.find(item=>item.state.title==='Test 333')!;
 const html=markup({...fixture(),state:row.state,revision:row.revision,candidate:agentCandidateRoof(row.state),preview:undefined},'overview');
 assert.match(html,/83\.199 m²/);
 assert.match(html,/Provisional surface · pitch review/);
 assert.match(html,/Check pitches/);
 assert.doesNotMatch(html,/Ready for Job Space/);
});

test('a priced audit-stage job cannot expose final review until the agent reaches review',()=>{
 const f=fixture();f.state.estimatingAgent!.stage='audit';const html=markup(f);assert.match(button(html,'Prepare final review'),/disabled/);assert.match(button(html,'Save this review'),/disabled/);assert.match(html,/Synthetic library roof covering/);
});
test('provisional scale prevents approval without discarding native candidate quantities',()=>{
 const f=fixture(),p=f.state.pdfEvidence!;p.agentCalibration=provisionalCalibration(p.document,'Scale requires a source dimension');f.candidate=proposalRequirementsRoof(f.state);const html=markup(f);assert.match(button(html,'Prepare final review'),/disabled/);assert.match(button(html,'Save this review'),/disabled/);assert.match(html,/Provisional working scale 1:100/);assert.match(html,/Synthetic library roof covering/);
});
test('stale revision or different source preview cannot expose a confirmable receipt',()=>{
 const f=fixture();f.preview={...f.preview!,jobRevision:0};assert.doesNotMatch(markup(f),/>Save this review</);f.preview={...f.preview!,jobRevision:1,sourceHash:'b'.repeat(64)};assert.doesNotMatch(markup(f),/>Save this review</);
});
test('required source/pricing hold and unavailable current review disable final preparation',()=>{
 const f=fixture();f.review!.tasks=[{id:'held',fingerprint:'e'.repeat(64),kind:'component',status:'held',priority:'blocker',title:'Product rate required',found:'Current product rate is missing.',reason:'Missing rate is not zero.',how:['Set the actual rate in the company library.'],sourceId:hash,sourceHash:hash,evidence:[],actions:[{id:'choose_component',kind:'choose_component',label:'Choose company component'}]}];f.review!.counts.held=1;const held=markup(f);assert.match(button(held,'Prepare final review'),/disabled/);assert.match(held,/Missing rate is not zero/);f.review=null;assert.match(button(markup(f),'Prepare final review'),/disabled/);
});
test('native model source units do not require a PDF-only calibration gate',()=>{
 const f=fixture();f.state={...f.state,source:null,pdfEvidence:undefined,pdfNativePage:undefined,structured:{source:{name:'source.dxf',hash,bytes:1,format:'dxf'},selectedLayer:'ROOF',document:{schemaVersion:1,sourceHash:hash,format:'dxf',units:'m',engine:'Synthetic native model',origin:[0,0,0],faces:[{id:'model-face',sourceRefs:['DXF:synthetic:ROOF'],outer:[[0,0,2],[10,0,2],[10,5,3],[0,5,3]],holes:[]}],inventory:{faces:1},layers:{ROOF:1},issues:[]}}};f.candidate={...f.candidate!,source:'model'};f.preview={...f.preview!,source:'model'};assert.doesNotMatch(button(markup(f),'Prepare final review'),/disabled/);
});
test('viewing a supporting file cannot approve the primary measurement source',()=>{
 const f=fixture();f.state.jobSources={version:1,activeId:'viewed',primaryId:'primary',files:[]};const html=markup(f);assert.match(button(html,'Prepare final review'),/disabled/);assert.match(html,/Return to the measurement source/);
});
test('unpriced physical edge keeps its projected observation instead of disappearing or becoming zero',()=>{
 const f=fixture();f.state.scope='Roof covering and ridge flashing';f.state.pdfEvidence!.document.roofProposal!.fallEvidence![1].downhill=.1;f.candidate=proposalRequirementsRoof(f.state);const html=markup(f,'materials');assert.match(html,/projected only/);assert.match(html,/3\.528 m/);assert.match(html,/physical length and pricing remain held/);
});
test('retained reference documents stay inspectable but cannot become measurement sources',()=>{
 const f=fixture();f.state.jobSources={version:1,activeId:'original',primaryId:'original',files:[{id:'original',name:'source.pdf',kind:'pdf',bytes:1,hash,status:'ready',workspace:sourceWorkspace(f.state)},{id:'reference',name:'Specification.txt',kind:'reference',bytes:10,hash:'b'.repeat(64),status:'ready',workspace:emptySourceWorkspace()}]};
 const html=markup(f,'calibration'),reference=html.split('Specification.txt')[1].split('</article>')[0];assert.match(reference,/supporting information only/);assert.match(button(reference,'Use for measurements'),/disabled/);assert.doesNotMatch(button(reference,'View'),/disabled/);
});
test('revision choices render safely from compact list summaries without loading full model workspaces',()=>{
 const model=(name:string,sourceHash:string):State=>({...initialState(name,'Roof covering'),structured:{source:{name,hash:sourceHash,bytes:1,format:'dxf'},document:{schemaVersion:1,sourceHash,format:'dxf',units:'m',engine:'Synthetic model',origin:[0,0,0],faces:[{id:'face',sourceRefs:['synthetic'],outer:[[0,0,2],[10,0,2],[10,5,3],[0,5,3]],holes:[]}],inventory:{faces:1},layers:{ROOF:1},issues:[]}}});
 const job={id:'current',state:model('current.dxf',hash)},list=ownerClientResult({jobs:[{id:'earlier',state:model('earlier.dxf','b'.repeat(64))}]});assert.equal(list.jobs[0].state.structured?.document,undefined);
 const render=()=>renderToStaticMarkup(createElement(RevisionComparison,{job,choices:list.jobs,busy:false,compare:async()=>{throw Error('Comparison is not performed during rendering');}}));
 assert.match(render(),/<option value="earlier">earlier\.dxf · earlier\.dxf<\/option>/);
 delete list.jobs[0].state.structured;assert.match(render(),/<option value="earlier">earlier\.dxf · DXF model<\/option>/);
});
