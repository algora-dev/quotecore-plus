\set ON_ERROR_STOP on
-- This fixture uses only synthetic rows in a disposable cluster. All checks rollback.
begin;
create function pg_temp.assert_true(ok boolean, label text) returns void language plpgsql as $$begin if ok is distinct from true then raise exception 'assertion failed: %',label;end if;end;$$;
create function pg_temp.expect_failure(stmt text, label text) returns void language plpgsql as $$begin begin execute stmt;exception when others then return;end;raise exception 'expected denial: %',label;end;$$;
insert into public.companies values('10000000-0000-4000-8000-000000000001','NZD'),('10000000-0000-4000-8000-000000000002','NZD');
insert into public.users values('20000000-0000-4000-8000-000000000001','10000000-0000-4000-8000-000000000001','owner');
create temp table requests(payload jsonb);
insert into requests select jsonb_build_object('profileId','a99ee0f0-daee-866a-b3f2-25e2135bc021','profileRevision',2,'commercialAuthorized',false,'currency','NZD','rulebookVersion','test-rulebook','draftCanonical','{"draft":{"labourRate":null,"materialRate":3,"name":"Synthetic roof sheet","origins":{"materialRate":"document"},"packPrice":null,"packSize":null,"practicePricing":false,"priceBasis":"purchase","pricingStrategy":"per_unit","sku":"X-1","sourcePrice":3,"sourceUnit":"m2","wasteKind":"unknown","wasteValue":null},"rulebookVersion":"test-rulebook"}',
 'intent',jsonb_build_object('key','0ca1b72e87cc788aa830aebdad2b41f9dfb85763f7768675d4de404499a0b2f0','fingerprint',repeat('b',64),'draftDigest','2fbc5b49448ae57f73f16bbbfd378e4de67d7887cfe3102bbec8dd50990fe2ff','sourceHash',repeat('d',64),'candidateIndex',0,'jobId','40000000-0000-4000-8000-000000000001','documentId','40000000-0000-4000-8000-000000000002','profileRevision',1,'actor','20000000-0000-4000-8000-000000000001','at','2026-12-01T00:00:00.000Z'),
 'session',jsonb_build_object('id','0ad608c7-e813-8f0a-b320-be4b210fa4c5','company_id','10000000-0000-4000-8000-000000000001','user_id','20000000-0000-4000-8000-000000000001','source_kind','csv','source_name','BIP supplier draft review','source_basis','purchase','extracted_count',1,'context_types',jsonb_build_array('bip-private-native-review-v1')),
 'draft',jsonb_build_object('id','348e5378-0dda-866f-b314-48209d38bd7d','session_id','0ad608c7-e813-8f0a-b320-be4b210fa4c5','company_id','10000000-0000-4000-8000-000000000001','user_id','20000000-0000-4000-8000-000000000001','source_index',1,'source_excerpt','BIP candidate '||'0ca1b72e87cc788aa830aebdad2b41f9dfb85763f7768675d4de404499a0b2f0','status','candidate','confirmed_hash',null,'confirmed_at',null,'component_id',null,'draft_data',jsonb_build_object('name','Synthetic roof sheet','sku','X-1','sourceUnit','m2','sourcePrice',3,'priceBasis','purchase','materialRate',3,'labourRate',null,'wasteKind','unknown','wasteValue',null,'practicePricing',false,'pricingStrategy','per_unit','packPrice',null,'packSize',null,'origins',jsonb_build_object('materialRate','document'))));
insert into public.intelligence_owner_jobs(id,company_id,user_id,revision,state)
select 'a99ee0f0-daee-866a-b3f2-25e2135bc021','10000000-0000-4000-8000-000000000001','20000000-0000-4000-8000-000000000001',2,jsonb_build_object('kind','bip-v1','nativeDraftIntents',jsonb_build_array(payload->'intent'),'jobs',jsonb_build_array(jsonb_build_object('id',payload->'intent'->>'jobId','purpose','pricing','heldOut',false,'documents',jsonb_build_array(jsonb_build_object('id',payload->'intent'->>'documentId','format','csv','status','registered','hash',repeat('d',64),'confirmedPrices',jsonb_build_array(0),'pricingAnalysis',jsonb_build_object('sourceHash',repeat('d',64),'incomplete',false,'candidates',jsonb_build_array(jsonb_build_object('sku','X-1','product','Synthetic roof sheet','unit','m2','rate','3.0000','currency','NZD','tax','exclusive','validFrom','2000-01-01','validUntil','2099-12-31')))))))) from requests;
insert into public.component_collections values('50000000-0000-4000-8000-000000000001','10000000-0000-4000-8000-000000000001','private','Synthetic private library');
create temp table approvals as
with values_for_review as (select payload as stage,
 jsonb_build_object('destinationId','50000000-0000-4000-8000-000000000001','labourRate','2','wasteKind','percent','wastePercent','10','sampleQuantity','10','basis','surface','pitch','0','reason','Synthetic labour basis','basisConfirmed',true) as input,
 jsonb_build_object('id','50000000-0000-4000-8000-000000000001','name','Synthetic private library') as dest,
 (payload->'draft'->'draft_data')||jsonb_build_object('labourRate',2,'wasteKind','percent','wasteValue',10,'origins',jsonb_build_object('materialRate','document','labourRate','user','wasteKind','user','wasteValue','user')) as draft,
 jsonb_build_object('measured',10,'afterPitch',10,'required',11,'wasteAdded',1,'materialCost',33,'labourCost',22,'total',55,'pitchApplied',false) as test from requests),
 bindings as (select *, jsonb_build_object('namespace','qc.bip.native-config-review.v1','profileId',stage->>'profileId','profileRevision',2,'stageFingerprint',stage->'intent'->>'fingerprint','draftId',stage->'draft'->>'id','currency','NZD','destination',dest,'input',input,'draft',draft,'test',test)::text as canon from values_for_review),
 digests as (select *,encode(sha256(convert_to(canon,'UTF8')),'hex') as digest from bindings)
 select stage,canon,jsonb_build_object('session_id',stage->'session'->>'id','draft_id',stage->'draft'->>'id','profile_id',stage->>'profileId','profile_revision',2,'company_id',stage->'session'->>'company_id','user_id',stage->'session'->>'user_id','review_digest',digest,'payload',jsonb_build_object('input',input,'destination',dest,'draft',draft,'test',test,'holds','[]'::jsonb,'reviewDigest',digest)) as approval from digests;
select pg_temp.assert_true(not has_function_privilege('authenticated','public.approve_bip_native_configuration(jsonb,jsonb,text)','EXECUTE'),'authenticated RPC denied');
select pg_temp.assert_true(not has_function_privilege('anon','public.approve_bip_native_configuration(jsonb,jsonb,text)','EXECUTE'),'anon RPC denied');
select pg_temp.assert_true(not has_table_privilege('service_role','public.intelligence_bip_native_configuration_approvals','INSERT'),'direct insert denied');
select pg_temp.assert_true(not has_table_privilege('service_role','public.intelligence_bip_native_configuration_approvals','DELETE'),'direct delete denied');
grant select on requests,approvals to service_role;
set local role service_role;
select pg_temp.expect_failure('select public.approve_bip_native_configuration(stage,approval,canon) from approvals','missing stage');
select pg_temp.assert_true(not exists(select 1 from public.intelligence_bip_native_stages),'approval cannot stage');
select public.stage_bip_native_review(payload) from requests;
select pg_temp.expect_failure('select public.approve_bip_native_configuration(stage,approval,canon||'' '') from approvals','changed bytes');
select pg_temp.expect_failure('select public.approve_bip_native_configuration(stage,jsonb_set(approval,''{payload,draft,materialRate}'',''0''),canon) from approvals','tampered material');
select pg_temp.expect_failure('select public.approve_bip_native_configuration(stage,jsonb_set(approval,''{user_id}'',''"20000000-0000-4000-8000-000000000002"''),canon) from approvals','foreign approval');
select public.approve_bip_native_configuration(stage,approval,canon) from approvals;
select public.approve_bip_native_configuration(stage,approval,canon) from approvals;
select pg_temp.assert_true((select count(*)=1 from public.intelligence_bip_native_configuration_approvals),'single exact approval');
select pg_temp.assert_true((select (to_jsonb(a)-'approved_at')=v.approval from public.intelligence_bip_native_configuration_approvals a cross join approvals v),'exact persisted receipt');
select pg_temp.assert_true((select draft_data->'labourRate'='null'::jsonb and status='candidate' from public.pricing_setup_drafts),'original candidate immutable');
select pg_temp.assert_true(not exists(select 1 from public.component_library),'no commercial writes');
reset role;
update public.component_collections set name='Changed library';
set local role service_role;
select pg_temp.expect_failure('select public.approve_bip_native_configuration(stage,approval,canon) from approvals','changed destination');
reset role;
update public.component_collections set name='Synthetic private library';
update public.users set role='member';
set local role service_role;
select pg_temp.expect_failure('select public.approve_bip_native_configuration(stage,approval,canon) from approvals','revoked role');
reset role;
update public.users set role='owner';
set local role service_role;
update public.intelligence_owner_jobs set revision=3,state=state-'nativeDraftIntents';
select pg_temp.assert_true(not exists(select 1 from public.intelligence_bip_native_configuration_approvals),'approval cascade revoked');
select pg_temp.assert_true(not exists(select 1 from public.intelligence_bip_native_stages),'stage revoked');
select pg_temp.assert_true(not exists(select 1 from public.pricing_setup_drafts),'native draft revoked');
select pg_temp.expect_failure('select public.approve_bip_native_configuration(stage,approval,canon) from approvals','delayed retry denied');
reset role;
rollback;
