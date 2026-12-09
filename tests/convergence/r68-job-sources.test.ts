import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {initialState,MAX_PNG,type State} from '../../app/lib/intelligence/owner-pilot/core';
import {executeJobSource,type JobSourcePorts,type SourceRow} from '../../app/lib/intelligence/owner-pilot/job-source-service';
import {addPendingJobSource,assertFileId,captureActiveSource,clearSourceWorkspace,ensureJobSources,jobReasoningCalls,jobReferenceEvidence,jobSourceSummaries,markSourceContext,selectJobSource,sourceContextChanged,sourceStorageSegment,JOB_SOURCE_BYTES,JOB_SOURCE_LIMIT,type JobSourceKind} from '../../app/lib/intelligence/owner-pilot/job-sources';
import type {EstimatingAgent} from '../../app/lib/intelligence/owner-pilot/estimating-agent';
import type {CostReview} from '../../app/lib/intelligence/roofing/native-cost-contract';

const id=(n:number)=>`11111111-1111-4111-8111-${String(n).padStart(12,'0')}`;
const hash=(bytes:Uint8Array)=>createHash('sha256').update(bytes).digest('hex');
const pdf=(name:string)=>Buffer.from('%PDF-'+name);
const at='2026-12-04T12:00:00.000Z';
const source=(data:Uint8Array,name='roof.pdf')=>({name,bytes:data.byteLength,hash:hash(data)});
const agent=(sourceHash:string,revision=1):EstimatingAgent=>({version:1,sourceHash,mode:'native',stage:'review',page:1,tried:[1],group:null,receipts:[],message:'Prepared candidate.',revision,reviewPreparedAt:at});
const prepared=()=>({estimate:null,selections:[],componentOptions:[],held:[{requirement:'covering',reason:'Retained preparation'}],requirements:[],quotePreference:null,businessMemoryRevision:null,commercialAuthorized:false as const});
const review=(sourceHash:string,kind:CostReview['source']='pdf',fingerprint='c'.repeat(64)):CostReview=>({fingerprint,source:kind,sourceHash,sourceFingerprint:kind==='model'?'d'.repeat(64):'e'.repeat(64),jobRevision:1,collectionRevision:'f'.repeat(64),selections:[],actor:id(90),at});

function harness(state:State=initialState('One roof job','Roof covering')){
 let row:SourceRow={id:id(100),revision:1,state,updated_at:at};
 const files=new Map<string,Uint8Array>(),events:{action:string;id:string}[]=[];
 let frame:{format?:string;width?:number;height?:number;pages?:number}={format:'png',width:1000,height:800,pages:1};
 return {get row(){return row;},events,files,setFrame:(v:typeof frame)=>{frame=v;},setState:(s:State)=>{row={...row,state:s,revision:row.revision+1};},
  async command(action:string,input:Record<string,unknown>={}){
   const expected=row;
   const ports:JobSourcePorts={
    save:async state=>{assert.equal(row.revision,expected.revision,'test CAS prevented a stale save');events.push({action:'save',id:row.id});return row={...row,state:structuredClone(state),revision:row.revision+1};},
    mint:async f=>{events.push({action:'mint',id:f.id});return {path:`company/job/${f.legacy?'':`files/${f.id}/`}original.${f.kind}`,token:'test-only-token',bucket:'private-test-bucket'};},
    read:async f=>{events.push({action:'read',id:f.id});const bytes=files.get(f.id);if(!bytes)throw Error('Missing fixture upload');return bytes;},
    open:async f=>{events.push({action:'open',id:f.id});return 'https://private.example/'+f.id;},hash,
    imageFrame:async()=>frame
   };
   return executeJobSource(expected,action,input,ports);
  },
  async add(fileId:string,kind:JobSourceKind,name:string,data:Uint8Array){
   const minted=await this.command('file-mint',{fileId,kind,name,size:data.byteLength,hash:hash(data)});
   if('registered'in minted&&minted.registered)return minted.fileId!;
   this.files.set(minted.fileId!,data);await this.command('file-register',{fileId:minted.fileId});return minted.fileId!;
  }
 };
}

test('multiple uploads stay in one job with separate source workspaces and no inherited calibration or pricing',async()=>{
 const h=harness(),a=await h.add(id(1),'pdf','roof-a.pdf',pdf('a'));
 const first={...h.row.state,plan:{page:1,hash:'1'.repeat(64),bytes:100,width:800,height:600},calibration:{points:[{x:0,y:0},{x:100,y:0}],metres:10},reviewNote:'Source A only',roofCostReview:review(hash(pdf('a'))),roofCostReviewHistory:[review(hash(pdf('a')))]};h.setState(first);
 const b=await h.add(id(2),'pdf','roof-b.pdf',pdf('b'));await h.command('file-select',{fileId:b});
 assert.equal(h.row.id,id(100));assert.equal(h.row.state.source!.hash,hash(pdf('b')));assert.equal(h.row.state.plan,null);assert.equal(h.row.state.calibration,null);assert.equal(h.row.state.roofCostReview,undefined);assert.equal(h.row.state.roofCostReviewHistory,undefined);
 assert.equal(sourceStorageSegment(h.row.state),`files/${b}/`);await h.command('file-select',{fileId:a});
 assert.equal(h.row.state.reviewNote,'Source A only');assert.equal(h.row.state.calibration!.metres,10);assert.equal(h.row.state.roofCostReview!.sourceHash,hash(pdf('a')));assert.equal(h.row.state.jobSources!.files.length,2);
 const reference=jobReferenceEvidence(h.row.state)[0];assert.equal(reference.sourceHash,hash(pdf('b')));assert.match(reference.role,/not included/);
});

test('legacy PDF and CAD are separately retained; reviews and paid calls remain on their bound sources',()=>{
 const original=pdf('legacy'),cad=Buffer.from('0\nSECTION\n2\nENTITIES\n0\nENDSEC\n0\nEOF'),s:State={...initialState('Legacy roof','Roof covering'),source:source(original),structured:{source:{...source(cad,'roof.dxf'),format:'dxf'},note:'Retained model note'},attempts:[{id:'image-claim',started:at,state:'failed'}],estimatingAgent:{...agent(hash(original)),receipts:[{id:'resp_pdf',model:'gpt-6.2-sol',tool:'choose_group',usage:null,status:'complete',ruleVersions:[]}]},roofCostReview:review(hash(cad),'model'),roofCostReviewHistory:[review(hash(original))],roofScopeHistory:[{requirement:'covering',applicability:'applicable',reason:'Reviewed CAD scope',fingerprint:'d'.repeat(64),actor:id(90),at,jobRevision:1},{requirement:'underlay',applicability:'unknown',reason:'Older retained history',fingerprint:'9'.repeat(64),actor:id(90),at,jobRevision:1}]};
 const before=JSON.stringify(s),set=ensureJobSources(s);assert.equal(JSON.stringify(s),before);assert.deepEqual(set.jobSources!.files.map(f=>f.id),['legacy','legacy-model']);assert.equal(set.jobSources!.activeId,'legacy-model');assert.equal(set.source,null);assert.equal(set.structured!.source.hash,hash(cad));assert.equal(set.roofCostReview!.source,'model');assert.equal(set.estimatingAgent,undefined);assert.equal(set.attempts.length,0);assert.equal(sourceStorageSegment(set),'');
 const drawing=selectJobSource(set,'legacy',2);assert.equal(drawing.structured,undefined);assert.equal(drawing.attempts.length,1);assert.equal(drawing.estimatingAgent!.receipts.length,1);assert.equal(drawing.roofCostReview,undefined);assert.equal(drawing.roofCostReviewHistory!.length,1);assert.equal(drawing.roofScopeHistory!.length,1);assert.equal(jobReasoningCalls(set),2);assert.equal(jobReasoningCalls(drawing),2);
});

test('duplicate hash intake and uncertain upload retries are idempotent, while a reused conflicting ID is rejected',async()=>{
 const h=harness(),data=pdf('same');const mint=await h.command('file-mint',{fileId:id(1),kind:'pdf',name:'a.pdf',size:data.length,hash:hash(data)});
 const duplicate=await h.command('file-mint',{fileId:id(2),kind:'pdf',name:'copy.pdf',size:data.length,hash:hash(data)});assert.equal(duplicate.fileId,mint.fileId);assert.equal(h.row.state.jobSources!.files.length,1);
 h.files.set(id(1),data);await h.command('file-register',{fileId:id(1)});const revision=h.row.revision;
 const ready=await h.command('file-mint',{fileId:id(3),kind:'pdf',name:'again.pdf',size:data.length,hash:hash(data)});assert.equal(ready.fileId,id(1));assert.equal('registered'in ready&&ready.registered,true);assert.equal(h.row.revision,revision);
 await h.add(id(4),'pdf','different.pdf',pdf('different'));await assert.rejects(()=>h.command('file-mint',{fileId:id(4),kind:'pdf',name:'a.pdf',size:data.length,hash:hash(data)}),/another upload/);
});

test('re-uploading a legacy original records its catalog once and reuses the existing storage identity',async()=>{
 const data=pdf('old'),h=harness({...initialState('Legacy','Roof covering'),source:source(data)});h.files.set('legacy',data);
 const result=await h.command('file-mint',{fileId:id(1),kind:'pdf',name:'roof.pdf',hash:hash(data),size:data.length});assert.equal(result.fileId,'legacy');assert.equal(h.row.state.jobSources!.files.length,1);assert.equal(h.events.filter(e=>e.action==='mint').length,0);
 const opened=await h.command('file-open',{fileId:'legacy'});assert.equal('url'in opened&&opened.url,'https://private.example/legacy');
});

test('forbidden IDs, non-string kinds, size limits and undeclared foreign files fail before storage mutation',async()=>{
 const h=harness(),base={fileId:id(1),name:'a.pdf',kind:'pdf',hash:hash(pdf('a')),size:6};
 for(const fileId of ['../other-job','a/b','legacy',id(1)+'/../../secret','not-a-uuid']){assert.throws(()=>assertFileId(fileId));await assert.rejects(()=>h.command('file-mint',{...base,fileId}));}
 for(const kind of [['pdf'],{kind:'pdf'},null])await assert.rejects(()=>h.command('file-mint',{...base,kind}),/source type/);
 for(const size of [0,-1,1.5,MAX_PNG+1])await assert.rejects(()=>h.command('file-mint',{...base,kind:'image',name:'a.png',size}),/size/);
 await assert.rejects(()=>h.command('file-open',{fileId:id(99)}),/unavailable/);assert.equal(h.events.length,0);
});

test('registration verifies exact original bytes and rejects mismatched or animated image frames without losing the pending upload',async()=>{
 const h=harness(),data=Buffer.from([137,80,78,71,13,10,26,10]);await h.command('file-mint',{fileId:id(1),kind:'image',name:'plan.png',hash:hash(data),size:data.length});h.files.set(id(1),Buffer.from([137,80,78,71,13,10,26,11]));
 await assert.rejects(()=>h.command('file-register',{fileId:id(1)}),/Upload not confirmed/);assert.equal(h.row.state.jobSources!.files[0].status,'uploading');
 h.files.set(id(1),data);h.setFrame({format:'png',width:1000,height:800,pages:2});await assert.rejects(()=>h.command('file-register',{fileId:id(1)}),/single-frame/);
 h.setFrame({format:'png',width:1000,height:800,pages:1});await h.command('file-register',{fileId:id(1)});assert.equal(h.row.state.source!.kind,'image');assert.equal(h.row.state.plan!.hash,hash(data));assert.equal(h.row.state.source!.hash,hash(data));
 h.files.set(id(1),Buffer.from([...data,0]));await assert.rejects(()=>h.command('file-open',{fileId:id(1)}),/original changed/);assert.equal(h.events.filter(e=>e.action==='open').length,0);
});

test('wrong PDF content and unsupported IFC containers do not masquerade as registered native sources',async()=>{
 const h=harness(),data=Buffer.from('not PDF');await h.command('file-mint',{fileId:id(1),kind:'pdf',name:'wrong.pdf',hash:hash(data),size:data.length});h.files.set(id(1),data);await assert.rejects(()=>h.command('file-register',{fileId:id(1)}),/not a PDF/);
 const ifc=Buffer.from('ZIP IFC');await h.command('file-mint',{fileId:id(2),kind:'ifc',name:'wrong.ifc',hash:hash(ifc),size:ifc.length});h.files.set(id(2),ifc);await assert.rejects(()=>h.command('file-register',{fileId:id(2)}),/plain IFC/);
 assert.equal(h.row.state.jobSources!.files.length,2);assert.ok(h.row.state.jobSources!.files.every(f=>f.status==='uploading'));
});

test('unsupported reference formats can remain attached and opened without inventing geometry',async()=>{
 const h=harness();await h.add(id(1),'reference','drawing.dwg',Buffer.from('Retained reference bytes'));
 assert.equal(h.row.state.source,null);assert.equal(h.row.state.structured,undefined);assert.equal(jobSourceSummaries(h.row.state)[0].kind,'reference');assert.equal(jobSourceSummaries(h.row.state)[0].faces,0);
 const opened=await h.command('file-open',{fileId:id(1)});assert.equal('url'in opened&&opened.url,'https://private.example/'+id(1));
});

test('excluding and re-including a source preserves its work and clears every field when the last source is excluded',async()=>{
 const h=harness(),a=await h.add(id(1),'pdf','a.pdf',pdf('a'));h.setState({...h.row.state,roofCostReviewHistory:[review(hash(pdf('a')))],reviewNote:'Retained A',estimatingAgent:agent(hash(pdf('a')),h.row.revision)});
 await h.command('file-exclude',{fileId:a,excluded:true});assert.equal(h.row.state.jobSources!.activeId,null);assert.equal(h.row.state.roofCostReviewHistory,undefined);assert.equal(h.row.state.estimatingAgent,undefined);assert.equal(h.row.state.source,null);assert.equal(h.row.state.jobSources!.files[0].workspace.roofCostReviewHistory!.length,1);
 await assert.rejects(()=>h.command('file-select',{fileId:a}),/not available/);await h.command('file-exclude',{fileId:a,excluded:false});await h.command('file-select',{fileId:a});assert.equal(h.row.state.reviewNote,'Retained A');assert.equal(h.row.state.roofCostReviewHistory!.length,1);
 const cleared=clearSourceWorkspace(h.row.state);assert.equal(cleared.roofCostReviewHistory,undefined);assert.equal(cleared.scope,h.row.state.scope);
});

test('an active or inactive running claim blocks file changes without spending or resetting requests',async()=>{
 const h=harness(),a=await h.add(id(1),'pdf','a.pdf',pdf('a')),b=await h.add(id(2),'pdf','b.pdf',pdf('b'));
 h.setState({...h.row.state,estimatingAgent:{...agent(hash(pdf('a')),h.row.revision),running:{id:'claim-live',at}}});
 await assert.rejects(()=>h.command('file-select',{fileId:b}),/running/);await assert.rejects(()=>h.command('file-exclude',{fileId:a,excluded:true}),/running/);assert.equal(jobReasoningCalls(h.row.state),1);
 h.setState({...h.row.state,estimatingAgent:undefined,jobSources:{...h.row.state.jobSources!,files:h.row.state.jobSources!.files.map(f=>f.id===b?{...f,workspace:{...f.workspace,attempts:[{id:'scan-running',started:at,state:'running'}]}}:f)}});
 await assert.rejects(()=>h.command('file-select',{fileId:b}),/running/);assert.equal(jobReasoningCalls(h.row.state),1);
});

test('job-wide request counting survives switching and exclusion and deduplicates shared receipt/claim identities',async()=>{
 const h=harness(),a=await h.add(id(1),'pdf','a.pdf',pdf('a'));
 h.setState({...h.row.state,estimatingAgent:{...agent(hash(pdf('a'))),receipts:[{id:'resp_shared',model:'gpt-6.2-sol',tool:null,usage:null,status:'failed',ruleVersions:[]}]},attempts:[{id:'scan-claim',started:at,state:'failed',receipt:{requestId:'resp_shared',model:'gpt-6.2-sol',usage:null,rawOutput:null}}]});
 const b=await h.add(id(2),'pdf','b.pdf',pdf('b'));await h.command('file-select',{fileId:b});h.setState({...h.row.state,attempts:[{id:'other-claim',started:at,state:'unknown'}]});assert.equal(jobReasoningCalls(h.row.state),2);
 await h.command('file-select',{fileId:a});assert.equal(jobReasoningCalls(h.row.state),2);await h.command('file-exclude',{fileId:a,excluded:true});assert.equal(jobReasoningCalls(h.row.state),2);assert.equal(h.row.state.jobSources!.activeId,b);
});

test('capture never launders old settings into prepared work, including reselecting the active source',async()=>{
 const h=harness(),a=await h.add(id(1),'pdf','a.pdf',pdf('a'));
 h.setState({...h.row.state,estimatingAgent:{...agent(hash(pdf('a')),h.row.revision),prepared:prepared()},roofCostReview:review(hash(pdf('a'))),reviewedAt:at});
 const originalScope=h.row.state.scope;const changed={...h.row.state,scope:'Roof covering and gutters',waste:8};const captured=captureActiveSource(changed);assert.equal(captured.jobSources!.files[0].context!.scope,originalScope);assert.equal(sourceContextChanged(captured.jobSources!.files[0],captured),true);
 const selected=selectJobSource(captured,a,h.row.revision+1);assert.equal(selected.estimatingAgent!.stage,'cost');assert.equal(selected.estimatingAgent!.prepared,undefined);assert.equal(selected.estimatingAgent!.reviewPreparedAt,undefined);assert.equal(selected.reviewedAt,null);assert.ok(selected.roofCostReview!.revokedAt);assert.equal(h.row.state.roofCostReview!.revokedAt,undefined);
 const preparedAgain=markSourceContext({...selected,estimatingAgent:{...selected.estimatingAgent!,stage:'review',prepared:prepared()}});assert.equal(sourceContextChanged(preparedAgain.jobSources!.files[0],preparedAgain),false);assert.ok(selectJobSource(preparedAgain,a,h.row.revision+2).estimatingAgent!.prepared);
});

test('inactive source settings are refreshed without skipping an unfinished extraction stage',async()=>{
 const h=harness(),a=await h.add(id(1),'pdf','a.pdf',pdf('a'));h.setState({...h.row.state,estimatingAgent:{...agent(hash(pdf('a')),h.row.revision),stage:'extract'}});
 const b=await h.add(id(2),'pdf','b.pdf',pdf('b'));await h.command('file-select',{fileId:b});h.setState({...h.row.state,policy:{limitPercent:2,reason:'Owner comparison tolerance'}});
 await h.command('file-select',{fileId:a});assert.equal(h.row.state.estimatingAgent!.stage,'extract');assert.match(h.row.state.estimatingAgent!.message,/instructions changed/);
});

test('file count and total retained-byte limits are enforced without partial additions',()=>{
 let s=initialState('Limits','Roof covering');for(let n=1;n<=JOB_SOURCE_LIMIT;n++)s=addPendingJobSource(s,{id:id(n),name:`source-${n}.pdf`,kind:'pdf',bytes:1,hash:n.toString(16).padStart(64,'0')});
 assert.throws(()=>addPendingJobSource(s,{id:id(99),name:'extra.pdf',kind:'pdf',bytes:1,hash:'f'.repeat(64)}),/limit/);assert.equal(s.jobSources!.files.length,JOB_SOURCE_LIMIT);
 let large=initialState('Bytes','Roof covering');for(let n=1;n<=10;n++)large=addPendingJobSource(large,{id:id(n),name:`source-${n}.dxf`,kind:'dxf',bytes:JOB_SOURCE_BYTES/10,hash:n.toString(16).padStart(64,'0')});
 assert.throws(()=>addPendingJobSource(large,{id:id(99),name:'extra.dxf',kind:'dxf',bytes:1,hash:'f'.repeat(64)}),/limit/);assert.equal(large.jobSources!.files.length,10);
});
