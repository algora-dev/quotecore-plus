-- Additional minimal table needed by the configuration transaction fixture.
create table public.component_collections(id uuid primary key,company_id uuid not null references public.companies(id),visibility text not null,name text not null);
