import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {resolve} from 'node:path';
import {initialState,measure,type State,type Scan} from '../../app/lib/intelligence/owner-pilot/core';
import {parsePdfPaths} from '../../app/lib/intelligence/structured-geometry/pdf-evidence';
import {ownerCalibration} from '../../app/lib/intelligence/owner-pilot/agent-calibration';
import {beginAgent,canUseSavedRoofImageFallback,heldNativeRoofPage,suggestedImageCalibration,confirmImageCalibration} from '../../app/lib/intelligence/owner-pilot/agent-intake';
import {ensureJobSources,jobReasoningCalls} from '../../app/lib/intelligence/owner-pilot/job-sources';
import {startJobPreparation,finishJobInventory,jobStep} from '../../app/lib/intelligence/owner-pilot/job-orchestration';

const raw=JSON.parse(readFileSync(resolve(process.env.QC_PLAN_REVIEW_FIXTURES!,'hip-paths.json'),'utf8'));
const p=parsePdfPaths(raw,raw.sourceHash,1),imageHash='b'.repeat(64);
function state():State{
 const s:State={...initialState('Synthetic calibration','Roof covering'),source:{name:'synthetic.pdf',hash:p.sourceHash,bytes:123},plan:{page:1,hash:imageHash,bytes:456,width:Math.round(p.width*2),height:Math.round(p.height*2),renderFrame:{sourceHash:p.sourceHash,page:1,width:p.width,height:p.height,rotation:0}},pdfEvidence:{document:p},pdfNativePage:1};
 s.estimatingAgent=beginAgent(s,1,'native');s.estimatingAgent.extraction='image';s.estimatingAgent.page=1;
 return s;
}
function scale(s:State,denominator:number){s.pdfEvidence!.agentCalibration=ownerCalibration(p,{sourceHash:p.sourceHash,page:1,confirmed:true,method:'owner-scale',denominator});return s;}
const geometry:Scan['geometry']={faces:[{name:'Synthetic face',points:[{x:20,y:20},{x:120,y:20},{x:120,y:120},{x:20,y:120}],pitch:30}],edges:[{kind:'gutter',points:[{x:20,y:20},{x:120,y:20}]}],dimension:null,notes:[]};

test('native PDF calibration projects once into the exact rendered frame; uniform rescale preserves shape and squares area',()=>{
 const a=suggestedImageCalibration(scale(state(),100)),b=suggestedImageCalibration(scale(state(),200));
 assert.equal(a.binding?.status,'owner-confirmed');assert.equal(b.binding?.status,'owner-confirmed');
 const before=measure(geometry,a.calibration!),after=measure(geometry,b.calibration!);
 assert.ok(Math.abs(after.plan/before.plan-4)<1e-12);
 assert.ok(Math.abs(after.lengths.find(x=>x.kind==='gutter')!.projected!/before.lengths.find(x=>x.kind==='gutter')!.projected!-2)<1e-12);
 assert.equal(geometry.faces[0].points[1].x,120);
});
test('retained mixed-scale roof can opt in to verified scale without recording owner confirmation', {skip:!process.env.QC_RETAINED_ROOF_REPLAY},()=>{
 const {state:s}=JSON.parse(readFileSync(process.env.QC_RETAINED_ROOF_REPLAY!,'utf8')) as {state:State};
 const base={...s,calibration:null,scanCalibration:undefined};
 const result=suggestedImageCalibration({...base,autoApplyVerifiedScale:true});
 assert.equal(result.binding?.status,'verified');
 assert.equal(result.calibration?.metres,5);
 assert.equal(suggestedImageCalibration({...base,autoApplyVerifiedScale:false}).binding?.status,'provisional');
});
test('stale PDF view or source frame can never promote provisional 1:100 to confirmed scale',()=>{
 for(const field of ['viewId','sourceFrame'] as const){const s=scale(state(),200);s.pdfEvidence!.agentCalibration![field]='another-drawing';const result=suggestedImageCalibration(s);assert.equal(result.binding?.status,'provisional');assert.ok(result.binding?.reason.includes('1:100'));}
});
test('cropped, rotated or mismatched PNG frames do not inherit native physical scale',()=>{
 for(const change of [(s:State)=>{s.plan!.renderFrame!.rotation=90;},(s:State)=>{s.plan!.renderFrame!.width+=1;},(s:State)=>{s.plan!.width=Math.round(s.plan!.width*.8);}]){const s=scale(state(),100);change(s);assert.equal(suggestedImageCalibration(s).calibration,null);}
});
test('standalone image uses an explicit provisional dimension or retains pixels; no DPI or nominal 1:100 is invented',()=>{
 const s=state();s.source={name:'synthetic.png',hash:imageHash,bytes:456,kind:'image'};s.plan!.renderFrame=undefined;
 const scan:Scan={requestId:'test-scan',model:'gpt-6.2-sol',at:'2026-12-04T00:00:00Z',sourceHash:imageHash,imageHash,ruleVersions:[],geometry,usage:null};
 s.attempts=[{id:'attempt',started:scan.at,state:'completed',scan}];assert.equal(suggestedImageCalibration(s).calibration,null);
 scan.geometry={...geometry,dimension:{points:[{x:20,y:20},{x:120,y:20}],metres:10,label:'10 m'}};
 const proposed=suggestedImageCalibration(s);assert.equal(proposed.binding?.status,'provisional');assert.equal(proposed.calibration?.metres,10);
});

test('a retained PDF cannot provisionally measure its roof from an out-of-view legacy dimension',()=>{
 const s=state();
 s.pdfEvidence=undefined;
 const scan:Scan={requestId:'legacy-scan',model:'test',at:'2026-12-01T00:00:00Z',sourceHash:s.source!.hash,imageHash:s.plan!.hash,ruleVersions:[],usage:null,
  geometry:{...geometry,dimension:{points:[{x:20,y:400},{x:220,y:400}],metres:5,label:'Floor plan span'}}};
 s.attempts=[{id:'legacy-attempt',started:scan.at,state:'completed',scan}];
 assert.equal(suggestedImageCalibration(s).calibration,null);
 scan.geometry.dimension={points:[{x:20,y:20},{x:120,y:20}],metres:5,label:'Roof span'};
 assert.equal(suggestedImageCalibration(s).calibration?.metres,5);
});
test('a held native sheet keeps its saved dimension without applying it to a different image roof view',()=>{
 const s=scale(state(),50);
 assert.ok(p.topology);
 s.pdfEvidence!.document={...p,roofProposal:undefined,topology:{...p.topology,held:true,cells:[]}};
 s.estimatingAgent={...s.estimatingAgent!,stage:'review',extraction:'native'};
 assert.equal(heldNativeRoofPage(s),1);
 assert.equal(canUseSavedRoofImageFallback(s),true);
 assert.equal(suggestedImageCalibration(s).calibration,null);
 assert.equal(s.pdfEvidence!.agentCalibration!.denominator,50);
 const scan:Scan={requestId:'saved-roof',model:'test',at:'2026-12-01T00:00:00Z',sourceHash:s.source!.hash,imageHash:s.plan!.hash,ruleVersions:[],geometry,usage:null};
 s.attempts=[{id:'saved-attempt',started:scan.at,state:'completed',scan,sourceHash:s.source!.hash,imageHash:s.plan!.hash,sourcePage:1}];
 assert.equal(canUseSavedRoofImageFallback(s),false);
});

test('owner image calibration binds source, retained image and page, and revises the current projection',()=>{
 const s=state(),input={sourceHash:s.source!.hash,imageHash:s.plan!.hash,page:1,confirmed:true,points:[{x:20,y:20},{x:120,y:20}],metres:10};
 const result=confirmImageCalibration(s,input);assert.equal(result.scanCalibration.status,'owner-confirmed');assert.equal(result.scanCalibration.version,1);
 assert.equal(confirmImageCalibration({...s,...result},input).scanCalibration.version,2);
 for(const change of [{sourceHash:'c'.repeat(64)},{imageHash:'c'.repeat(64)},{page:2},{confirmed:false}])assert.throws(()=>confirmImageCalibration(s,{...input,...change}),/Confirm/);
});
test('explicit prepare can enable reasoning after a native review without clearing paid or triage history',()=>{
 let s=state();s.estimatingAgent={...s.estimatingAgent!,stage:'review',mode:'native',receipts:[{id:'retained-call',model:'gpt-6.2-sol',tool:null,status:'failed',usage:null,ruleVersions:[]}],triage:{imageHash,pages:[1],pageCount:1,status:'failed',omittedPages:0}};
 s=ensureJobSources(s);const restarted=startJobPreparation(s,2,'agent',true,'2026-12-04T00:00:00Z');
 assert.equal(restarted.estimatingAgent?.mode,'agent');assert.equal(restarted.estimatingAgent?.stage,'image');assert.equal(restarted.estimatingAgent?.triage?.status,'failed');assert.equal(jobReasoningCalls(restarted),1);
 const ready=finishJobInventory(restarted,3);assert.equal(ready.jobSources?.processing?.phase,'prepare');assert.equal(jobStep(ready),'step');assert.equal(ready.estimatingAgent?.mode,'agent');
});
