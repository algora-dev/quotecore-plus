const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),ts=require('typescript'),Module=require('node:module');
const root=path.resolve(__dirname,'../..'),saved=Module._extensions['.ts'],resolve=Module._resolveFilename;
Module._extensions['.ts']=(m,f)=>{const r=ts.transpileModule(fs.readFileSync(f,'utf8'),{fileName:f,compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022},reportDiagnostics:true});assert.equal(r.diagnostics.filter(x=>x.category===ts.DiagnosticCategory.Error).length,0,f);m._compile(r.outputText,f);};
Module._resolveFilename=function(request,...args){return resolve.call(this,request.startsWith('@/')?path.join(root,request.slice(2)):request,...args);};
let cap,map,preview,snapshot,configure;try{
 cap=require('../../app/lib/billing/component-capacity.ts');
 ({nativePricingComponentFields:map}=require('../../app/lib/pricing-setup/component-payload.ts'));
 ({nativeComponentPreview:preview}=require('../../app/lib/intelligence/owner-pilot/bip-native-activation-preview.ts'));
 ({nativeSupplierDraftSnapshot:snapshot}=require('../../app/lib/pricing-setup/bip-native-preview.ts'));
 ({configuredNativeDraft:configure}=require('../../app/lib/intelligence/owner-pilot/bip-native-review.ts'));
}finally{Module._resolveFilename=resolve;if(saved)Module._extensions['.ts']=saved;else delete Module._extensions['.ts'];}
test('custom capacity exact total, legacy and uncapped grants; all capped boundary and batch cases',()=>{
 for(const limit of [15,20,30,50]){for(const used of [0,limit-1,limit,limit+1]){const c=cap.parseComponentCapacity({used,limit});assert.equal(cap.hasComponentCapacity(c),used<limit);assert.equal(cap.hasComponentCapacity(c,2),used+2<=limit);}}
 assert.equal(cap.hasComponentCapacity(cap.parseComponentCapacity({used:99999,limit:null}),999),true);
 for(const count of [0,-1,1.1,NaN,Infinity,'1'])assert.throws(()=>cap.hasComponentCapacity({used:0,limit:15},count));
});
test('malformed or failed capacity cannot be silently interpreted as unlimited',async()=>{
 for(const bad of [null,[],{}, {used:0}, {used:'0',limit:null},{used:-1,limit:null},{used:0,limit:0},{used:0,limit:'20'},{used:0,limit:1.1},{used:0,limit:2147483648}])assert.throws(()=>cap.parseComponentCapacity(bad));
 for(const error of [{message:'db error'},'not available'])await assert.rejects(cap.readComponentCapacity({rpc:async()=>({data:{used:0,limit:null},error})},'company'));
 await assert.rejects(cap.readComponentCapacity({rpc:async()=>{throw Error('lost response');}},'company'));
 assert.deepEqual(await cap.readComponentCapacity({rpc:async(name,args)=>{assert.equal(name,'custom_component_capacity');assert.deepEqual(args,{p_company_id:'company'});return{data:{used:14,limit:15},error:null};}},'company'),{used:14,limit:15});
});
const destination='00000000-0000-4000-8000-000000000040',candidate={sku:'SUP-001',product:'Metal roof sheet',unit:'ft²',rate:'3.0000',currency:'USD',tax:'exclusive',validFrom:'2000-01-01',validUntil:'2099-12-31'};
const stage={profileId:'profile',profileRevision:7,intent:{fingerprint:'f'.repeat(64)},currency:'USD',session:{id:'session',company_id:'company',user_id:'user'},draft:{id:'draft'}};
function setup(input=candidate){const source=snapshot(input).draft,draft=configure(source,{labourRate:'6.25',wasteKind:'percent',wastePercent:'10'});const approval={profile_id:'profile',profile_revision:7,company_id:'company',user_id:'user',session_id:'session',draft_id:'draft',review_digest:'a'.repeat(64),payload:{draft,destination:{id:destination,name:'Private'},holds:[],reviewDigest:'a'.repeat(64)}};return {draft,approval,fields:map(draft,destination)};}
test('ordinary native mapping preserves rate conversion, labour, waste, pitch and destination, with no private stage ID',()=>{
 const {draft,fields}=setup();assert.equal(fields.default_material_rate,32.2917);assert.equal(fields.default_labour_rate,6.25);assert.equal(fields.default_waste_percent,10);assert.equal(fields.default_pitch_type,draft.pitchType);assert.equal(fields.measurement_type,'area');assert.equal(fields.collection_id,destination);assert.equal(fields.eligible_for_orders,false);assert.equal(fields.pricing_setup_draft_id,undefined);assert.equal(fields.pricing_setup_practice,undefined);assert.equal(fields.company_id,undefined);assert.equal(fields.id,undefined);
});
test('shared native mapper retains ordinary starter practice metadata and pack behavior',()=>{
 const {draft}=setup();const practice=map({...draft,practicePricing:true,starterLibrarySlug:'roof',starterTemplateVersion:3,practiceReferenceCurrency:'USD',practicePriceSetId:'test',pricingStrategy:'per_pack_area',packPrice:100,packSize:12},destination);assert.equal(practice.pricing_setup_practice,true);assert.equal(practice.pricing_setup_template_slug,'roof');assert.equal(practice.pricing_setup_template_version,3);assert.equal(practice.pricing_setup_example_currency,'USD');assert.equal(practice.pricing_setup_price_set_id,'test');assert.equal(practice.pack_price,100);assert.equal(practice.pack_size,12);
});
test('read-only component projection digest is stable and changes with revision, review, currency or mapped fields; no authorization',()=>{
 const {approval,fields}=setup();const a=preview(stage,approval,fields);assert.equal(a.projectionDigest.length,64);assert.deepEqual(a,preview(stage,approval,{...fields}));assert.equal(a.commercialAuthorized,false);assert.equal(a.nativeWriteAuthorized,false);assert.notEqual(preview({...stage,profileRevision:8},{...approval,profile_revision:8},fields).projectionDigest,a.projectionDigest);assert.notEqual(preview({...stage,currency:'NZD'},approval,fields).projectionDigest,a.projectionDigest);assert.notEqual(preview(stage,{...approval,review_digest:'b'.repeat(64),payload:{...approval.payload,reviewDigest:'b'.repeat(64)}},fields).projectionDigest,a.projectionDigest);assert.notEqual(preview(stage,{...approval,payload:{...approval.payload,draft:{...approval.payload.draft,notes:'different'}}},{...fields,notes:'different'}).projectionDigest,a.projectionDigest);
});
test('projection rejects tampering with rates, identity, scope, orders, practice and stage id',()=>{
 const {approval,fields}=setup();for(const patch of [{default_material_rate:1},{default_labour_rate:1},{default_waste_percent:1},{sku:'wrong'},{notes:'wrong'},{quantity_spacing_m:1},{collection_id:'wrong'},{eligible_for_orders:true},{pricing_setup_draft_id:'draft'},{pricing_setup_practice:true},{id:'id'},{company_id:'company'}])assert.throws(()=>preview(stage,approval,{...fields,...patch}));
 for(const patch of [{company_id:'wrong'},{user_id:'wrong'},{profile_revision:6},{review_digest:'0'.repeat(64)},{payload:{...approval.payload,holds:['held']}},{payload:{...approval.payload,draft:{...approval.payload.draft,practicePricing:true}}}])assert.throws(()=>preview(stage,{...approval,...patch},fields));
});
test('source integration retires legacy writes and uses one custom DB contract, not an app-only count',()=>{
 const read=p=>fs.readFileSync(path.join(root,p),'utf8');const sql=read('supabase/migrations/20261201170000_custom_billing_only_component_capacity.sql');assert.match(sql,/component_limit_retired CHECK \(component_limit IS NULL\)/);assert.match(sql,/reconcile_company_component_limit[\s\S]*?SELECT 0::integer/);assert.match(sql,/FOR NO KEY UPDATE/);assert.match(sql,/AFTER INSERT OR UPDATE OF company_id/);assert.doesNotMatch(sql,/set_config\(|app\.bypass_component_cap/);assert.match(sql,/REVOKE ALL ON FUNCTION public\.custom_component_capacity\(uuid\) FROM PUBLIC, anon, authenticated/);
 const ordinary=read('app/(auth)/[workspaceSlug]/components/actions.ts');assert.match(ordinary,/await readComponentCapacity/);assert.doesNotMatch(ordinary,/resolution failure must not block creation/);assert.match(ordinary,/error\.code === 'P0010'/);
 assert.doesNotMatch(read('app/lib/billing/entitlements.ts'),/plan\.component_limit|rpc\('reconcile_company_component_limit'/);assert.doesNotMatch(read('app/admin/(dashboard)/settings/PlanManagementTab.tsx'),/component_limit/);assert.match(read('app/(auth)/[workspaceSlug]/supplier-directory/actions.ts'),/hasComponentCapacity\(capacity, toImport\.length\)/);
 assert.match(read('app/(auth)/[workspaceSlug]/pricing/assistant/actions.ts'),/nativePricingComponentFields\(d,targetCollectionId\)/);assert.match(read('app/lib/pricing-setup/bip-native-review.server.ts'),/nativePricingComponentFields\(draft,destinationId\)/);
});
