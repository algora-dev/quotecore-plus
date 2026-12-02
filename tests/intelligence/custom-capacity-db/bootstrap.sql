-- Synthetic minimal schema, no customer or production data.
CREATE ROLE anon NOLOGIN;
CREATE ROLE authenticated NOLOGIN;
CREATE ROLE service_role NOLOGIN;
CREATE TABLE public.companies(id uuid PRIMARY KEY, billing_model text NOT NULL, active boolean NOT NULL DEFAULT true);
CREATE TABLE public.subscription_plans(id integer PRIMARY KEY,component_limit integer);
INSERT INTO subscription_plans VALUES(1,1),(2,50),(3,NULL);
CREATE TABLE public.company_custom_billing(company_id uuid PRIMARY KEY REFERENCES companies(id),purchased_entitlements jsonb);
CREATE TABLE public.component_library(id integer PRIMARY KEY,company_id uuid NOT NULL REFERENCES companies(id),is_active boolean DEFAULT true,is_system boolean DEFAULT false);
CREATE FUNCTION public.company_effective_plan_active(p_company_id uuid) RETURNS boolean LANGUAGE sql STABLE AS $$ SELECT active FROM companies WHERE id=p_company_id $$;
INSERT INTO companies VALUES ('00000000-0000-4000-8000-000000000001','legacy',true),('00000000-0000-4000-8000-000000000002','custom_setup',true),('00000000-0000-4000-8000-000000000003','custom_setup',true),('00000000-0000-4000-8000-000000000004','custom_setup',true),('00000000-0000-4000-8000-000000000005','custom_setup',true),('00000000-0000-4000-8000-000000000006','legacy',false);
INSERT INTO company_custom_billing VALUES ('00000000-0000-4000-8000-000000000001','{"componentLimit":1}'),('00000000-0000-4000-8000-000000000002','{"componentLimit":3}'),('00000000-0000-4000-8000-000000000003','{}'),('00000000-0000-4000-8000-000000000005','{"componentLimit":1}');
GRANT INSERT,SELECT,UPDATE,DELETE ON component_library TO authenticated;
