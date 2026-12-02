-- Minimal local fixture for the actual migration. NOT a substitute for live Supabase schema/RLS qualification.
-- Run ONLY in a brand-new disposable local cluster, using the companion shell script.
\set ON_ERROR_STOP on
create role anon nologin;
create role authenticated nologin;
create role service_role nologin bypassrls;
create table public.companies(id uuid primary key, default_currency text);
create table public.users(id uuid primary key, company_id uuid references public.companies(id), role text);
create table public.component_library(id uuid primary key default gen_random_uuid(), pricing_setup_draft_id uuid);
create table public.intelligence_owner_jobs(id uuid primary key,company_id uuid not null references public.companies(id),user_id uuid not null references public.users(id),revision integer not null check(revision>0),state jsonb not null,created_at timestamptz not null default now(),updated_at timestamptz not null default now());
create table public.pricing_setup_sessions(id uuid primary key default gen_random_uuid(),company_id uuid not null references public.companies(id) on delete cascade,user_id uuid not null references public.users(id) on delete cascade,source_kind text not null check(source_kind in ('csv','xlsx','pdf','image','text','voice')),source_name text not null default 'Pasted pricing',source_basis text not null default 'unknown' check(source_basis in ('unknown','purchase','selling','mixed')),extracted_count integer not null default 0 check(extracted_count between 0 and 100),created_at timestamptz not null default now(),updated_at timestamptz not null default now(),context_types text[] not null default '{}');
create table public.pricing_setup_drafts(id uuid primary key default gen_random_uuid(),session_id uuid not null references public.pricing_setup_sessions(id) on delete cascade,company_id uuid not null references public.companies(id) on delete cascade,user_id uuid not null references public.users(id) on delete cascade,source_index integer not null,source_excerpt text not null default '',draft_data jsonb not null,status text not null default 'candidate' check(status in ('candidate','selected','confirmed','saved','skipped')),confirmed_hash text,confirmed_at timestamptz,component_id uuid references public.component_library(id) on delete set null,created_at timestamptz not null default now(),updated_at timestamptz not null default now(),unique(session_id,source_index));
alter table public.pricing_setup_sessions enable row level security;
alter table public.pricing_setup_drafts enable row level security;
-- Deliberately permissive test policies: restrictive BIP policies must deny even under these.
create policy fixture_sessions on public.pricing_setup_sessions for all to authenticated using(true) with check(true);
create policy fixture_drafts on public.pricing_setup_drafts for all to authenticated using(true) with check(true);
grant select,insert,update,delete on all tables in schema public to service_role;
grant select,insert,update,delete on public.pricing_setup_sessions,public.pricing_setup_drafts to authenticated;
