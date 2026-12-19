require('../../tools/billing-p2/ts-runtime.cjs');
const test=require('node:test'),assert=require('node:assert/strict'),Module=require('node:module');
const originalLoad=Module._load;
const company='10000000-0000-4000-8000-000000000001',userId='20000000-0000-4000-8000-000000000001',jobId='60000000-0000-4000-8000-000000000001',quoteId='50000000-0000-4000-8000-000000000001',collection='30000000-0000-4000-8000-000000000001',importId='70000000-0000-4000-8000-000000000001',lineId='80000000-0000-4000-8000-000000000001';
let state;
const packet={version:1,jobId,revision:4,actorId:userId,sourceFingerprint:'a'.repeat(64),fingerprint:'b'.repeat(64),tasks:[{id:'scale',kind:'calibration',status:'held',priority:'blocker',title:'Confirm scale',found:'Provisional working scale',how:['Measure a known dimension.']}],counts:{held:1,needsReview:0,resolved:0},commercialAuthorized:false};
const job={id:jobId,revision:4,state:{title:'Fixture roof',roofCostReview:{fingerprint:'f'.repeat(64)}}};
const access={companyId:company,userId,workspaceSlug:'owner-workspace',phases:{p1:true,p2:true,p3:true,p4:false},permissions:{draft_quotes:'edit',components:'edit'},permissionRevision:1};
const preview={company,user:userId,jobId,jobRevision:3,fingerprint:'f'.repeat(64),collectionId:collection,source:'model',sourceHash:'a'.repeat(64),currency:'NZD'};
const plan={id:importId,sourceName:'Bound fixture candidate',lines:[{source_index:0,source_excerpt:'Measured roof',status:'candidate',line_data:{entries:[{value:100}]}}]};
function reset(extra={}){state={link:null,quote:null,session:null,lines:[],measurements:[],components:[],created:0,staged:0,selected:0,confirmed:0,rules:[],readbackVisible:true,checks:0,...extra};}
const ok=data=>({data,error:null});
function builder(table){let filters=[],many=false;const q={};for(const method of ['select','order','limit','gt'])q[method]=()=>q;q.eq=(k,v)=>{filters.push([k,v]);return q;};q.is=q.eq;q.not=()=>q;q.match=conditions=>{for(const [key,value] of Object.entries(conditions))q.eq(key,value);return q;};q.in=(key,values)=>{many=[key,values];return q;};
 const matches=r=>r&&filters.every(([k,v])=>k.startsWith('entry_inputs->>')?String(r.entry_inputs[k.split('->>')[1]])===v:k==='calc_audit->>intelligenceUnpriced'?String(r.calc_audit?.intelligenceUnpriced)===v:r[k]===v)&&(!many||many[1].includes(r[many[0]]));
 if(table==='quote_files'&&state.planFiles){
  q.insert=row=>{const file={...row,id:lineId};state.planFiles.push(file);q.single=async()=>ok(file);return q;};
  q.then=(resolve,reject)=>Promise.resolve(ok(state.planFiles.filter(matches))).then(resolve,reject);
  return q;
 }
 if(table==='intelligence_unassigned_measurements'){
  let patch=null;
  q.insert=async rows=>{
   if(state.rejectInsert||state.measurements.some(r=>rows.some(next=>next.id===r.id)))return {data:null,error:{message:'write failed'}};
   state.measurements.push(...structuredClone(rows));
   if(state.lostReply)throw Error('Reply lost after commit');
   return ok(null);
  };
  q.update=values=>{patch=values;return q;};
  q.maybeSingle=async()=>{const row=state.measurements.find(matches);if(!row)return ok(null);Object.assign(row,structuredClone(patch));return ok({id:row.id});};
  q.then=(resolve,reject)=>Promise.resolve(ok(structuredClone(state.measurements.filter(matches)))).then(resolve,reject);
  return q;
 }
 const read=()=>{let data;if(table==='quote_takeoff_measurements')data=(state.takeoffMarks??[]).filter(matches);else if(table==='takeoff_pages')data=(state.takeoffPages??[]).filter(matches);else if(table==='quote_components')data=state.components.filter(matches);else if(table==='quote_component_entries')data=(state.entries??[]).filter(matches);else if(table==='intelligence_native_workspaces')data=many?(matches(state.link)?[state.link]:[]):matches(state.link)?state.link:null;else if(table==='quotes')data=state.readbackVisible&&matches(state.quote)?state.quote:null;else if(table==='intelligence_owner_rules')data=state.rules;else if(table==='customer_quote_templates')data=[];else if(table==='companies')data={default_currency:'NZD',default_tax_rate:15};else if(table==='quote_measurement_imports')data=matches(state.session)?state.session:null;else if(table==='quote_measurement_import_lines')data=state.lines.filter(matches);else throw Error('Unexpected table '+table);return ok(data);};
 q.single=q.maybeSingle=async()=>read();q.then=(resolve,reject)=>Promise.resolve(read()).then(resolve,reject);return q;}
const db={from:builder,rpc:async(name,args)=>{const p=args.p;if(name==='qc_ensure_intelligence_native_workspace'){assert.equal(p.existing_only,true);assert.ok(state.link);state.link.context=p.context;state.link.context_revision=p.job_revision;return ok(state.link.quote_id);}if(name==='qc_select_intelligence_reviewed_handoff'){assert.equal(p.approved,true);assert.deepEqual(p.lines,state.lines);if(state.selectionRace){const status=state.selectionRace;state.selectionRace=null;state.lines=state.lines.map(l=>({...l,status,component_id:status==='imported'?l.id:null}));return {data:null,error:{message:'concurrent selection'}};}if(state.lines.some(l=>!['candidate','selected'].includes(l.status)))return {data:null,error:{message:'edited'}};state.selected++;state.lines=state.lines.map(l=>({...l,status:'selected'}));return ok(null);}throw Error('Unexpected RPC '+name);}};
Module._load=function(name,parent,main){
 if(name==='server-only')return {};
 const owner=parent?.filename.replace(/\\/g,'/').endsWith('/owner-pilot/native-workspace.server.ts');
 if(owner&&name==='../../supabase/admin')return {createAdminClient:()=>db};
 if(owner&&name==='../../supabase/server')return {createSupabaseServerClient:async()=>db};
 const unexpectedStorage=()=>{throw Error('Unexpected storage call in quote handoff fixture');};
 if(owner&&name==='../../files/upload-finaliser')return {finaliseUpload:async({storagePath})=>state.planObjects?{size:state.planObjects.get(storagePath).size,mime:"image/png"}:unexpectedStorage()};
 if(owner&&name==='../../files/plan-thumbnail')return {renderPlanThumbnail:unexpectedStorage,uploadPlanThumbnail:unexpectedStorage};
 if(owner&&name==='../../files/signed-upload')return {mintQuoteDocumentUploadUrl:unexpectedStorage};
 if(owner&&name==='../../billing/custom/usage/store')return {isCustomUsageCompany:async()=>state.planObjects?false:unexpectedStorage()};
 if(owner&&name==='../../billing/custom/usage/storage')return {cleanupUnregisteredCustomObject:unexpectedStorage};
 if(owner&&name==='../../billing/quote-creation')return {resolveQuoteCreationDefaults:async()=>({trade:'roofing',componentCollectionId:collection}),createQuoteAtomic:async(c,u,payload,binding)=>{
  assert.equal(c,company);assert.equal(u,userId);state.created++;if(state.createRejectWithoutLink)throw state.createRejectWithoutLink;
  state.payload=payload;state.binding=binding;
  const id=state.currentQuoteId??quoteId;
  state.quote={id,company_id:c,created_by_user_id:u,status:'draft',entry_mode:'manual',measurement_system:'metric',trade:payload.trade,
   updated_at:'2026-12-05T12:00:00.000Z',hide_line_prices:false,...structuredClone(binding.defaults)};
  state.link={job_id:binding.jobId,company_id:c,user_id:u,quote_id:id,context_revision:binding.jobRevision,context:binding.context,
   created_revision:binding.jobRevision,preference_snapshot:structuredClone(binding.preferenceSnapshot),preference_receipt:binding.preferenceReceipt};
  if(state.concurrentCreationError)throw state.concurrentCreationError;return id;
 }};
 if(owner&&name==='../roofing/reviewed-handoff')return {reviewedHandoff:()=>plan,reviewedHandoffImportId:()=>importId};
 if(owner&&name==='../../measurements-import/domain')return {measurementLineSchema:{parse:x=>x}};
 if(owner&&name==='../roofing/reviewed-handoff.server')return {stageReviewedHandoff:async(a,p,q,check)=>{await check();assert.equal(q,quoteId);state.staged++;state.session={id:importId,quote_id:quoteId,company_id:company,user_id:userId,source_kind:'text',source_name:plan.sourceName,library_id:collection,default_basis:'actual',extracted_count:plan.lines.length};state.lines=plan.lines.map((l,i)=>({...l,id:i===0?lineId:'80000000-0000-4000-8000-000000000002',import_id:importId,company_id:company,user_id:userId,component_id:null}));},confirmReviewedHandoff:async(a,p,q,i,lib,rules,check)=>{await check();assert.equal(p.fingerprint,preview.fingerprint);assert.equal(q,quoteId);assert.equal(i,importId);assert.deepEqual(rules,state.rules);state.confirmed++;if(state.confirmationUnavailable)throw state.confirmationUnavailable;state.lines=state.lines.map(l=>({...l,status:'imported',component_id:l.id}));if(state.confirmationRace){const error=state.confirmationRace;state.confirmationRace=null;throw error;}return {ok:true,quoteId,imported:state.lines.length,total:state.lines.length,failures:[]};}};
 return originalLoad.call(this,name,parent,main);
};
const {openNativeWorkspace,readLinkedWorkspaces,completeNativeQuotation,nativeWorkspaceRuleSnapshot,mintNativeWorkspacePlanImageUpload,commitNativeWorkspacePlanImageUpload}=require('../../app/lib/intelligence/owner-pilot/native-workspace.server.ts');
const {initialState}=require('../../app/lib/intelligence/owner-pilot/core.ts');
const {scopeText}=require('../../app/lib/intelligence/roofing/intake-scope.ts');
const {draftMeasurementPlan,editDraftMeasurement,readDraftView,transferredMeasurements}=require('../../app/lib/intelligence/owner-pilot/unassigned-measurements.server.ts');
const {checkReviewedMeasurements,checkedMeasurement,eligibleMeasurementRoof,validMeasurementValue}=require('../../app/lib/intelligence/owner-pilot/unassigned-measurements.ts');
const {makeBusinessPreference}=require('../../app/lib/intelligence/owner-pilot/business-memory.ts');
const {executeQuoteEditReview}=require('../../app/lib/intelligence/owner-pilot/quote-edit-review.server.ts');
const {prepareBusinessMemory,decisionBusinessMemory,parseBusinessPreference}=require('../../app/lib/intelligence/owner-pilot/business-memory.ts');
const {resolveQuotePreferences,quoteProfileScope,quotePreferenceReceipt}=require('../../app/lib/intelligence/owner-pilot/quote-preferences.ts');
const options=()=>({packet,sources:[{id:'file',name:'roof.pdf',kind:'pdf',status:'prepared'}],check:async()=>{state.checks++;if(state.rejectCheck)throw Error('Job changed');}});
const scope={companyId:company,quoteId,jobId};
const hash='a'.repeat(64);

/** Exercise the production handoff, saved-setting comparison, policy store
 * and customer renderer. Only the database and billing gateway are simulated. */
function presentationFixture(){
 const actor={companyId:company,userId,permissionRevision:4};
 const rules=[];
 const stored=()=>rules.map(r=>({id:r.record.id,user_id:r.record.approval.actorId,record:structuredClone(r.record),revoked_at:r.revokedAt}))
  .sort((a,b)=>a.id.localeCompare(b.id));
 const ports={client:db,authorize:async()=>{},rules:async()=>structuredClone(rules),insert:async record=>{
  assert.ok(!rules.some(r=>r.record.id===record.id),'duplicate primary key');
  rules.push({record,revokedAt:null});
 }};
 const create=async(index=1,covering='roof tiles')=>{
  const id=jobId.slice(0,-1)+index,currentQuoteId=quoteId.slice(0,-1)+index;
  const sourceHash=String(index).repeat(64);
  const s=initialState('Private site address',scopeText(['covering'],'Private job instruction'));
  s.source={hash:sourceHash,bytes:100,name:'Private customer drawing.pdf'};
  s.pdfNativePage=2;
  s.dossier={sourceHash,pages:[{page:1,hits:[{kind:'covering',excerpt:'shingles'}]},
   {page:2,hits:[{kind:'covering',excerpt:covering+' private drawing text'}]}]};
  const source={id,revision:4,state:s};
  const config={...options(),packet:{...packet,jobId:id}};
  reset({currentQuoteId,rules:stored()});
  const open=()=>openNativeWorkspace(access,source,config);
  await open();
  const body={action:'native-quote-edit-review',id,revision:source.revision,quoteId:currentQuoteId};
  const run=(fields={},ctx=actor)=>executeQuoteEditReview(ctx,source,{...body,...fields},ports);
  const inspect=async()=> (await run()).quoteEditReview;
  const approve=(fingerprint,fields={})=>run({action:'native-quote-edit-approve',approved:true,scope:'user',fingerprint,...fields});
  const save=(hidden=true,status='confirmed')=>{
   state.quote={...state.quote,hide_line_prices:hidden,updated_at:'2026-12-07T14:04:23.145939+00:00',status};
  };
  return {source,open,run,inspect,approve,save};
 };
 const memory=(context=actor)=>prepareBusinessMemory(rules,{...context,nowMs:Date.now()});
 return {create,actor,ports,rules,memory,stored};
}

function renderedCustomerQuote(quote){
 // Node has no stylesheet loader. Render the production component itself.
 require.extensions['.css']=()=>{};
 const {createElement}=require('react');
 const {renderToStaticMarkup}=require('react-dom/server');
 const {QuotePreview}=require('../../app/(auth)/[workspaceSlug]/quotes/[id]/customer-edit/QuotePreview.tsx');
 return renderToStaticMarkup(createElement(QuotePreview,{
  quote:{...quote,customer_name:'Sample customer',created_at:'2026-12-05T12:00:00Z'},
  lines:[{id:'covering',text:'Roof covering',amount:123.45,qty:12,showPrice:true,showUnits:true},
   {id:'access',text:'Access',amount:10,qty:1,showPrice:true,showUnits:true}],
  subtotal:133.45,taxLines:[],taxTotal:0,total:133.45,currency:'NZD',companyName:quote.cq_company_name??'Sample company',
  companyAddress:'',companyPhone:'',companyEmail:'',companyLogoUrl:'',footerText:quote.cq_footer_text??'',
  showEditButtons:false,showQuantityColumn:!!quote.show_quantity_column,hideLinePrices:quote.hide_line_prices,hideTotals:!!quote.hide_totals,
 }));
}

test('a real saved quote difference needs approval, then only comparable new quotes inherit it in the customer renderer',async()=>{
 const h=presentationFixture();
 const base=makeBusinessPreference(company,userId,collection,{kind:'quote',templateId:null,sectionOrder:[],
  presentation:{showQuantities:true,showTotals:true},pricing:{basis:'markup-on-cost',materialPercent:12,labourPercent:4}},'company',1);
 h.rules.push({record:base,revokedAt:null});
 const first=await h.create();
 assert.equal(state.binding.defaults.hide_line_prices,false);
 assert.equal((await first.inspect()).fingerprint,null);
 assert.match(renderedCustomerQuote(state.quote),/123\.45/);
 first.save(true,'accepted');
 const original=structuredClone(state.quote);
 const review=await first.inspect();
 assert.equal(review.status,'accepted');assert.equal(review.currentHidden,true);assert.equal(review.beforeHidden,false);
 assert.match(review.fingerprint,/^[a-f0-9]{64}$/);assert.equal(review.profileFamily,'tile');
 assert.doesNotMatch(JSON.stringify(review),/private|customer_name|123\.45|cq_company|estimate|\.pdf/i);
 assert.equal(h.rules.length,1);
 const before=resolveQuotePreferences(h.memory(),company,[],state.binding.preferenceSnapshot.profile);
 assert.equal(before.defaults.hide_line_prices,false);
 assert.deepEqual(await first.approve(review.fingerprint),{quoteEditApproved:true});
 assert.deepEqual(state.quote,original);assert.equal(h.rules.length,2);
 const learned=h.rules[1].record,observation=parseBusinessPreference(JSON.parse(learned.content));
 assert.deepEqual(learned.scope,{kind:'user',companyId:company,userId});
 assert.equal(observation.quoteId,quoteId);assert.equal(observation.jobId,jobId);
 assert.equal(observation.quoteUpdatedAt,original.updated_at);assert.equal(observation.status,'accepted');
 assert.equal(observation.beforeHidden,false);assert.equal(observation.hideLinePrices,true);
 assert.doesNotMatch(learned.content,/private|123\.45|original_summary|\.pdf/i);
 assert.ok(!decisionBusinessMemory(h.memory()).records.some(r=>r.id===learned.id));
 await assert.rejects(first.approve(review.fingerprint));assert.equal(h.rules.length,2);
 const second=await h.create(2);
 assert.equal(state.quote.hide_line_prices,true);
 assert.equal(state.quote.show_quantity_column,true);
 assert.equal(state.quote.material_margin_percent,12);assert.equal(state.quote.labor_margin_percent,4);
 assert.equal(state.binding.preferenceSnapshot.linePriceRule.ruleId,learned.id);
 assert.equal(state.link.preference_receipt,quotePreferenceReceipt(state.binding.preferenceSnapshot));
 const receipt=await second.inspect();assert.equal(receipt.applied,true);assert.equal(receipt.fingerprint,null);
 const output=renderedCustomerQuote(state.quote);
 assert.match(output,/Roof covering/);assert.match(output,/>Qty</);assert.match(output,/>12</);assert.match(output,/133\.45/);
 assert.doesNotMatch(output,/123\.45|private|sourceDigest|Intelligence|profile-line-prices/i);
 second.save(false,'draft');
 assert.equal((await second.open()).reused,true);assert.equal(state.quote.hide_line_prices,false);
 assert.equal((await second.inspect()).fingerprint,null);assert.match(renderedCustomerQuote(state.quote),/123\.45/);
 await h.create(3,'corrugated metal roof');
 assert.equal(state.quote.hide_line_prices,false);assert.equal(state.binding.preferenceSnapshot.linePriceRule,undefined);
 assert.match(renderedCustomerQuote(state.quote),/123\.45/);
 h.rules[1].revokedAt='2026-12-09T10:00:00Z';
 await h.create(4);assert.equal(state.quote.hide_line_prices,false);
});

test('quote edits reject stale, injected, cross-account and unverified suggestions before insert',async()=>{
 const h=presentationFixture(),first=await h.create();first.save();
 const {fingerprint}=await first.inspect();
 for(const fields of [{approved:false},{scope:'company'},{quoteId:collection},{revision:5},{fingerprint:hash},
   {hideLinePrices:false},{jobId:jobId},{consumer:'hide_totals'},{preference:{}},{action:'native-quote-edit-review'}])
  await assert.rejects(first.approve(fingerprint,fields));
 for(const ctx of [{...h.actor,companyId:collection},{...h.actor,userId:collection}])
  await assert.rejects(first.run({},ctx));
 const at=state.quote.updated_at;
 state.quote.updated_at='2026-12-07T14:04:23.145940+00:00';
 await assert.rejects(first.approve(fingerprint),/changed/);state.quote.updated_at=at;
 state.quote.status='sent';await assert.rejects(first.approve(fingerprint),/changed/);
 state.quote.status='confirmed';state.quote.hide_line_prices=false;await assert.rejects(first.approve(fingerprint));
 state.quote.hide_line_prices=true;state.quote.created_by_user_id=collection;await assert.rejects(first.inspect());
 state.quote.created_by_user_id=userId;state.quote.company_id=collection;await assert.rejects(first.inspect());
 state.quote.company_id=company;
 let checks=0;
 h.ports.authorize=async()=>{if(++checks===2)throw Error('lost permission');};
 await assert.rejects(first.approve(fingerprint),/lost permission/);assert.equal(h.rules.length,0);
 checks=0;h.ports.authorize=async()=>{if(++checks===2)state.quote.hide_line_prices=false;};
 await assert.rejects(first.approve(fingerprint),/changed/);assert.equal(h.rules.length,0);
 h.ports.authorize=async()=>{};state.quote.hide_line_prices=true;
 const binding=structuredClone(state.link);
 state.link.preference_receipt=hash;await assert.rejects(first.inspect(),/receipt/);
 state.link=binding;delete state.link.preference_snapshot.defaults.hide_line_prices;
 assert.equal((await first.inspect()).fingerprint,null);await assert.rejects(first.approve(fingerprint));
 assert.equal(h.rules.length,0);
});

test('profile evidence and explicit quote flags outrank a learned preference, including a template-only personal choice',async()=>{
 const h=presentationFixture(),first=await h.create();first.save();
 const {fingerprint}=await first.inspect();await first.approve(fingerprint);
 const profile=state.binding.preferenceSnapshot.profile;
 const defaults=(memory=h.memory())=>resolveQuotePreferences(memory,company,[],profile);
 assert.equal(defaults().defaults.hide_line_prices,true);
 for(const ctx of [{...h.actor,companyId:collection},{...h.actor,userId:collection}])
  assert.equal(defaults(h.memory(ctx)).defaults.hide_line_prices,false);
 const learned=JSON.parse(h.rules[0].record.content);
 assert.throws(()=>makeBusinessPreference(company,userId,collection,learned,'company',1));
 assert.throws(()=>parseBusinessPreference({...learned,hideLinePrices:false}));
 assert.throws(()=>parseBusinessPreference({...learned,consumer:'hide_totals'}));
 const source=first.source.state,selection=state.link.context.planSelection;
 assert.equal(quoteProfileScope(source,selection).profileFamily,'tile');
 for(const patch of [{pdfNativePage:1},{scope:scopeText(['underlay'],'')},{source:{...source.source,hash}},
   {jobSources:{files:[],activeId:'supporting',primaryId:'source'}},
   {estimatingAgent:{sourceHash:source.source.hash,page:2,prepared:{sheetProduct:{family:'shingle'}}}}])
  assert.equal(quoteProfileScope({...source,...patch},selection),null);
 const other=await h.create(2,'roof tiles and shingles');
 assert.equal(state.binding.preferenceSnapshot.profile,undefined);assert.equal(state.quote.hide_line_prices,false);
 other.save();assert.equal((await other.inspect()).fingerprint,null);
 const add=(id,scope,presentation)=>h.rules.push({record:makeBusinessPreference(company,userId,id,
  {kind:'quote',templateId:null,sectionOrder:[],presentation},scope,1),revokedAt:null});
 add(collection,'company',{showLinePrices:true});
 assert.equal(defaults().defaults.hide_line_prices,false);assert.equal(defaults().linePriceRule,undefined);
 add(importId,'user',{showQuantities:true});
 assert.equal(defaults().defaults.hide_line_prices,false);assert.equal(defaults().defaults.show_quantity_column,true);
 h.rules[1].revokedAt='2026-12-10T01:00:00.000Z';add(lineId,'company',{showLinePrices:false});
 assert.equal(defaults().defaults.hide_line_prices,true);assert.equal(defaults().linePriceRule,undefined);
 h.rules[1].revokedAt=null;
 assert.equal(defaults().linePriceRule,undefined);assert.equal(defaults().issues.length,1);
});

test('an uncertain preference write requires verified readback and never claims a saved rule',async()=>{
 const h=presentationFixture(),first=await h.create();first.save();
 const {fingerprint}=await first.inspect();
 h.ports.insert=async()=>{};
 await assert.rejects(first.approve(fingerprint),/not verified/);
 assert.equal(h.rules.length,0);assert.equal(state.created,1);
});

test('concurrent approvals use one rule slot and leave template verification and quantity settings intact',async()=>{
 const {bindQuoteTemplatePreference}=require('../../app/lib/intelligence/owner-pilot/quote-preferences.ts');
 const h=presentationFixture(),first=await h.create();first.save();
 const {fingerprint}=await first.inspect();
 const attempts=await Promise.allSettled([first.approve(fingerprint),first.approve(fingerprint)]);
 assert.equal(attempts.filter(result=>result.status==='fulfilled').length,1);
 assert.equal(h.rules.length,1);
 const template={id:collection,company_id:company,name:'Residential',company_name:'Template roofing',
  company_address:null,company_phone:null,company_email:null,company_logo_url:null,footer_text:'Sample warranty'};
 const preference=bindQuoteTemplatePreference({kind:'quote',templateId:template.id,sectionOrder:[],
  presentation:{showQuantities:true}},[template]);
 h.rules.push({record:makeBusinessPreference(company,userId,importId,preference,'company',1),revokedAt:null});
 const resolve=t=>resolveQuotePreferences(h.memory(),company,[t],state.link.preference_snapshot.profile);
 const valid=resolve(template);
 assert.equal(valid.defaults.hide_line_prices,true);assert.equal(valid.defaults.show_quantity_column,true);
 assert.deepEqual(valid.issues,[]);
 const html=renderedCustomerQuote(valid.defaults);
 assert.match(html,/Template roofing/);assert.match(html,/Sample warranty/);assert.match(html,/>Qty</);
 assert.doesNotMatch(html,/123\.45/);
 const stale=resolve({...template,footer_text:'Unapproved replacement'});
 assert.equal(stale.defaults.cq_footer_text,undefined);assert.equal(stale.defaults.hide_line_prices,true);
 assert.equal(stale.issues.length,1);assert.doesNotMatch(renderedCustomerQuote(stale.defaults),/Unapproved replacement/);
});
function sourceJob(){
 const s=initialState('Unpriced roof',scopeText(['covering','underlay','insulation'],''));
 s.structured={source:{name:'retained.dxf',hash,bytes:1,format:'dxf'},selectedLayer:'ROOF',document:{
  schemaVersion:1,sourceHash:hash,format:'dxf',units:'metres',engine:'Synthetic native CAD',origin:[0,0,0],
  faces:[{id:'face-1',sourceRefs:['DXF:ROOF'],outer:[[0,0,0],[10,0,0],[10,5,0],[0,5,0]],holes:[]}],
  inventory:{faces:1},layers:{ROOF:1},issues:[],
 }};
 s.estimatingAgent={version:1,sourceHash:hash,mode:'native',extraction:'cad',stage:'review',page:null,tried:[],group:null,
  receipts:[],message:'Prepared',revision:4,reviewPreparedAt:'2026-12-05T12:00:00.000Z'};
 return {id:jobId,revision:4,state:s};
}
const heldProduct={...packet,tasks:[{...packet.tasks[0],id:'product:covering',kind:'component',title:'Choose a product'}]};
const draftOptions=()=>({...options(),packet:heldProduct,saveMeasurements:true,sources:[{id:'file',name:'retained.dxf',kind:'dxf',status:'prepared'}]});
function reviewedJob(){
 const source=sourceJob();
 source.state.roofCostReview={...job.state.roofCostReview,jobRevision:3};
 return source;
}
const reviewedOptions=()=>({...options(),packet:heldProduct});
const reopen=source=>readDraftView(db,scope,userId,source,heldProduct);
const edit=async(source,row,value,check=async()=>{})=>editDraftMeasurement(db,scope,userId,source,heldProduct,
 {operation:'edit',measurementId:row.id,version:row.version,value},check);

test('private quantities survive reopen and retry with no products or commercial approval',async()=>{
 reset({lostReply:true});
 const source=sourceJob();
 const first=await openNativeWorkspace(access,source,draftOptions());
 assert.equal(first.unassignedCount,3);assert.ok(first.heldMeasurementCount>=1);
 const {view}=await reopen(source);
 assert.equal(view.editable,true);assert.equal(view.rows.length,3);
 for(const row of state.measurements){
  const e=row.entry_inputs.evidence;
  assert.equal(row.job_id,source.id);assert.equal(row.quote_id,first.quoteId);
  assert.ok(!('canvas_points' in row));
  assert.equal(e.sourceHash,hash);
  if(e.requirement==='perimeter:external-corners'){
   assert.equal(row.measurement_value,4);assert.equal(e.unit,'each');assert.equal(e.reviewStatus,'pending');
  }else{assert.equal(row.measurement_value,50);assert.equal(e.unit,'m2');}
  assert.ok(e.groups[0].featureIds.length);assert.equal(e.sourceName,'retained.dxf');
 }
 await edit(source,view.rows[0],42.321);
 const retry=await openNativeWorkspace(access,source,draftOptions());
 assert.equal(retry.reused,true);assert.equal(retry.manualMeasurementCount,1);
 const current=await reopen(source);
 assert.equal(current.view.rows[0].value,42.321);assert.equal(current.view.rows[0].original,50);
 assert.equal(state.measurements.length,3);assert.equal(state.created,1);assert.equal(state.components.length,0);
 assert.deepEqual([state.staged,state.selected,state.confirmed],[0,0,0]);
});

test('unapproved product matches save and reopen as unassigned quantities',async()=>{
 reset();
 const source=sourceJob();
 source.state.estimatingAgent.prepared={estimate:{lines:[{requirement:'covering'},{requirement:'underlay'}]}};
 assert.equal(source.state.roofCostReview,undefined);
 const opened=await openNativeWorkspace(access,source,draftOptions());
 assert.equal(opened.unassignedCount,3);
 assert.equal(state.components.length,0);
 const reopened=await openNativeWorkspace(access,source,draftOptions());
 assert.equal(reopened.unassignedCount,3);
 assert.equal((await reopen(source)).view.rows.length,3);
 const linked=await readLinkedWorkspaces(db,company,userId,access.workspaceSlug,[source.id],new Map([[source.id,source]]));
 assert.equal(linked[source.id].unassignedCount,3);
 assert.equal(state.measurements.length,3);
});

test('opening and inspecting Job Space keep Takeoff quantities out of the unassigned count',async()=>{
 reset({takeoffPages:[{id:'takeoff-page',quote_id:quoteId,intelligence_import:{representedKinds:['external-corner']}}]});
 const source=sourceJob();
 const opened=await openNativeWorkspace(access,source,draftOptions());
 assert.equal(opened.unassignedCount,2);
 assert.deepEqual(state.measurements.map(row=>row.entry_inputs.evidence.requirement),['covering','underlay']);
 const linked=await readLinkedWorkspaces(db,company,userId,access.workspaceSlug,[source.id],new Map([[source.id,source]]));
 assert.equal(linked[source.id].unassignedCount,2);
 assert.equal((await openNativeWorkspace(access,source,draftOptions())).unassignedCount,2);
 assert.equal(state.measurements.length,2);
});

test('failure, partial prior data and concurrent reopen converge on one row per requirement',async()=>{
 reset({rejectInsert:true});const source=sourceJob();
 const failed=await openNativeWorkspace(access,source,draftOptions());
 assert.equal(failed.missingMeasurementCount,3);assert.equal(failed.measuredTransferComplete,false);
 assert.equal((await reopen(source)).view.rows.length,0);
 const planned=draftMeasurementPlan(scope,source,heldProduct);
 state.measurements.push({...planned.rows[0],job_id:source.id});state.rejectInsert=false;
 const retry=await Promise.all([openNativeWorkspace(access,source,draftOptions()),openNativeWorkspace(access,source,draftOptions())]);
 assert.ok(retry.every(result=>result.reused&&result.measuredTransferComplete&&result.unassignedCount===3));
 assert.equal(new Set(state.measurements.map(row=>row.id)).size,3);assert.equal(state.measurements.length,3);assert.equal(state.created,1);
});

test('commercial holds allow draft quantities while provisional scale, stale geometry and missing evidence stay in Intelligence',async()=>{
 reset();const source=sourceJob();
 const blocked=await openNativeWorkspace(access,source,{...draftOptions(),packet});
 assert.equal(blocked.unassignedCount,0);assert.equal(state.measurements.length,0);assert.equal(state.created,1);
 assert.equal(eligibleMeasurementRoof(source,packet),null);
 assert.equal(eligibleMeasurementRoof({...source,revision:5},heldProduct),null);
 source.state.estimatingAgent.page=2;
 assert.equal(eligibleMeasurementRoof(source,heldProduct),null);
 source.state.estimatingAgent.page=null;
 source.state.estimatingAgent.prepared={estimate:{lines:[{requirement:'covering'}]}};
 assert.deepEqual(draftMeasurementPlan(scope,source,heldProduct).rows.map(row=>row.entry_inputs.evidence.requirement),['covering','underlay','perimeter:external-corners']);
 assert.deepEqual(draftMeasurementPlan(scope,source,heldProduct,new Set(['covering'])).rows.map(row=>row.entry_inputs.evidence.requirement),['underlay','perimeter:external-corners']);
 const blank={id:jobId,revision:4,state:initialState('Unprocessed upload',source.state.scope)};
 assert.deepEqual(draftMeasurementPlan(scope,blank,heldProduct).rows,[]);
});

test('manual edits are scoped, compare-and-set and unavailable after customer sharing',async()=>{
 reset();const source=sourceJob();await openNativeWorkspace(access,source,draftOptions());
 const {view}=await reopen(source),row=view.rows[0];
 await assert.rejects(edit(source,row,12,async()=>{throw Error('Access revoked');}),/Access revoked/);
 assert.equal((await reopen(source)).view.rows[0].value,50);
 const results=await Promise.allSettled([edit(source,row,71),edit(source,row,79)]);
 assert.equal(results.filter(r=>r.status==='fulfilled').length,1);
 await assert.rejects(edit(source,row,54),/changed/);
 for(const invalid of [0,-1,Infinity,NaN,1.23456,1e9])assert.equal(validMeasurementValue(invalid,'m2'),false);
 assert.equal(validMeasurementValue(1.1,'each'),false);
 const stored=state.measurements[0];
 assert.throws(()=>checkedMeasurement({...scope,companyId:userId},stored),/changed/);
 assert.throws(()=>checkedMeasurement(scope,{...stored,is_visible:true}),/changed/);
 assert.throws(()=>checkedMeasurement(scope,{...stored,source_geometry_id:hash}),/changed/);
 state.quote.acceptance_token='shared';
 const locked=await reopen(source);assert.equal(locked.view.editable,false);
 await assert.rejects(edit(source,locked.view.rows[0],23),/changed/);
});

test('a changed drawing never overwrites a manual quantity without explicit source acceptance',async()=>{
 reset();const source=sourceJob();await openNativeWorkspace(access,source,draftOptions());
 await edit(source,(await reopen(source)).view.rows[0],48);
 const updatedHash='d'.repeat(64);
 source.state.structured.source.hash=updatedHash;source.state.estimatingAgent.sourceHash=updatedHash;
 source.state.structured.document.sourceHash=updatedHash;
 source.state.structured.document.faces[0].outer=[[0,0,0],[11,0,0],[11,5,0],[0,5,0]];
 const result=await openNativeWorkspace(access,source,draftOptions());
 assert.equal(result.measuredTransferComplete,false);assert.equal(result.changedMeasurementCount,3);
 const row=(await reopen(source)).view.rows[0];
 assert.equal(row.status,'changed');assert.equal(row.value,48);assert.equal(row.incoming.value,55);
 const accept=fingerprint=>editDraftMeasurement(db,scope,userId,source,heldProduct,
  {operation:'accept',measurementId:row.id,version:row.version,fingerprint},async()=>{});
 await assert.rejects(accept(hash),/Drawing changed/);await accept(row.incoming.fingerprint);
 const next=await reopen(source);assert.equal(next.view.rows[0].value,55);assert.equal(next.view.rows[0].status,'current');
 assert.equal(next.view.rows[1].status,'changed');assert.equal(state.measurements.length,3);
});

test('approval checks cannot lock unassigned data, and the same empty draft can later accept reviewed products',async()=>{
 reset();const source=sourceJob();await openNativeWorkspace(access,source,draftOptions());
 const rows=(await reopen(source)).view.rows;
 await edit(source,rows[1],28);
 const {store,plan:expected}=await reopen(source);
 const snapshot=structuredClone(state.measurements);
 await assert.rejects(checkReviewedMeasurements(store,expected,new Set(['covering','underlay'])),/changed in Job Space/);
 assert.deepEqual(state.measurements,snapshot);
 source.state.roofCostReview={...job.state.roofCostReview,actor:userId,sourceHash:hash,source:'model',jobRevision:3,selections:[{requirement:'underlay'}]};
 const cost={...preview,lines:[{requirement:'underlay'}]};
 await assert.rejects(completeNativeQuotation(access,source,cost,{},[],draftOptions()),/changed in Job Space/);
 assert.equal(state.staged,0);
 await edit(source,(await reopen(source)).view.rows[1],50);
 state.confirmationUnavailable=Error('Confirmation interrupted');
 await assert.rejects(completeNativeQuotation(access,source,cost,{},[],draftOptions()),/Confirmation interrupted/);
 const saved=await reopen(source);assert.ok(saved.view.rows.every(row=>row.status==='current'));
 state.confirmationUnavailable=null;
 const completed=await completeNativeQuotation(access,source,cost,{},[],draftOptions());
 assert.equal(completed.quoteId,quoteId);assert.equal(completed.unassignedCount,2);
 assert.equal(state.created,1);assert.equal(state.staged,1);
 assert.deepEqual(state.lines.map(line=>line.status),['imported']);assert.equal(state.measurements.length,3);
 const {carryReviewAcrossDrainageEdit}=require('../../app/lib/intelligence/owner-pilot/drainage-review-revision.ts');
 state.session.source_name=`Intelligence candidate ${preview.fingerprint} ${jobId} 4 model`;
 state.components=[{id:lineId,quote_id:quoteId,measurement_import_line_id:lineId,final_quantity:100}];
 state.entries=[{id:lineId,quote_component_id:lineId,raw_value:100,value_after_waste:100}];
 const nextState={...source.state,drainageReviewRevision:carryReviewAcrossDrainageEdit(source.state,source.revision),
  estimatingAgent:{...source.state.estimatingAgent,revision:source.revision+1}};
 const afterDrainage={...source,revision:source.revision+1,state:nextState};
 assert.ok(nextState.drainageReviewRevision);
 const linked=await readLinkedWorkspaces(db,company,userId,access.workspaceSlug,[source.id],new Map([[source.id,afterDrainage]]));
 assert.equal(linked[source.id].pricedTransferComplete,true);
 assert.equal(linked[source.id].importedLineCount,1);
});

test('confirming requested scope on a priced line imports into the existing draft without editing its measurements',async()=>{
 reset();
 const source=sourceJob();
 const opened=await openNativeWorkspace(access,source,draftOptions());
 const snapshot=structuredClone(state.measurements);
 const saved=snapshot.find(row=>row.entry_inputs.evidence.requirement==='underlay');
 assert.equal(saved.entry_inputs.evidence.scope,'unknown');

 const {appendRequestedScopeBatch}=require('../../app/lib/intelligence/roofing/requirements.ts');
 const {requestedRequirements}=require('../../app/lib/intelligence/roofing/intake-scope.ts');
 const {digest}=require('../../app/lib/intelligence/policy/approval.ts');
 const roof=eligibleMeasurementRoof(source,heldProduct);
 source.state.roofScopeHistory=appendRequestedScopeBatch(roof,[],{approved:true,fingerprint:roof.inputFingerprint,requirements:['underlay']},
  requestedRequirements(source.state.scope),userId,source.revision,source.state.estimatingAgent.reviewPreparedAt);
 const {store,plan:expected}=await reopen(source);
 const priced=new Set(['underlay']);
 const expectedRow=expected.rows.find(row=>row.id===saved.id);
 const evidence=expectedRow.entry_inputs.evidence;
 assert.equal(evidence.scope,'applicable');
 assert.notEqual(expectedRow.source_geometry_id,saved.source_geometry_id);
 for(const change of [
  {calibrationFingerprint:'b'.repeat(64)},
  {sourceFingerprint:'c'.repeat(64)},
  {groups:evidence.groups.map(group=>({...group,featureIds:['different-face']}))},
  {scope:'excluded'},
 ]){
  const changed={...evidence,...change};
  const changedRow={...expectedRow,source_geometry_id:digest(changed),entry_inputs:{...expectedRow.entry_inputs,evidence:changed}};
  await assert.rejects(checkReviewedMeasurements(store,{...expected,rows:[changedRow]},priced),/changed in Job Space/);
 }
 await assert.rejects(checkReviewedMeasurements({read:async()=>[{...saved,entry_inputs:{...saved.entry_inputs,edited:true}}]},expected,priced),/changed in Job Space/);

 source.state.roofCostReview={...job.state.roofCostReview,actor:userId,sourceHash:hash,source:'model',jobRevision:3,selections:[{requirement:'underlay'}]};
 const cost={...preview,lines:[{requirement:'underlay'}]};
 for(let attempt=0;attempt<2;attempt++){
  const completed=await completeNativeQuotation(access,source,cost,{},[],draftOptions());
  assert.equal(completed.quoteId,opened.quoteId);
  assert.equal(completed.unassignedCount,2);
 }
 assert.equal(state.created,1);
 assert.equal(state.staged,1);
 assert.equal(state.selected,1);
 assert.deepEqual(state.lines.map(line=>line.status),['imported']);
 assert.deepEqual(state.measurements,snapshot);
});

test('only an exact committed receipt with a linked native product retires an unassigned quantity',async()=>{
 reset();const source=sourceJob();await openNativeWorkspace(access,source,draftOptions());
 const {reviewedHandoffImportId}=require('../../app/lib/intelligence/roofing/reviewed-handoff.ts');
 const key=reviewedHandoffImportId(company,quoteId),fp=preview.fingerprint;
 state.session={id:key,quote_id:quoteId,company_id:company,user_id:userId,source_name:'Intelligence candidate '+fp+' '+jobId+' 4 model'};
 state.lines=[{import_id:key,company_id:company,user_id:userId,id:lineId,component_id:lineId,status:'selected',
  source_excerpt:'Candidate '+hash+'; measurement '+hash+'; covering; component '+hash+'; review '+fp}];
 assert.equal((await transferredMeasurements(db,scope,userId)).size,0);
 state.lines[0].status='imported';assert.equal((await transferredMeasurements(db,scope,userId)).size,0);
 state.components.push({quote_id:quoteId,id:lineId,measurement_import_line_id:lineId});
 assert.deepEqual([...(await transferredMeasurements(db,scope,userId))],['covering']);
 const view=(await reopen(source)).view;
 assert.deepEqual(view.rows.map(row=>row.status),['reviewed','current','current']);
 await assert.rejects(edit(source,view.rows[0],51),/Review this measurement/);
});

test('priced-only and legacy drift notices survive reopening without private rows or writes',async()=>{
 reset();const source=sourceJob();await openNativeWorkspace(access,source,draftOptions());
 state.measurements=[];
 const {reviewedHandoffImportId}=require('../../app/lib/intelligence/roofing/reviewed-handoff.ts');
 const key=reviewedHandoffImportId(company,quoteId),fp=preview.fingerprint;
 const candidate=eligibleMeasurementRoof(source,heldProduct);
 state.session={id:key,quote_id:quoteId,company_id:company,user_id:userId,source_name:'Intelligence candidate '+fp+' '+jobId+' 4 model'};
 state.lines=[{import_id:key,company_id:company,user_id:userId,id:lineId,component_id:lineId,status:'imported',
  source_excerpt:'Candidate '+hash+'; measurement '+candidate.inputFingerprint+'; covering; component '+hash+'; review '+fp}];
 state.components=[{quote_id:quoteId,id:lineId,name:'Roof covering',measurement_import_line_id:lineId,final_quantity:89}];
 const read=async()=>(await readDraftView(db,scope,userId,source,heldProduct,{readOnly:true,contextRevision:3})).view;
 const before=structuredClone(state.components);
 assert.equal((await read()).pricedImports,1);
 assert.equal((await read()).staleImports,undefined);
 state.lines[0].source_excerpt=state.lines[0].source_excerpt.replace(candidate.inputFingerprint,'b'.repeat(64));
 assert.deepEqual((await read()).staleImports,['Roof covering']);
 assert.deepEqual(state.components,before);
 state.session.source_name='Legacy estimate';
 assert.equal((await read()).olderImportsNeedReview,true);
 assert.equal((await read()).editable,false);
 state.session=null;state.components[0].calc_audit={intelligenceUnpriced:true,jobRevision:3,sourceHash:hash};
 assert.equal((await read()).olderImportsNeedReview,true);
 assert.equal(state.components[0].final_quantity,89);
});

test('an owner-confirmed image keeps its page and scale, provisional or mismatched calibration never transfers',()=>{
 const imageHash='c'.repeat(64),at='2026-12-04T12:00:00.000Z';
 const source=sourceJob(),s=source.state;delete s.structured;
 s.source={name:'retained.pdf',hash,bytes:100};
 s.plan={page:3,hash:imageHash,bytes:100,width:1000,height:800};
 const geometry={faces:[{name:'A',points:[{x:100,y:100},{x:200,y:100},{x:200,y:140},{x:100,y:140}],pitch:0}],edges:[],notes:[],dimension:null};
 const scan={requestId:'resp_image',model:'synthetic',at,sourceHash:hash,imageHash,ruleVersions:[],geometry,usage:{input:100,output:100}};
 s.attempts=[{id:'attempt',started:at,state:'completed',scan}];s.calibration={points:[{x:100,y:100},{x:200,y:100}],metres:10};
 s.scanCalibration={sourceHash:hash,imageHash,page:3,status:'provisional',version:1,reason:'Retained reference'};
 Object.assign(s.estimatingAgent,{extraction:'image',page:3,tried:[3]});
 assert.deepEqual(draftMeasurementPlan(scope,source,heldProduct).rows,[]);
 s.scanCalibration.status='owner-confirmed';
 const rows=draftMeasurementPlan(scope,source,heldProduct).rows;
 assert.equal(rows.length,2);assert.equal(rows[0].measurement_value,40);
 assert.equal(rows[0].entry_inputs.evidence.page,3);assert.equal(rows[0].entry_inputs.evidence.calibrationStatus,'owner-confirmed');
 s.scanCalibration.page=2;
 assert.deepEqual(draftMeasurementPlan(scope,source,heldProduct).rows,[]);
});

test('manual continuation creates one native draft carrying source findings, with no import',async()=>{reset();const a=await openNativeWorkspace(access,job,options());const b=await openNativeWorkspace(access,job,options());assert.equal(state.created,1);assert.equal(state.staged,0);assert.equal(state.confirmed,0);assert.equal(a.href,b.href);assert.equal(b.reused,true);assert.equal(b.reviewRequired,true);assert.equal(state.link.context.findings[0].id,'scale');assert.match(state.payload.notesInternal,/Confirm scale/);assert.match(state.payload.notesInternal,/intelligence\?job=/);});
test('one-click completion delegates to native stage/selection/confirmation and terminal retry does not duplicate',async()=>{reset();const a=await completeNativeQuotation(access,reviewedJob(),preview,{fixture:true},[],reviewedOptions());const b=await completeNativeQuotation(access,reviewedJob(),preview,{fixture:true},[],reviewedOptions());assert.equal(state.created,1);assert.equal(state.staged,1);assert.equal(state.selected,1);assert.equal(state.confirmed,2);assert.equal(a.completion,'draft-ready');assert.equal(b.href,a.href);assert.match(a.href,new RegExp(`/quotes/${quoteId}$`));assert.match(a.customerHref,/customer-edit$/);});
test('uncertain authenticated readback never returns a false successful route and retry reuses link',async()=>{reset({readbackVisible:false});await assert.rejects(openNativeWorkspace(access,job,options()),/independently verified/);assert.equal(state.created,1);state.readbackVisible=true;const result=await openNativeWorkspace(access,job,options());assert.equal(result.reused,true);assert.equal(state.created,1);});
test('stale reviewed fingerprint is refused before native workspace creation',async()=>{reset();await assert.rejects(completeNativeQuotation(access,job,{...preview,fingerprint:'e'.repeat(64)},{},[],options()),/exact current reviewed/);assert.equal(state.created,0);});
test('wrong actor and lost permission cannot create a linked native quote',async()=>{reset();await assert.rejects(openNativeWorkspace({...access,userId:'20000000-0000-4000-8000-000000000002'},job,options()),/source actor/);await assert.rejects(openNativeWorkspace({...access,permissions:{draft_quotes:'read'}},job,options()),/edit access/);assert.equal(state.created,0);});
test('manual edits to an existing native import are not silently repaired',async()=>{reset();await completeNativeQuotation(access,reviewedJob(),preview,{},[],reviewedOptions());state.lines[0].line_data={entries:[{value:110}]};await assert.rejects(completeNativeQuotation(access,reviewedJob(),preview,{},[],reviewedOptions()),/was edited/);assert.equal(state.created,1);assert.equal(state.confirmed,1);});
test('fresh authorization failure preserves existing workspace without further writes',async()=>{reset();await openNativeWorkspace(access,job,options());state.rejectCheck=true;await assert.rejects(openNativeWorkspace(access,job,options()),/Job changed/);assert.equal(state.created,1);});
test('rule snapshot rejects malformed identity before memory evaluation',async()=>{reset({rules:[{id:'bad-id',record:{}}]});await assert.rejects(nativeWorkspaceRuleSnapshot(db,company),/page order/);});
test('interview answer reaches the native creation binding only after approval and never reapplies over existing quotes',async()=>{
 const {bipId,initialBip}=require('../../app/lib/intelligence/owner-pilot/bip.ts');
 const {executeInterview}=require('../../app/lib/intelligence/owner-pilot/bip-interview-service.ts');
 const {defaultsStatus}=require('../../app/lib/intelligence/owner-pilot/company-defaults.ts');
 const {quotePreferenceReceipt}=require('../../app/lib/intelligence/owner-pilot/quote-preferences.ts');
 let profile={id:bipId(company,userId),revision:1,state:{...initialBip(),stage:'interview'},updated_at:new Date().toISOString()};
 const companyRule=makeBusinessPreference(company,userId,collection,{
  kind:'quote',templateId:null,sectionOrder:[],presentation:{showQuantities:true,showLinePrices:false},
  pricing:{basis:'markup-on-cost',materialPercent:15,labourPercent:10},
 },'company',1);
 const rules=[{record:companyRule,revokedAt:null}];
 const asDb=()=>rules.map(r=>({id:r.record.id,user_id:userId,record:structuredClone(r.record),revoked_at:r.revokedAt}))
  .sort((a,b)=>a.id.localeCompare(b.id));
 const run=command=>executeInterview(company,userId,command,{
  authorize:async()=>{},read:async id=>id===profile.id?structuredClone(profile):null,
  cas:async(old,next)=>{assert.equal(profile.revision,old.revision);profile={...profile,revision:old.revision+1,state:next};return structuredClone(profile);},
  defaults:async()=>defaultsStatus(rules,company,userId,Date.now()),
  quantity:{rules:async()=>structuredClone(rules),insert:async record=>{rules.push({record,revokedAt:null});}},
 });
 const draft=await run({action:'change',revision:1,change:{operation:'answer',key:'quantity-column',value:'Hide quantities',confirmed:true}});
 reset({rules:asDb()});
 await openNativeWorkspace(access,job,options());
 assert.equal(state.binding.defaults.show_quantity_column,true);
 assert.equal(state.binding.preferenceSnapshot.quantityColumn,undefined);
 const {fingerprint}=draft.interview.quantity.proposal;
 const result=await run({action:'approve-quantity',revision:2,approved:true,fingerprint});
 const receipt=result.interview.quantity.active;
 assert.equal(receipt.ownerId,userId);
 state.quote.show_quantity_column=true;
 state.rules=asDb();
 const existing=await openNativeWorkspace(access,job,options());
 assert.equal(existing.reused,true);
 assert.equal(state.created,1);
 assert.equal(state.quote.show_quantity_column,true);
 const nextId='60000000-0000-4000-8000-000000000002';
 reset({rules:asDb()});
 await openNativeWorkspace(access,{...job,id:nextId},{...options(),packet:{...packet,jobId:nextId}});
 assert.equal(state.binding.jobId,nextId);
 assert.equal(state.binding.defaults.show_quantity_column,false);
 assert.equal(state.binding.defaults.hide_line_prices,true);
 assert.equal(state.payload.materialMarginPercent,15);
 assert.equal(state.payload.laborMarginPercent,10);
 assert.deepEqual(state.binding.preferenceSnapshot.quantityColumn,receipt);
 assert.equal(state.binding.preferenceReceipt,quotePreferenceReceipt(state.binding.preferenceSnapshot));
 assert.doesNotMatch(state.payload.notesInternal,/interview|quantity-column|Hide quantities/);
});
test('rule snapshot rejects wrong-tenant approved records',async()=>{const id='30000000-0000-4000-8000-000000000001';const record=makeBusinessPreference('10000000-0000-4000-8000-000000000002',userId,id,{kind:'quote',templateId:null,sectionOrder:[]},'company',Date.now());reset({rules:[{id,user_id:userId,record,revoked_at:null}]});await assert.rejects(nativeWorkspaceRuleSnapshot(db,company),/tenant/);});
test('rule paging cannot loop over repeated IDs from a broken or stale page',async()=>{const rules=Array.from({length:200},(_,i)=>{const id=`30000000-0000-4000-8000-${String(i+1).padStart(12,'0')}`;return {id,user_id:userId,record:makeBusinessPreference(company,userId,id,{kind:'quote',templateId:null,sectionOrder:[]},'company',Date.now()),revoked_at:null};});reset({rules});await assert.rejects(nativeWorkspaceRuleSnapshot(db,company),/page order/);});

test('concurrent creation consuming final quota slot adopts only the authoritative link without another create',async()=>{const original=Error('Native quote limit reached');reset({concurrentCreationError:original});const result=await openNativeWorkspace(access,job,options());assert.equal(result.reused,true);assert.equal(result.quoteId,quoteId);assert.equal(state.created,1);assert.ok(state.link);});
test('a real billing creation failure keeps its original error and creates no fallback quote',async()=>{const original=Error('Native quote limit reached');reset({createRejectWithoutLink:original});await assert.rejects(openNativeWorkspace(access,job,options()),e=>e===original);assert.equal(state.created,1);assert.equal(state.quote,null);assert.equal(state.link,null);});
test('concurrent exact selection is adopted after authoritative reread',async()=>{reset({selectionRace:'selected'});const result=await completeNativeQuotation(access,reviewedJob(),preview,{},[],reviewedOptions());assert.equal(result.completion,'draft-ready');assert.equal(state.staged,1);assert.equal(state.selected,0);assert.equal(state.confirmed,1);});
test('concurrent terminal import is verified without reselecting or restaging',async()=>{reset({selectionRace:'imported'});const result=await completeNativeQuotation(access,reviewedJob(),preview,{},[],reviewedOptions());assert.equal(result.completion,'draft-ready');assert.equal(state.staged,1);assert.equal(state.selected,0);assert.equal(state.confirmed,1);});
test('lost native confirmation reply adopts only an exact all-imported receipt',async()=>{reset({confirmationRace:Error('Connection ended after commit')});const result=await completeNativeQuotation(access,reviewedJob(),preview,{},[],reviewedOptions());assert.equal(result.completion,'draft-ready');assert.equal(state.staged,1);assert.equal(state.selected,1);assert.equal(state.confirmed,2);});
test('uncertain selected confirmation is never reissued',async()=>{const original=Error('Database unavailable');reset({confirmationUnavailable:original});await assert.rejects(completeNativeQuotation(access,reviewedJob(),preview,{},[],reviewedOptions()),e=>e===original);assert.equal(state.confirmed,1);assert.equal(state.lines[0].status,'selected');});
test('manual imported/skipped subset never becomes a fully completed quotation',async()=>{plan.lines.push({...plan.lines[0],source_index:1,source_excerpt:'Second prepared item'});try{reset();await completeNativeQuotation(access,reviewedJob(),preview,{},[],reviewedOptions());state.lines[1].status='skipped';state.lines[1].component_id=null;await assert.rejects(completeNativeQuotation(access,reviewedJob(),preview,{},[],reviewedOptions()),/excluded or changed/);assert.equal(state.confirmed,1);assert.equal(state.lines[1].status,'skipped');assert.equal(state.created,1);}finally{plan.lines.pop();}});

test('plan upload rejects a stale selected page before minting storage access',async()=>{
 const sourceJob={...job,state:{...job.state,source:{kind:'pdf',hash:'a'.repeat(64)},pdfNativePage:14}};
 reset();
 await assert.rejects(mintNativeWorkspacePlanImageUpload(access,sourceJob,{quoteId,page:1,size:1024,hash:'c'.repeat(64)}),/selected PDF page changed/);
});

test('plan commit rejects missing and invalid upload receipts before touching storage',async()=>{
 const sourceJob={...job,state:{...job.state,source:{kind:'pdf',hash:'a'.repeat(64)},pdfNativePage:14}};
 reset({link:{job_id:jobId,quote_id:quoteId,company_id:company,user_id:userId}});
 for(const receipt of ['', 'invalid']){
  await assert.rejects(commitNativeWorkspacePlanImageUpload(access,sourceJob,{quoteId,receipt,page:14,hash:'c'.repeat(64),fileName:'rendered.png'}),/upload is invalid or expired/);
 }
});

test('a rotated PDF upload promotes to the verified quote plan path used by Digital Takeoff',async(t)=>{
 const {createHash}=require('node:crypto');
 const {signHmacToken}=require('../../app/lib/security/hmacToken.ts');
 const previousKey=process.env.SUPABASE_SERVICE_ROLE_KEY;
 process.env.SUPABASE_SERVICE_ROLE_KEY='fixture-only-plan-upload-signing-key';
 t.after(()=>{
  if(previousKey===undefined)delete process.env.SUPABASE_SERVICE_ROLE_KEY;
  else process.env.SUPABASE_SERVICE_ROLE_KEY=previousKey;
  delete db.storage;
 });
 const png=await require('sharp')({create:{width:600,height:424,channels:3,background:'#fff'}}).png().toBuffer();
 const imageHash=createHash('sha256').update(png).digest('hex');
 const staged=company+'/_pending/'+lineId+'.png';
 const source={...job,state:{...job.state,source:{kind:'pdf',hash},pdfNativePage:14,plan:{
  page:14,hash:imageHash,width:600,height:424,renderFrame:{sourceHash:hash,page:14,width:2384,height:1684,rotation:270},
 }}};
 reset({link:{job_id:jobId,quote_id:quoteId,company_id:company,user_id:userId},planFiles:[],
  planObjects:new Map([[staged,new Blob([png],{type:'image/png'})]])});
 db.storage={from:()=>({
  download:async path=>ok(state.planObjects.get(path)),
  upload:async(path,bytes,{contentType})=>{state.planObjects.set(path,new Blob([bytes],{type:contentType}));return ok(null);},
  remove:async paths=>{for(const path of paths)state.planObjects.delete(path);return ok(null);},
 })};
 const receipt=signHmacToken({
  purpose:'intelligence-plan-v1',companyId:company,userId,quoteId,jobId,revision:job.revision,
  sourceHash:hash,page:14,hash:imageHash,size:png.length,path:staged,exp:Date.now()+60000,nonce:lineId,
 },'SUPABASE_SERVICE_ROLE_KEY');
 const result=await commitNativeWorkspacePlanImageUpload(access,source,{quoteId,receipt,page:14,hash:imageHash,fileName:'rendered.png'});
 const retained=result.drawingRetention.planImage;
 assert.equal(retained.status,'verified');
 assert.equal(retained.fileId,lineId);
 assert.ok(retained.storagePath.startsWith(company+'/'+quoteId+'/intelligence-plan-p14-'));
 assert.ok(state.planObjects.has(retained.storagePath));
 assert.equal(state.planObjects.has(staged),false);
});
