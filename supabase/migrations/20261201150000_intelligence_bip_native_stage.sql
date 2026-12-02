-- R6.5B394b: owner-authorized additive migration. Qualify on isolated DB ONLY.
-- Requires 20261130150000_intelligence_owner_pilot and both native Pricing Setup migrations.
-- Stages private review candidates only; no component or commercial write path.
begin;
create table public.intelligence_bip_native_stages (
 profile_id uuid not null references public.intelligence_owner_jobs(id),
 profile_revision integer not null check(profile_revision>1),
 company_id uuid not null references public.companies(id),
 user_id uuid not null references public.users(id),
 session_id uuid primary key references public.pricing_setup_sessions(id),
 draft_id uuid not null unique references public.pricing_setup_drafts(id),
 intent jsonb not null,
 currency text not null,
 unique(profile_id,profile_revision)
);
alter table public.intelligence_bip_native_stages enable row level security;
revoke all on public.intelligence_bip_native_stages from public,anon,authenticated,service_role;
grant select on public.intelligence_bip_native_stages to service_role;
-- Even if another permissive policy exists, ordinary authenticated clients cannot read or mutate these rows.
create policy bip_native_session_private on public.pricing_setup_sessions as restrictive for all to anon,authenticated
 using (not ('bip-private-native-review-v1'=any(context_types))) with check (not ('bip-private-native-review-v1'=any(context_types)));
create policy bip_native_draft_private on public.pricing_setup_drafts as restrictive for all to anon,authenticated
 using (not (substring(id::text,15,1)='8' and source_excerpt like 'BIP candidate %')) with check (not (substring(id::text,15,1)='8' and source_excerpt like 'BIP candidate %'));
-- Native ordinary draft IDs are database-generated v4. Reserve v8 from component linkage,
-- including stale requests after cleanup. Defense in depth for legacy server-side admin mutations. Revocation removes receipt first,
-- then removes the native rows within the same DB transaction. Receipt writes are RPC/trigger only.
create function public.guard_bip_native_candidate() returns trigger language plpgsql security definer set search_path=pg_catalog,public as $$
begin
 if tg_op='INSERT' then
  if substring(new.session_id::text,15,1)='8' and new.source_index<>1 then raise exception 'Reserved native review session has exactly one source index'; end if;
  if exists(select 1 from public.intelligence_bip_native_stages where session_id=new.session_id) then raise exception 'BIP review session cannot accept additional drafts'; end if;
  return new;
 end if;
 if tg_table_name='pricing_setup_sessions' then
  if exists(select 1 from public.intelligence_bip_native_stages where session_id=old.id) then raise exception 'BIP review session is immutable'; end if;
 else
  if exists(select 1 from public.intelligence_bip_native_stages where draft_id=old.id or session_id=old.session_id) then raise exception 'BIP review draft is immutable'; end if;
 end if;
 if tg_op='DELETE' then return old; end if;
 if tg_table_name='pricing_setup_drafts' then
  if substring(new.session_id::text,15,1)='8' and new.source_index<>1 then raise exception 'Reserved native review session has exactly one source index'; end if;
  if exists(select 1 from public.intelligence_bip_native_stages where session_id=new.session_id) then raise exception 'BIP review session cannot accept additional drafts'; end if;
 end if;
 return new;
end;$$;
revoke all on function public.guard_bip_native_candidate() from public,anon,authenticated,service_role;
create trigger bip_native_guard_session before update or delete on public.pricing_setup_sessions for each row execute function public.guard_bip_native_candidate();
create trigger bip_native_guard_draft before insert or update or delete on public.pricing_setup_drafts for each row execute function public.guard_bip_native_candidate();
create function public.guard_bip_native_component() returns trigger language plpgsql security definer set search_path=pg_catalog,public as $$
begin
 if new.pricing_setup_draft_id is not null and (substring(new.pricing_setup_draft_id::text,15,1)='8' or exists(select 1 from public.intelligence_bip_native_stages where draft_id=new.pricing_setup_draft_id)) then raise exception 'BIP candidate cannot create a component'; end if;
 return new;
end;$$;
revoke all on function public.guard_bip_native_component() from public,anon,authenticated,service_role;
create trigger bip_native_guard_component before insert or update of pricing_setup_draft_id on public.component_library for each row execute function public.guard_bip_native_component();
-- Conservative lifecycle: any profile revision/state change revokes all staged copies.
-- This also serializes with staging (the RPC locks the same profile row).
create function public.revoke_bip_native_on_profile_change() returns trigger language plpgsql security definer set search_path=pg_catalog,public as $$
declare r public.intelligence_bip_native_stages;
begin
 if tg_op='UPDATE' then
  if new.revision=old.revision and new.state=old.state and new.company_id=old.company_id and new.user_id=old.user_id then return new; end if;
 end if;
 for r in select * from public.intelligence_bip_native_stages where profile_id=old.id for update loop
  if exists(select 1 from public.component_library where pricing_setup_draft_id=r.draft_id) or not exists(select 1 from public.pricing_setup_drafts where id=r.draft_id and session_id=r.session_id and company_id=r.company_id and user_id=r.user_id and status='candidate' and confirmed_hash is null and confirmed_at is null and component_id is null) or (select count(*) from public.pricing_setup_drafts where session_id=r.session_id)<>1 then raise exception 'BIP native candidate unexpectedly changed; reconciliation required'; end if;
  delete from public.intelligence_bip_native_stages where session_id=r.session_id;
  delete from public.pricing_setup_sessions where id=r.session_id and company_id=r.company_id and user_id=r.user_id and 'bip-private-native-review-v1'=any(context_types);
  if not found or exists(select 1 from public.pricing_setup_drafts where id=r.draft_id) then raise exception 'BIP native cleanup not verified'; end if;
 end loop;
 if tg_op='DELETE' then return old; end if;
 return new;
end;$$;
revoke all on function public.revoke_bip_native_on_profile_change() from public,anon,authenticated,service_role;
create trigger bip_native_profile_revoke before update or delete on public.intelligence_owner_jobs for each row execute function public.revoke_bip_native_on_profile_change();
create function public.stage_bip_native_review(p_request jsonb) returns void language plpgsql security definer set search_path=pg_catalog,public as $$
declare s jsonb:=p_request->'session'; d jsonb:=p_request->'draft'; i jsonb:=p_request->'intent';
 c uuid:=(s->>'company_id')::uuid; u uuid:=(s->>'user_id')::uuid; pid uuid:=(p_request->>'profileId')::uuid;
 sid uuid:=(s->>'id')::uuid; did uuid:=(d->>'id')::uuid; rev integer:=(p_request->>'profileRevision')::integer;
 cur text:=p_request->>'currency'; p public.intelligence_owner_jobs; j jsonb; doc jsonb; candidate jsonb; n integer;
 prior public.intelligence_bip_native_stages; sd jsonb:=d->'draft_data'; today date:=(now() at time zone 'UTC')::date;
 canon text:=p_request->>'draftCanonical'; rv text:=p_request->>'rulebookVersion'; h text; expected uuid;
begin
 if p_request->'commercialAuthorized' is distinct from 'false'::jsonb or c is null or u is null or pid is null or sid is null or did is null or sid=did or substring(sid::text,15,1)<>'8' or substring(did::text,15,1)<>'8' or rev is null or cur is null or cur !~ '^[A-Z]{3}$' then raise exception 'Invalid BIP stage request'; end if;
 -- Verify the deterministic BIP profile identity (UUID v8 derived from the canonical scope).
 h:=encode(sha256(convert_to(format('{"company":"%s","namespace":"qc.owner.bip.v1","user":"%s"}',c,u),'UTF8')),'hex');
 expected:=format('%s-%s-8%s-b%s-%s',substr(h,1,8),substr(h,9,4),substr(h,14,3),substr(h,18,3),substr(h,21,12))::uuid;
 if pid is distinct from expected then raise exception 'Invalid BIP profile identity'; end if;
 -- Lock actual membership and currency, not merely server-cached auth context.
 perform 1 from public.users where id=u and company_id=c and role::text in ('owner','admin') for share;
 if not found then raise exception 'BIP stage membership unavailable'; end if;
 perform 1 from public.companies where id=c and default_currency::text=cur for share;
 if not found then raise exception 'BIP stage currency changed'; end if;
 select * into p from public.intelligence_owner_jobs where id=pid and company_id=c and user_id=u and revision=rev for update;
 if not found or p.state->>'kind' is distinct from 'bip-v1' then raise exception 'BIP stage revision changed'; end if;
 if jsonb_typeof(i) is distinct from 'object' or i->>'actor' is distinct from u::text or (i->>'profileRevision')::integer is distinct from rev-1 or coalesce(i->>'key','') !~ '^[a-f0-9]{64}$' or coalesce(i->>'fingerprint','') !~ '^[a-f0-9]{64}$' or coalesce(i->>'draftDigest','') !~ '^[a-f0-9]{64}$' or coalesce(i->>'sourceHash','') !~ '^[a-f0-9]{64}$' then raise exception 'Invalid BIP intent'; end if;
 select count(*) into n from jsonb_array_elements(coalesce(p.state->'nativeDraftIntents','[]'::jsonb)) as t(value) where t.value=i;
 if n<>1 then raise exception 'BIP intent not current'; end if;
 select value into strict j from jsonb_array_elements(p.state->'jobs') where value->>'id'=i->>'jobId';
 select value into strict doc from jsonb_array_elements(j->'documents') where value->>'id'=i->>'documentId';
 n:=(i->>'candidateIndex')::integer;
 if n is null or n<0 then raise exception 'Invalid BIP candidate index'; end if;
 h:=encode(sha256(convert_to(format('{"candidateIndex":%s,"company":"%s","namespace":"qc.bip.native-draft-intent.v1","sourceHash":"%s","user":"%s"}',n,c,i->>'sourceHash',u),'UTF8')),'hex');
 if i->>'key' is distinct from h then raise exception 'Invalid BIP intent identity'; end if;
 h:=encode(sha256(convert_to(format('{"key":"%s","namespace":"qc.bip.native-stage.session.v1"}',i->>'key'),'UTF8')),'hex');
 expected:=format('%s-%s-8%s-b%s-%s',substr(h,1,8),substr(h,9,4),substr(h,14,3),substr(h,18,3),substr(h,21,12))::uuid;
 if sid is distinct from expected then raise exception 'Invalid BIP session identity'; end if;
 h:=encode(sha256(convert_to(format('{"key":"%s","namespace":"qc.bip.native-stage.draft.v1"}',i->>'key'),'UTF8')),'hex');
 expected:=format('%s-%s-8%s-b%s-%s',substr(h,1,8),substr(h,9,4),substr(h,14,3),substr(h,18,3),substr(h,21,12))::uuid;
 if did is distinct from expected then raise exception 'Invalid BIP draft identity'; end if;
 candidate:=doc->'pricingAnalysis'->'candidates'->n;
 if n is null or n<0 or j->>'purpose' is distinct from 'pricing' or j->'heldOut' is distinct from 'false'::jsonb or doc->>'status' is distinct from 'registered' or doc->>'withdrawnAt' is not null or doc->>'deletion' is not null or coalesce(doc->>'format','') not in ('csv','xlsx') or doc->>'hash' is distinct from i->>'sourceHash' or doc->'pricingAnalysis'->>'sourceHash' is distinct from doc->>'hash' or doc->'pricingAnalysis'->'incomplete' is distinct from 'false'::jsonb or not coalesce(doc->'confirmedPrices' @> jsonb_build_array(n),false) or candidate is null or candidate ? 'pack' or candidate->>'tax' is distinct from 'exclusive' or candidate->>'currency' is distinct from cur or candidate->>'validFrom' is null or candidate->>'validUntil' is null or (candidate->>'validFrom')::date>today or (candidate->>'validUntil')::date<today then raise exception 'BIP stage source no longer eligible'; end if;
 if s is distinct from jsonb_build_object('id',sid,'company_id',c,'user_id',u,'source_kind',doc->>'format','source_name','BIP supplier draft review','source_basis','purchase','extracted_count',1,'context_types',jsonb_build_array('bip-private-native-review-v1')) or d is distinct from jsonb_build_object('id',did,'session_id',sid,'company_id',c,'user_id',u,'source_index',1,'source_excerpt','BIP candidate '||(i->>'key'),'draft_data',sd,'status','candidate','confirmed_hash',null,'confirmed_at',null,'component_id',null) then raise exception 'Invalid native candidate rows'; end if;
 -- Hash the exact canonical bytes that the server derives; also parse and compare the JSONB content.
 -- This avoids PostgreSQL JSONB serialization order/decimal differences from canonical JS.
 if rv is null or length(rv) not between 1 and 100 or canon is null or octet_length(canon)>1000000 or encode(sha256(convert_to(canon,'UTF8')),'hex') is distinct from i->>'draftDigest' or canon::jsonb is distinct from jsonb_build_object('rulebookVersion',rv,'draft',sd) then raise exception 'BIP native draft digest changed'; end if;
 -- The server re-parses original bytes and native rulebook/schema. SQL also checks literal identity and incomplete material-only basis.
 if jsonb_typeof(sd) is distinct from 'object' or sd->>'name' is distinct from candidate->>'product' or sd->>'sku' is distinct from candidate->>'sku' or sd->>'sourceUnit' is distinct from candidate->>'unit' or (sd->>'sourcePrice')::numeric is distinct from (candidate->>'rate')::numeric or sd->>'priceBasis' is distinct from 'purchase' or coalesce((sd->>'materialRate')::numeric,0)<=0 or sd->'labourRate' is distinct from 'null'::jsonb or sd->>'wasteKind' is distinct from 'unknown' or sd->'wasteValue' is distinct from 'null'::jsonb or sd->'practicePricing' is distinct from 'false'::jsonb or sd->>'pricingStrategy' is distinct from 'per_unit' or sd->'packPrice' is distinct from 'null'::jsonb or sd->'packSize' is distinct from 'null'::jsonb then raise exception 'Invalid material-only native draft'; end if;
 select * into prior from public.intelligence_bip_native_stages where profile_id=pid and profile_revision=rev;
 if found then
  if prior.session_id is distinct from sid or prior.draft_id is distinct from did or prior.intent is distinct from i or prior.currency is distinct from cur or prior.company_id is distinct from c or prior.user_id is distinct from u or (select to_jsonb(x)-'created_at'-'updated_at' from public.pricing_setup_sessions x where id=sid) is distinct from s or (select to_jsonb(x)-'created_at'-'updated_at' from public.pricing_setup_drafts x where id=did) is distinct from d or (select count(*) from public.pricing_setup_drafts where session_id=sid)<>1 then raise exception 'BIP stage conflict'; end if;
  return;
 end if;
 -- No upsert or repair. Unique collisions or any failure roll back the entire transaction.
 insert into public.pricing_setup_sessions(id,company_id,user_id,source_kind,source_name,source_basis,extracted_count,context_types) values(sid,c,u,doc->>'format','BIP supplier draft review','purchase',1,array['bip-private-native-review-v1']);
 insert into public.pricing_setup_drafts(id,session_id,company_id,user_id,source_index,source_excerpt,draft_data,status) values(did,sid,c,u,1,'BIP candidate '||(i->>'key'),sd,'candidate');
 insert into public.intelligence_bip_native_stages(profile_id,profile_revision,company_id,user_id,session_id,draft_id,intent,currency) values(pid,rev,c,u,sid,did,i,cur);
end;$$;
revoke all on function public.stage_bip_native_review(jsonb) from public,anon,authenticated,service_role;
grant execute on function public.stage_bip_native_review(jsonb) to service_role;
commit;
