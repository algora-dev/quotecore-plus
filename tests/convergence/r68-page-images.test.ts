import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import sharp from 'sharp';
import {initialState,MAX_PNG,parseGeometry,report,scans,type Attempt,type State} from '../../app/lib/intelligence/owner-pilot/core';
import {executePageImage,currentPageAttempt,currentPageAttempts,currentPageScan,currentPlanAsset,pageImageAsset,PAGE_IMAGE_LIMIT,type PageImagePorts,type PageImageRow} from '../../app/lib/intelligence/owner-pilot/page-image-service';
import {captureActiveSource,ensureJobSources,emptySourceWorkspace,jobReasoningCalls,selectJobSource} from '../../app/lib/intelligence/owner-pilot/job-sources';
import {parseDossier} from '../../app/lib/intelligence/structured-geometry/roof-recognition';
import {prepareImagePitchCorrection,applyImagePitchCorrection} from '../../app/lib/intelligence/owner-pilot/image-corrections';

const at='2026-12-04T16:00:00.000Z',original=Buffer.from('%PDF-retained-multiple-pages'),hash=(data:Uint8Array)=>createHash('sha256').update(data).digest('hex');
const sourceHash=hash(original),id='11111111-1111-4111-8111-111111111111';
const frame=(page:number)=>({sourceHash,page,width:1000,height:800,rotation:0});
const png=(background:string)=>sharp({create:{width:1000,height:800,channels:3,background}}).png().toBuffer();
function initial(page=4):State{return {...initialState('Retained drawing set','Roof covering'),source:{name:'retained.pdf',bytes:original.length,hash:sourceHash},estimatingAgent:{version:1,sourceHash,mode:'agent',extraction:'image',stage:'image',page,tried:[],group:null,receipts:[],message:'Preparing image',revision:1,triage:{imageHash:'f'.repeat(64),pages:[4,14],pageCount:20,status:'complete',selectedPage:4,why:'Initial routing choice',omittedPages:18}}};}
const calibration={points:[{x:100,y:100},{x:600,y:100}],metres:10};
const geometry=parseGeometry({faces:[{name:'Roof',points:[{x:100,y:100},{x:600,y:100},{x:600,y:500},{x:100,y:500}],pitch:20}],edges:[],notes:[],dimension:null},1000,800);
function successful(imageHash:string,page:number,requestId:string):Attempt{return {id:`claim-${requestId}`,started:at,state:'completed',sourceHash,imageHash,sourcePage:page,scan:{requestId,model:'gpt-6.2-sol',at,sourceHash,imageHash,ruleVersions:[],geometry,usage:{input:100,output:50}}};}

function harness(state=initial()){
 let row:PageImageRow={id,revision:state.estimatingAgent!.revision,state,updated_at:at},source:Uint8Array=original,invalidated=0,verified=0,metadata:Awaited<ReturnType<PageImagePorts['imageFrame']>>|undefined;
 const storage=new Map<string,Uint8Array>(),mints:string[]=[],reads:string[]=[];
 return {get row(){return row;},storage,mints,reads,get invalidated(){return invalidated;},get verified(){return verified;},setOriginal:(value:Buffer)=>{source=value;},setMetadata:(value:typeof metadata)=>{metadata=value;},
  patch(fn:(state:State)=>State){const next=fn(row.state);row={...row,revision:row.revision+1,state:captureActiveSource({...next,estimatingAgent:{...next.estimatingAgent!,revision:row.revision+1}})};},
  async command(action:string,input:Record<string,unknown>){
   const expected=row;
   const ports:PageImagePorts={
    save:async state=>{assert.equal(row.revision,expected.revision,'stale test CAS');row={...row,revision:row.revision+1,state:structuredClone(captureActiveSource(state))};return row;},
    mint:async image=>{mints.push(image.asset);return {path:`company/user/job/${image.asset}`,bucket:'private',token:'test-token'};},
    read:async image=>{reads.push(image.asset);const data=storage.get(image.asset);if(!data)throw Error('Pending image not uploaded');return data;},hash,
    imageFrame:async data=>metadata??sharp(data,{limitInputPixels:16000000}).metadata(),
    verifySource:async()=>{verified++;if(hash(source)!==row.state.source!.hash)throw Error('Original PDF changed');},
    invalidate:state=>{invalidated++;return {...state,reviewedAt:null};}
   };
   return executePageImage(expected,action,input,ports);
  },
  async retain(page:number,data:Uint8Array){
   if(this.row.state.estimatingAgent!.page!==page)await this.command('agent-image-page',{page});
   const imageHash=hash(data),out=await this.command('agent-plan-mint',{page,hash:imageHash,size:data.byteLength,renderFrame:frame(page)});
   const image=out.image;assert.ok(image);storage.set(image.asset,data);
   await this.command('agent-plan-register',{page,hash:imageHash});return image;
  }
 };
}

test('correcting the chosen page preserves every original image, calibrated span and paid interpretation',async()=>{
 const h=harness(),first=await png('#ffffff'),second=await png('#eeeeee');
 const a=await h.retain(4,first);h.patch(s=>({...s,calibration,scanCalibration:{sourceHash,imageHash:a.hash,page:4,status:'owner-confirmed',version:2,reason:'Known span'},attempts:[successful(a.hash,4,'resp-four')]}));
 const pitch=prepareImagePitchCorrection(h.row.state,{sourceHash,imageHash:a.hash,page:4,scanId:'resp-four',confirmed:true,evidence:'Roof section confirms 30 degrees.',faces:[{faceId:'scan-face-1',pitch:30}]},id,at);h.patch(s=>({...s,imagePitchCorrection:pitch}));
 const priorTriage=h.row.state.estimatingAgent!.triage;
 await h.command('agent-image-page',{page:14});
 assert.equal(h.row.state.plan,null);assert.equal(h.row.state.calibration,null);assert.equal(h.row.state.pageImages![0].calibration!.metres,10);assert.equal(h.row.state.attempts.length,1);assert.deepEqual(h.row.state.estimatingAgent!.triage,priorTriage);assert.equal(h.row.state.imagePitchCorrection,undefined);assert.deepEqual(h.row.state.pageImages![0].imagePitchCorrection,pitch);
 const b=await h.retain(14,second);assert.notEqual(a.asset,b.asset);assert.equal(currentPageAttempt(h.row.state),undefined);assert.equal(jobReasoningCalls(h.row.state),1);
 h.patch(s=>({...s,calibration:{...calibration,metres:20},scanCalibration:{sourceHash,imageHash:b.hash,page:14,status:'owner-confirmed',version:1,reason:'Second page span'},attempts:[...s.attempts,successful(b.hash,14,'resp-fourteen')]}));
 await h.command('agent-image-page',{page:4});
 assert.equal(currentPlanAsset(h.row.state),a.asset);assert.equal(h.row.state.calibration!.metres,10);assert.equal(h.row.state.scanCalibration!.version,2);assert.equal(currentPageScan(h.row.state)!.requestId,'resp-four');assert.equal(jobReasoningCalls(h.row.state),2);assert.equal(h.storage.size,2);
 assert.deepEqual(h.row.state.imagePitchCorrection,pitch);assert.equal(applyImagePitchCorrection(h.row.state.source!,h.row.state.plan!,currentPageScan(h.row.state)!,h.row.state.imagePitchCorrection).geometry.faces[0].pitch,30);assert.equal(currentPageScan(h.row.state)!.geometry.faces[0].pitch,20);
 await h.command('agent-image-page',{page:14});assert.equal(h.row.state.calibration!.metres,20);assert.equal(currentPageScan(h.row.state)!.requestId,'resp-fourteen');assert.ok(h.invalidated>=4);
});

test('pending metadata is saved before upload and can be registered from saved state without another render or mint',async()=>{
 const h=harness(),data=await png('#dddddd'),imageHash=hash(data);
 const out=await h.command('agent-plan-mint',{page:4,hash:imageHash,size:data.length,renderFrame:frame(4)});assert.ok(out.image);assert.equal(h.row.state.pageImages![0].status,'uploading');assert.equal(h.row.state.plan,null);assert.equal(h.row.state.estimatingAgent!.revision,h.row.revision);
 h.storage.set(out.image.asset,data);
 const saved=structuredClone(h.row.state.pageImages![0]);await h.command('agent-plan-register',{page:saved.page,hash:saved.hash});
 assert.equal(h.mints.length,1);assert.equal(h.row.state.pageImages![0].status,'ready');assert.equal(h.row.state.plan!.asset,out.image.asset);assert.equal(h.row.state.plan!.width,1000);assert.equal(h.row.state.plan!.height,800);
});

test('duplicate mint and uncertain registration retries are idempotent and never replace an asset',async()=>{
 const h=harness(),data=await png('#cccccc'),meta={page:4,hash:hash(data),size:data.length,renderFrame:frame(4)};
 const first=await h.command('agent-plan-mint',meta),revision=h.row.revision;await h.command('agent-plan-mint',meta);
 assert.equal(h.row.revision,revision);assert.equal(h.row.state.pageImages!.length,1);assert.deepEqual(h.mints,[first.image!.asset,first.image!.asset]);
 h.storage.set(first.image!.asset,data);await h.command('agent-plan-register',{page:4,hash:meta.hash});const ready=h.row.revision;
 await h.command('agent-plan-register',{page:4,hash:meta.hash});await h.command('agent-plan-mint',meta);assert.equal(h.row.revision,ready);assert.equal(h.mints.length,2);assert.equal(h.row.state.pageImages!.length,1);
 await assert.rejects(()=>h.command('agent-plan-mint',{...meta,size:meta.size+1}),/metadata/);
});

test('legacy source.png and failed unbound attempts are archived once and still prevent repeating the old image',async()=>{
 const data=await png('#bbbbbb'),imageHash=hash(data),state=initial();state.plan={page:4,hash:imageHash,bytes:data.length,width:1000,height:800};state.calibration=calibration;state.attempts=[{id:'legacy-failed',started:at,state:'unknown'}];
 const h=harness(state);assert.equal(currentPlanAsset(h.row.state),'source.png');assert.equal(currentPageAttempt(h.row.state)!.id,'legacy-failed');
 await h.command('agent-image-page',{page:14});assert.equal(h.row.state.pageImages![0].asset,'source.png');assert.equal(h.row.state.attempts[0].imageHash,imageHash);assert.equal(h.row.state.attempts[0].sourcePage,4);
 await h.retain(14,await png('#aaaaaa'));assert.equal(currentPageAttempt(h.row.state),undefined);assert.equal(jobReasoningCalls(h.row.state),1);
 await h.command('agent-image-page',{page:4});assert.equal(currentPlanAsset(h.row.state),'source.png');assert.equal(h.row.state.calibration!.metres,10);assert.equal(currentPageAttempt(h.row.state)!.id,'legacy-failed');assert.equal(h.row.state.pageImages!.length,2);
});

test('identical PNG bytes on distinct PDF pages do not reuse a page-bound interpretation',async()=>{
 const h=harness(),data=await png('#999999'),a=await h.retain(4,data);h.patch(s=>({...s,attempts:[successful(a.hash,4,'same-pixels-page-four')]}));
 const b=await h.retain(14,data);assert.equal(a.hash,b.hash);assert.notEqual(a.asset,b.asset);assert.equal(currentPageScan(h.row.state),undefined);assert.equal(currentPageAttempts(h.row.state).length,0);
 await h.command('agent-image-page',{page:4});assert.equal(currentPageScan(h.row.state)!.requestId,'same-pixels-page-four');
});

test('native scan reports measure only the current page while retaining all paid evidence and compatible legacy scans',()=>{
 const imageHash='d'.repeat(64),old=successful(imageHash,4,'old-page'),current=successful(imageHash,14,'current-page');
 old.scan={...old.scan!,geometry:{...geometry,faces:geometry.faces.map(f=>({...f,points:f.points.map(p=>({x:p.x/2,y:p.y/2}))}))}};
 const s={...initial(14),plan:{page:14,hash:imageHash,bytes:100,width:1000,height:800},calibration,attempts:[old,current]};
 assert.deepEqual(scans(s).map(scan=>scan.requestId),['current-page']);assert.equal(report(s)!.a.plan,80);assert.equal(report(s)!.b,null);assert.equal(s.attempts.length,2);assert.equal(jobReasoningCalls(s),2);
 const legacy:Attempt={id:'legacy',started:at,state:'completed',scan:{...current.scan!,requestId:'legacy'}};
 assert.deepEqual(scans({...s,attempts:[legacy]}).map(scan=>scan.requestId),['legacy']);
 const conflicting:Attempt={...current,scan:{...current.scan!,sourcePage:4} as typeof current.scan};assert.equal(scans({...s,attempts:[conflicting]}).length,0);
});

test('original, PNG hash, decoded frame and page identity must match before pending evidence becomes measurable',async()=>{
 const h=harness(),data=await png('#888888'),imageHash=hash(data),out=await h.command('agent-plan-mint',{page:4,hash:imageHash,size:data.length,renderFrame:frame(4)});
 h.storage.set(out.image!.asset,Buffer.from('changed'));await assert.rejects(()=>h.command('agent-plan-register',{page:4,hash:imageHash}),/not confirmed/);assert.equal(h.row.state.plan,null);
 h.storage.set(out.image!.asset,data);h.setMetadata({format:'png',width:800,height:1000,pages:1});await assert.rejects(()=>h.command('agent-plan-register',{page:4,hash:imageHash}),/frame/);
 h.setMetadata({format:'png',width:1000,height:800,pages:2});await assert.rejects(()=>h.command('agent-plan-register',{page:4,hash:imageHash}),/frame/);
 h.setMetadata(undefined);h.setOriginal(Buffer.from('%PDF-wrong'));await assert.rejects(()=>h.command('agent-plan-register',{page:4,hash:imageHash}),/Original PDF changed/);assert.equal(h.row.state.pageImages![0].status,'uploading');
 h.setOriginal(original);await h.command('agent-plan-register',{page:4,hash:imageHash});assert.equal(h.row.state.plan!.hash,imageHash);
});

test('invalid paths, wrong source metadata, changed pages and oversized renders fail before storage minting',async()=>{
 const h=harness(),data=await png('#777777'),base={page:4,hash:hash(data),size:data.length,renderFrame:frame(4)};
 for(const input of [{...base,hash:'../../other'},{...base,size:MAX_PNG+1},{...base,renderFrame:{...frame(4),sourceHash:'0'.repeat(64)}},{...base,renderFrame:{...frame(4),page:5}},{...base,page:21}])await assert.rejects(()=>h.command('agent-plan-mint',input));
 assert.equal(h.mints.length,0);assert.equal(h.row.state.plan,null);
 await h.retain(4,data);const state=h.row.state;
 assert.throws(()=>currentPlanAsset({...state,plan:{...state.plan!,asset:'../../source.png'}}),/asset/);
 assert.throws(()=>currentPlanAsset({...state,pageImages:state.pageImages!.map(x=>({...x,sourceHash:'0'.repeat(64)}))}),/source/);
 await assert.rejects(()=>h.command('agent-plan-register',{page:14,hash:hash(data)}),/Select this PDF page/);
});

test('owner can select an actual PDF page beyond the truncated native inventory without inventing page count',async()=>{
 const state=initial();state.dossier=parseDossier({schemaVersion:1,sourceHash,pageCount:120,truncated:true,pages:Array.from({length:60},(_,i)=>({page:i+1,status:'no-text',roles:[],hits:[]}))},sourceHash);
 const h=harness(state);await h.command('agent-image-page',{page:95});assert.equal(h.row.state.estimatingAgent!.page,95);await assert.rejects(()=>h.command('agent-image-page',{page:121}),/outside/);
});

test('running decisions or scans block every page mutation without a new upload or budget reset',async()=>{
 const h=harness();h.patch(s=>({...s,attempts:[{id:'running',started:at,state:'running'}]}));const before=JSON.stringify(h.row.state);
 for(const action of ['agent-image-page','agent-plan-mint','agent-plan-register'])await assert.rejects(()=>h.command(action,{page:4,hash:'a'.repeat(64),size:10,renderFrame:frame(4)}),/operation is running/);
 assert.equal(JSON.stringify(h.row.state),before);assert.equal(h.mints.length,0);assert.equal(h.reads.length,0);
});

test('page-image limits are atomic and source switching keeps each PDF history separate',async()=>{
 const h=harness();for(let page=1;page<=PAGE_IMAGE_LIMIT;page++){await h.command('agent-image-page',{page});await h.command('agent-plan-mint',{page,hash:hash(Buffer.from(String(page))),size:10,renderFrame:frame(page)});}
 const before=JSON.stringify(h.row.state);await assert.rejects(()=>h.command('agent-image-page',{page:11}),/limit/);assert.equal(JSON.stringify(h.row.state),before);
 const catalog=ensureJobSources(h.row.state),other='22222222-2222-4222-8222-222222222222',otherHash='c'.repeat(64);
 catalog.jobSources!.files.push({id:other,name:'other.pdf',kind:'pdf',bytes:20,hash:otherHash,status:'ready',workspace:{...emptySourceWorkspace(),source:{name:'other.pdf',bytes:20,hash:otherHash}}});
 const switched=selectJobSource(catalog,other,h.row.revision+1);assert.equal(switched.pageImages,undefined);
 const restored=selectJobSource(switched,'legacy',h.row.revision+2);assert.equal(restored.pageImages!.length,10);assert.equal(restored.pageImages![0].sourceHash,sourceHash);
});
