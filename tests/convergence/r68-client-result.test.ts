import test from 'node:test';
import assert from 'node:assert/strict';
import {ownerClientResult,type OwnerJobSummary} from '../../app/lib/intelligence/owner-pilot/client-result';
import {initialState,parseGeometry,type State,type Attempt} from '../../app/lib/intelligence/owner-pilot/core';
import {sourceWorkspace,type JobSource} from '../../app/lib/intelligence/owner-pilot/job-sources';
import {cadAssessment} from '../../app/lib/intelligence/owner-pilot/source-engine-adapters';
import {parseDocument,type ModelSource} from '../../app/lib/intelligence/structured-geometry/core';

const at='2026-12-04T18:00:00.000Z',hash='a'.repeat(64),imageHash='b'.repeat(64);
function imageState(sourceHash=hash):State{
 const geometry=parseGeometry({faces:[{name:'Main roof',points:[{x:10,y:10},{x:400,y:10},{x:400,y:300},{x:10,y:300}],pitch:20}],edges:[],notes:[],dimension:null},1000,800);
 const scan={requestId:`response-${sourceHash[0]}`,model:'gpt-6.2-sol',at,sourceHash,imageHash,ruleVersions:['business:1'],geometry,usage:{input:100,output:200}};
 const attempt:Attempt={id:`claim-${sourceHash[0]}`,state:'completed',started:at,sourceHash,imageHash,sourcePage:4,scan,receipt:{requestId:scan.requestId,model:scan.model,usage:scan.usage,rawOutput:'private-provider-output-'+ 'x'.repeat(100_000)}};
 return {...initialState('Private retained job','Roof covering'),source:{name:'drawing.pdf',bytes:100,hash:sourceHash},plan:{page:4,width:1000,height:800,bytes:100,hash:imageHash},attempts:[attempt],estimatingAgent:{version:1,sourceHash,mode:'agent',stage:'review',extraction:'image',page:4,tried:[],group:null,receipts:[],message:'Candidate review ready.',revision:3,conversation:{version:1,sourceHash,items:[{type:'reasoning',id:'reasoning-secret',encrypted_content:'private-provider-continuation',summary:[]},{role:'user',content:'private-provider-prompt'}]}}};
}
function imageJob(){
 const state=imageState(),other=imageState('c'.repeat(64));
 const file=(s:State,id:string):JobSource=>({id,name:s.source!.name,kind:'pdf',bytes:s.source!.bytes,hash:s.source!.hash,status:'ready',workspace:sourceWorkspace(s),context:{scope:s.scope,policy:s.policy,waste:s.waste}});
 const files=[file(state,'11111111-1111-4111-8111-111111111111'),file(other,'22222222-2222-4222-8222-222222222222')];
 state.jobSources={version:1,files,activeId:files[0].id,primaryId:files[0].id};
 return {id:'current-job',revision:3,updated_at:at,state};
}

test('browser current/list projections strip private reasoning and raw responses without mutating retained evidence',()=>{
 const job=imageJob(),before=JSON.stringify(job),input={job,jobs:[job],agentLive:true};
 const result=ownerClientResult(input),encoded=JSON.stringify(result);
 assert.equal(encoded.includes('private-provider-'),false);assert.equal(JSON.stringify(job),before);assert.equal(result.agentLive,true);
 assert.deepEqual(result.job.state.attempts[0].scan!.geometry,job.state.attempts[0].scan!.geometry);assert.equal(result.job.state.attempts[0].receipt!.rawOutput,null);
 assert.equal(result.job.state.estimatingAgent!.conversation,undefined);assert.equal(result.job.state.jobSources!.files.length,2);
 for(const f of result.job.state.jobSources!.files){assert.equal(f.workspace.estimatingAgent!.conversation,undefined);assert.equal(f.workspace.attempts[0].scan,undefined);assert.equal(f.workspace.attempts[0].receipt!.rawOutput,null);}
 assert.equal(result.jobs[0].state.estimatingAgent,undefined);assert.equal(result.jobs[0].state.jobSources,undefined);assert.deepEqual(result.jobs[0].state.attempts,[]);
 assert.equal(job.state.attempts[0].receipt!.rawOutput!.length,100024);assert.ok(job.state.estimatingAgent!.conversation);
});

function cadJob(){
 const base=initialState('Retained CAD revisions','Roof covering. '+'scope '.repeat(660));
 const files:JobSource[]=Array.from({length:12},(_,i)=>{
  const sourceHash=String(i).padStart(64,'0'),source:ModelSource={name:`drawing-${i}.dxf`,format:'dxf',hash:sourceHash,bytes:100};
  const document=parseDocument({schemaVersion:1,sourceHash,format:'dxf',engine:'Native validation fixture',units:'m',origin:[0,0,0],faces:[],inventory:{},layers:{},issues:Array.from({length:20},(_,j)=>`Native retained warning ${j}: ${'requires source review. '.repeat(12)}`)},source);
  const state:State={...base,structured:{source,document}},assessment=cadAssessment(state.structured!);
  state.estimatingAgent={version:1,sourceHash,mode:'native',stage:'review',extraction:'cad',page:null,tried:[],group:null,receipts:[],message:'CAD evidence retained for review.',revision:1,issues:assessment.issues.map(message=>({code:'cad-geometry',message}))};
  return {id:`${String(i+1).padStart(8,'0')}-1111-4111-8111-111111111111`,name:source.name,kind:'dxf',bytes:source.bytes,hash:sourceHash,status:'ready',processed:true,workspace:sourceWorkspace(state),context:{scope:base.scope,policy:base.policy,waste:0}};
 });
 const state:State={...base,...files[0].workspace,jobSources:{version:1,files,activeId:files[0].id,primaryId:files[0].id,processing:{status:'review',mode:'native',consent:false,startedAt:at,message:'Prepared for review.'}}};
 return {id:'cad-job',revision:1,updated_at:at,state};
}

test('fifty supported multi-source CAD jobs remain small list metadata instead of repeating all native warnings',()=>{
 const job=cadJob(),before=JSON.stringify(job),input={jobs:Array.from({length:50},(_,i)=>({...job,id:`cad-job-${i}`}))};
 assert.ok(Buffer.byteLength(before)<250_000,'Each persisted synthetic job is modest and within supported source/document limits');
 const result=ownerClientResult(input),size=Buffer.byteLength(JSON.stringify(result));
 assert.ok(size<500_000,`Navigation metadata must stay below 500 kB for 50 rows; received ${size}`);
 assert.equal(result.jobs.length,50);assert.equal(JSON.stringify(job),before);
 for(const row of result.jobs){assert.equal(row.state.jobSources,undefined);assert.equal(row.state.estimatingAgent,undefined);assert.equal(row.state.structured!.document,undefined);assert.equal(row.state.structured!.source.name,'drawing-0.dxf');}
 const summary=(result.jobs[0] as typeof job&{summary:OwnerJobSummary}).summary;
 assert.equal(summary.sourceCount,12);assert.equal(summary.status,'Prepared for review');assert.equal(summary.model!.format,'dxf');assert.equal(summary.model!.sourceHash,job.state.structured!.source.hash);assert.equal(summary.model!.faceCount,0);
});

test('opening a source retains its current geometry and page history while inactive drawings use compact progress views',()=>{
 const job=imageJob(),plan=job.state.plan!;
 job.state.pageImages=[{sourceHash:hash,page:plan.page,hash:plan.hash,bytes:plan.bytes,asset:'source.png',status:'ready',plan,calibration:{points:[{x:10,y:10},{x:400,y:10}],metres:10}}];
 const before=JSON.stringify(job),result=ownerClientResult({job});
 assert.deepEqual(result.job.state.pageImages,job.state.pageImages);assert.deepEqual(result.job.state.attempts[0].scan,job.state.attempts[0].scan);
 assert.equal(result.job.state.jobSources!.files[1].workspace.attempts[0].scan,undefined);assert.equal(result.job.state.jobSources!.files[1].workspace.estimatingAgent!.stage,'review');
 assert.equal(JSON.stringify(job),before);
});
