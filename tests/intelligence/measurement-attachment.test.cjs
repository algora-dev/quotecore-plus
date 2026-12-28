require('../../tools/billing-p2/ts-runtime.cjs');
const test=require('node:test'),assert=require('node:assert/strict'),Module=require('node:module');
const {readFileSync}=require('node:fs');
const uuid=n=>'00000000-0000-4000-8000-'+String(n).padStart(12,'0');
const scope={companyId:uuid(1),jobId:uuid(2),quoteId:uuid(3)},actorId=uuid(4),collection=uuid(5);
const packet={jobId:scope.jobId,actorId,revision:4,tasks:[]};
let admin,takeoffDb;
const original=Module._load;
Module._load=function(name,parent,main){
 if(name==='server-only')return {};
 if(name==='@/app/lib/supabase/admin')return {createAdminClient:()=>admin};
 if(name==='@/app/lib/supabase/server')return {createSupabaseServerClient:async()=>takeoffDb};
 if(name==='@/app/lib/demo/takeoff.server')return {assertDemoTakeoffQuote:async()=>null};
 if(name==='@/app/lib/demo/product-events')return {demoTakeoffSaved:()=>assert.fail('A rejected Takeoff save must not emit an event')};
 if(name==='../../actions'&&/takeoff[\\/]actions\.ts$/.test(parent?.filename??''))
  return {recalcAllQuoteComponents:()=>assert.fail('A rejected Takeoff save must not run recalculation')};
 return original.call(this,name,parent,main);
};
const {saveTakeoffMeasurements}=require('../../app/(auth)/[workspaceSlug]/quotes/[id]/takeoff/actions.ts');
const {attachDraftMeasurement}=require('../../app/lib/intelligence/owner-pilot/attach-measurement.server.ts');
const {compatibleMeasurementComponent,measurementComponentSnapshot}=require('../../app/lib/intelligence/owner-pilot/measurement-component.ts');
const {draftMeasurementPlan,editDraftMeasurement,readDraftView,measurementStore,transferredMeasurements}=require('../../app/lib/intelligence/owner-pilot/unassigned-measurements.server.ts');
const {draftOutletBalances,eligibleMeasurementRoof,syncMeasurementPlan}=require('../../app/lib/intelligence/owner-pilot/unassigned-measurements.ts');
const {appendScopeDecision}=require('../../app/lib/intelligence/roofing/requirements.ts');
const {initialState}=require('../../app/lib/intelligence/owner-pilot/core.ts');
const {scopeText}=require('../../app/lib/intelligence/roofing/intake-scope.ts');
const {defaultDrainageRule}=require('../../app/lib/intelligence/owner-pilot/drainage-rule.ts');
const {buildTakeoffCanvas}=require('../../app/lib/intelligence/owner-pilot/takeoff-canvas.ts');
const {buildRoofReview}=require('../../app/lib/intelligence/structured-geometry/roof-review-view.ts');
const {deriveDownpipeRuns}=require('../../app/lib/intelligence/structured-geometry/downpipe-review.ts');
const {derivePerimeterFeatures}=require('../../app/lib/intelligence/structured-geometry/roof-perimeter-features.ts');
const {pageOutletCount,savedOutletCount}=require('../../app/lib/intelligence/owner-pilot/takeoff-outlet-count.server.ts');
const {readIntelligenceTakeoff}=require('../../app/lib/intelligence/owner-pilot/takeoff-measurements.server.ts');
const {retainedSourceCalculation}=require('../../app/lib/pricing/source-measurement-recalc.ts');
Module._load=original;

function sourceJob(){
 const sourceHash='a'.repeat(64),imageHash='b'.repeat(64);
 const state=initialState('Saved roof',scopeText(['covering','drainage','fixings','labour'],''));
 const points=[{x:100,y:100},{x:350,y:100},{x:350,y:350},{x:100,y:350}];
 state.source={name:'Saved drawing.pdf',hash:sourceHash,bytes:1};
 state.plan={hash:imageHash,page:3,width:1000,height:800,bytes:1};
 state.calibration={points:points.slice(0,2),metres:5};
 state.scanCalibration={sourceHash,imageHash,page:3,status:'owner-confirmed',version:1,reason:'Retained calibration'};
 const scan={at:'2026-12-16T12:00:00Z',sourceHash,imageHash,requestId:'source',model:'fixture',usage:null,ruleVersions:[],
  geometry:{faces:[{name:'Main',pitch:30,points}],edges:[{kind:'gutter',points:points.slice(0,2)},{kind:'barge',points:points.slice(1,3)}],notes:[],dimension:null}};
 state.attempts=[{id:'completed',state:'completed',sourcePage:3,scan}];
 state.estimatingAgent={version:1,sourceHash,extraction:'image',mode:'agent',stage:'review',revision:4,page:3,group:null,receipts:[]};
 state.drainageRule={rule:{...defaultDrainageRule,storeyHeightM:3},origin:null};
 return {id:scope.jobId,revision:4,state};
}

const product={id:uuid(6),name:'Gutter',component_type:'main',measurement_type:'lineal',company_id:scope.companyId,collection_id:collection,
 is_active:true,is_system:false,pricing_setup_practice:false,default_material_rate:10,default_labour_rate:2,default_waste_type:'percent',
 default_waste_percent:10,default_waste_fixed:0,default_pitch_type:'rafter',pricing_strategy:'per_unit'};
const outlet={...product,id:uuid(7),name:'Outlet',measurement_type:'count',default_waste_type:'none',default_waste_percent:0};

// Only persistence is simulated. The signed-in actor, measurement plan,
// source checks, native pricing, scalar audit, views and UI use production code.
function setScope(job,requirement,applicability){
 const roof=eligibleMeasurementRoof(job);
 job.state.roofScopeHistory=appendScopeDecision(roof,job.state.roofScopeHistory??[],{
  requirement,applicability,approved:true,reason:'Scope test',fingerprint:roof.inputFingerprint,
 },actorId,job.revision,'2026-12-16T12:00:00Z');
}

function fixture(initialScopes={},job=sourceJob()){
 for(const [requirement,scope] of Object.entries(initialScopes))setScope(job,requirement,scope);
 const plan=draftMeasurementPlan(scope,job,packet);
 const quote={id:scope.quoteId,company_id:scope.companyId,created_by_user_id:actorId,currency:'NZD',trade:'roofing',
  status:'draft',entry_mode:'manual',measurement_system:'metric',component_collection_id:collection,tax_rate:15};
 const tables={quotes:[quote],component_library:[{...product},{...outlet}],quote_measurement_imports:[],takeoff_pages:[],quote_takeoff_measurements:[],
  intelligence_unassigned_measurements:plan.rows.map(row=>({...structuredClone(row),job_id:job.id})),quote_components:[],quote_component_entries:[]};
 const calls=[];
 const db={
  from(table){
   assert.ok(tables[table],table);
   let patch;const where=[],query={};
   const read=()=>tables[table].filter(r=>where.every(check=>check(r)));
   query.eq=(key,v)=>{where.push(r=>key==='entry_inputs->>version'?String(r.entry_inputs.version)===v:
    key==='entry_inputs->evidence->>requirement'?r.entry_inputs.evidence.requirement===v:r[key]===v);return query;};
   query.not=(key,op,v)=>{assert.equal(op,'is');where.push(r=>r[key]!==v);return query;};
   query.match=obj=>{for(const [k,v] of Object.entries(obj))query.eq(k,v);return query;};
   query.in=(key,ids)=>{where.push(r=>ids.includes(r[key]));return query;};
   for(const key of ['select','order','limit'])query[key]=()=>query;
   query.update=body=>{patch=body;return query;};
   query.insert=async rows=>{tables[table].push(...structuredClone(rows));return {error:null};};
   query.maybeSingle=query.single=async()=>{
    const row=read()[0];if(patch&&row)Object.assign(row,patch);return {data:structuredClone(row??null),error:null};
   };
   query.then=(resolve,reject)=>Promise.resolve({data:structuredClone(read()),error:null}).then(resolve,reject);
   return query;
  },
  async rpc(name,{p}){
   assert.equal(name,'qc_attach_intelligence_measurement');assert.equal(p.permission_revision,3);
   assert.deepEqual([p.company_id,p.quote_id,p.job_id,p.user_id,p.job_revision],[scope.companyId,scope.quoteId,job.id,actorId,job.revision]);
   calls.push(p);
   if(db.rpcError)return {error:db.rpcError,data:null};
   const row=tables.intelligence_unassigned_measurements.find(r=>r.id===p.measurement_id);
   if(db.fail||row.entry_inputs.version!==p.version)return {error:{code:'40001'},data:null};
   const {entry,library_id,...native}=p.native;
   assert.equal(entry.raw_value,row.measurement_value);assert.equal(p.source_geometry_id,row.source_geometry_id);
   tables.quote_components.push({...native,quote_id:scope.quoteId,component_library_id:library_id});
   tables.quote_component_entries.push({...entry,quote_component_id:native.id});
   row.entry_inputs.attachment={componentId:native.id,libraryId:library_id,version:p.version,confirmed:p.confirmed};
   row.entry_inputs.version++;
   return db.lostResponse?{error:{code:'network'},data:null}:{error:null,data:native.id};
  },
 };
 admin=db;
 const row=key=>tables.intelligence_unassigned_measurements.find(r=>r.entry_inputs.evidence.requirement===key);
 const body=(key='gutter',lib=product)=>({operation:'attach',revision:job.revision,measurementId:row(key).id,
  version:row(key).entry_inputs.version,value:row(key).measurement_value,libraryId:lib.id,confirmed:true,fingerprint:measurementComponentSnapshot(lib)});
 const attach=(request,check=async()=>{})=>attachDraftMeasurement(db,scope,actorId,job,packet,request,check,3);
 const view=async()=>(await readDraftView(db,scope,actorId,job,packet)).view;
 const sync=async()=>syncMeasurementPlan(draftMeasurementPlan(scope,job,packet,await transferredMeasurements(db,scope,actorId)),measurementStore(db,scope));
 return {job,db,quote,tables,calls,row,view,body,attach,sync};
}

function seedOutletPositions({job,tables}){
 const s=job.state;
 const seed=buildTakeoffCanvas(s,{...s.plan,sourceHash:s.source.hash}),pageId=uuid(28);
 const receipt={sourceHash:s.source.hash,page:s.plan.page,outlets:seed.outlets};
 tables.takeoff_pages.push({id:pageId,quote_id:scope.quoteId,intelligence_import:receipt});
 tables.quote_takeoff_measurements=seed.marks.filter(m=>m.entry.intelligence_kind==='downpipe-outlet').map(m=>({
  page_id:pageId,company_id:scope.companyId,quote_id:scope.quoteId,component_library_id:null,measurement_type:m.type,
  measurement_unit:'meters',measurement_value:m.value,is_visible:true,canvas_points:m.points,entry_inputs:m.entry,
 }));
 return receipt;
}

test('two candidate points never double-price a four-outlet run count or replace an edited native product',async()=>{
 const job=sourceJob(),s=job.state;
 const geometry=s.attempts[0].scan.geometry;
 geometry.edges.push({kind:'gutter',points:geometry.faces[0].points.slice(2)});
 const view=buildRoofReview(s),runs=deriveDownpipeRuns(view,derivePerimeterFeatures(view),s.drainageRule.rule,[]);
 assert.equal(runs.length,2);
 s.downpipeDrafts=runs.map((run,i)=>({runId:run.id,binding:run.binding,count:i?1:3,dropM:3}));
 const app=fixture({},job),receipt=seedOutletPositions(app);
 const {db,tables,body,attach,row,sync}=app;
 const source=row('downpipe:outlets'),request=body('downpipe:outlets',outlet);
 const takeoff=await readIntelligenceTakeoff(db,scope.quoteId,scope.companyId);
 assert.equal(takeoff.outletPages[0].balance.unlocated,2);
 assert.equal(takeoff.quantities.length,0);
 assert.equal(request.value,4);
 const first=tables.quote_takeoff_measurements[0];
 first.component_library_id=outlet.id;
 await assert.rejects(attach(request),/Outlet markers already/);
 assert.equal(tables.quote_components.length,0);
 first.component_library_id=null;
 db.rpcError={code:'40001',message:'attach_outlet_takeoff_conflict'};
 await assert.rejects(attach(request),error=>error.message===
  'Outlet markers already have a product in Digital Takeoff. Remove those assignments before pricing the full count.');
 assert.equal(tables.quote_components.length,0);
 delete db.rpcError;
 await attach(request);
 await attach(request);
 assert.equal(tables.quote_components.length,1);
 assert.equal(tables.quote_components[0].final_quantity,4);
 assert.equal(tables.quote_component_entries.length,1);
 assert.equal(tables.quote_component_entries[0].raw_value,4);
 const saved=await savedOutletCount(db,scope.quoteId);
 assert.equal(pageOutletCount(receipt,saved).attached,true);
 assert.equal(pageOutletCount({...receipt,outlets:undefined},saved).total,4);
 assert.equal(pageOutletCount({...receipt,page:9,outlets:undefined},saved),undefined);
 tables.quote_components[0].final_quantity=6;
 await sync();
 assert.equal(tables.quote_components[0].final_quantity,6);
 assert.equal(source.measurement_value,4);
 tables.quote_components.length=0;
 assert.equal((await savedOutletCount(db,scope.quoteId)).attached,false);
});

test('Takeoff surfaces an outlet conflict committed after its precheck',async()=>{
 const app=fixture();
 seedOutletPositions(app);
 const {db,tables}=app;
 takeoffDb=db;
 const pageId=tables.takeoff_pages[0].id,row=tables.quote_takeoff_measurements[0];
 let attempts=0;
 db.rpc=async (name,{p_payload})=>{
  assert.equal(name,'qc_save_intelligence_takeoff');
  assert.equal(p_payload.measurements[0].component_library_id,outlet.id);
  attempts++;
  return {error:{code:'40001',message:'takeoff_outlet_count_conflict'}};
 };
 const result=await saveTakeoffMeasurements(scope.quoteId,[{componentId:outlet.id,type:'point',value:1,
  visible:true,pageId,points:row.canvas_points,entryInputs:row.entry_inputs}],'meters',undefined,undefined,pageId,1);
 assert.deepEqual(result,{success:false,error:'The outlet count is already priced in Quote Builder. Return outlet markers to Counts & markers before saving.'});
 assert.equal(attempts,1);
});

test('attached quantities show changed and held evidence while preserving the priced item',async()=>{
 const {job,tables,body,attach,view}=fixture();
 await attach(body());
 tables.quote_components[0].final_quantity=7;
 const saved=structuredClone(tables.quote_components);
 assert.equal((await view()).rows.find(row=>row.label==='Spouting')?.sourceNeedsReview,undefined);
 job.state.calibration.metres=10;
 job.state.scanCalibration.version++;
 const find=async()=>(await view()).rows.find(row=>row.status==='reviewed');
 const changed=await find();
 assert.equal(changed.sourceNeedsReview,true);
 assert.equal(changed.incoming.value,10);
 job.state.scanCalibration.status='provisional';
 const held=await find();
 assert.equal(held.sourceNeedsReview,true);
 assert.equal(held.incoming,undefined);
 assert.deepEqual(tables.quote_components,saved);
});

test('scalar attachment requires a matching active library product, exact quantity and explicit review',async()=>{
 const {tables,body,attach,calls,quote}=fixture();
 for(const [unit,mt] of [['m2','area'],['m','lineal'],['each','count']]){
  for(const measurement_type of ['area','lineal','count','fixed','quantity_by_spacing','multi_lineal_lxh']){
   assert.equal(compatibleMeasurementComponent(unit,{...product,measurement_type}),measurement_type===mt);
  }
 }
 for(const [key,lib] of [['gutter',product],['downpipe:outlets',outlet]]){
  for(const confirmed of [false,undefined,'true',1])await assert.rejects(attach({...body(key,lib),confirmed}),/Confirm the saved quantity/);
 }
 for(const override of [{libraryId:uuid(888)},{libraryId:outlet.id},{revision:3},{version:0},{value:6},{fingerprint:'stale'}]){
  await assert.rejects(attach({...body(),...override}));
 }
 for(const unsupported of [{is_active:false},{is_system:true},{pricing_setup_practice:true},{company_id:uuid(99)},
  {collection_id:uuid(99)},{measurement_type:'area'},{sold_by:'lineal'},{units_per_area_enabled:true},{cover_width_mm:900}]){
  tables.component_library[0]={...product,...unsupported};
  await assert.rejects(attach(body('gutter',tables.component_library[0])));
 }
 tables.component_library[0]={...product};
 await assert.rejects(attach(body(),async()=>{throw Error('Access revoked');}),/Access revoked/);
 quote.acceptance_token='shared';await assert.rejects(attach(body()));
 assert.equal(calls.length,0);assert.equal(tables.quote_components.length,0);
});

test('excluded rows reject editing and attachment and keep manual edits through scope transitions',async()=>{
 const h=fixture();
 const {job,db,calls,tables,row,view,body,attach,sync}=h;
 const record=async()=>(await view()).rows.find(r=>r.id===row('gutter').id);
 const edit=change=>editDraftMeasurement(db,scope,actorId,job,packet,change,async()=>{});
 await edit({...body('gutter'),operation:'edit',value:5.25});
 for(const chosen of ['excluded','unknown','applicable']){
  setScope(job,'gutter',chosen);
  const pending=await record();
  assert.equal(pending.status,'changed');
  assert.deepEqual([pending.incoming.scope,pending.incoming.scopeOnly],[chosen,true]);
  await sync();await sync();
  assert.equal(row('gutter').measurement_value,5.25);
  await assert.rejects(attach(body('gutter')),/current drawing|excluded from the quote/);
  await edit({...body('gutter'),operation:'accept',fingerprint:pending.incoming.fingerprint});
  assert.equal((await record()).scope,chosen);
  assert.equal(row('gutter').entry_inputs.edited,true);
  assert.equal(row('gutter').measurement_value,5.25);
  if(chosen==='excluded'){
   await assert.rejects(edit({...body('gutter'),operation:'edit',value:6}),/Restore this item/);
   await assert.rejects(attach(body('gutter')),/excluded from the quote/);
   assert.equal(calls.length,0);assert.deepEqual(tables.quote_components,[]);
  }
 }
 await assert.rejects(attach({...body('gutter'),confirmed:false}),/Confirm the saved quantity/);
 assert.ok(await attach(body('gutter')));
 setScope(job,'gutter','excluded');
 assert.equal((await record()).status,'reviewed');
 assert.equal(tables.quote_components.length,1);
});

test('physical quantities with unknown scope still need confirmation; held reference areas cannot be priced',async()=>{
 const {body,attach,tables,row,view}=fixture();
 const area={...product,id:uuid(8),name:'Roof covering',measurement_type:'area',default_waste_type:'none',default_waste_percent:0};
 tables.component_library.push(area);
 const record=(await view()).rows.find(r=>r.id===row('covering').id);
 assert.deepEqual([record.reviewStatus,record.scope],['confirmed','unknown']);
 await assert.rejects(attach({...body('covering',area),confirmed:false}),/Confirm the saved quantity/);
 for(const key of ['fixings','labour'])await assert.rejects(attach(body(key,area)),/Review this measurement/);
 const {component}=await attach(body('covering',area));
 assert.equal(component.final_quantity,record.value);
 assert.equal(component.measurement_type,'area');
 assert.equal(component.pitch_type,'none');
});

test('native pricing, manual edits and reviewed receipts survive lost replies, reopen, retries and re-sync',async()=>{
 const {db,job,row,body,attach,tables,view,sync}=fixture();
 const old=body();
 await editDraftMeasurement(db,scope,actorId,job,packet,{...old,operation:'edit',value:7.25},async()=>{});
 await assert.rejects(attach(old));
 const request=body();
 db.fail=true;await assert.rejects(attach(request));db.fail=false;
 assert.equal(row('gutter').entry_inputs.attachment,undefined);
 db.lostResponse=true;
 const {component,entries}=await attach(request);
 assert.deepEqual([component.final_quantity,component.material_cost,component.labour_cost],[7.975,79.75,15.95]);
 assert.equal(entries[0].raw_value,7.25);assert.equal(entries[0].value_after_waste,7.975);
 assert.equal(component.pitch_type,'none');assert.equal(component.calc_audit.sourceMeasurementVersion,undefined);
 assert.equal(retainedSourceCalculation(component,entries,null),null);
 assert.equal((await view()).rows.find(r=>r.id===request.measurementId).status,'reviewed');
 await assert.rejects(editDraftMeasurement(db,scope,actorId,job,packet,{...request,operation:'edit',version:3,value:1},async()=>{}));
 const n=tables.intelligence_unassigned_measurements.length;
 tables.quote_components[0].final_quantity=11;
 tables.quote_components[0].calc_audit={source:'recalc'};
 tables.quote_component_entries[0].value_after_waste=11;
 await sync();await sync();
 const replay=await attach(request);
 assert.equal(replay.component.final_quantity,11);assert.equal(replay.entries[0].value_after_waste,11);
 assert.equal(tables.quote_components.length,1);assert.equal(tables.quote_component_entries.length,1);
 assert.equal(tables.intelligence_unassigned_measurements.length,n);assert.equal(row('gutter').measurement_value,7.25);
 tables.quote_components.length=0;tables.quote_component_entries.length=0;
 assert.equal((await view()).rows.find(r=>r.id===request.measurementId).status,'current');
 await assert.rejects(attach(request)); // a late replay cannot resurrect a deleted line
});

test('concurrent confirms add one whole-count line; native pack pricing retains physical length',async()=>{
 const {tables,attach,body}=fixture();
 const request=body('downpipe:outlets',outlet);
 const [first,replay]=await Promise.all([attach(request),attach(request)]);
 assert.equal(first.component.id,replay.component.id);assert.equal(first.component.final_quantity,1);
 assert.equal(tables.quote_components.length,1);assert.equal(tables.quote_component_entries.length,1);
 const pack=tables.component_library[0]={...product,pricing_strategy:'per_pack_length',pack_size:3,pack_price:25};
 const {component}=await attach(body('gutter',pack));
 assert.deepEqual([component.final_quantity,component.priced_quantity,component.material_cost,component.labour_cost],[5.5,2,50,11]);
});

test('proposed RPC serializes source, actor, price and native quote checks in one transaction',()=>{
 const sql=readFileSync('scripts/intelligence-pilot/attach-intelligence-measurement.proposed.sql','utf8');
 for(const guard of ['auth.role()','sa_v2_actor_context','permission_revision','pg_advisory_xact_lock','FOR UPDATE',
  'job_revision','attach_workspace_changed','attach_quote_changed','attach_version_changed','source_geometry_id',
  'attach_review_required','is_active IS NOT FALSE','attach_library_changed','attach_existing_handoff','attach_storage_mismatch',
  'REVOKE ALL','TO service_role'])assert.ok(sql.includes(guard),guard);
 assert.match(sql,/INSERT INTO public\.quote_components\([\s\S]*INSERT INTO public\.quote_component_entries\([\s\S]*UPDATE public\.intelligence_unassigned_measurements/);
 assert.doesNotMatch(sql,/UPDATE public\.takeoff_sessions|DELETE FROM|UPDATE public\.quote_components/);
});

test('the builder updates its live native rows and totals, while the customer viewer has no write controls',async t=>{
 const {JSDOM}=require('jsdom');
 const dom=new JSDOM('<div id="root"></div>',{url:'https://local.test/',pretendToBeVisual:true});
 const {window}=dom;
 const job=sourceJob(),sourceView=buildRoofReview(job.state);
 const [gutterRun]=deriveDownpipeRuns(sourceView,derivePerimeterFeatures(sourceView),job.state.drainageRule.rule,[]);
 job.state.downpipeDrafts=[{runId:gutterRun.id,binding:gutterRun.binding,count:3,dropM:3}];
 const app=fixture({outlets:'excluded',barge:'excluded'},job);
 seedOutletPositions(app);
 setScope(app.job,'barge','unknown');
 const {tables,quote}=app;
 const calls=[];
 const globals={window,document:window.document,IS_REACT_ACT_ENVIRONMENT:true,
  fetch:async(url,options)=>{
   const body=JSON.parse(options.body);calls.push(body);
   assert.equal(url,'/api/intelligence-owner');assert.equal(body.action,'native-workspace-measurements');
   assert.equal(body.id,scope.jobId);assert.equal(body.quoteId,scope.quoteId);
   const response={};
   if(body.operation==='attach')response.attachment=await app.attach(body);
   else if(body.operation==='sync')await app.sync();
   else assert.equal(body.operation,'read');
   const {view,stored,plan}=await readDraftView(app.db,scope,actorId,app.job,packet);
   const takeoff=await readIntelligenceTakeoff(app.db,scope.quoteId,scope.companyId);
   response.measurements={...view,takeoffOutlets:draftOutletBalances(stored,plan,takeoff.outletPages)};
   return {ok:true,json:async()=>response};
  }};
 const prior=Object.getOwnPropertyDescriptors(globalThis);Object.assign(globalThis,globals);
 const css=require.extensions['.css'];require.extensions['.css']=()=>{};
 const {createElement,act}=require('react');
 const {createRoot}=require('react-dom/client');
 const root=createRoot(document.querySelector('#root'));
 t.after(async()=>{
  await act(async()=>root.unmount());
  Module._load=original;
  if(css)require.extensions['.css']=css;else delete require.extensions['.css'];
  for(const key of Object.keys(globals)){
   if(prior[key])Object.defineProperty(globalThis,key,prior[key]);else delete globalThis[key];
  }
  window.close();
 });
 // Stub unrelated server actions and pickers, never the panel, builder,
 // native pricing, component/entry state or rendered Review table.
 Module._load=function(name,parent,main){
  if(parent?.filename.endsWith('quote-builder.tsx')){
   if(name==='next/link')return 'a';
   if(name==='../actions')return {};
   if(name.endsWith('/ScrollIndicator'))return {ScrollIndicator:({children})=>children};
   if(name.endsWith('/useQcFeedback'))return {useQcFeedback:()=>({feedback:null})};
   const leaf=name.split('/').at(-1);
   if(['QuoteNameEditor','ConfirmQuoteButton','CurrencySelector','FilesManager','ConfirmModal','CreateSmartComponentModal',
      'RoofAreaCard','ExpandableComponent','AddFromLibrary','ComponentReplacement','GuidedQuoteSetup'].includes(leaf))return {[leaf]:()=>null};
  }
  return original.call(this,name,parent,main);
 };
 const {QuoteBuilder}=require('../../app/(auth)/[workspaceSlug]/quotes/[id]/quote-builder.tsx');
 const {UnassignedMeasurements}=require('../../app/components/intelligence/UnassignedMeasurements.tsx');
 Module._load=original;
 const source={jobId:scope.jobId,sources:[],sourceReview:'Retained source'};
 const existing={id:uuid(22),name:'Existing extra',component_type:'extra',measurement_type:'count',final_quantity:1,
  quote_roof_area_id:null,material_cost:20,labour_cost:5};
 const picker=[...tables.component_library,{...product,id:uuid(99),name:'Inactive',is_active:false}];
 const builder=areas=>createElement(QuoteBuilder,{quote,workspaceSlug:'workspace',companyDefaultCurrency:'NZD',
  intelligenceSource:source,initialRoofAreas:areas,initialRoofAreaEntries:{},initialComponents:[existing],initialEntries:{},
  libraryComponents:picker,supportingFiles:[]});
 const click=element=>act(async()=>{assert.ok(element,'Missing button');element.click();});
 const get=selector=>document.querySelector(selector);
 const button=(panel,text)=>[...panel.querySelectorAll('button')].find(b=>b.textContent.startsWith(text));
 const total=()=>get('.qb-review-totals div:last-child span:last-child').textContent;
 const lines=()=>[...document.querySelectorAll('.qb-review-table tbody tr')];
 const openReview=async()=>{
  await click(get('.qb-guided-stage-nav button:last-child'));
  assert.equal(get('details').open,true);
 };
 await act(async()=>root.render(builder([])));
 await openReview();
 assert.equal(total(),'$28.75');
 const excluded=[...document.querySelectorAll('article')].find(r=>r.querySelector('strong').textContent.startsWith('Downpipe outlets'));
 assert.match(excluded.textContent,/3 total · 0 placed · 1 candidate marker · 2 unlocated/);
 assert.match(excluded.textContent,/Excluded from quote/);
 assert.equal(excluded.querySelector('button,input,select'),null);
 assert.match(document.body.textContent,/Reference only \(excluded from quote\)/);
 const restored=[...document.querySelectorAll('article')].find(r=>r.querySelector('strong').textContent.startsWith('Barge'));
 assert.match(restored.textContent,/Scope changed to Restored for review/);
 assert.ok(button(restored,'Apply current scope'));
 assert.equal(lines().filter(r=>r.textContent.includes('Existing extra')).length,1);
 await click(button(document,'Sync measurements'));
 const gutter=[...document.querySelectorAll('article')].find(r=>r.querySelector('strong').textContent.startsWith('Gutter'));
 await click(button(gutter,'Review and attach'));
 const select=gutter.querySelector('select');
 assert.deepEqual([...select.options].map(o=>o.value),['',product.id]);
 await act(async()=>{select.value=product.id;select.dispatchEvent(new window.Event('change',{bubbles:true}));});
 assert.equal(button(gutter,'Attach').disabled,true);
 assert.equal(total(),'$28.75');
 await click(gutter.querySelector('input[type=checkbox]'));
 await click(button(gutter,'Attach'));
 assert.deepEqual(calls.map(c=>c.operation),['read','sync','attach']);
 assert.equal(calls.at(-1).confirmed,true);assert.equal(calls.at(-1).value,5);
 assert.match(gutter.textContent,/Reviewed/);assert.equal(button(gutter,'Review and attach'),undefined);
 assert.equal(total(),'$104.65');
 const line=lines().find(r=>r.textContent.includes('Gutter'));
 assert.equal(line.cells[1].lastChild.textContent,'1');
 assert.equal(line.cells[3].lastChild.textContent,'$55.00');
 assert.equal(line.cells[4].lastChild.textContent,'$11.00');

 await act(async()=>root.render(createElement(UnassignedMeasurements,{...source,quoteId:scope.quoteId})));
 assert.equal(get('details').open,false);
 assert.match(document.body.textContent,/Reviewed/);
 assert.equal(get('button,select,input'),null);
 assert.equal(calls.at(-1).operation,'read');

 // A whole-job measurement is visible even on quotes with work areas.
 const area={id:uuid(33),label:'Roof',computed_sqm:9,is_locked:true};
 const reopened=builder([area]);
 await act(async()=>root.render(createElement(QuoteBuilder,{...reopened.props,
  initialComponents:[existing,...tables.quote_components],initialEntries:{[app.row('gutter').id]:tables.quote_component_entries}})));
 await openReview();
 assert.equal(total(),'$104.65');
 assert.equal(lines().filter(r=>r.textContent.includes('Gutter')).length,1);
 assert.equal(calls.filter(c=>c.operation==='attach').length,1);

 for(const [target,label] of [['applicable','Included in quote'],['excluded','Excluded from quote']]){
  setScope(app.job,'barge',target);
  await act(async()=>root.render(createElement(UnassignedMeasurements,{
   key:target,...source,quoteId:scope.quoteId,builder:{library:picker,currency:'NZD',disabled:false,onComponentAttached:assert.fail},
  })));
  const changed=[...document.querySelectorAll('article')].find(r=>r.querySelector('strong').textContent.startsWith('Barge'));
  assert.ok(changed.textContent.includes('Scope changed to '+label));
  assert.ok(button(changed,'Apply current scope'));
  const row=(await app.view()).rows.find(r=>r.id===app.row('barge').id);
  await editDraftMeasurement(app.db,scope,actorId,app.job,packet,{
   operation:'accept',measurementId:row.id,version:row.version,fingerprint:row.incoming.fingerprint,
  },async()=>{});
 }
 assert.equal(calls.filter(c=>c.operation==='attach').length,1);
});

// The optional database exercise uses only the existing disposable synthetic
// schema and the proposed function in a fresh, in-memory PostgreSQL instance.
test('PostgreSQL rejects stale or partial attachments, preserves native edits and commits each source once',
 {skip:!process.env.QC_PGLITE_PATH},async()=>{
 const {PGlite}=require(process.env.QC_PGLITE_PATH);
 const db=new PGlite();
 const read=name=>readFileSync(name,'utf8');
 const one=async(sql,args=[])=> (await db.query(sql,args)).rows[0];
 const invoke=async p=>(await one('select public.qc_attach_intelligence_measurement($1) as id',[p])).id;
 try{
  await db.exec(read('tests/intelligence/reviewed-roof-handoff-db/bootstrap.sql'));
  await db.exec(read('tests/intelligence/source-measurement-handoff-db/extend-synthetic-schema.sql'));
  await db.exec(`
   SET request.jwt.claim.role='service_role';
   ALTER TABLE public.component_library
    ADD COLUMN name text,ADD COLUMN component_type public.component_type,ADD COLUMN measurement_type public.measurement_type,
    ADD COLUMN default_material_rate numeric(18,4),ADD COLUMN default_labour_rate numeric(18,4),ADD COLUMN default_waste_type public.waste_type,
    ADD COLUMN default_waste_percent numeric(18,4),ADD COLUMN default_waste_fixed numeric(18,4),ADD COLUMN default_pitch_type public.pitch_type,
    ADD COLUMN pricing_strategy text,ADD COLUMN is_system boolean,ADD COLUMN sold_by text,ADD COLUMN units_per_area_enabled boolean,
    ADD COLUMN pack_price numeric(18,4),ADD COLUMN pack_size numeric(18,4),ADD COLUMN pack_coverage_m2 numeric(18,4),
    ADD COLUMN created_at timestamptz,ADD COLUMN updated_at timestamptz;
   ALTER TABLE public.quote_components ADD COLUMN measurement_import_line_id uuid;
   CREATE TABLE public.intelligence_native_workspaces(company_id uuid,job_id uuid PRIMARY KEY,user_id uuid,quote_id uuid UNIQUE);
   CREATE TABLE public.intelligence_unassigned_measurements(id uuid PRIMARY KEY,company_id uuid,job_id uuid,quote_id uuid,
    measurement_value numeric CHECK (measurement_value>0 AND measurement_value=round(measurement_value,4)),
    source_geometry_id text,entry_inputs jsonb,updated_at timestamptz DEFAULT now());
   CREATE TABLE public.quote_measurement_imports(id uuid PRIMARY KEY,company_id uuid,quote_id uuid,source_name text);
   CREATE TABLE public.quote_measurement_import_lines(id uuid PRIMARY KEY,import_id uuid,status text,component_id uuid,source_excerpt text);
  `);
  await db.exec(read('scripts/intelligence-pilot/attach-intelligence-measurement.proposed.sql'));
  await db.exec(read('scripts/intelligence-pilot/attach-intelligence-measurement-excluded-scope.proposed.sql'));
  const {companyId,quoteId,jobId}=scope;
  await db.query("INSERT INTO public.companies VALUES ($1,'NZD')",[companyId]);
  await db.query("INSERT INTO auth.users VALUES ($1)",[actorId]);
  await db.query("INSERT INTO public.users VALUES ($1,$2,'owner')",[actorId,companyId]);
  await db.query("INSERT INTO public.assistant_section_permissions VALUES ($1,3,$2)",[companyId,{draft_quotes:'edit',components:'edit'}]);
  await db.query("INSERT INTO public.component_collections VALUES ($1,$2,'Main','NZD',true)",[collection,companyId]);
  await db.query("INSERT INTO public.quotes VALUES ($1,$2,$3,'draft','manual','metric','roofing','NZD',$4)",[quoteId,companyId,actorId,collection]);
  await db.query("INSERT INTO public.intelligence_owner_jobs VALUES ($1,$2,$3,4,'{}')",[jobId,companyId,actorId]);
  await db.query("INSERT INTO public.intelligence_native_workspaces VALUES ($1,$2,$3,$4)",[companyId,jobId,actorId,quoteId]);
  const at='2026-12-16T12:00:00.123Z';
  const withMetadata=lib=>({...lib,created_at:at,updated_at:at});
  const h=fixture(),area=withMetadata({...product,id:uuid(15),measurement_type:'area',name:'Covering'});
  const linear=withMetadata(product),outletProduct=withMetadata(outlet);
  h.tables.component_library=[linear,outletProduct,area];
  const requests=[];
  for(const [key,lib] of [['gutter',linear],['downpipe:outlets',outletProduct],['covering',area]]){
   const row=h.row(key);
   await db.query('INSERT INTO public.component_library SELECT * FROM jsonb_populate_record(NULL::public.component_library,$1)',[lib]);
   await db.query('INSERT INTO public.intelligence_unassigned_measurements VALUES ($1,$2,$3,$4,$5,$6,$7)',
    [row.id,companyId,jobId,quoteId,row.measurement_value,row.source_geometry_id,row.entry_inputs]);
   await h.attach(h.body(key,lib));
   requests.push(h.calls.at(-1));
   const stored=await one('SELECT updated_at::text AS timestamp, default_material_rate::text AS rate FROM public.component_library WHERE id=$1',[lib.id]);
   assert.notEqual(stored.timestamp,lib.updated_at);
   assert.equal(stored.rate,'10.0000');
   assert.equal(typeof lib.default_material_rate,'number');
  }
  const [p,count,surface]=requests;
  const changeScope=scope=>db.query("update public.intelligence_unassigned_measurements set entry_inputs=jsonb_set(entry_inputs, '{evidence,scope}', to_jsonb($1::text)) where id=$2",[scope,p.measurement_id]);
  await changeScope('excluded');
  await assert.rejects(invoke({...p,confirmed:true}),/attach_review_required/);
  assert.equal((await one('select count(*)::int as n from public.quote_components')).n,0);
  await changeScope('unknown');
  for(const role of ['anon','authenticated']){
   await db.exec('SET ROLE '+role);
   await assert.rejects(invoke(p),err=>err.code==='42501');await db.exec('RESET ROLE');
  }
  for(const candidate of requests)await assert.rejects(invoke({...candidate,confirmed:false}),/attach_review_required/);
  for(const [bad,pattern] of [[{permission_revision:2},/attach_permissions_changed/],[{user_id:uuid(99)},/attach_access_changed/],
    [{job_revision:5},/attach_job_changed/],[{quote_id:uuid(99)},/attach_workspace_changed/],[{value:5.1},/attach_value_changed/],
    [{version:2},/attach_version_changed/],[{library:{...p.library,default_material_rate:1}},/attach_library_changed/],
    [{native:{...p.native,library_id:count.library.id},library:count.library},/attach_library_changed/],
    [{native:{...p.native,material_cost:55.00001}},/attach_storage_mismatch/]]){
   await assert.rejects(invoke({...p,...bad}),pattern);
  }
  for(const [field,value] of Object.entries({
   default_material_rate:12,default_labour_rate:4,default_waste_type:'fixed',default_waste_percent:11,default_waste_fixed:2,
   pricing_strategy:'per_pack_length',pack_price:32,pack_size:3,pack_coverage_m2:7.5,
   quantity_display:'hidden',cover_width_mm:500,updated_at:'2026-12-16T12:00:00.124Z',
  }))await assert.rejects(invoke({...p,library:{...p.library,[field]:value}}),/attach_library_changed/,field);
  await db.exec("UPDATE public.quotes SET acceptance_token='already-sent'");
  await assert.rejects(invoke(p),/attach_quote_changed/);
  await db.exec('UPDATE public.quotes SET acceptance_token=NULL; UPDATE public.component_library SET is_active=false;');
  await assert.rejects(invoke(p),/attach_library_changed/);
  await db.exec('UPDATE public.component_library SET is_active=true');
  await db.query("INSERT INTO public.quote_measurement_imports VALUES ($1,$2,$3,'Intelligence candidate test')",[uuid(91),companyId,quoteId]);
  await db.query("INSERT INTO public.quote_measurement_import_lines VALUES ($1,$2,'selected',null,'')",[uuid(92),uuid(91)]);
  await assert.rejects(invoke(p),/attach_existing_handoff/);
  await db.exec("UPDATE public.quote_measurement_import_lines SET status='skipped'");
  // An entry failure after the product insert must roll the whole statement back.
  await db.query('INSERT INTO public.quote_component_entries(id) VALUES ($1)',[p.native.entry.id]);
  await assert.rejects(invoke(p),err=>err.code==='23505');
  await db.exec('DELETE FROM public.quote_component_entries WHERE quote_component_id IS NULL');
  assert.equal((await one('SELECT count(*)::int n FROM public.quote_components')).n,0);
  assert.equal((await one("SELECT count(*)::int n FROM public.intelligence_unassigned_measurements WHERE entry_inputs ? 'attachment'")).n,0);

  await db.exec('SET ROLE service_role');
  for(const request of requests){
   assert.equal(await invoke(request),request.measurement_id);
   assert.equal(await invoke(request),request.measurement_id);
  }
  await db.exec('RESET ROLE');
  assert.deepEqual((await db.query(`SELECT measurement_type,final_quantity::float8 AS quantity,material_cost::float8 AS material,
   labour_cost::float8 AS labour FROM public.quote_components ORDER BY sort_order`)).rows,requests.map(({native})=>({
    measurement_type:native.measurement_type,quantity:native.final_quantity,material:native.material_cost,labour:native.labour_cost,
   })));
  assert.equal((await one('SELECT count(*)::int n FROM public.quote_component_entries')).n,3);
  const saved=await one('SELECT entry_inputs FROM public.intelligence_unassigned_measurements WHERE id=$1',[p.measurement_id]);
  assert.equal(saved.entry_inputs.version,2);assert.equal(saved.entry_inputs.attachment.componentId,p.measurement_id);
  assert.equal(saved.entry_inputs.evidence.reviewStatus,'projected-only');
  await db.query('UPDATE public.quote_component_entries SET raw_value=8 WHERE quote_component_id=$1',[surface.measurement_id]);
  await invoke(surface);
  assert.equal((await one('SELECT raw_value::float8 v FROM public.quote_component_entries WHERE quote_component_id=$1',[surface.measurement_id])).v,8);
 }finally{await db.close();}
});
