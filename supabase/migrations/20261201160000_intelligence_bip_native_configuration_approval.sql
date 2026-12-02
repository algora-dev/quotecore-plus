-- Owner-authorized additive private approval, isolated qualification only.
-- Requires 20261201150000_intelligence_bip_native_stage.sql. No component writes.
begin;
create table public.intelligence_bip_native_configuration_approvals (
 session_id uuid primary key references public.intelligence_bip_native_stages(session_id) on delete cascade,
 draft_id uuid not null unique,
 profile_id uuid not null,
 profile_revision integer not null check(profile_revision>1),
 company_id uuid not null,
 user_id uuid not null,
 review_digest text not null check(review_digest ~ '^[a-f0-9]{64}$'),
 payload jsonb not null,
 approved_at timestamptz not null default now()
);
alter table public.intelligence_bip_native_configuration_approvals enable row level security;
revoke all on public.intelligence_bip_native_configuration_approvals from public,anon,authenticated,service_role;
grant select on public.intelligence_bip_native_configuration_approvals to service_role;
create function public.approve_bip_native_configuration(p_stage jsonb,p_approval jsonb,p_canonical text) returns void language plpgsql security definer set search_path=pg_catalog,public as $$
declare r public.intelligence_bip_native_stages; prior public.intelligence_bip_native_configuration_approvals;
 sid uuid:=(p_stage->'session'->>'id')::uuid; pid uuid:=(p_stage->>'profileId')::uuid; rev integer:=(p_stage->>'profileRevision')::integer;
 c uuid:=(p_stage->'session'->>'company_id')::uuid; u uuid:=(p_stage->'session'->>'user_id')::uuid;
 v jsonb:=p_approval->'payload'; i jsonb:=v->'input'; dest jsonb:=v->'destination'; src jsonb:=p_stage->'draft'->'draft_data'; d jsonb:=v->'draft'; t jsonb:=v->'test';
 h text:=p_approval->>'review_digest'; expected jsonb; library_name text;
begin
 -- Same lock order as staging; serialize against BIP profile CAS and cleanup.
 perform 1 from public.users where id=u and company_id=c and role::text in ('owner','admin') for share;
 if not found then raise exception 'Configuration approval membership unavailable'; end if;
 perform 1 from public.companies where id=c and default_currency::text=p_stage->>'currency' for share;
 if not found then raise exception 'Configuration approval currency changed'; end if;
 perform 1 from public.intelligence_owner_jobs where id=pid and company_id=c and user_id=u and revision=rev for update;
 if not found then raise exception 'Configuration approval revision changed'; end if;
 select * into r from public.intelligence_bip_native_stages where session_id=sid and profile_id=pid and profile_revision=rev and company_id=c and user_id=u for update;
 if not found then raise exception 'Configuration approval requires an existing stage'; end if;
 -- Reuse the existing full stage validation, including validity and exact immutable rows.
 -- The locked existing receipt means this call cannot create a new stage.
 perform public.stage_bip_native_review(p_stage);
 if p_approval is distinct from jsonb_build_object('session_id',r.session_id,'draft_id',r.draft_id,'profile_id',r.profile_id,'profile_revision',r.profile_revision,'company_id',r.company_id,'user_id',r.user_id,'review_digest',h,'payload',v) or h is null or h !~ '^[a-f0-9]{64}$' or v->>'reviewDigest' is distinct from h or v->'holds' is distinct from '[]'::jsonb or v is distinct from jsonb_build_object('input',i,'destination',dest,'draft',d,'test',t,'holds','[]'::jsonb,'reviewDigest',h) then raise exception 'Invalid private approval scope'; end if;
 if p_canonical is null or octet_length(p_canonical)>1000000 or encode(sha256(convert_to(p_canonical,'UTF8')),'hex') is distinct from h or p_canonical::jsonb is distinct from jsonb_build_object('namespace','qc.bip.native-config-review.v1','profileId',r.profile_id,'profileRevision',r.profile_revision,'stageFingerprint',r.intent->>'fingerprint','draftId',r.draft_id,'currency',r.currency,'destination',dest,'input',i,'draft',d,'test',t) then raise exception 'Configuration approval digest changed'; end if;
 select name into library_name from public.component_collections where id=(i->>'destinationId')::uuid and company_id=c and visibility::text='private' for share;
 if not found or dest is distinct from jsonb_build_object('id',i->>'destinationId','name',library_name) then raise exception 'Private destination changed'; end if;
 if i->'basisConfirmed' is distinct from 'true'::jsonb or coalesce(i->>'labourRate','') !~ '^[0-9]{1,9}(\.[0-9]{1,4})?$' or coalesce(i->>'wastePercent','') !~ '^[0-9]{1,9}(\.[0-9]{1,4})?$' or (i->>'wastePercent')::numeric>100 or coalesce(i->>'wasteKind','') not in ('none','percent') or (i->>'wasteKind'='none' and (i->>'wastePercent')::numeric<>0) or length(coalesce(i->>'reason','')) not between 10 and 500 or jsonb_typeof(src->'origins') is distinct from 'object' then raise exception 'Invalid configuration basis'; end if;
 expected:=src||jsonb_build_object('labourRate',(i->>'labourRate')::numeric,'wasteKind',i->>'wasteKind','wasteValue',case when i->>'wasteKind'='none' then null else (i->>'wastePercent')::numeric end,'origins',src->'origins'||jsonb_build_object('labourRate','user','wasteKind','user','wasteValue','user'));
 if d is distinct from expected then raise exception 'Configuration source fields changed'; end if;
 -- The service derives test output using the native engine, never a caller-supplied result.
 -- SQL checks binding, scope and allowed draft delta; this is NOT capacity reservation or commercial approval.
 select * into prior from public.intelligence_bip_native_configuration_approvals where session_id=sid;
 if found then
  if to_jsonb(prior)-'approved_at' is distinct from p_approval then raise exception 'Different configuration already approved; change profile and reprepare'; end if;
  return;
 end if;
 insert into public.intelligence_bip_native_configuration_approvals(session_id,draft_id,profile_id,profile_revision,company_id,user_id,review_digest,payload) values(sid,r.draft_id,pid,rev,c,u,h,v);
end;$$;
revoke all on function public.approve_bip_native_configuration(jsonb,jsonb,text) from public,anon,authenticated,service_role;
grant execute on function public.approve_bip_native_configuration(jsonb,jsonb,text) to service_role;
commit;
