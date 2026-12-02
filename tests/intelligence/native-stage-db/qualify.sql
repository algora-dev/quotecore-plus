\set ON_ERROR_STOP on
-- This fixture uses only synthetic rows in a disposable cluster. All checks rollback.
begin;
create function pg_temp.assert_true(ok boolean, label text) returns void language plpgsql as $$begin if ok is distinct from true then raise exception 'assertion failed: %',label;end if;end;$$;
create function pg_temp.expect_failure(stmt text, label text) returns void language plpgsql as $$begin begin execute stmt;exception when others then return;end;raise exception 'expected denial: %',label;end;$$;
insert into public.companies values('10000000-0000-4000-8000-000000000001','NZD'),('10000000-0000-4000-8000-000000000002','NZD');
insert into public.users values('20000000-0000-4000-8000-000000000001','10000000-0000-4000-8000-000000000001','owner');
create temp table requests(payload jsonb);
insert into requests select jsonb_build_object('profileId','a99ee0f0-daee-866a-b3f2-25e2135bc021','profileRevision',2,'commercialAuthorized',false,'currency','NZD','rulebookVersion','test-rulebook','draftCanonical','{"draft":{"labourRate":null,"materialRate":3,"name":"Synthetic roof sheet","packPrice":null,"packSize":null,"practicePricing":false,"priceBasis":"purchase","pricingStrategy":"per_unit","sku":"X-1","sourcePrice":3,"sourceUnit":"m2","wasteKind":"unknown","wasteValue":null},"rulebookVersion":"test-rulebook"}',
 'intent',jsonb_build_object('key','0ca1b72e87cc788aa830aebdad2b41f9dfb85763f7768675d4de404499a0b2f0','fingerprint',repeat('b',64),'draftDigest','d0ca5d13e9c5f8048c080a72b7d2d9a0328c68e7dd09713d6063c29a26d01c77','sourceHash',repeat('d',64),'candidateIndex',0,'jobId','40000000-0000-4000-8000-000000000001','documentId','40000000-0000-4000-8000-000000000002','profileRevision',1,'actor','20000000-0000-4000-8000-000000000001','at','2026-12-01T00:00:00.000Z'),
 'session',jsonb_build_object('id','0ad608c7-e813-8f0a-b320-be4b210fa4c5','company_id','10000000-0000-4000-8000-000000000001','user_id','20000000-0000-4000-8000-000000000001','source_kind','csv','source_name','BIP supplier draft review','source_basis','purchase','extracted_count',1,'context_types',jsonb_build_array('bip-private-native-review-v1')),
 'draft',jsonb_build_object('id','348e5378-0dda-866f-b314-48209d38bd7d','session_id','0ad608c7-e813-8f0a-b320-be4b210fa4c5','company_id','10000000-0000-4000-8000-000000000001','user_id','20000000-0000-4000-8000-000000000001','source_index',1,'source_excerpt','BIP candidate '||'0ca1b72e87cc788aa830aebdad2b41f9dfb85763f7768675d4de404499a0b2f0','status','candidate','confirmed_hash',null,'confirmed_at',null,'component_id',null,'draft_data',jsonb_build_object('name','Synthetic roof sheet','sku','X-1','sourceUnit','m2','sourcePrice',3,'priceBasis','purchase','materialRate',3,'labourRate',null,'wasteKind','unknown','wasteValue',null,'practicePricing',false,'pricingStrategy','per_unit','packPrice',null,'packSize',null)));
insert into public.intelligence_owner_jobs(id,company_id,user_id,revision,state)
select 'a99ee0f0-daee-866a-b3f2-25e2135bc021','10000000-0000-4000-8000-000000000001','20000000-0000-4000-8000-000000000001',2,jsonb_build_object('kind','bip-v1','nativeDraftIntents',jsonb_build_array(payload->'intent'),'jobs',jsonb_build_array(jsonb_build_object('id',payload->'intent'->>'jobId','purpose','pricing','heldOut',false,'documents',jsonb_build_array(jsonb_build_object('id',payload->'intent'->>'documentId','format','csv','status','registered','hash',repeat('d',64),'confirmedPrices',jsonb_build_array(0),'pricingAnalysis',jsonb_build_object('sourceHash',repeat('d',64),'incomplete',false,'candidates',jsonb_build_array(jsonb_build_object('sku','X-1','product','Synthetic roof sheet','unit','m2','rate','3.0000','currency','NZD','tax','exclusive','validFrom','2000-01-01','validUntil','2099-12-31')))))))) from requests;
-- No public/anon/authenticated RPC access and no direct service-role receipt write.
select pg_temp.assert_true(not has_function_privilege('authenticated','public.stage_bip_native_review(jsonb)','EXECUTE'),'authenticated RPC denied');
select pg_temp.assert_true(not has_function_privilege('anon','public.stage_bip_native_review(jsonb)','EXECUTE'),'anon RPC denied');
select pg_temp.assert_true(not has_table_privilege('service_role','public.intelligence_bip_native_stages','INSERT'),'receipt insert denied');
select pg_temp.assert_true(not has_table_privilege('service_role','public.intelligence_bip_native_stages','DELETE'),'receipt delete denied');
grant select on requests to service_role;
set local role service_role;
select pg_temp.expect_failure('select public.stage_bip_native_review(jsonb_set(payload,''{profileRevision}'',''1'')) from requests','stale revision');
select pg_temp.expect_failure('select public.stage_bip_native_review(jsonb_set(payload,''{session,company_id}'',''"10000000-0000-4000-8000-000000000002"'')) from requests','other tenant');
select pg_temp.expect_failure('select public.stage_bip_native_review(jsonb_set(payload,''{intent,fingerprint}'',''"forged"'')) from requests','forged intent');
select pg_temp.expect_failure('select public.stage_bip_native_review(jsonb_set(payload,''{draft,draft_data,labourRate}'',''0'')) from requests','commercial draft fields');
select pg_temp.expect_failure('select public.stage_bip_native_review(jsonb_set(payload,''{draft,draft_data,materialRate}'',''5'')) from requests','changed exact draft digest before first insert');
select pg_temp.expect_failure('select public.stage_bip_native_review(jsonb_set(payload,''{session,id}'',''"70000000-0000-8000-b000-000000000001"'')) from requests','deterministic session identity');
reset role;
-- Induce a failure on the second insert using a colliding draft ID in an ordinary session.
insert into public.pricing_setup_sessions(id,company_id,user_id,source_kind) values('60000000-0000-4000-8000-000000000001','10000000-0000-4000-8000-000000000001','20000000-0000-4000-8000-000000000001','csv');
insert into public.pricing_setup_drafts(id,session_id,company_id,user_id,source_index,draft_data) values('348e5378-0dda-866f-b314-48209d38bd7d','60000000-0000-4000-8000-000000000001','10000000-0000-4000-8000-000000000001','20000000-0000-4000-8000-000000000001',1,'{}');
set local role service_role;
select pg_temp.expect_failure('select public.stage_bip_native_review(payload) from requests','second insert collision');
select pg_temp.assert_true(not exists(select 1 from public.pricing_setup_sessions where id='0ad608c7-e813-8f0a-b320-be4b210fa4c5'),'atomic rollback of first insert');
select pg_temp.assert_true(not exists(select 1 from public.intelligence_bip_native_stages),'atomic rollback of receipt');
reset role;
delete from public.pricing_setup_drafts where id='348e5378-0dda-866f-b314-48209d38bd7d';
set local role service_role;
select public.stage_bip_native_review(payload) from requests;
select public.stage_bip_native_review(payload) from requests;
select pg_temp.assert_true((select count(*)=1 from public.intelligence_bip_native_stages),'one receipt after retry');
select pg_temp.assert_true((select count(*)=1 from public.pricing_setup_drafts where session_id='0ad608c7-e813-8f0a-b320-be4b210fa4c5'),'one draft after retry');
select pg_temp.expect_failure('select public.stage_bip_native_review(jsonb_set(payload,''{draft,draft_data,materialRate}'',''5'')) from requests','different retry payload');
select pg_temp.expect_failure('update public.pricing_setup_drafts set status=''confirmed'' where id=''348e5378-0dda-866f-b314-48209d38bd7d''','legacy confirm');
select pg_temp.expect_failure('delete from public.pricing_setup_sessions where id=''0ad608c7-e813-8f0a-b320-be4b210fa4c5''','legacy delete');
select pg_temp.expect_failure('insert into public.component_library(pricing_setup_draft_id) values(''348e5378-0dda-866f-b314-48209d38bd7d'')','component linkage');
reset role;
set local role authenticated;
select pg_temp.assert_true((select count(*)=1 from public.pricing_setup_sessions),'ordinary session visible, staged hidden');
select pg_temp.assert_true((select count(*)=0 from public.pricing_setup_drafts),'staged draft hidden');
reset role;
update public.users set role='member';
set local role service_role;
select pg_temp.expect_failure('select public.stage_bip_native_review(payload) from requests','revoked role');
reset role;
update public.users set role='owner';
update public.companies set default_currency='USD' where id='10000000-0000-4000-8000-000000000001';
set local role service_role;
select pg_temp.expect_failure('select public.stage_bip_native_review(payload) from requests','currency changed');
reset role;
update public.companies set default_currency='NZD' where id='10000000-0000-4000-8000-000000000001';
set local role service_role;
-- Profile CAS revision change (including withdrawal or deletion) must clean both copies, even if stage flag is off.
update public.intelligence_owner_jobs set revision=3,state=state-'nativeDraftIntents';
select pg_temp.assert_true((select count(*)=0 from public.intelligence_bip_native_stages),'receipt revoked');
select pg_temp.assert_true((select count(*)=1 from public.pricing_setup_sessions),'ordinary session retained');
select pg_temp.assert_true((select count(*)=0 from public.pricing_setup_drafts),'derived draft removed');
select pg_temp.assert_true((select count(*)=0 from public.component_library),'no commercial components');
select pg_temp.expect_failure('select public.stage_bip_native_review(payload) from requests','stale after revocation');
select pg_temp.expect_failure('insert into public.component_library(pricing_setup_draft_id) values(''348e5378-0dda-866f-b314-48209d38bd7d'')','stale component linkage');
reset role;
rollback;
\echo PASS: local PostgreSQL migration fixture, grants, rollback, retries, guards and cleanup
