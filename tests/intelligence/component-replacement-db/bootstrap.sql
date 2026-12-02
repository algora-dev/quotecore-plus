-- Minimal synthetic schema for transaction mechanics only. NOT production schema.
CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role BYPASSRLS;
CREATE SCHEMA auth;
CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$SELECT nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$;
CREATE FUNCTION auth.role() RETURNS text LANGUAGE sql STABLE AS $$SELECT current_setting('request.jwt.claim.role',true)$$;
GRANT USAGE ON SCHEMA auth TO PUBLIC;
CREATE TABLE public.companies(id uuid PRIMARY KEY,default_currency text NOT NULL);
CREATE TABLE auth.users(id uuid PRIMARY KEY);
CREATE TABLE public.users(id uuid PRIMARY KEY REFERENCES auth.users(id),company_id uuid REFERENCES public.companies(id),role text);
CREATE FUNCTION public.current_company_id() RETURNS uuid LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog,public AS $$SELECT company_id FROM public.users WHERE id=auth.uid()$$;
CREATE FUNCTION public.company_effective_plan_active(c uuid) RETURNS boolean LANGUAGE sql STABLE AS $$SELECT EXISTS(SELECT 1 FROM public.companies WHERE id=c)$$;
CREATE TABLE public.assistant_section_permissions(company_id uuid PRIMARY KEY,revision integer,permissions jsonb);
CREATE TABLE public.assistant_v2_rollout(company_id uuid PRIMARY KEY,p3 boolean);
CREATE FUNCTION public.sa_v2_actor_context(u uuid) RETURNS jsonb LANGUAGE sql STABLE AS $$SELECT jsonb_build_object('company_id',v.company_id,'revision',p.revision,'permissions',p.permissions) FROM public.users v JOIN public.assistant_section_permissions p USING(company_id) WHERE v.id=u$$;
CREATE TABLE public.component_collections(id uuid PRIMARY KEY,company_id uuid REFERENCES public.companies(id),name text,currency text,is_bootstrap boolean);
CREATE TYPE public.component_type AS ENUM ('main','extra');
CREATE TYPE public.measurement_type AS ENUM ('area','lineal','linear');
CREATE TYPE public.waste_type AS ENUM ('none','percent','fixed');
CREATE TYPE public.input_mode AS ENUM ('calculated','final');
CREATE TYPE public.pitch_type AS ENUM ('none','rafter','valley_hip');
CREATE TABLE public.component_library(id uuid PRIMARY KEY,company_id uuid REFERENCES public.companies(id),collection_id uuid REFERENCES public.component_collections(id),is_active boolean,pricing_setup_practice boolean,quantity_display text,cover_width_mm numeric,quantity_spacing_m numeric,quantity_spacing_allowance_percent numeric,quantity_spacing_round_up smallint);
CREATE TABLE public.quotes(id uuid PRIMARY KEY,company_id uuid REFERENCES public.companies(id),created_by_user_id uuid REFERENCES public.users(id),status text,entry_mode text,measurement_system text,trade text,currency text,component_collection_id uuid REFERENCES public.component_collections(id),acceptance_token text,accepted_at timestamptz,withdrawn_at timestamptz,declined_at timestamptz);
CREATE TABLE public.quote_roof_areas(id uuid PRIMARY KEY,quote_id uuid REFERENCES public.quotes(id));
CREATE TABLE public.quote_components(id uuid PRIMARY KEY,quote_id uuid NOT NULL REFERENCES public.quotes(id),component_library_id uuid REFERENCES public.component_library(id),name text,component_type public.component_type,measurement_type public.measurement_type,input_mode public.input_mode,material_rate numeric(18,4),labour_rate numeric(18,4),waste_type public.waste_type,waste_percent numeric(18,4),waste_fixed numeric(18,4),pitch_type public.pitch_type,calc_pitch_degrees numeric(18,4),final_quantity numeric(18,4),material_cost numeric(18,4),labour_cost numeric(18,4),priced_quantity numeric(18,4),pack_size_snapshot numeric(18,4),calc_audit jsonb,sort_order integer,quantity_display text,cover_width_mm numeric,quantity_spacing_m numeric,quantity_spacing_allowance_percent numeric,quantity_spacing_round_up smallint,units_per_area_enabled boolean,units_per_area numeric);
CREATE TABLE public.quote_component_entries(id uuid PRIMARY KEY,quote_component_id uuid REFERENCES public.quote_components(id),raw_value numeric(18,4),value_after_waste numeric(18,4),pitch_degrees numeric(18,4),sort_order integer);

-- Additional native replacement contract fields (synthetic fixtures only).
ALTER TABLE public.component_library ADD COLUMN name text,ADD COLUMN is_system boolean NOT NULL DEFAULT false,ADD COLUMN component_type public.component_type,ADD COLUMN measurement_type public.measurement_type,ADD COLUMN default_pitch_type public.pitch_type,ADD COLUMN default_waste_type public.waste_type,ADD COLUMN default_material_rate numeric(12,4),ADD COLUMN default_labour_rate numeric(12,4),ADD COLUMN default_waste_percent numeric(12,4),ADD COLUMN default_waste_fixed numeric(12,4);
ALTER TABLE public.quotes ADD COLUMN updated_at timestamptz DEFAULT now(),ADD COLUMN original_summary_snapshot jsonb;
ALTER TABLE public.quote_components ADD COLUMN quote_roof_area_id uuid REFERENCES public.quote_roof_areas(id),ADD COLUMN is_quantity_overridden boolean DEFAULT false,ADD COLUMN is_rate_overridden boolean DEFAULT false,ADD COLUMN is_waste_overridden boolean DEFAULT false,ADD COLUMN is_pitch_overridden boolean DEFAULT false,ADD COLUMN use_custom_pitch boolean DEFAULT false,ADD COLUMN pricing_setup_practice_snapshot boolean DEFAULT false;
ALTER TABLE public.quote_component_entries ADD COLUMN page_id uuid,ADD COLUMN entry_inputs jsonb;
CREATE TABLE public.quote_takeoff_measurements(id uuid PRIMARY KEY,quote_id uuid REFERENCES public.quotes(id),company_id uuid REFERENCES public.companies(id),component_library_id uuid REFERENCES public.component_library(id),quote_roof_area_id uuid REFERENCES public.quote_roof_areas(id),page_id uuid,measurement_type text,measurement_unit text,measurement_value numeric,canvas_points jsonb,entry_inputs jsonb);
CREATE TABLE public.takeoff_sessions(id uuid PRIMARY KEY,quote_id uuid UNIQUE REFERENCES public.quotes(id),version integer NOT NULL);
CREATE TABLE public.customer_quote_lines(id uuid PRIMARY KEY,quote_id uuid REFERENCES public.quotes(id));
CREATE TABLE public.labor_sheet_lines(id uuid PRIMARY KEY,quote_id uuid REFERENCES public.quotes(id));
CREATE TABLE public.quote_shared_measurements(id uuid PRIMARY KEY,quote_id uuid REFERENCES public.quotes(id),source_component_id uuid);
