-- Extend reviewed-roof-handoff-db/bootstrap.sql in the disposable cluster only.
ALTER TABLE public.component_library
  ADD COLUMN name text, ADD COLUMN component_type public.component_type,
  ADD COLUMN measurement_type public.measurement_type, ADD COLUMN is_system boolean,
  ADD COLUMN default_material_rate numeric, ADD COLUMN default_labour_rate numeric,
  ADD COLUMN default_waste_type public.waste_type, ADD COLUMN default_waste_percent numeric,
  ADD COLUMN default_waste_fixed numeric, ADD COLUMN pricing_strategy text,
  ADD COLUMN pack_price numeric, ADD COLUMN pack_size numeric, ADD COLUMN pack_coverage_m2 numeric,
  ADD COLUMN sold_by text, ADD COLUMN units_per_area_enabled boolean, ADD COLUMN updated_at timestamptz;
ALTER TABLE public.quote_components ALTER COLUMN id SET DEFAULT gen_random_uuid(),
  ADD COLUMN quote_roof_area_id uuid, ADD COLUMN measurement_import_line_id uuid;
ALTER TABLE public.quote_component_entries ALTER COLUMN id SET DEFAULT gen_random_uuid(),
  ADD COLUMN page_id uuid;
ALTER TABLE public.quote_roof_areas ADD COLUMN label text, ADD COLUMN sort_order integer,
  ADD COLUMN computed_sqm numeric, ADD COLUMN final_value_sqm numeric, ADD COLUMN calc_pitch_degrees numeric;
CREATE TABLE public.quote_roof_area_entries(
  quote_roof_area_id uuid, page_id uuid, source text, sqm numeric, pitch_degrees numeric
);
CREATE TABLE public.quote_measurement_imports(id uuid PRIMARY KEY, company_id uuid, quote_id uuid, source_name text);
CREATE TABLE public.quote_measurement_import_lines(id uuid PRIMARY KEY, import_id uuid, status text, component_id uuid, source_excerpt text);
CREATE TABLE public.intelligence_native_workspaces(
  company_id uuid, job_id uuid PRIMARY KEY, user_id uuid, quote_id uuid UNIQUE, context_revision integer, context jsonb
);
CREATE TABLE public.takeoff_sessions(id uuid PRIMARY KEY, quote_id uuid UNIQUE, version integer);
CREATE TABLE public.takeoff_pages(
  id uuid PRIMARY KEY, quote_id uuid, session_id uuid, scale_calibration jsonb, calibration_metadata jsonb, image_revision text
);
CREATE TABLE public.quote_takeoff_measurements(
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), company_id uuid, quote_id uuid, page_id uuid,
  component_library_id uuid, quote_roof_area_id uuid, measurement_type text, measurement_unit text,
  measurement_value numeric, canvas_points jsonb, is_visible boolean, unassigned boolean,
  source_geometry_id text, updated_at timestamptz
);
CREATE FUNCTION public.is_measurement_type_allowed_for_trade(text,text) RETURNS boolean LANGUAGE sql AS
  $$ SELECT $1='roofing' AND $2='count' $$;
