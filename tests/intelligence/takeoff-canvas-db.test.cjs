require('../../tools/billing-p2/ts-runtime.cjs');
// Run against an embedded Postgres with QC_PGLITE_PATH set to @electric-sql/pglite.
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {readFileSync}=require('node:fs');
const path=require('node:path'), Module=require('node:module');
const loadModule=Module._load;
Module._load=function(name,...args){return name==='server-only'?{}:loadModule.call(this,name,...args);};
const root=path.resolve(__dirname,'../..');
const postgres=process.env.QC_PGLITE_PATH;
const read=file=>readFileSync(path.join(root,file),'utf8');
// Run the Quote Builder reader against the same database used for the save.
const reader = db => ({from(table){
  const constraints=[],params=[];
  let columns='*',limit=1501;
  const param=value=>{params.push(value);return '$'+params.length;};
  const query={
    select(value){columns=value;return query;},
    eq(name,value){constraints.push(name+'='+param(value));return query;},
    not(name,operator,value){assert.equal(operator,'is'); assert.equal(value,null); constraints.push(name+' IS NOT NULL');return query;},
    in(name,values){constraints.push(name+' IN ('+values.map(param).join(',')+')');return query;},
    limit(value){limit=value;return query;},
    then(resolve,reject){
      const where=constraints.length?' WHERE '+constraints.join(' AND '):'';
      return db.query('SELECT '+columns+' FROM public.'+table+where+' LIMIT '+limit,params)
        .then(value=>resolve({data:value.rows,error:null}),reject);
    }
  };
  return query;
}});


async function install(db){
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
   CREATE TABLE public.quotes(id uuid PRIMARY KEY,company_id uuid,created_by_user_id uuid,status text,acceptance_token text,trade text,accepted_at timestamptz,declined_at timestamptz,withdrawn_at timestamptz,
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
}

test('Takeoff seed and native saves preserve existing work, edited marks and deletions',{skip:!postgres},async()=>{
 const {PGlite}=require(postgres);
 const {takeoffReceipt,compareTakeoffReceipt}=require('../../app/lib/intelligence/owner-pilot/takeoff-revisions.ts');
 const {initialState}=require('../../app/lib/intelligence/owner-pilot/core.ts');
 const db=new PGlite();
 try{
  await install(db);
  const id=n=>`00000000-0000-4000-8000-${String(n).padStart(12,'0')}`;
  const [company,owner,job,quote,file,other]=[1,2,3,4,5,6].map(id);
  const receipt={sourceHash:'a'.repeat(64),page:3,imageHash:'b'.repeat(64),jobRevision:7,width:900,height:600};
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
   calibration:[{id:'intelligence-source-scale',scale:.02,unit:'meters'}],calibration_metadata:{workingUnit:'meters'},
   marks:[{type:'line',entry:edgeEntry,points,value:4},{type:'area',entry:faceEntry,points:[...points,{x:3,y:2}],value:9}]};
  const project=(marks,jobRevision)=>takeoffReceipt(initialState('Roof','Review'),{...receipt,jobRevision},
   {method:'image-scan',marks,calibration:seed.calibration});
  seed.receipt=project(seed.marks,7);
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
  assert.deepEqual(page.intelligence_import,seed.receipt);
  assert.equal(compareTakeoffReceipt(page.intelligence_import,project(seed.marks,8),page.scale_calibration),'current');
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
  // The installed RPC checks image identity. A matching image response must
  // still be reconciled with the persisted measurement receipt by the app.
  await db.exec('update intelligence_owner_jobs set revision=8;update intelligence_native_workspaces set context_revision=8');
  const marks=[seed.marks[0],{...seed.marks[1],entry:{...faceEntry,intelligence_pitch_pending:false,intelligence_pitch:35}}];
  const revised={...seed,job_revision:8,marks,receipt:project(marks,8)};
  const snapshot=async()=>one('select version,scale_calibration,intelligence_import from takeoff_sessions cross join takeoff_pages');
  const before=await snapshot();
  assert.equal((await seedCall(revised)).rows[0].result,'already-imported');
  const after=await snapshot();
  assert.equal(compareTakeoffReceipt(after.intelligence_import,revised.receipt,after.scale_calibration),'geometry');
  assert.deepEqual(after,before);
  assert.equal((await one('select count(*)::int n from quote_takeoff_measurements')).n,0);
  assert.deepEqual((await db.query('select id from quote_components')).rows,[{id:item}]);
  await assert.rejects(seedCall(seed),/Saved Intelligence drawing or draft changed/);
 } finally {
  await db.close();
 }
});

test('revision 20 legacy handoff upgrades only existing geometry and reconciles edited Takeoff entries', {skip:!postgres}, async()=>{
 const {PGlite}=require(postgres);
 const db=new PGlite();
 const uuid=n=>'10000000-0000-4000-8000-'+String(n).padStart(12,'0');
 const [company,owner,job,file,other]=[1,2,3,5,6].map(uuid);
 const quote='9e1948b4-c28a-4b58-b185-f876e5d8b009';
 const {buildTakeoffCanvas}=require('../../app/lib/intelligence/owner-pilot/takeoff-canvas.ts');
 const {readIntelligenceTakeoff}=require('../../app/lib/intelligence/owner-pilot/takeoff-measurements.server.ts');
 const fixture=process.env.QC_RETAINED_ROOF_REPLAY;
 const legacy=process.env.QC_LEGACY_TAKEOFF_REPLAY?JSON.parse(readFileSync(process.env.QC_LEGACY_TAKEOFF_REPLAY,'utf8')):null;
 const receipt={sourceHash:'a'.repeat(64),page:3,imageHash:'b'.repeat(64),jobRevision:20};
 const savedMarker=rows=>{const mark=rows.find(row=>row.canvas_points.length===1);mark.canvas_points=[{x:mark.canvas_points[0].x+1,y:mark.canvas_points[0].y}];return mark;};
 const count=async(table)=>(await db.query('select count(*)::int n from '+table)).rows[0].n;
 const one=async(sql,params)=>(await db.query(sql,params)).rows[0];
 try{
  await install(db);
  await db.exec(`
   CREATE FUNCTION public.is_measurement_type_allowed_for_trade(text,text) RETURNS boolean LANGUAGE sql AS $$ SELECT $1='roofing' AND $2='lineal' $$;
   CREATE TYPE component_type AS ENUM ('main');
   CREATE TYPE measurement_type AS ENUM ('lineal');
   CREATE TYPE input_mode AS ENUM ('calculated');
   CREATE TYPE waste_type AS ENUM ('none');
   CREATE TYPE pitch_type AS ENUM ('none','rafter','valley_hip');
   CREATE TABLE public.component_library(id uuid PRIMARY KEY,company_id uuid,name text,is_system boolean, measurement_type measurement_type);
   CREATE FUNCTION public.ensure_ai_system_components(uuid) RETURNS void LANGUAGE plpgsql AS $$ BEGIN
     IF $1 IS DISTINCT FROM (SELECT company_id FROM public.users WHERE id=auth.uid()) THEN RAISE EXCEPTION 'not authorized'; END IF;
   END $$;
   ALTER TABLE public.quote_components ADD COLUMN component_library_id uuid, ADD COLUMN name text, ADD COLUMN component_type component_type,
    ADD COLUMN measurement_type measurement_type,ADD COLUMN input_mode input_mode,ADD COLUMN material_rate numeric,ADD COLUMN labour_rate numeric,
    ADD COLUMN waste_type waste_type,ADD COLUMN waste_percent numeric,ADD COLUMN waste_fixed numeric,ADD COLUMN pitch_type pitch_type,
    ADD COLUMN calc_pitch_degrees numeric,ADD COLUMN final_quantity numeric,ADD COLUMN material_cost numeric,ADD COLUMN labour_cost numeric;
   ALTER TABLE public.quote_component_entries ALTER COLUMN id SET DEFAULT gen_random_uuid(), ADD COLUMN quote_component_id uuid,
    ADD COLUMN raw_value numeric,ADD COLUMN value_after_waste numeric,ADD COLUMN sort_order int,ADD COLUMN page_id uuid,ADD COLUMN pitch_degrees numeric;
  `);
  await db.exec(read('supabase/migrations/20261219130000_intelligence_takeoff_components.sql'));
  await db.query('insert into users values ($1,$2),($3,$2)',[owner,company,other]);
  await db.query("select set_config('test.user_id',$1,false)",[owner]);
  await db.query('insert into intelligence_owner_jobs values ($1,$2,$3,20)',[job,company,owner]);
  await db.query("insert into quotes(id,company_id,created_by_user_id,status,trade) values($1,$2,$3,'draft','roofing')",[quote,company,owner]);
  await db.query('insert into intelligence_native_workspaces values ($1,$2,$3,$4,20,$5)',[job,company,owner,quote,{planSelection:receipt}]);
  const imagePath=company+'/'+quote+'/intelligence-plan-p3-'+receipt.sourceHash+'-'+receipt.imageHash+'.png';
  await db.query("insert into quote_files values($1,$2,$3,'plan','image/png',$4)",[file,company,quote,imagePath]);
  const defaults=['Barge','Spouting','Ridge','Valley','A priced product','Native valley product'];
  for(const [i,name] of defaults.entries())await db.query("insert into component_library values($1,$2,$3,$4,'lineal')",[uuid(100+i),company,name,i<4]);
  const points=[{x:1,y:2},{x:3,y:4}];
  const make=(type,label,value,i)=>({type,entry:{origin:'intelligence-canvas-v1',source_geometry_id:i.toString(16).padStart(64,'0'),intelligence_label:label,
   ...(type==='area'?{intelligence_pitch:28,intelligence_pitch_pending:false}:{})},points:type==='point'?points.slice(0,1):type==='area'?[...points,{x:3,y:2}]:points,value});
  const marks=[...Array.from({length:6},(_,i)=>make('area','F'+(i+1),10,i+1)),
   ...[['barge',6],['gutter',3],['ridge',3],['valley',4],['uncertain',1]].flatMap(([kind,n],k)=>Array.from({length:n},(_,i)=>make('line','E'+(i+1)+' · '+kind,4,10+k*6+i))),
   ...Array.from({length:6},(_,i)=>make('point',(i<3?'External corner ':'Gable apex ')+(i%3+1),1,50+i))];
  if(fixture){
   const data=JSON.parse(readFileSync(fixture,'utf8')), plan=data.state.plan;
   const projection=buildTakeoffCanvas(data.state,{hash:plan.hash,sourceHash:data.state.source.hash,page:plan.page,width:plan.width,height:plan.height});
   assert.equal(projection.marks.filter(mark=>mark.type==='area').length,6);
   assert.equal(projection.marks.filter(mark=>mark.type==='line').length,17);
  }
  const seedMarks=legacy?legacy.marks.map(mark=>({type:mark.measurement_type,entry:mark.entry_inputs,points:mark.canvas_points,value:mark.measurement_value})):marks;
  const {result}=await one('select qc_seed_intelligence_takeoff($1) result',[{job_id:job,job_revision:20,user_id:owner,company_id:company,
   quote_id:quote,file_id:file,receipt,calibration:legacy?.page.scale_calibration??[{scale:.02,unit:'meters'}],marks:seedMarks}]);
  assert.equal(result,'imported');
  const page=(await one('select id from takeoff_pages')).id;
  const before=(await db.query('select id,canvas_points,measurement_value from quote_takeoff_measurements order by id')).rows;
  const organize=explicit=>one('select qc_organize_intelligence_takeoff($1,$2,$3) result',[quote,page,explicit]);
  const saveRaw=payload=>db.query('select qc_save_intelligence_takeoff($1,$2)',[quote,payload]);
  for(const column of ['accepted_at','declined_at','withdrawn_at','acceptance_token']){
   await db.exec('update quotes set '+column+(column==='acceptance_token'?"='shared'":'=now()'));
   await assert.rejects(organize(true),/unavailable/);
   await assert.rejects(saveRaw({current_page_id:page,session_version:1,measurements:[]}),/unavailable/);
   await db.exec('update quotes set '+column+'=NULL');
  }
  await db.query("select set_config('test.user_id',$1,false)",[other]);
  await assert.rejects(organize(true),/unavailable/);
  await db.query("select set_config('test.user_id',$1,false)",[owner]);
  await db.exec('BEGIN');
  assert.equal((await organize(false)).result,'organized');
  assert.equal((await organize(false)).result,'already-organized');
  await db.exec('ROLLBACK');
  await db.exec("update takeoff_sessions set version=2; insert into quote_roof_areas(quote_id,label,sort_order) select id,'Existing manual area',5 from quotes");
  const moved=savedMarker(before);
  await db.query('update quote_takeoff_measurements set canvas_points=$1 where id=$2',[moved.canvas_points,moved.id]);
  assert.equal((await organize(false)).result,'organize-available');
  assert.equal((await organize(true)).result,'organized');
  assert.equal((await organize(true)).result,'already-organized');
  assert.deepEqual((await db.query('select id,canvas_points,measurement_value from quote_takeoff_measurements order by id')).rows,before);
  assert.equal(await count('quote_roof_areas'),2);
  assert.equal((await one('select count(*)::int n from quote_takeoff_measurements where component_library_id is not null')).n,16);
  const {intelligence_import:imported}=await one('select intelligence_import from takeoff_pages');
  const area=imported.roofAreaId;
  assert.deepEqual(await one('select label,sort_order from quote_roof_areas where id=$1',[area]),{label:'Roof plan',sort_order:6});
  assert.equal((await one('select count(*)::int n from quote_takeoff_measurements where quote_roof_area_id=$1',[area])).n,29);
  const protectedRow=uuid(200),manualRow=uuid(201);
  await db.query("insert into quote_components(id,quote_id,quote_roof_area_id,component_library_id,name,final_quantity,material_cost,measurement_import_line_id) values($1,$2,$3,$4,'Protected',99,123,$5)",[protectedRow,quote,null,uuid(104),uuid(250)]);
  await db.query("insert into quote_components(id,quote_id,quote_roof_area_id,component_library_id,name,final_quantity,material_cost) values($1,$2,$3,$4,'Manual',7,40)",[manualRow,quote,area,uuid(142)]);
  const all=await db.query('select * from quote_takeoff_measurements');
  let saved=all.rows.map(({measurement_type,measurement_unit,measurement_value,canvas_points,is_visible,component_library_id,entry_inputs})=>({company_id:company,
   page_id:page,quote_roof_area_id:area,measurement_type,measurement_unit,measurement_value,canvas_points,is_visible,component_library_id,entry_inputs}));
  const removedCorner=saved.find(row=>row.entry_inputs.intelligence_label==='External corner 1');
  // Replay a partially organized page with an assigned orphan and a deleted unassigned orphan.
  await db.query("update quote_takeoff_measurements set quote_roof_area_id=null where entry_inputs->>'source_geometry_id' in ($1,$2)",
   [removedCorner.entry_inputs.source_geometry_id,saved.find(row=>row.component_library_id).entry_inputs.source_geometry_id]);
  saved=saved.filter(row=>row!==removedCorner).map(row=>row.component_library_id?row:{...row,component_library_id:''});
  await saveRaw({current_page_id:page,target_roof_area_id:area,session_version:3,measurements:saved,components:[],roof_areas:[],calibration:{page_id:''}});
  assert.deepEqual((await db.query("select measurement_type,count(*)::int n from quote_takeoff_measurements group by 1 order by 1")).rows,
   [{measurement_type:'area',n:6},{measurement_type:'line',n:17},{measurement_type:'point',n:5}]);
  assert.equal((await one("select count(*)::int n from quote_takeoff_measurements where quote_roof_area_id is null")).n,0);
  const valley=saved.find(row=>row.entry_inputs.intelligence_label.endsWith(' · valley'));
  valley.canvas_points=[{x:1,y:2},{x:4,y:4}]; valley.measurement_value=5; valley.component_library_id=uuid(105);
  const unknown=saved.find(row=>row.entry_inputs.intelligence_label.endsWith(' · uncertain'));
  unknown.component_library_id=uuid(105);
  saved=saved.filter(row=>!row.entry_inputs.intelligence_label.endsWith(' · gutter')&&row.entry_inputs.intelligence_label!=='External corner 1');
  saved.push({...saved.find(row=>row.entry_inputs.intelligence_label==='Gable apex 1'),entry_inputs:{...make('point','Gable apex 4',1,80).entry,intelligence_added:true}});
  const grouped=(library,value)=>({component_library_id:library,quote_roof_area_id:area,name:'Component',measurement_type:'lineal',material_rate:2,
   final_quantity:value,material_cost:2*value,entries:saved.filter(row=>row.component_library_id===library).map((row,index)=>({raw_value:value,value_after_waste:value,sort_order:index,entry_inputs:{source_geometry_id:row.entry_inputs?.source_geometry_id}}))});
  const calibration={page_id:page,scale_calibration:[{scale:.04,unit:'meters'}]};
  const roof_areas=[{quote_roof_area_id:area,label:'Roof plan',calc_pitch_degrees:31,computed_sqm:66}];
  async function save(components,version){
   await db.query('select qc_save_intelligence_takeoff($1,$2)',[quote,{current_page_id:page,session_version:version,measurements:saved,components,roof_areas,calibration}]);
  }
  const protectedMark=saved.find(row=>row.entry_inputs.intelligence_label.endsWith(' · barge'));
  protectedMark.component_library_id=uuid(104);
  await save([grouped(uuid(105),5),grouped(uuid(104),33)],4);
  const attached=await readIntelligenceTakeoff(reader(db),quote,company);
  assert.ok(!attached.quantities.some(item=>item.label==='Uncertain lines'));
  const unpricedValleys=saved.filter(row=>row.component_library_id===uuid(103)).reduce((sum,row)=>sum+Number(row.measurement_value),0);
  assert.equal(attached.quantities.find(item=>item.label==='Valley').value,unpricedValleys);
  assert.ok(attached.requirements.has('valley'));
  assert.ok(attached.quantities.some(item=>item.label==='Barge'),'untouched priced product must not hide uncommitted Takeoff marks');
  assert.equal(await count('quote_components'),3);
  assert.equal((await one('select final_quantity::int qty from quote_components where id=$1',[protectedRow])).qty,99);
  // Isolate a newly drawn default line from all other source edits.
  await db.exec("update takeoff_pages set intelligence_import=intelligence_import||'{\"sourceEdited\":false}'::jsonb");
  saved=saved.map(row=>({...row,entry_inputs:row.entry_inputs?.intelligence_added?{...row.entry_inputs,intelligence_added:undefined}:row.entry_inputs}));
  await db.exec("update quote_takeoff_measurements set entry_inputs=entry_inputs-'intelligence_added' where entry_inputs ? 'intelligence_added'");
  saved.push({...valley,component_library_id:uuid(103),measurement_value:2,entry_inputs:null});
  await save([grouped(uuid(105),5)],5);
  const newLine=await readIntelligenceTakeoff(reader(db),quote,company);
  assert.equal(newLine.quantities.find(item=>item.label==='Valley').value,unpricedValleys+2);
  assert.equal(newLine.sourceEdited,true);
  assert.equal(await count('quote_components'),3);
  saved=saved.filter(mark=>mark.component_library_id!==uuid(105));
  await save([],6);
  assert.equal(await count('quote_components'),2);
  assert.equal(await count('quote_component_entries'),0);
  assert.equal((await one('select final_quantity::int qty from quote_components where id=$1',[manualRow])).qty,7);
  assert.equal((await one('select calc_pitch_degrees::int pitch from quote_roof_areas where id=$1',[area])).pitch,31);
  const after=await one('select scale_calibration,intelligence_import from takeoff_pages');
  assert.deepEqual(after.scale_calibration,calibration.scale_calibration);
  assert.equal(after.intelligence_import.sourceEdited,true);
  const projected=await readIntelligenceTakeoff(reader(db),quote,company);
  const totals=Object.fromEntries(projected.quantities.map(item=>[item.label,item.value]));
  assert.equal(totals['External corners'],2);
  assert.equal(totals['Gable apexes'],4);
  const expectedRidge=saved.filter(row=>row.component_library_id===uuid(102)).reduce((sum,row)=>sum+Number(row.measurement_value),0);
  assert.equal(totals.Ridges,expectedRidge);
  assert.equal(totals.Spouting,undefined);
  assert.ok(projected.requirements.has('gutter'),'deleted marks must not reappear as a separate attachment');
  assert.equal((await organize(true)).result,'already-organized');
  assert.equal((await one('select final_quantity::int qty from quote_components where id=$1',[protectedRow])).qty,99);
 }finally{await db.close();}
});
