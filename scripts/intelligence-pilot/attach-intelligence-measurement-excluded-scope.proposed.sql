-- REVIEW ONLY. Scope guard replacement for the installed attachment RPC.
-- Requires 20261215120000_intelligence_unassigned_measurements and the native
-- pricing schema. No table changes or backfill. Pricing is supplied by the
-- trusted server's ordinary scalar buildDraft calculation.
BEGIN;
CREATE OR REPLACE FUNCTION public.qc_attach_intelligence_measurement(p jsonb)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp SET lock_timeout='4s' AS $$
DECLARE
  c uuid := (p->>'company_id')::uuid;
  u uuid := (p->>'user_id')::uuid;
  j uuid := (p->>'job_id')::uuid;
  q uuid := (p->>'quote_id')::uuid;
  m uuid := (p->>'measurement_id')::uuid;
  v integer := (p->>'version')::integer;
  library_snapshot jsonb := p->'library';
  x jsonb := p->'native';
  e jsonb := x->'entry';
  actor jsonb;
  source public.intelligence_unassigned_measurements%ROWTYPE;
  product public.component_library%ROWTYPE;
  inserted public.quote_components%ROWTYPE;
  saved public.quote_component_entries%ROWTYPE;
  evidence jsonb;
  receipt jsonb;
  review_status text;
  expected_type text;
  next_order integer;
BEGIN
  IF auth.role() IS DISTINCT FROM 'service_role' THEN
    RAISE EXCEPTION 'attach_trusted_only' USING ERRCODE='42501';
  END IF;
  IF q IS NULL OR m IS NULL OR v IS NULL OR v<1 OR x->>'id' IS DISTINCT FROM m::text
     OR jsonb_typeof(p->'confirmed') IS DISTINCT FROM 'boolean' THEN
    RAISE EXCEPTION 'attach_identity_invalid' USING ERRCODE='22023';
  END IF;
  PERFORM pg_advisory_xact_lock(('x'||substr(q::text,1,8))::bit(32)::bigint);
  PERFORM 1 FROM public.users WHERE id=u AND company_id=c AND role::text IN ('owner','admin') FOR SHARE;
  IF NOT FOUND OR public.company_effective_plan_active(c) IS DISTINCT FROM true THEN
    RAISE EXCEPTION 'attach_access_changed' USING ERRCODE='42501';
  END IF;
  LOCK TABLE public.assistant_section_permissions,public.assistant_v2_rollout IN SHARE MODE;
  actor := public.sa_v2_actor_context(u);
  IF actor->>'company_id' IS DISTINCT FROM c::text
     OR actor #>> '{permissions,draft_quotes}' IS DISTINCT FROM 'edit'
     OR actor #>> '{permissions,components}' IS DISTINCT FROM 'edit'
     OR actor->'revision' IS DISTINCT FROM p->'permission_revision' THEN
    RAISE EXCEPTION 'attach_permissions_changed' USING ERRCODE='42501';
  END IF;

  -- Hold the source, workspace, quote and private row through both inserts.
  -- A newer drainage revision can legitimately postdate context_revision.
  PERFORM 1 FROM public.intelligence_owner_jobs
    WHERE id=j AND company_id=c AND user_id=u AND revision=(p->>'job_revision')::integer
      AND state->>'archivedAt' IS NULL FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'attach_job_changed' USING ERRCODE='40001'; END IF;
  PERFORM 1 FROM public.intelligence_native_workspaces
    WHERE job_id=j AND company_id=c AND user_id=u AND quote_id=q FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'attach_workspace_changed' USING ERRCODE='40001'; END IF;
  PERFORM 1 FROM public.quotes
    WHERE id=q AND company_id=c AND created_by_user_id=u AND status='draft'
      AND entry_mode='manual' AND measurement_system='metric' AND trade='roofing' AND currency=p->>'currency'
      AND (component_collection_id IS NULL OR component_collection_id=(p #>> '{library,collection_id}')::uuid)
      AND acceptance_token IS NULL AND accepted_at IS NULL AND declined_at IS NULL AND withdrawn_at IS NULL
    FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'attach_quote_changed' USING ERRCODE='40001'; END IF;
  SELECT * INTO source FROM public.intelligence_unassigned_measurements
    WHERE id=m AND company_id=c AND job_id=j AND quote_id=q
      AND measurement_value=(p->>'value')::numeric AND source_geometry_id=p->>'source_geometry_id' FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'attach_value_changed' USING ERRCODE='40001'; END IF;
  evidence := source.entry_inputs->'evidence';
  review_status := coalesce(evidence->>'reviewStatus','confirmed');
  expected_type := CASE evidence->>'unit' WHEN 'm2' THEN 'area' WHEN 'm' THEN 'lineal' WHEN 'each' THEN 'count' END;
  IF expected_type IS NULL OR evidence->>'scope'='excluded'
     OR review_status NOT IN ('confirmed','pending','projected-only')
     OR review_status IS DISTINCT FROM p->>'review_status'
     OR evidence->>'requirement' IN ('fixings','labour','downpipe:fittings')
     OR (expected_type='count' AND source.measurement_value<>trunc(source.measurement_value))
     OR ((review_status<>'confirmed' OR evidence->>'scope' IS DISTINCT FROM 'applicable')
         AND p->'confirmed' IS DISTINCT FROM 'true'::jsonb) THEN
    RAISE EXCEPTION 'attach_review_required' USING ERRCODE='22023';
  END IF;
  receipt := jsonb_build_object('componentId',m,'libraryId',x->>'library_id','version',v,'confirmed',p->'confirmed');
  -- Same confirmed request racing on another connection is a read-only success.
  -- Never reprice or reconstruct entries the user has since changed or deleted.
  IF (source.entry_inputs->>'version')::integer=v+1 AND source.entry_inputs->'attachment'=receipt
     AND EXISTS(SELECT 1 FROM public.quote_components WHERE id=m AND quote_id=q) THEN RETURN m; END IF;
  IF (source.entry_inputs->>'version')::integer IS DISTINCT FROM v THEN
    RAISE EXCEPTION 'attach_version_changed' USING ERRCODE='40001';
  END IF;

  SELECT * INTO product FROM public.component_library
    WHERE id=(x->>'library_id')::uuid AND company_id=c AND is_active IS NOT FALSE
      AND is_system IS FALSE AND pricing_setup_practice IS FALSE FOR SHARE;
  -- Match the scalar planner's fields using database types so equivalent
  -- PostgREST timestamps and numbers compare equal.
  IF NOT FOUND OR jsonb_typeof(library_snapshot) IS DISTINCT FROM 'object'
     OR product.id IS DISTINCT FROM (library_snapshot->>'id')::uuid
     OR product.company_id IS DISTINCT FROM (library_snapshot->>'company_id')::uuid
     OR product.collection_id IS DISTINCT FROM (library_snapshot->>'collection_id')::uuid
     OR product.name IS DISTINCT FROM library_snapshot->>'name'
     OR product.component_type::text IS DISTINCT FROM library_snapshot->>'component_type'
     OR product.measurement_type::text IS DISTINCT FROM library_snapshot->>'measurement_type'
     OR product.default_material_rate IS DISTINCT FROM (library_snapshot->>'default_material_rate')::numeric
     OR product.default_labour_rate IS DISTINCT FROM (library_snapshot->>'default_labour_rate')::numeric
     OR product.default_waste_type::text IS DISTINCT FROM library_snapshot->>'default_waste_type'
     OR product.default_waste_percent IS DISTINCT FROM (library_snapshot->>'default_waste_percent')::numeric
     OR product.default_waste_fixed IS DISTINCT FROM (library_snapshot->>'default_waste_fixed')::numeric
     OR product.pricing_strategy::text IS DISTINCT FROM library_snapshot->>'pricing_strategy'
     OR product.pack_price IS DISTINCT FROM (library_snapshot->>'pack_price')::numeric
     OR product.pack_size IS DISTINCT FROM (library_snapshot->>'pack_size')::numeric
     OR product.pack_coverage_m2 IS DISTINCT FROM (library_snapshot->>'pack_coverage_m2')::numeric
     OR product.quantity_display::text IS DISTINCT FROM library_snapshot->>'quantity_display'
     OR product.cover_width_mm IS DISTINCT FROM (library_snapshot->>'cover_width_mm')::numeric
     OR product.updated_at IS DISTINCT FROM (library_snapshot->>'updated_at')::timestamptz
     OR product.measurement_type::text IS DISTINCT FROM expected_type
     OR product.sold_by='lineal' OR product.units_per_area_enabled IS TRUE
     OR coalesce(product.quantity_spacing_m,0)<>0 OR (expected_type='lineal' AND coalesce(product.cover_width_mm,0)<>0) THEN
    RAISE EXCEPTION 'attach_library_changed' USING ERRCODE='40001';
  END IF;
  PERFORM 1 FROM public.component_collections t JOIN public.companies co ON co.id=t.company_id
    WHERE t.id=product.collection_id AND t.company_id=c AND coalesce(t.currency,co.default_currency)=p->>'currency'
    FOR SHARE OF t,co;
  IF NOT FOUND THEN RAISE EXCEPTION 'attach_currency_changed' USING ERRCODE='40001'; END IF;

  -- The existing reviewed handoff takes the same job/quote locks and requires
  -- an empty destination. Never strand a pending review or duplicate its lines.
  IF EXISTS(
    SELECT 1 FROM public.quote_measurement_imports i
    JOIN public.quote_measurement_import_lines l ON l.import_id=i.id
    LEFT JOIN public.quote_components t ON t.id=l.component_id AND t.quote_id=q AND t.measurement_import_line_id=l.id
    WHERE i.quote_id=q AND i.company_id=c AND i.source_name LIKE 'Intelligence candidate %'
      AND (l.status IN ('candidate','selected') OR (l.status='imported' AND t.id IS NOT NULL
        AND split_part(l.source_excerpt,'; ',3)=evidence->>'requirement'))
  ) OR EXISTS(
    SELECT 1 FROM public.quote_components t WHERE t.quote_id=q AND t.calc_audit->>'intelligenceUnpriced'='true'
      AND t.calc_audit->>'requirement'=evidence->>'requirement'
  ) THEN RAISE EXCEPTION 'attach_existing_handoff' USING ERRCODE='40001'; END IF;

  IF x->>'measurement_type' IS DISTINCT FROM expected_type OR x->>'input_mode' IS DISTINCT FROM 'final'
     OR x->>'pitch_type' IS DISTINCT FROM 'none' OR x->>'area_id' IS NOT NULL
     OR (x->>'material_rate')::numeric IS DISTINCT FROM product.default_material_rate
     OR (x->>'labour_rate')::numeric IS DISTINCT FROM product.default_labour_rate
     OR x->>'waste_type' IS DISTINCT FROM coalesce(product.default_waste_type::text,'none')
     OR (x->>'waste_percent')::numeric IS DISTINCT FROM coalesce(product.default_waste_percent,0)
     OR (x->>'waste_fixed')::numeric IS DISTINCT FROM coalesce(product.default_waste_fixed,0)
     OR jsonb_typeof(x->'calc_audit') IS DISTINCT FROM 'object' OR (x->'calc_audit') ? 'sourceMeasurementVersion'
     OR (e->>'raw_value')::numeric IS DISTINCT FROM source.measurement_value
     OR e->>'pitch_degrees' IS NOT NULL OR (e->>'value_after_waste')::numeric IS NULL
     OR (e->>'value_after_waste')::numeric<=0 OR e->'value_after_waste' IS DISTINCT FROM x->'final_quantity' THEN
    RAISE EXCEPTION 'attach_native_plan_invalid' USING ERRCODE='22023';
  END IF;

  SELECT coalesce(max(sort_order),-1)+1 INTO next_order FROM public.quote_components WHERE quote_id=q;
  INSERT INTO public.quote_components(
    id,quote_id,component_library_id,name,component_type,measurement_type,input_mode,material_rate,labour_rate,
    waste_type,waste_percent,waste_fixed,pitch_type,calc_pitch_degrees,final_quantity,material_cost,labour_cost,
    priced_quantity,pack_size_snapshot,calc_audit,sort_order,quantity_display,cover_width_mm,units_per_area_enabled)
  VALUES(
    m,q,product.id,product.name,product.component_type,product.measurement_type,'final',
    product.default_material_rate,product.default_labour_rate,(x->>'waste_type')::public.waste_type,
    (x->>'waste_percent')::numeric,(x->>'waste_fixed')::numeric,'none',0,(x->>'final_quantity')::numeric,
    (x->>'material_cost')::numeric,(x->>'labour_cost')::numeric,(x->>'priced_quantity')::numeric,
    (x->>'pack_size_snapshot')::numeric,x->'calc_audit',next_order,product.quantity_display,product.cover_width_mm,false)
  RETURNING * INTO inserted;
  INSERT INTO public.quote_component_entries(id,quote_component_id,raw_value,value_after_waste,pitch_degrees,sort_order)
  VALUES((e->>'id')::uuid,m,source.measurement_value,(e->>'value_after_waste')::numeric,NULL,0)
  RETURNING * INTO saved;
  IF saved.raw_value IS DISTINCT FROM source.measurement_value OR saved.value_after_waste IS DISTINCT FROM inserted.final_quantity
     OR inserted.final_quantity IS DISTINCT FROM (x->>'final_quantity')::numeric
     OR inserted.material_cost IS DISTINCT FROM (x->>'material_cost')::numeric
     OR inserted.labour_cost IS DISTINCT FROM (x->>'labour_cost')::numeric
     OR inserted.priced_quantity IS DISTINCT FROM (x->>'priced_quantity')::numeric
     OR inserted.pack_size_snapshot IS DISTINCT FROM (x->>'pack_size_snapshot')::numeric
     OR inserted.calc_audit IS DISTINCT FROM x->'calc_audit' THEN
    RAISE EXCEPTION 'attach_storage_mismatch' USING ERRCODE='40001';
  END IF;
  UPDATE public.intelligence_unassigned_measurements
    SET entry_inputs=entry_inputs||jsonb_build_object('version',v+1,'attachment',receipt),updated_at=now()
    WHERE id=m AND company_id=c AND job_id=j AND quote_id=q AND (entry_inputs->>'version')::integer=v;
  IF NOT FOUND THEN RAISE EXCEPTION 'attach_receipt_changed' USING ERRCODE='40001'; END IF;
  RETURN m;
END;
$$;
REVOKE ALL ON FUNCTION public.qc_attach_intelligence_measurement(jsonb) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.qc_attach_intelligence_measurement(jsonb) TO service_role;
COMMIT;
