require('../../tools/billing-p2/ts-runtime.cjs');
const {test} = require('node:test');
const assert = require('node:assert/strict');
const {readFileSync} = require('node:fs');
const path = require('node:path');
const {saveLinkedCutList} = require('../../app/lib/intelligence/owner-pilot/cut-list-quote');
const {buildDraft} = require('../../app/lib/smart-assistant/v2/draft-plan');
const {digest} = require('../../app/lib/intelligence/policy/approval');
const postgres = process.env.QC_PGLITE_PATH;
const id = n => '00000000-0000-4000-8000-' + String(n).padStart(12,'0');
const [company,user,job,quote,collection,product,line,session,manual] = [1,2,3,4,5,6,7,8,9].map(id);
const scope = {company_id: company, user_id: user, job_id: job};
const sourceHash = 'a'.repeat(64), sourceFingerprint = 'b'.repeat(64);
const source = {kind:'intelligence',jobId:job,source:'scan',sourceHash,sourceFingerprint};
const entries = [40,60].map((quantity,i) => {
  const face = 'f'+i;
  return {quantity,unit:'m2',measurement:{
    version:1,sourceHash,sourceFingerprint,requirement:'covering',groupId:face,label:face,allowanceBasis:'per-feature',
    originals:[{id:face,label:face,kind:'face',sourceRefs:[face],faces:[face],projected:quantity-5,physical:quantity,unit:'m2',basis:'gross-surface'}],
  }};
});
const input = {source,entries};
const purchase = {
  receiptFingerprint:'c'.repeat(64),sourceHash,purchasedLinealM:160,suppliedCoverAreaM2:120,suppliedProfileAreaM2:128,
  netRoofAreaM2:100,newSheets:2,effectiveCoverMm:750,warnings:[],
  purchaseRows:entries.map((entry,i) => ({groupId:'roof',rootDemandId:'s'+i,faceId:'f'+i,lengthM:80,effectiveCoverM:.75,profileWidthM:.8})),
};
const library = {
  id:product,company_id:company,collection_id:collection,name:'Roof covering',component_type:'main',measurement_type:'area',
  sold_by:'lineal',cover_width_mm:750,is_active:true,default_material_rate:12,default_labour_rate:8,
  default_waste_type:'percent',default_waste_percent:10,default_waste_fixed:0,pricing_strategy:'per_unit',
};
const settings = {componentId:product,componentRevision:digest(library),sourceHash};
function state(revision, stock) {
  return {source:{hash:sourceHash},estimatingAgent:{sourceHash,revision,stage:'cost'},
    ...(stock ? {agentMaterialSettings:settings,agentMaterialPlan:{...settings,status:'prepared',provisional:false,purchase}}
      : {agentMaterialPreferenceDismissal:{sourceHash,componentId:product}})};
}

// Feed the actual TypeScript read/patch/commit path from embedded Postgres.
// to_jsonb preserves the timestamp precision returned through PostgREST.
function client(db, intercept) {
  return {
    from(table) {
      let order=[],limit=1000;
      const params=[], clauses=[];
      const expressions = {
        'intelligence_import->>sourceHash':"intelligence_import->>'sourceHash'",
        'intelligence_import->>sourceEdited':"intelligence_import->>'sourceEdited'",
        'entry_inputs->evidence->>requirement':"entry_inputs #>> '{evidence,requirement}'",
      };
      async function rows() {
        const sql = 'SELECT to_jsonb(t) AS v FROM '+table+' t WHERE '+clauses.join(' AND ')+
          (order.length?' ORDER BY '+order.join(','):'')+' LIMIT '+limit;
        return (await db.query(sql,params)).rows.map(r=>r.v);
      }
      const query = {
        select(){return query;},
        eq(name,value){clauses.push((expressions[name]||name)+'=$'+params.push(value));return query;},
        match(values){for(const [name,value] of Object.entries(values))query.eq(name,value);return query;},
        order(name){order.push(name);return query;},
        limit(n){limit=n;return query;},
        async maybeSingle(){const found=await rows();return {data:found[0]??null,error:found.length>1?{}:null};},
        then(resolve,reject){return rows().then(data=>resolve({data,error:null}),reject);},
      };
      return query;
    },
    rpc(name,params) {
      assert.equal(name,'qc_sync_intelligence_cut_list');
      return {async single() {
        if(intercept)await intercept(params);
        try {
          const values = ['p_company','p_user','p_job','p_revision','p_quote','p_quote_updated_at','p_permission_revision','p_state','p_patch'].map(k=>params[k]);
          const response = await db.query('SELECT * FROM qc_sync_intelligence_cut_list($1,$2,$3,$4,$5,$6,$7,$8,$9)',values);
          assert.equal(response.rows.length,1);
          return {data:response.rows[0],error:null};
        } catch(error) {
          if(!['40001','42501'].includes(error.code))throw error;
          return {data:null,error};
        }
      }};
    },
  };
}

async function install(db) {
  await db.exec(`
    CREATE ROLE anon;
    CREATE ROLE authenticated;
    CREATE ROLE service_role;
    CREATE SCHEMA auth;
    CREATE FUNCTION auth.role() RETURNS text LANGUAGE sql AS $$ SELECT 'service_role'::text $$;
    CREATE TABLE users(id uuid PRIMARY KEY,company_id uuid,role text DEFAULT 'owner');
    CREATE FUNCTION company_effective_plan_active(company uuid) RETURNS boolean LANGUAGE sql AS $$
      SELECT current_setting('test.plan_active',true) IS DISTINCT FROM 'false'
    $$;
    CREATE TABLE assistant_section_permissions(id integer);
    CREATE TABLE assistant_v2_rollout(id integer);
    CREATE FUNCTION sa_v2_actor_context(who uuid) RETURNS jsonb LANGUAGE sql AS $$
      SELECT jsonb_build_object('company_id',company_id,'revision',9,'permissions',
        jsonb_build_object('components','edit','draft_quotes','edit')) FROM public.users WHERE id=who
    $$;
    CREATE TYPE waste_type AS ENUM ('none','percent','fixed','fixed_per_segment');
    CREATE TABLE quotes(id uuid PRIMARY KEY,company_id uuid,created_by_user_id uuid,status text,entry_mode text,
      trade text,measurement_system text,acceptance_token text,accepted_at timestamptz,withdrawn_at timestamptz,
      declined_at timestamptz,updated_at timestamptz DEFAULT now());
    CREATE TABLE intelligence_owner_jobs(id uuid PRIMARY KEY,company_id uuid,user_id uuid,revision integer,state jsonb,updated_at timestamptz);
    CREATE TABLE intelligence_native_workspaces(job_id uuid PRIMARY KEY,company_id uuid,user_id uuid,quote_id uuid);
    CREATE TABLE takeoff_pages(id uuid PRIMARY KEY,quote_id uuid,intelligence_import jsonb);
    CREATE TABLE component_library(id uuid PRIMARY KEY,company_id uuid,collection_id uuid,name text,component_type text,measurement_type text,
      sold_by text,cover_width_mm numeric,is_active boolean,default_material_rate numeric,default_labour_rate numeric,
      default_waste_type waste_type,default_waste_percent numeric,default_waste_fixed numeric,pricing_strategy text);
    CREATE TABLE intelligence_unassigned_measurements(id uuid PRIMARY KEY,job_id uuid,company_id uuid,quote_id uuid,entry_inputs jsonb);
    CREATE TABLE quote_measurement_imports(id uuid PRIMARY KEY,quote_id uuid,company_id uuid,user_id uuid);
    CREATE TABLE quote_measurement_import_lines(id uuid PRIMARY KEY,import_id uuid,component_id uuid,company_id uuid,user_id uuid,status text,source_excerpt text);
    CREATE TABLE quote_components(id uuid PRIMARY KEY,quote_id uuid,component_library_id uuid,measurement_import_line_id uuid,
      intelligence_takeoff_owned boolean,input_mode text,pitch_type text,use_custom_pitch boolean,is_quantity_overridden boolean,
      is_pitch_overridden boolean,is_waste_overridden boolean,is_rate_overridden boolean,units_per_area_enabled boolean,
      name text,measurement_type text,cover_width_mm numeric,material_rate numeric,labour_rate numeric,waste_type waste_type,
      waste_percent numeric,waste_fixed numeric,final_quantity numeric,priced_quantity numeric,material_cost numeric,
      labour_cost numeric,calc_audit jsonb,updated_at timestamptz);
    CREATE TABLE quote_component_entries(id uuid PRIMARY KEY,quote_component_id uuid,sort_order integer,raw_value numeric,
      value_after_waste numeric,pitch_degrees numeric,page_id uuid,entry_inputs jsonb);
  `);
  await db.exec(readFileSync(path.join(__dirname,'../../scripts/intelligence-pilot/sync-linked-cut-list.proposed.sql'),'utf8'));
  const component = buildDraft({
    customerName:'Local',jobName:'Synthetic',measurementSystem:'metric',pitch:0,trade:'roofing',collectionId:collection,areas:[],
    components:[{...input,library_id:product,basis:'actual',pitch_type:'none',pitch_degrees:0,area_index:null}],
  },{currency:'NZD'},[library],undefined,undefined,{sourceMeasurements:true}).children.components[0];
  await db.query('INSERT INTO users VALUES ($1,$2)',[user,company]);
  await db.query("INSERT INTO quotes VALUES ($1,$2,$3,'draft','manual','roofing','metric')",[quote,company,user]);
  await db.query('INSERT INTO intelligence_owner_jobs VALUES ($1,$2,$3,1,$4,now())',[job,company,user,state(1,false)]);
  await db.query('INSERT INTO intelligence_native_workspaces VALUES ($1,$2,$3,$4)',[job,company,user,quote]);
  await db.query('INSERT INTO component_library SELECT * FROM jsonb_populate_record(NULL::component_library,$1)',[library]);
  await db.query('INSERT INTO quote_measurement_imports VALUES ($1,$2,$3,$4)',[session,quote,company,user]);
  await db.query("INSERT INTO quote_measurement_import_lines VALUES ($1,$2,$3,$4,$5,'imported',$6)",[line,session,component.id,company,user,
    'Candidate '+sourceHash+'; measurement '+sourceFingerprint+'; covering; component '+digest(library)+'; review '+'d'.repeat(64)]);
  await db.query('INSERT INTO quote_components SELECT * FROM jsonb_populate_record(NULL::quote_components,$1)',[{
    ...component,quote_id:quote,component_library_id:product,measurement_import_line_id:line,intelligence_takeoff_owned:false,
    cover_width_mm:750,material_rate:10,labour_rate:7,is_rate_overridden:true,
  }]);
  for(const entry of component.entries)await db.query('INSERT INTO quote_component_entries SELECT * FROM jsonb_populate_record(NULL::quote_component_entries,$1)',
    [{...entry,quote_component_id:component.id}]);
  await db.query("INSERT INTO quote_components(id,quote_id,component_library_id,name,material_cost) VALUES ($1,$2,$3,'Estimator line',989)",[manual,quote,product]);
}

test('linked cut list apply and clear commit both records or neither, including stale and legacy drafts', {skip:!postgres}, async () => {
  const {PGlite} = require(postgres);
  const db = new PGlite();
  try {
    await install(db);
    const one = async sql => (await db.query(sql)).rows[0];
    const covering = () => one('SELECT * FROM quote_components WHERE measurement_import_line_id IS NOT NULL');
    const readJob = () => one('SELECT * FROM intelligence_owner_jobs');
    const entryRows = async () => (await db.query('SELECT * FROM quote_component_entries ORDER BY sort_order')).rows;
    const snapshot = async () => [await readJob(),await covering(),await entryRows(),await one('SELECT * FROM quotes')];
    async function sync(stock, intercept, overrides={}) {
      const current = await readJob();
      return saveLinkedCutList(client(db,intercept),scope,current.revision,state(current.revision+1,stock),{
        componentId:product, purchase:stock?purchase:null, previous:current.state.agentMaterialPlan?.purchase,
        input:()=>input, editRevision:async()=>9, ...overrides,
      });
    }
    const original = await snapshot();
    assert.equal((await sync(true)).revision,2);
    const applied = await snapshot();
    assert.equal(applied[1].material_cost,'1600');
    assert.equal(applied[1].labour_cost,'933.3333');
    assert.equal(applied[1].final_quantity,'160');
    assert.equal(applied[1].waste_type,'none');
    assert.deepEqual(applied[1].calc_audit.materialPurchase,purchase);
    assert.deepEqual(applied[2].map(r=>r.value_after_waste),['60','60']);
    assert.equal(applied[2][0].entry_inputs.native_material_purchase.measuredAllowance.waste_percent,10);
    assert.equal(applied[1].is_rate_overridden,true);
    assert.equal((await sync(true)).revision,3);
    assert.deepEqual(await covering(),applied[1],'idempotent stock does not rewrite quote rows');

    const before = await snapshot();
    for(const modify of [
      p=>{p.p_revision--;},
      p=>{p.p_quote_updated_at='2000-01-01T00:00:00Z';},
      p=>{p.p_patch.before_entries[0].raw_value=39;},
      p=>{p.p_patch.before_component.material_rate=95;},
      p=>{p.p_patch.fields.waste_percent=91;},
      p=>{p.p_patch.entries[0].entry_inputs.source_measurement.sourceFingerprint='e'.repeat(64);},
      p=>{p.p_state.source.hash='e'.repeat(64);},
      p=>{p.p_user=id(66);},
      p=>{p.p_permission_revision=7;},
    ]) {
      await assert.rejects(sync(false,modify),/changed/);
      assert.deepEqual(await snapshot(),before);
    }
    await assert.rejects(sync(false,null,{editRevision:async()=>null}),/permission/);
    await assert.rejects(sync(false,null,{previous:{...purchase,receiptFingerprint:'f'.repeat(64)}}),/differ/);
    await assert.rejects(sync(false,null,{input:()=>({...input,entries:[...entries].reverse()})}),/different/);
    await assert.rejects(sync(false,null,{componentId:id(91)}),/one imported covering/);
    await db.exec("UPDATE users SET role='member'");
    await assert.rejects(sync(false),/access changed/);
    await db.exec("UPDATE users SET role='admin'; SET test.plan_active='false'");
    await assert.rejects(sync(false),/access changed/);
    await db.exec("SET test.plan_active='true'; UPDATE intelligence_owner_jobs SET state=state||jsonb_build_object('archivedAt',now())");
    await assert.rejects(sync(false),/changed/);
    await db.exec("UPDATE intelligence_owner_jobs SET state=state-'archivedAt'");
    assert.deepEqual(await snapshot(),before);
    await db.exec("UPDATE quotes SET accepted_at=now()");
    await assert.rejects(sync(false),/changed/);
    await db.exec("UPDATE quotes SET accepted_at=NULL");
    await assert.rejects(sync(false,async()=> {
      await db.query('INSERT INTO takeoff_pages VALUES ($1,$2,$3)',[id(22),quote,{sourceHash,sourceEdited:true}]);
    }),/changed/);
    await assert.rejects(sync(false),/Digital Takeoff/);
    await db.query('UPDATE takeoff_pages SET intelligence_import=$1',[{sourceHash:'e'.repeat(64),sourceEdited:true}]);
    await db.exec(`
      CREATE FUNCTION ignore_job_update() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RETURN NULL; END; $$;
      CREATE TRIGGER lost_job BEFORE UPDATE ON intelligence_owner_jobs FOR EACH ROW EXECUTE FUNCTION ignore_job_update();
    `);
    await assert.rejects(sync(false),/changed/);
    assert.deepEqual(await snapshot(),before,'late job failure rolls back material, entries and quote timestamp');
    await db.exec('DROP TRIGGER lost_job ON intelligence_owner_jobs');
    assert.equal((await sync(false)).revision,4);
    const cleared = await snapshot();
    assert.deepEqual(cleared[2],original[2]);
    assert.equal(cleared[1].final_quantity,'146.6667');
    assert.equal(cleared[1].material_cost,'1466.6667');
    assert.equal(cleared[1].labour_cost,'933.3333');
    assert.equal(cleared[1].waste_type,'percent');
    assert.equal(cleared[1].waste_percent,'10');
    assert.equal(cleared[1].calc_audit.materialPurchase,undefined);
    assert.equal(cleared[0].state.agentMaterialPlan,undefined);
    assert.equal((await one('SELECT material_cost FROM quote_components WHERE measurement_import_line_id IS NULL')).material_cost,'989');
    assert.equal((await sync(false)).revision,5);
    assert.deepEqual(await covering(),cleared[1]);

    // A pre-snapshot receipt may use only the exact imported library revision.
    await sync(true);
    await db.exec(`
      UPDATE quote_component_entries SET entry_inputs=entry_inputs #- '{native_material_purchase,measuredAllowance}';
      UPDATE quote_components SET calc_audit=jsonb_set(calc_audit,'{sourceMeasurementEntries}',
        (SELECT jsonb_agg(entry_inputs ORDER BY sort_order) FROM quote_component_entries)) WHERE measurement_import_line_id IS NOT NULL;
      UPDATE intelligence_owner_jobs SET state=state - 'agentMaterialPlan';
      UPDATE component_library SET default_waste_percent=14;
    `);
    const legacy = await snapshot();
    await assert.rejects(sync(false),/no verified original allowance/);
    await db.exec('UPDATE component_library SET default_waste_percent=10');
    await assert.rejects(sync(false,async()=>{await db.exec('UPDATE component_library SET default_waste_percent=20');}),/changed/);
    assert.deepEqual(await snapshot(),legacy);
    await db.exec('UPDATE component_library SET default_waste_percent=10');
    await sync(false);
    assert.deepEqual(await entryRows(),original[2]);
    assert.equal((await covering()).waste_percent,'10');

    // Deleted or missing imports cannot masquerade as an unpriced draft.
    await db.exec('DELETE FROM quote_components');
    await assert.rejects(sync(true),/one imported covering/);
    await db.query('INSERT INTO intelligence_unassigned_measurements VALUES ($1,$2,$3,$4,$5)',[
      id(15),job,company,quote,{origin:'intelligence-draft-v1',evidence:{jobId:job,requirement:'covering',sourceHash,sourceFingerprint}},
    ]);
    await assert.rejects(sync(true),/changed/);
    await db.exec('DELETE FROM quote_measurement_import_lines');
    const unpriced = await sync(true);
    assert.match(unpriced.state.estimatingAgent.message,/unassigned/);
    const unpricedClear = await sync(false);
    assert.match(unpricedClear.state.estimatingAgent.message,/unchanged/);
    assert.equal(unpricedClear.state.agentMaterialPlan,undefined);
    assert.equal(await covering(),undefined);
    await db.exec('UPDATE intelligence_native_workspaces SET quote_id=NULL');
    await assert.rejects(sync(true),/unavailable/);
    await db.exec('DELETE FROM intelligence_native_workspaces');
    assert.equal(await sync(false,null,{editRevision:async()=>{throw Error('unlinked clear must not require quote access');}}),null);
  } finally {await db.close();}
});
