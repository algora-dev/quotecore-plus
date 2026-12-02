-- R6.5B377: apply ONLY to the isolated Intelligence database. No commercial tables modified.
begin;
create table public.intelligence_owner_jobs (
 id uuid primary key default gen_random_uuid(), company_id uuid not null references public.companies(id), user_id uuid not null references public.users(id),
 revision integer not null default 1 check(revision>0), state jsonb not null, created_at timestamptz not null default now(), updated_at timestamptz not null default now()
);
create index intelligence_owner_jobs_scope on public.intelligence_owner_jobs(company_id,user_id,updated_at desc);
alter table public.intelligence_owner_jobs enable row level security;
revoke all on public.intelligence_owner_jobs from anon, authenticated;
grant select,insert,update on public.intelligence_owner_jobs to service_role;
create table public.intelligence_owner_rules (
 id uuid primary key, company_id uuid not null references public.companies(id), user_id uuid not null references public.users(id), record jsonb not null,
 created_at timestamptz not null default now(), revoked_at timestamptz, revoked_by uuid references public.users(id)
);
create index intelligence_owner_rules_scope on public.intelligence_owner_rules(company_id,created_at desc);
alter table public.intelligence_owner_rules enable row level security;
revoke all on public.intelligence_owner_rules from anon, authenticated;
grant select,insert,update on public.intelligence_owner_rules to service_role;
insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types) values ('intelligence-owner-private','intelligence-owner-private',false,52428800,array['application/pdf','image/png']);
-- Deny ordinary authenticated storage access even if another permissive policy exists.
create policy intelligence_owner_private_denied on storage.objects as restrictive for all to anon,authenticated using (bucket_id <> 'intelligence-owner-private') with check (bucket_id <> 'intelligence-owner-private');
-- Separate, non-resetting reservation counter. Failed and uncertain requests count.
create table public.intelligence_owner_budget (
 company_id uuid primary key references public.companies(id), reserved_calls integer not null default 0 check(reserved_calls>=0)
);
alter table public.intelligence_owner_budget enable row level security;
revoke all on public.intelligence_owner_budget from anon, authenticated;
grant select,insert,update on public.intelligence_owner_budget to service_role;
create function public.claim_intelligence_owner_scan(p_company uuid,p_user uuid,p_job uuid,p_revision integer,p_cap integer,p_state jsonb)
returns setof public.intelligence_owner_jobs language plpgsql security invoker set search_path=public as $$
declare used integer; changed public.intelligence_owner_jobs;
begin
 if p_cap<1 or p_cap>20 then raise exception 'invalid pilot call limit'; end if;
 insert into public.intelligence_owner_budget(company_id) values(p_company) on conflict(company_id) do nothing;
 select reserved_calls into used from public.intelligence_owner_budget where company_id=p_company for update;
 if used>=p_cap then raise exception 'pilot request allowance exhausted'; end if;
 update public.intelligence_owner_jobs set state=p_state,revision=revision+1,updated_at=now()
 where id=p_job and company_id=p_company and user_id=p_user and revision=p_revision
 returning * into changed;
 if not found then raise exception 'job changed'; end if;
 update public.intelligence_owner_budget set reserved_calls=reserved_calls+1 where company_id=p_company;
 return next changed;
end;$$;
revoke all on function public.claim_intelligence_owner_scan(uuid,uuid,uuid,integer,integer,jsonb) from public,anon,authenticated;
grant execute on function public.claim_intelligence_owner_scan(uuid,uuid,uuid,integer,integer,jsonb) to service_role;
commit;
