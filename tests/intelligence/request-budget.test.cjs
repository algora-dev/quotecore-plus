require('../../tools/billing-p2/ts-runtime.cjs');
const assert=require('node:assert/strict');
const test=require('node:test');
const {readFileSync}=require('node:fs');
const {intelligenceRequestCap,intelligenceAllowanceExhausted}=require('../../app/lib/intelligence/owner-pilot/request-budget.ts');

const host='quotecore-plus-intelligence.vercel.app';
const company='11111111-1111-4111-8111-111111111111';
const user='22222222-2222-4222-8222-222222222222';
const job='33333333-3333-4333-8333-333333333333';
const env={QC_INTELLIGENCE_UNCAPPED_TESTING:'true',QC_INTELLIGENCE_OWNER_HOST:host,
 QC_INTELLIGENCE_OWNER_COMPANY:company,QC_INTELLIGENCE_OWNER_PILOT:'true',QC_INTELLIGENCE_ENVIRONMENT:'isolated',
 QC_INTELLIGENCE_OWNER_MAX_CALLS:'8'};

test('only the opted-in isolated Intelligence tenant uses an uncapped testing allowance',()=>{
 assert.equal(intelligenceRequestCap(company,host,env),null);
 assert.equal(intelligenceRequestCap('other',host,env),8);
 assert.equal(intelligenceRequestCap(company,'app.quote-core.com',{...env,QC_INTELLIGENCE_OWNER_HOST:'app.quote-core.com'}),8);
 assert.equal(intelligenceRequestCap(company,host,{...env,QC_INTELLIGENCE_UNCAPPED_TESTING:'false'}),8);
 assert.equal(intelligenceRequestCap(company,host,{...env,QC_INTELLIGENCE_ENVIRONMENT:'production'}),8);
 assert.equal(intelligenceAllowanceExhausted({used:100,cap:null}),false);
 assert.equal(intelligenceAllowanceExhausted({used:8,cap:8}),true);
});

test('the existing SQL atomically counts a reservation above the cap only for NULL and still checks job revision',
 {skip:!process.env.QC_PGLITE_PATH},async()=>{
 const {PGlite}=require(process.env.QC_PGLITE_PATH);
 const db=new PGlite();
 try{
  const migration=readFileSync('supabase/migrations/20261130150000_intelligence_owner_pilot.sql','utf8');
  const definition=migration.slice(migration.indexOf('create function public.claim_intelligence_owner_scan'),migration.indexOf('revoke all on function public.claim_intelligence_owner_scan'));
  await db.exec('create table intelligence_owner_jobs(id uuid,company_id uuid,user_id uuid,revision integer,state jsonb,updated_at timestamptz);create table intelligence_owner_budget(company_id uuid primary key,reserved_calls integer not null default 0);');
  await db.exec(definition);
  await db.query('insert into intelligence_owner_jobs values ($1,$2,$3,1,\'{}\',now())',[job,company,user]);
  await db.query('insert into intelligence_owner_budget values ($1,25)',[company]);
  const claim=(cap,revision)=>db.query('select revision from claim_intelligence_owner_scan($1,$2,$3,$4,$5,\'{}\'::jsonb)',[company,user,job,revision,cap]);
  await assert.rejects(claim(8,1),/allowance exhausted/);
  assert.equal((await claim(null,1)).rows[0].revision,2);
  await assert.rejects(claim(null,1),/job changed/);
  assert.equal((await db.query('select reserved_calls from intelligence_owner_budget')).rows[0].reserved_calls,26);
 }finally{await db.close();}
});
