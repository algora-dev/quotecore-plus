// Run against an embedded Postgres with QC_PGLITE_PATH set to @electric-sql/pglite.
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {readFileSync}=require('node:fs');
const path=require('node:path');
const root=path.resolve(__dirname,'../..');
const postgres=process.env.QC_PGLITE_PATH;
const read=file=>readFileSync(path.join(root,file),'utf8');

test('Takeoff seed and native saves preserve existing work, edited marks and deletions',{skip:!postgres},async()=>{
 const {PGlite}=require(postgres);
 const db=new PGlite();
 try{
  await db.exec(`
   CREATE ROLE anon;
   CREATE ROLE authenticated;
   CREATE ROLE service_role;
   CREATE SCHEMA auth;
   CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql AS
     $$ SELECT nullif(current_setting('test.user_id',true),'')::uuid $$;
   CREATE TABLE public.users(id uuid PRIMARY KEY,company_id uuid);
   CREATE TABLE public.intelligence_owner_jobs(id uuid PRIMARY KEY,company_id uuid,user_id uuid,revision integer);
   CREATE TABLE public.intelligence_native_workspaces(job_id uuid PRIMARY KEY,company_id uuid,user_id uuid,quote_id uuid,context_revision integer,context jsonb);
   CREATE TABLE public.quotes(id uuid PRIMARY KEY,company_id uuid,created_by_user_id uuid,status text,acceptance_token text,trade text,
     takeoff_canvas_path text,takeoff_lines_path text,takeoff_canvas_url text,takeoff_lines_url text);
   CREATE TABLE public.quote_files(id uuid PRIMARY KEY,company_id uuid,quote_id uuid,file_type text,mime_type text,storage_path text);
   CREATE TABLE public.takeoff_sessions(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),quote_id uuid UNIQUE,version integer DEFAULT 0);
   CREATE TABLE public.takeoff_pages(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),quote_id uuid,session_id uuid,page_order integer,page_name text,
     image_storage_path text,scale_calibration jsonb,calibration_metadata jsonb,ai_scan_result jsonb,image_revision text,UNIQUE(quote_id,page_order));
   CREATE TABLE public.quote_takeoff_measurements(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),company_id uuid,quote_id uuid,
     page_id uuid,component_library_id uuid,quote_roof_area_id uuid,measurement_type text,measurement_unit text,measurement_value numeric,
     canvas_points jsonb,is_visible boolean);
   CREATE TABLE public.quote_roof_areas(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),quote_id uuid,label text,sort_order int,
     calc_pitch_degrees numeric,computed_sqm numeric,final_value_sqm numeric);
   CREATE TABLE public.quote_roof_area_entries(quote_roof_area_id uuid,width_m numeric,length_m numeric,sqm numeric,sort_order int,source text,page_id uuid,pitch_degrees numeric);
   CREATE TABLE public.quote_components(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),quote_id uuid,quote_roof_area_id uuid,measurement_import_line_id uuid);
   CREATE TABLE public.quote_measurement_imports(id uuid PRIMARY KEY,quote_id uuid,company_id uuid,user_id uuid,source_name text);
   CREATE TABLE public.quote_measurement_import_lines(id uuid PRIMARY KEY,import_id uuid,component_id uuid,status text);
   CREATE TABLE public.quote_component_entries(id uuid PRIMARY KEY);
  `);
  await db.exec(read('supabase/migrations/20260708160000_rpc_v8_entry_inputs.sql'));
  await db.exec(read('supabase/migrations/20261216185000_intelligence_takeoff_canvas.sql'));
  const id=n=>`00000000-0000-4000-8000-${String(n).padStart(12,'0')}`;
  const [company,owner,job,quote,file,other]=[1,2,3,4,5,6].map(id);
  const receipt={sourceHash:'a'.repeat(64),page:3,imageHash:'b'.repeat(64),jobRevision:7};
  await db.query('insert into users values ($1,$2),($3,$2)',[owner,company,other]);
  await db.query('insert into intelligence_owner_jobs values ($1,$2,$3,7)',[job,company,owner]);
  await db.query("insert into quotes (id,company_id,created_by_user_id,status,trade) values ($1,$2,$3,'draft','roofing')",[quote,company,owner]);
  await db.query('insert into intelligence_native_workspaces values ($1,$2,$3,$4,7,$5)',[job,company,owner,quote,{planSelection:receipt}]);
  const imagePath=`${company}/${quote}/intelligence-plan-p3-${receipt.sourceHash}-${receipt.imageHash}.png`;
  await db.query("insert into quote_files values ($1,$2,$3,'plan','image/png',$4)",[file,company,quote,imagePath]);
  const points=[{x:1,y:2},{x:3,y:4}];
  const edgeEntry={origin:'intelligence-canvas-v1',source_geometry_id:'c'.repeat(64),intelligence_label:'Ridge'};
  const faceEntry={...edgeEntry,source_geometry_id:'d'.repeat(64),intelligence_label:'F1',intelligence_pitch:24,intelligence_pitch_pending:true};
  const seed={job_id:job,job_revision:7,user_id:owner,company_id:company,quote_id:quote,file_id:file,receipt,
   calibration:[{scale:.02,unit:'meters'}],calibration_metadata:{workingUnit:'meters'},
   marks:[{type:'line',entry:edgeEntry,points,value:4},{type:'area',entry:faceEntry,points:[...points,{x:3,y:2}],value:9}]};
  const seedCall=p=>db.query('select qc_seed_intelligence_takeoff($1) as result',[p]);
  const one=async(q,params)=>(await db.query(q,params)).rows[0];
  await assert.rejects(seedCall({...seed,receipt:{...receipt,imageHash:'e'.repeat(64)}}),/Matching Takeoff image/);
  await db.query('insert into takeoff_sessions(quote_id,version) values ($1,1)',[quote]);
  assert.equal((await seedCall(seed)).rows[0].result,'existing-takeoff');
  await db.query('update takeoff_sessions set version=0 where quote_id=$1',[quote]);
  const session=await one('select id from takeoff_sessions where quote_id=$1',[quote]);
  await db.query('insert into takeoff_pages(quote_id,session_id,page_order,image_storage_path) values ($1,$2,1,$3)',[quote,session.id,imagePath]);
  const area=id(18),item=id(17),importId=id(19),pricedLine=id(20);
  await db.query("insert into quote_roof_areas(id,quote_id,label) values ($1,$2,'Main Roof')",[area,quote]);
  await db.query('insert into quote_components values ($1,$2,$3,$4)',[item,quote,area,pricedLine]);
  assert.equal((await seedCall(seed)).rows[0].result,'existing-takeoff');
  await db.query('insert into quote_measurement_imports values ($1,$2,$3,$4,$5)',[importId,quote,company,owner,`Intelligence candidate ${'f'.repeat(64)} ${job} 7 scan`]);
  await db.query("insert into quote_measurement_import_lines values ($1,$2,$3,'imported')",[pricedLine,importId,item]);
  assert.equal((await seedCall(seed)).rows[0].result,'imported');
  assert.equal((await seedCall(seed)).rows[0].result,'already-imported');
  assert.deepEqual((await db.query('select id from quote_components')).rows,[{id:id(17)}]);
  const page=await one('select id,scale_calibration,intelligence_import from takeoff_pages');
  assert.deepEqual(page.intelligence_import,receipt);
  assert.equal(page.scale_calibration[0].scale,.02);
  const line={company_id:company,page_id:page.id,measurement_type:'line',measurement_unit:'meters',
    measurement_value:12,canvas_points:points,is_visible:true,entry_inputs:edgeEntry};
  const payload={current_page_id:page.id,session_version:1,measurements:[line]};
  const save=p=>db.query('select qc_save_intelligence_takeoff($1,$2)',[quote,p]);
  await db.query("select set_config('test.user_id',$1,false)",[other]);
  await assert.rejects(save(payload),/unavailable/);
  await db.query("select set_config('test.user_id',$1,false)",[owner]);
  const target=await one("insert into quote_roof_areas(quote_id,label) values ($1,'Manual area') returning id",[quote]);
  await save({...payload,target_roof_area_id:target.id,measurements:[]});
  assert.equal((await one('select count(*)::int n from quote_takeoff_measurements')).n,2);
  await save({...payload,target_roof_area_id:target.id,session_version:2});
  assert.equal((await one("select count(*)::int n from quote_takeoff_measurements where measurement_type='line'")).n,1);
  await save({...payload,session_version:3});
  assert.deepEqual((await db.query('select measurement_value::int v from quote_takeoff_measurements')).rows,[{v:12}]);
  await assert.rejects(save(payload),/STALE_TAKEOFF_VERSION/);
  assert.deepEqual((await db.query('select measurement_value::int v from quote_takeoff_measurements')).rows,[{v:12}]);
  await save({...payload,session_version:4,measurements:[]});
  assert.equal((await one('select count(*)::int n from quote_takeoff_measurements')).n,0);
  assert.equal((await seedCall(seed)).rows[0].result,'already-imported');
  assert.equal((await one('select count(*)::int n from quote_takeoff_measurements')).n,0);
 } finally {
  await db.close();
 }
});
