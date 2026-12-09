-- Disposable transaction contract only; never deploy this synthetic schema.
ALTER TABLE public.companies ADD COLUMN default_tax_rate numeric DEFAULT 15;
ALTER TABLE public.quotes ADD COLUMN customer_name text,ADD COLUMN job_name text,ADD COLUMN notes_internal text,ADD COLUMN tax_rate numeric DEFAULT 0,
 ADD COLUMN show_quantity_column boolean NOT NULL DEFAULT false,ADD COLUMN hide_line_prices boolean NOT NULL DEFAULT false,ADD COLUMN hide_totals boolean NOT NULL DEFAULT false,
 ADD COLUMN material_margin_percent numeric,ADD COLUMN labor_margin_percent numeric,ADD COLUMN material_margin_enabled boolean NOT NULL DEFAULT false,ADD COLUMN labor_margin_enabled boolean NOT NULL DEFAULT false,
 ADD COLUMN cq_company_name text,ADD COLUMN cq_company_address text,ADD COLUMN cq_company_phone text,ADD COLUMN cq_company_email text,ADD COLUMN cq_company_logo_url text,ADD COLUMN cq_footer_text text;
CREATE TABLE public.customer_quote_templates(id uuid PRIMARY KEY,company_id uuid REFERENCES public.companies(id),name text,company_name text,company_address text,company_phone text,company_email text,company_logo_url text,footer_text text);
CREATE TABLE public.company_taxes(id uuid PRIMARY KEY,company_id uuid,name text,rate_percent numeric,sort_order integer,archived_at timestamptz);
CREATE TABLE public.quote_taxes(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),quote_id uuid REFERENCES public.quotes(id),source_tax_id uuid,name text,rate_percent numeric,sort_order integer,include_in_quote boolean,include_in_labor boolean);
CREATE TABLE public.fixture_native_creation_calls(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),company_id uuid,quote_id uuid);
-- Native gateway stand-in: the test verifies delegation, billing rejection,
-- transaction rollback and exact native payload. It does not qualify the live
-- provider's complete billing schema or replace the separate billing tests.
CREATE FUNCTION public.create_quote_atomic(p_company_id uuid,p_user_id uuid,p_payload jsonb) RETURNS uuid LANGUAGE plpgsql AS $$
DECLARE q uuid:=gen_random_uuid();
BEGIN
 IF p_payload->>'customer_name'='Reject by native billing' THEN RAISE EXCEPTION 'quote_limit_reached' USING ERRCODE='P0002';END IF;
 INSERT INTO public.fixture_native_creation_calls(company_id,quote_id) VALUES(p_company_id,q);
 INSERT INTO public.quotes(id,company_id,created_by_user_id,status,entry_mode,measurement_system,trade,currency,component_collection_id,customer_name,job_name,notes_internal,tax_rate,material_margin_percent,labor_margin_percent,material_margin_enabled,labor_margin_enabled,cq_company_name,cq_company_address,cq_company_phone,cq_company_email,cq_company_logo_url,cq_footer_text)
 VALUES(q,p_company_id,p_user_id,'draft',p_payload->>'entry_mode',p_payload->>'measurement_system',p_payload->>'trade',p_payload->>'currency',(p_payload->>'component_collection_id')::uuid,p_payload->>'customer_name',p_payload->>'job_name',p_payload->>'notes_internal',(p_payload->>'tax_rate')::numeric,(p_payload->>'material_margin_percent')::numeric,(p_payload->>'labor_margin_percent')::numeric,coalesce((p_payload->>'material_margin_enabled')::boolean,false),coalesce((p_payload->>'labor_margin_enabled')::boolean,false),p_payload->>'cq_company_name',p_payload->>'cq_company_address',p_payload->>'cq_company_phone',p_payload->>'cq_company_email',p_payload->>'cq_company_logo_url',p_payload->>'cq_footer_text');
 RETURN q;
END;$$;
GRANT SELECT ON public.users TO authenticated;
