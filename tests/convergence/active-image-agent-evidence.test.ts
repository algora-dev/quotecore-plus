import {test} from 'node:test';
import assert from 'node:assert/strict';
import {initialState,type State,type Scan} from '../../app/lib/intelligence/owner-pilot/core';
import {imageBinding,prepareJunctionSplit} from '../../app/lib/intelligence/owner-pilot/image-junction-decisions';
import {prepareImagePitchCorrection} from '../../app/lib/intelligence/owner-pilot/image-corrections';
import {requestAgentWithClient} from '../../app/lib/intelligence/owner-pilot/agent-provider-core';
import {agentEvidence,agentRequest,agentResponse,AGENT_MODEL,deterministicChoice,nextTools,validateChoice,type EstimatingAgent} from '../../app/lib/intelligence/owner-pilot/estimating-agent';

const sourceHash='a'.repeat(64),imageHash='b'.repeat(64),page=2,at='2026-12-03T00:00:00Z';
const option={requirement:'covering',label:'Roof covering',items:[{id:'sheet',name:'Steel sheet',revision:'current'}]};
function fixture(){
 const a:EstimatingAgent={version:1,sourceHash,mode:'agent',stage:'audit',page,extraction:'image',group:null,tried:[1],revision:2,message:'test',
  receipts:[{id:'r1',tool:'image_alternative',model:AGENT_MODEL,status:'complete',usage:null,ruleVersions:[],reason:'Stale PDF conclusion'}],
  prepared:{estimate:null,held:[{requirement:'ridge',reason:'Review physical edge lengths'}],selections:[],requirements:[],
   componentOptions:[],quotePreference:null,businessMemoryRevision:null,commercialAuthorized:false}};
 const source={hash:sourceHash,name:'private-client.pdf',bytes:1},plan={hash:imageHash,page,width:600,height:400,bytes:1};
 const rectangle=(x:number)=>[{x,y:20},{x:x+100,y:20},{x:x+100,y:120},{x,y:120}];
 const scan:Scan={sourceHash,imageHash,requestId:'scan',model:'synthetic',at,ruleVersions:[],usage:null,roofCoverage:'whole-roof',
  geometry:{faces:[{name:'First',points:rectangle(20),pitch:8},{name:'Second',points:rectangle(120),pitch:null},
   {name:'Excluded',points:rectangle(220),pitch:19}],edges:[],notes:['Private scan text'],dimension:null}};
 const s:State={...initialState('Offline scan','Roof covering'),source,plan,estimatingAgent:a,
  dossier:{schemaVersion:1,sourceHash,pageCount:2,truncated:false,engine:'synthetic',pages:[
   {page:1,status:'text',roles:['covering'],hits:[{kind:'covering',excerpt:'Steel sheet',line:1,degrees:[]}]},
   {page,status:'text',roles:['roof-plan'],hits:[]}]},
  pdfEvidence:{document:{sourceHash,page:1,schemaVersion:1,paths:[],width:600,height:400,candidateCount:0,omitted:{},truncated:false,engine:'pypdf top-level straight paint paths'},
   agentCalibration:{sourceHash,page:1,method:'owner-scale',denominator:999,refs:[],status:'owner-confirmed'}},
  calibration:{points:[{x:0,y:0},{x:100,y:0}],metres:5},
  scanCalibration:{sourceHash,imageHash,page,status:'provisional',version:2,reason:'Private scale note'},
  attempts:[{id:'a',started:at,state:'completed',sourceHash,imageHash,sourcePage:page,scan}]};
 const base={...imageBinding(source,plan,scan),actor:'owner',at};
 s.imageJunctionDecisions=[
  {...base,kind:'split-ridge',faceId:'scan-face-1',edgeIds:['edge-1','edge-2'],
   ...prepareJunctionSplit(scan.geometry,plan,'scan-face-1',{x:70,y:20},{x:70,y:120})},
  {...base,kind:'exclude-face',faceId:'scan-face-3',edgeIds:['edge-3','edge-4']}];
 s.imagePitchCorrection=prepareImagePitchCorrection(s,{...imageBinding(source,plan,scan),confirmed:true,evidence:'Private pitch note',
  faces:[{faceId:'scan-face-1',pitch:28},{faceId:'scan-face-1a',pitch:39},{faceId:'scan-face-2',pitch:0}]},'owner',at);
 return {s,a,scan};
}

test('image evidence reports current split faces, explicit owner pitches, scope and working scale',()=>{
 const {s,a}=fixture(),before=JSON.stringify(s),packet=agentEvidence(s,a,null),current=packet.current;
 assert.ok(current?.method==='image-scan');
 assert.equal(current.page,page);assert.equal(current.originalFaces,3);assert.equal(current.faces,4);
 assert.deepEqual(current.pricingFaceIds,['scan-face-1a','scan-face-1b','scan-face-2']);
 assert.deepEqual(current.excludedFaceIds,['scan-face-3']);
 assert.deepEqual(current.splits,[{parent:'scan-face-1',children:['scan-face-1a','scan-face-1b']}]);
 assert.deepEqual(current.faceDetails.map(f=>[f.pitch,f.pitchSource]),[[39,'owner'],[28,'inherited'],[0,'owner'],[19,'scan']]);
 assert.deepEqual(current.pendingFaceIds,['scan-face-1b']);
 assert.equal(current.edgeCounts.ridge,1);assert.equal(current.calibration.status,'provisional');
 assert.equal(current.calibration.metresPerPixel,.05);assert.equal(current.calibration.version,2);
 assert.equal(current.projectedM2,50);assert.equal(current.conditionalSurfaceM2,null);
 assert.equal(packet.preferredPage,null);assert.deepEqual(packet.possiblePages,[]);assert.equal(packet.pages[0].page,page);
 assert.doesNotMatch(JSON.stringify(packet),/private|stale PDF conclusion|999|"groups"|"calibrationAssessment"/i);
 assert.equal(JSON.stringify(s),before);
});

test('no fallback to PDF geometry or scale on a missing, stale or differently bound image',()=>{
 const {s,a}=fixture();
 assert.equal(agentEvidence({...s,attempts:[]},a).current,null);
 assert.equal(agentEvidence(s,{...a,page:1}).current,null);
 assert.equal(agentEvidence({...s,plan:{...s.plan!,hash:'d'.repeat(64)}},a).current,null);
 const stale=agentEvidence({...s,scanCalibration:{...s.scanCalibration!,page:1}},a).current;
 assert.ok(stale?.method==='image-scan');assert.equal(stale.calibration.status,'missing');
 assert.equal(stale.projectedM2,null);assert.equal(stale.conditionalSurfaceM2,null);
 const native=agentEvidence(s,{...a,extraction:'native',page:1}).current;
 assert.ok(native?.method==='native-pdf');assert.equal(native.calibration?.denominator,999);
});

test('held-only image audit finishes locally, while eligible choices keep bounded investigation tools',async()=>{
 const {s,a}=fixture();
 assert.deepEqual(nextTools(s,a,null),['finish_review']);
 assert.equal(deterministicChoice(s,a,null)?.tool,'finish_review');
 let calls=0;
 await assert.rejects(requestAgentWithClient(AGENT_MODEL,s,a,[],{create:async()=>{calls++;return {}; }},null),/deterministic/);
 assert.equal(calls,0);
 const offered={...a,componentOptions:[option]};
 assert.ok(nextTools(s,offered,null).includes('choose_component'));
 assert.ok(nextTools(s,offered,null).includes('search_drawing_notes'));
 assert.ok(nextTools(s,offered,null).includes('inspect_supporting_page'));
 assert.equal(deterministicChoice(s,offered,null),null);
 const ownerOnly={...offered,prepared:{...a.prepared!,reconfirmComponentRequirements:['covering']}};
 assert.deepEqual(nextTools(s,ownerOnly,null),['finish_review']);
 assert.throws(()=>validateChoice(s,a,{tool:'search_drawing_notes',page:null,group:null,query:'sheet',reason:'search'}));
 assert.equal(a.prepared?.held.length,1);
});

test('continuation only replays on the same image measurement and never reports stale PDF results',()=>{
 const {s,a}=fixture(),audit={...a,componentOptions:[option]};
 const answer=agentResponse(s,audit,{id:'response',status:'completed',output:[
  {type:'reasoning',id:'item',encrypted_content:'mock-reasoning'},
  {type:'function_call',call_id:'call',name:'choose_component',arguments:JSON.stringify({requirement:'covering',componentId:'sheet',componentRevision:'current',reason:'Eligible sheet.'})}]});
 const continued={...audit,conversation:answer.conversation};
 const request=(state:State,agent:EstimatingAgent=continued)=>agentRequest(AGENT_MODEL,state,agent,[]).input;
 const items=request(s),result=items.find(x=>'type'in x&&x.type==='function_call_output');
 assert.ok(result&&'output'in result);
 const output=JSON.parse(result.output);
 assert.equal(output.faces,4);assert.equal(output.calibration,'provisional');assert.equal(output.nativeFaces,undefined);
 assert.match(JSON.stringify(items),/mock-reasoning/);
 assert.equal(request(s,{...continued,conversation:{...answer.conversation,imageContext:undefined}}).length,1);
 assert.equal(request({...s,calibration:{...s.calibration!,metres:10}}).length,1);
 assert.equal(request({...s,imagePitchCorrection:undefined}).length,1);
 assert.equal(request({...s,imageJunctionDecisions:[],imagePitchCorrection:undefined}).length,1);
 assert.equal(request(s,{...continued,extraction:'native',page:1}).length,1);
});
