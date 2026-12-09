-- Extend only the disposable synthetic schema. Never apply to a real database.
ALTER TYPE public.measurement_type ADD VALUE 'multi_lineal';
ALTER TYPE public.measurement_type ADD VALUE 'count';
ALTER TYPE public.measurement_type ADD VALUE 'fixed';
ALTER TYPE public.measurement_type ADD VALUE 'quantity_by_spacing';
ALTER TYPE public.waste_type ADD VALUE 'fixed';
ALTER TYPE public.waste_type ADD VALUE 'fixed_per_segment';
ALTER TABLE public.quote_component_entries ADD COLUMN entry_inputs jsonb;
ALTER TABLE public.quote_components ADD COLUMN required_units numeric(18,4);
