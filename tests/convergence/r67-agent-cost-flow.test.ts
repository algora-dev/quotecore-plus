import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {join} from 'node:path';
import {initialState,type State} from '../../app/lib/intelligence/owner-pilot/core';
import {parseDossier} from '../../app/lib/intelligence/structured-geometry/roof-recognition';
import {parsePdfPaths} from '../../app/lib/intelligence/structured-geometry/pdf-evidence';
import {scopeText} from '../../app/lib/intelligence/roofing/intake-scope';
import {prepareProposalCosts,executeCostReview,type CostJob,type CostLibrary} from '../../app/lib/intelligence/roofing/native-cost-review';
import {ownerCalibration,provisionalCalibration,applyChoice,validateChoice,nativeChoice,type EstimatingAgent} from '../../app/lib/intelligence/owner-pilot/estimating-agent';
import {makeBusinessPreference,prepareBusinessMemory,type BusinessPreference} from '../../app/lib/intelligence/owner-pilot/business-memory';
import {restoredAgentRoof} from '../../app/lib/intelligence/roofing/agent-review';
import {canonicalRoof} from '../../app/lib/intelligence/roofing/canonical-review';
import {digest} from '../../app/lib/intelligence/policy/approval';
const fixtures=process.env.QC_PLAN_REVIEW_FIXTURES!;
const company='11111111-1111-4111-8111-111111111111',user='22222222-2222-4222-8222-222222222222',collection='33333333-3333-4333-8333-333333333333';
const ids=['44444444-4444-4444-8444-444444444444','55555555-5555-4555-8555-555555555555','66666666-6666-4666-8666-666666666666'];
const now=Date.UTC(2026,11,4);
function fixture(scope=['covering']):CostJob{
 const raw=JSON.parse(readFileSync(join(fixtures,'hip-paths.json'),'utf8')),dr=JSON.parse(readFileSync(join(fixtures,'hip-dossier.json'),'utf8'));
 const p=parsePdfPaths(raw,raw.sourceHash,1),d=parseDossier(dr,raw.sourceHash);
 const a:EstimatingAgent={version:1,sourceHash:p.sourceHash,mode:'agent',stage:'assess',page:1,tried:[1],group:null,receipts:[],message:'test',revision:1};
 const state:State={...initialState('Synthetic hip',scopeText(scope as Parameters<typeof scopeText>[0],'')),source:{hash:p.sourceHash,name:'synthetic.pdf',bytes:1},dossier:d,pdfNativePage:1,pdfEvidence:{document:p,agentCalibration:ownerCalibration(p,{sourceHash:p.sourceHash,page:1,confirmed:true,method:'owner-scale',denominator:72/.0254/100})},estimatingAgent:a};
 const selected=applyChoice(a,nativeChoice(state,a));
 return {id:'77777777-7777-4777-8777-777777777777',revision:1,state:{...state,estimatingAgent:{...selected,stage:'cost'}}};
}
function component(id:string,name:string,extra:Record<string,unknown>={}){return {id,company_id:company,collection_id:collection,name,component_type:'main',measurement_type:'area',is_active:true,is_system:false,pricing_setup_practice:false,sold_by:'area',default_material_rate:12,default_labour_rate:8,default_waste_type:'none',default_waste_percent:0,default_waste_fixed:0,default_pitch_type:'rafter',pricing_strategy:'per_unit',...extra};}
function library(rows=[component(ids[0],'Longrun steel A'),component(ids[1],'Longrun steel B')]):CostLibrary{return {currency:'NZD',collection:{id:collection,company_id:company,name:'Default',is_bootstrap:true,currency:'NZD'},rows};}
function remembered(lib:CostLibrary,preferences:BusinessPreference[]){
 const rows=preferences.map((p,i)=>({record:makeBusinessPreference(company,user,`88888888-8888-4888-8888-${String(i+1).padStart(12,'0')}`,p,'company',now),revokedAt:null}));
 return {...lib,businessMemory:prepareBusinessMemory(rows,{companyId:company,userId:user,nowMs:now})};
}
function preference(lib:CostLibrary,index:number):BusinessPreference{return {kind:'component',requirement:'covering',libraryId:String(lib.rows[index].id),libraryRevision:digest(lib.rows[index]),collectionId:collection,collectionRevision:digest(lib.collection),currency:lib.currency,profileFamily:null};}
function select(job:CostJob,prepared:ReturnType<typeof prepareProposalCosts>,index=0){
 const agent={...job.state.estimatingAgent!,stage:'audit' as const,prepared,componentOptions:prepared.componentOptions};
 const option=prepared.componentOptions.find(o=>o.requirement==='covering')!,item=option.items[index];
 const selected=validateChoice(job.state,agent,{tool:'choose_component',page:null,group:null,requirement:option.requirement,componentId:item.id,componentRevision:item.revision,reason:'The current specification and company preference support this product.'});
 return {...job,state:{...job.state,estimatingAgent:applyChoice(agent,selected)}};
}

test('ambiguous native products -> model choice -> native cost -> retained review, without canonical or commercial approval',()=>{
 const job=fixture(),lib=library(),before=JSON.stringify(job);
 const initial=prepareProposalCosts(company,user,job,lib);
 assert.equal(initial.estimate,null);assert.equal(initial.componentOptions[0].items.length,2);
 const selected=select(job,initial,1),result=prepareProposalCosts(company,user,selected,lib);
 assert.equal(result.estimate?.lines.length,1);assert.equal(result.estimate!.lines[0].componentId,ids[1]);
 assert.ok(Math.abs(result.estimate!.lines[0].physical.value!-60/Math.cos(Math.PI/6))<1e-8);
 assert.equal(result.componentOptions.length,0);assert.equal(result.commercialAuthorized,false);assert.equal(result.estimate!.commercialAuthorized,false);
 assert.equal('sourceFingerprint' in result.estimate!,false);assert.equal(job.state.pdfEvidence?.selection,undefined);
 assert.equal(JSON.stringify(job),before);
});
test('stale saved choice exposes current alternatives and accepts a replacement revision without retaining old prices',()=>{
 const job=fixture(),lib=library(),initial=prepareProposalCosts(company,user,job,lib),selected=select(job,initial,0);
 const changed={...lib,rows:lib.rows.map((row,i)=>i===0?{...row,default_material_rate:25}:row)};
 const stale=prepareProposalCosts(company,user,selected,changed);
 assert.equal(stale.estimate,null);assert.ok(stale.held.some(h=>/stale/.test(h.reason)));
 assert.ok(stale.componentOptions.some(o=>o.items.some(i=>i.id===ids[0]&&i.revision===digest(changed.rows[0]))));
 const replacement=select(selected,stale,0),fresh=prepareProposalCosts(company,user,replacement,changed);
 assert.equal(fresh.estimate!.lines[0].materialRate,25);assert.equal(fresh.estimate!.lines[0].componentRevision,digest(changed.rows[0]));
 assert.equal(fresh.held.some(h=>/stale/.test(h.reason)),false);
});
test('wrong-requirement, cross-company, inactive and duplicate library data never become priced choices',()=>{
 const job=fixture(),lib=library([component(ids[0],'Underlay A'),component(ids[1],'Roof covering screws')]);
 const incompatible=prepareProposalCosts(company,user,job,lib);assert.equal(incompatible.estimate,null);assert.equal(incompatible.componentOptions.length,0);
 const base=library();assert.throws(()=>prepareProposalCosts(company,user,job,{...base,rows:[{...base.rows[0],company_id:user}]}));
 assert.throws(()=>prepareProposalCosts(company,user,job,{...base,rows:[{...base.rows[0],is_active:false}]}));
 assert.throws(()=>prepareProposalCosts(company,user,job,{...base,rows:[base.rows[0],base.rows[0]]}));
});
test('current approved business product preference resolves native product ambiguity without a model call',()=>{
 const job=fixture(),base=library(),lib=remembered(base,[preference(base,1)]),before=JSON.stringify(lib.businessMemory);
 const result=prepareProposalCosts(company,user,job,lib);
 assert.equal(result.estimate!.lines[0].componentId,ids[1]);assert.equal(result.componentOptions.length,0);
 assert.equal(result.businessMemoryRevision,lib.businessMemory.revision);assert.equal(job.state.estimatingAgent!.receipts.length,0);
 assert.equal(JSON.stringify(lib.businessMemory),before);
});
test('stale business preference holds that requirement instead of silently substituting another product',()=>{
 const job=fixture(),base=library(),saved=remembered(base,[preference(base,1)]);
 const lib={...saved,rows:saved.rows.map((r,i)=>i===1?{...r,default_material_rate:99}:r)};
 const result=prepareProposalCosts(company,user,job,lib);
 assert.equal(result.estimate,null);assert.equal(result.componentOptions.length,0);
 assert.ok(result.held.some(h=>h.requirement==='covering'&&/preference changed/.test(h.reason)));
});
test('conflicting saved preferences remain a local requirement hold with independent underlay prepared',()=>{
 const job=fixture(['covering','underlay']),base=library([component(ids[0],'Longrun steel A'),component(ids[1],'Longrun steel B'),component(ids[2],'Underlay')]);
 const lib=remembered(base,[preference(base,0),preference(base,1)]),result=prepareProposalCosts(company,user,job,lib);
 assert.equal(lib.businessMemory.conflicts.length,1);assert.deepEqual(result.estimate!.lines.map(l=>l.requirement),['underlay']);
 assert.ok(result.held.some(h=>h.requirement==='covering'&&/Conflicting saved/.test(h.reason)));assert.equal(result.componentOptions.length,0);
});
test('approved quote ordering reaches native component lines and selections without changing cost or source quantities',()=>{
 const job=fixture(['covering','underlay']),base=library([component(ids[0],'Roof covering'),component(ids[1],'Underlay')]);
 const before=prepareProposalCosts(company,user,job,base),lib=remembered(base,[{kind:'quote',templateId:null,sectionOrder:['underlay','covering']}]);
 const ordered=prepareProposalCosts(company,user,job,lib);
 assert.deepEqual(ordered.estimate!.lines.map(l=>l.requirement),['underlay','covering']);assert.deepEqual(ordered.selections.map(l=>l.requirement),['underlay','covering']);
 assert.deepEqual(ordered.estimate!.costs,before.estimate!.costs);
 for(const row of ordered.estimate!.lines)assert.equal(row.physical.value,before.estimate!.lines.find(l=>l.requirement===row.requirement)!.physical.value);
 assert.deepEqual(ordered.quotePreference?.sectionOrder,['underlay','covering']);
});
test('uniform scale quadruples area, while native storage and pack purchasing are recomputed from source',()=>{
 const job=fixture(),lib=library([component(ids[0],'Roof covering',{pricing_strategy:'per_pack_area',pack_size:30,pack_price:100})]);
 const original=JSON.stringify(job.state.pdfEvidence!.document),before=prepareProposalCosts(company,user,job,lib),p=job.state.pdfEvidence!,old=p.agentCalibration!;
 const calibration=ownerCalibration(p.document,{sourceHash:p.document.sourceHash,page:1,confirmed:true,method:'owner-scale',denominator:old.denominator*2},old);
 const rescaled={...job,state:{...job.state,pdfEvidence:{...p,agentCalibration:calibration}}},after=prepareProposalCosts(company,user,rescaled,lib);
 const a=before.estimate!.lines[0],b=after.estimate!.lines[0];
 assert.ok(Math.abs(b.physical.value!-a.physical.value!*4)<1e-7);assert.equal(a.nativeQuantity,69.282);assert.equal(b.nativeQuantity,277.1281);
 assert.equal(a.materialCost,300);assert.equal(b.materialCost,1000);assert.notEqual(b.materialCost,a.materialCost*4);assert.equal(a.labourCost,554.256);assert.equal(b.labourCost,2217.0248);
 assert.equal(JSON.stringify(rescaled.state.pdfEvidence!.document),original);
});
test('known zero prices are retained as an exception rather than approved by automatic preparation',()=>{
 const job=fixture(),lib=library([component(ids[0],'Roof covering',{default_material_rate:0})]),result=prepareProposalCosts(company,user,job,lib);
 assert.equal(result.estimate,null);assert.equal(result.componentOptions.length,0);
 assert.ok(result.held.some(h=>/no automatic zero/.test(h.reason)));
});
test('pricing port rechecks current library and job; read-only preparation never writes and rejects concurrent changes',async()=>{
 const job=fixture(),lib=library([component(ids[0],'Roof covering')]);let writes=0,reads=0;
 const ports={authorize:async()=>{},read:async()=>job,readLibrary:async()=>{reads++;return reads===1?lib:{...lib,rows:[{...lib.rows[0],default_material_rate:80}]};},cas:async()=>{writes++;return job;}};
 await assert.rejects(executeCostReview(company,user,{action:'roof-cost-prepare-proposal',revision:job.revision},ports),/library changed/);assert.equal(writes,0);
 let jobReads=0;await assert.rejects(executeCostReview(company,user,{action:'roof-cost-prepare-proposal',revision:job.revision},{...ports,read:async()=>++jobReads===1?job:{...job,revision:job.revision+1},readLibrary:async()=>lib}),/job changed/);assert.equal(writes,0);
});

function reviewHarness(){
 const base=fixture();let job:CostJob={...base,state:{...base.state,estimatingAgent:{...base.state.estimatingAgent!,stage:'review',reviewPreparedAt:new Date(now).toISOString()}}};
 let lib=library([component(ids[0],'Roof covering')]),writes=0;
 const ports={authorize:async()=>{},read:async()=>job,readLibrary:async()=>lib,cas:async(current:CostJob,state:State)=>{assert.equal(current.revision,job.revision);writes++;job={...current,revision:current.revision+1,state};return job;}};
 const preview=async()=>{const out=await executeCostReview(company,user,{action:'roof-cost-agent-preview',revision:job.revision},ports,now+1000);assert.ok('agentReviewPreview' in out&&out.agentReviewPreview);return out.agentReviewPreview;};
 return {ports,preview,get:()=>job,lib:()=>lib,writes:()=>writes,setJob:(value:CostJob)=>{job=value;},setLib:(value:CostLibrary)=>{lib=value;}};
}
test('final owner preview is reproducible after time passes, saves one reviewed state, and reopens through native cost review',async()=>{
 const h=reviewHarness(),original=JSON.stringify(h.get()),first=await h.preview();
 const again=await executeCostReview(company,user,{action:'roof-cost-agent-preview',revision:h.get().revision},h.ports,now+60000);
 assert.ok('agentReviewPreview' in again&&again.agentReviewPreview);assert.equal(again.agentReviewPreview.fingerprint,first.fingerprint);
 assert.equal(h.writes(),0);assert.equal(JSON.stringify(h.get()),original);
 const confirmed=await executeCostReview(company,user,{action:'roof-cost-agent-confirm',revision:h.get().revision,approved:true,fingerprint:first.fingerprint},h.ports,now+120000);
 assert.ok('job'in confirmed);assert.equal(h.writes(),1);assert.equal(h.get().revision,2);
 assert.equal(h.get().state.agentRoofReview!.at,new Date(now+120000).toISOString());
 assert.equal(h.get().state.roofScopeHistory?.[0].at,new Date(now).toISOString());
 const roof=restoredAgentRoof(h.get().state,user)!;assert.equal(roof.quantityApproved,false);assert.equal(roof.commercialAuthorized,false);assert.equal(roof.absoluteAccuracyVerified,false);
 assert.equal(canonicalRoof(h.get().state,'pdf').inputFingerprint,roof.inputFingerprint);
 const reopened=await executeCostReview(company,user,{action:'roof-cost-read-reviewed',revision:h.get().revision,source:'pdf'},h.ports,now+180000);
 assert.ok('preview'in reopened&&reopened.preview);assert.equal(reopened.preview.fingerprint,first.fingerprint);assert.equal(reopened.preview.customerQuoteTotal,null);
 assert.equal(h.writes(),1);assert.equal(h.get().state.pdfEvidence!.selection,undefined);
});
test('final review requires explicit approval and confirmed calibration, with no write on either hold',async()=>{
 const h=reviewHarness(),first=await h.preview();
 await assert.rejects(executeCostReview(company,user,{action:'roof-cost-agent-confirm',revision:1,approved:false,fingerprint:first.fingerprint},h.ports),/explicit final review/);
 const job=h.get(),p=job.state.pdfEvidence!;h.setJob({...job,state:{...job.state,pdfEvidence:{...p,agentCalibration:provisionalCalibration(p.document)}}});
 await assert.rejects(h.preview(),/confirmed current calibration/);assert.equal(h.writes(),0);
});
test('changed component rates invalidate final confirmation, and a refreshed preview remains actionable',async()=>{
 const h=reviewHarness(),first=await h.preview();h.setLib({...h.lib(),rows:[{...h.lib().rows[0],default_material_rate:40}]});
 await assert.rejects(executeCostReview(company,user,{action:'roof-cost-agent-confirm',revision:1,approved:true,fingerprint:first.fingerprint},h.ports),/Final review changed/);assert.equal(h.writes(),0);
 const fresh=await h.preview();assert.notEqual(fresh.fingerprint,first.fingerprint);
 await executeCostReview(company,user,{action:'roof-cost-agent-confirm',revision:1,approved:true,fingerprint:fresh.fingerprint},h.ports,now+2000);assert.equal(h.writes(),1);
 assert.equal((await h.ports.read()).state.roofCostReview!.fingerprint,fresh.fingerprint);
});
test('saved review refuses another actor and changed calibration or source, preserving the previous receipt',async()=>{
 const h=reviewHarness(),preview=await h.preview();await executeCostReview(company,user,{action:'roof-cost-agent-confirm',revision:1,approved:true,fingerprint:preview.fingerprint},h.ports,now+1000);
 const s=h.get().state,receipt=JSON.stringify(s.agentRoofReview);assert.throws(()=>restoredAgentRoof(s,company),/actor/);
 const p=s.pdfEvidence!,scaled=ownerCalibration(p.document,{sourceHash:p.document.sourceHash,page:1,confirmed:true,method:'owner-scale',denominator:p.agentCalibration!.denominator*2},p.agentCalibration);
 assert.throws(()=>restoredAgentRoof({...s,pdfEvidence:{...p,agentCalibration:scaled}},user),/changed/);
 assert.throws(()=>restoredAgentRoof({...s,source:{...s.source!,hash:'f'.repeat(64)}},user));
 assert.equal(JSON.stringify(s.agentRoofReview),receipt);assert.equal(h.writes(),1);
});
test('unpriced requested scope remains unresolved in final preview rather than being excluded or zero priced',async()=>{
 const h=reviewHarness(),job=h.get();h.setJob({...job,state:{...job.state,scope:scopeText(['covering','underlay'],'')}});
 const preview=await h.preview();assert.equal(preview.lines.length,1);assert.ok(preview.unresolved.some(r=>r.id==='underlay'&&r.applicability==='unknown'));
 assert.equal(preview.complete,false);assert.equal(preview.customerQuoteTotal,null);assert.equal(h.writes(),0);
});

test('a native calculation failure retains the job and offers a different compatible product instead of repeating the failed choice',()=>{
 const job=fixture(),lib=library([component(ids[0],'Longrun steel A',{pricing_strategy:'per_pack_area',pack_price:100,pack_size:null}),component(ids[1],'Longrun steel B')]);
 const initial=prepareProposalCosts(company,user,job,lib),failedJob=select(job,initial,0),failed=prepareProposalCosts(company,user,failedJob,lib);
 assert.equal(failed.estimate,null);assert.ok(failed.held.some(h=>/native settings/.test(h.reason)));
 assert.deepEqual(failed.componentOptions.find(o=>o.requirement==='covering')!.items.map(i=>i.id),[ids[1]]);
 const recovered=select(failedJob,failed,0),priced=prepareProposalCosts(company,user,recovered,lib);
 assert.equal(priced.estimate!.lines[0].componentId,ids[1]);assert.equal(priced.componentOptions.length,0);
 assert.equal(failedJob.state.pdfEvidence!.document,recovered.state.pdfEvidence!.document);
});
