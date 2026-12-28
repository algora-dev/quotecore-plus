-- REVIEW ONLY. Apply both replacements together after the native pricing schema,
-- 20261215120000_intelligence_unassigned_measurements, 20261216185000_intelligence_takeoff_canvas
-- and 20261219130000_intelligence_takeoff_components. Includes the attachment
-- excluded-scope proposal. Do not reapply the older definitions afterwards.
-- No schema or data changes. Both RPCs serialize on the quote advisory lock.
BEGIN;
SET LOCAL lock_timeout = '5s';

CREATE OR REPLACE FUNCTION public.qc_attach_intelligence_measurement(p jsonb)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' SET lock_timeout='4s' AS $$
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

  -- Check every imported page while holding the quote lock. Assignment alone
  -- matters, even if a manual product suppressed the native component payload.
  IF evidence->>'requirement'='downpipe:outlets' AND EXISTS (
    SELECT 1 FROM public.quote_takeoff_measurements mark
    JOIN public.takeoff_pages tp ON tp.id=mark.page_id AND tp.quote_id=q
    JOIN public.component_library cl ON cl.id=mark.component_library_id
    WHERE mark.quote_id=q AND tp.intelligence_import IS NOT NULL
      AND cl.is_system IS FALSE AND mark.measurement_type='point'
      AND mark.entry_inputs->>'origin'='intelligence-canvas-v1'
      -- Match intelligenceMarkKind for older markers without an explicit kind.
      AND (mark.entry_inputs->>'intelligence_kind'='downpipe-outlet' OR (
        (jsonb_typeof(mark.entry_inputs->'intelligence_kind') IS DISTINCT FROM 'string'
          OR mark.entry_inputs->>'intelligence_kind'='')
        AND lower(mark.entry_inputs->>'intelligence_label') LIKE 'downpipe outlet%'
      ))
  ) THEN
    RAISE EXCEPTION 'attach_outlet_takeoff_conflict' USING ERRCODE='40001';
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

CREATE OR REPLACE FUNCTION public.qc_save_intelligence_takeoff(p_quote_id uuid,p_payload jsonb)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  scoped_page uuid := nullif(p_payload->>'current_page_id','')::uuid;
  target_id uuid := nullif(p_payload->>'target_roof_area_id','')::uuid;
  submitted integer := (p_payload->>'session_version')::integer;
  calibration jsonb := p_payload->'calibration';
  page public.takeoff_pages%ROWTYPE;
  roof_area uuid;
  rows jsonb := coalesce(p_payload->'measurements','[]'::jsonb);
  payload_components jsonb;
  removed uuid[];
  source_changed boolean;
  replace_orphans boolean;
  system_before jsonb;
  system_after jsonb;
BEGIN
  IF auth.uid() IS NULL OR submitted IS NULL OR scoped_page IS NULL THEN
    RAISE EXCEPTION 'Current Takeoff page and version required' USING ERRCODE='42501';
  END IF;
  PERFORM pg_advisory_xact_lock(('x' || substr(p_quote_id::text,1,8))::bit(32)::bigint);
  SELECT p.* INTO page FROM public.takeoff_pages p
    JOIN public.quotes q ON q.id=p.quote_id
    JOIN public.intelligence_native_workspaces w ON w.quote_id=q.id AND w.company_id=q.company_id
    JOIN public.users u ON u.id=auth.uid() AND u.company_id=q.company_id
    WHERE q.id=p_quote_id AND q.status='draft' AND q.acceptance_token IS NULL
      AND q.accepted_at IS NULL AND q.declined_at IS NULL AND q.withdrawn_at IS NULL
      AND w.user_id=u.id AND q.created_by_user_id=u.id
      AND p.id=scoped_page AND p.intelligence_import IS NOT NULL FOR UPDATE OF p,q;
  IF NOT FOUND THEN RAISE EXCEPTION 'Editable Intelligence Takeoff unavailable' USING ERRCODE='42501'; END IF;

  -- Recheck the submitted marks before any page or component changes. An
  -- attachment receipt stops blocking as soon as its native line is deleted.
  IF EXISTS (
    SELECT 1 FROM jsonb_array_elements(rows) mark
    JOIN public.component_library cl ON cl.id=nullif(mark->>'component_library_id','')::uuid
    WHERE cl.is_system IS FALSE AND mark->>'measurement_type'='point'
      AND mark #>> '{entry_inputs,origin}'='intelligence-canvas-v1'
      -- Match intelligenceMarkKind for older markers without an explicit kind.
      AND (mark #>> '{entry_inputs,intelligence_kind}'='downpipe-outlet' OR (
        (jsonb_typeof(mark #> '{entry_inputs,intelligence_kind}') IS DISTINCT FROM 'string'
          OR mark #>> '{entry_inputs,intelligence_kind}'='')
        AND lower(mark #>> '{entry_inputs,intelligence_label}') LIKE 'downpipe outlet%'
      ))
  ) AND EXISTS (
    SELECT 1 FROM public.intelligence_unassigned_measurements u
    JOIN public.quote_components qc ON qc.id=u.id AND qc.quote_id=p_quote_id
    WHERE u.quote_id=p_quote_id AND u.entry_inputs ? 'attachment'
      AND u.entry_inputs #>> '{evidence,requirement}'='downpipe:outlets'
  ) THEN
    RAISE EXCEPTION 'takeoff_outlet_count_conflict' USING ERRCODE='40001';
  END IF;

  roof_area := nullif(page.intelligence_import->>'roofAreaId','')::uuid;
  replace_orphans := target_id IS NULL OR target_id=roof_area OR EXISTS (
    SELECT FROM jsonb_array_elements(rows) m WHERE m #>> '{entry_inputs,origin}'='intelligence-canvas-v1'
  );
  IF EXISTS (
    SELECT FROM jsonb_array_elements(rows) AS m
    WHERE m #>> '{entry_inputs,origin}'='intelligence-canvas-v1' AND m->>'page_id' IS DISTINCT FROM scoped_page::text
  ) THEN RAISE EXCEPTION 'Intelligence marks must stay on the selected Takeoff page'; END IF;

  SELECT coalesce(jsonb_agg(mark ORDER BY mark),'[]'::jsonb) INTO system_before
  FROM (
    SELECT jsonb_build_array(m.component_library_id,m.quote_roof_area_id,m.measurement_type,
      m.measurement_unit,m.measurement_value,m.canvas_points,m.is_visible) AS mark
    FROM public.quote_takeoff_measurements m JOIN public.component_library lib ON lib.id=m.component_library_id
    WHERE m.quote_id=p_quote_id AND m.page_id=scoped_page AND lib.company_id=m.company_id
      AND lib.is_system AND m.measurement_type='line'
  ) saved_system_lines;

  SELECT EXISTS (
    SELECT FROM public.quote_takeoff_measurements old
    WHERE old.quote_id=p_quote_id AND old.page_id=scoped_page AND old.entry_inputs->>'origin'='intelligence-canvas-v1'
      AND (target_id IS NULL OR old.quote_roof_area_id=target_id OR (old.quote_roof_area_id IS NULL AND replace_orphans))
      AND NOT EXISTS (
        SELECT FROM jsonb_array_elements(rows) m
        WHERE m #>> '{entry_inputs,origin}'='intelligence-canvas-v1'
          AND m #>> '{entry_inputs,source_geometry_id}'=old.entry_inputs->>'source_geometry_id'
          AND nullif(m->>'component_library_id','')::uuid IS NOT DISTINCT FROM old.component_library_id
          AND (m->>'measurement_value')::numeric=old.measurement_value
          AND m->'canvas_points'=old.canvas_points
          AND m #> '{entry_inputs,intelligence_pitch}' IS NOT DISTINCT FROM old.entry_inputs->'intelligence_pitch'
          AND m #> '{entry_inputs,intelligence_pitch_pending}' IS NOT DISTINCT FROM old.entry_inputs->'intelligence_pitch_pending'
          AND m #> '{entry_inputs,intelligence_kind}' IS NOT DISTINCT FROM old.entry_inputs->'intelligence_kind'
          AND m->>'is_visible'=old.is_visible::text
      )
  ) INTO source_changed;

  DELETE FROM public.quote_takeoff_measurements m
    WHERE m.quote_id=p_quote_id AND m.page_id=scoped_page
      AND m.entry_inputs->>'origin'='intelligence-canvas-v1'
      AND ((m.quote_roof_area_id IS NULL AND replace_orphans) OR
        (m.component_library_id IS NULL AND m.measurement_type IN ('line','point')
          AND (target_id IS NULL OR m.quote_roof_area_id=target_id)));

  -- Native entry replacement is safe only for rows created by this handoff.
  -- For an existing manual or reviewed (library, area) match, keep the marks
  -- editable privately without sending a component payload into the native RPC.
  SELECT coalesce(jsonb_agg(c),'[]'::jsonb) INTO payload_components
  FROM jsonb_array_elements(coalesce(p_payload->'components','[]'::jsonb)) c
  WHERE NOT EXISTS (SELECT FROM public.component_library lib WHERE lib.id=nullif(c->>'component_library_id','')::uuid AND lib.is_system)
  AND NOT EXISTS (
    SELECT FROM public.quote_components q
    WHERE q.quote_id=p_quote_id AND q.component_library_id=nullif(c->>'component_library_id','')::uuid
      AND (q.quote_roof_area_id IS NOT DISTINCT FROM nullif(c->>'quote_roof_area_id','')::uuid
        OR nullif(c->>'quote_roof_area_id','') IS NULL
        OR (q.quote_roof_area_id IS NULL AND (q.measurement_import_line_id IS NOT NULL OR NOT q.intelligence_takeoff_owned)))
      AND (q.measurement_import_line_id IS NOT NULL OR NOT q.intelligence_takeoff_owned
        OR EXISTS (SELECT FROM public.quote_component_entries e WHERE e.quote_component_id=q.id AND e.page_id IS NULL))
  );

  SELECT array_agg(q.id) INTO removed FROM public.quote_components q
    WHERE q.quote_id=p_quote_id AND q.measurement_import_line_id IS NULL AND q.intelligence_takeoff_owned
      AND (target_id IS NULL OR q.quote_roof_area_id=target_id)
      AND EXISTS (SELECT FROM public.quote_component_entries e WHERE e.quote_component_id=q.id AND e.page_id=scoped_page)
      AND NOT EXISTS (SELECT FROM jsonb_array_elements(payload_components) c
        WHERE q.component_library_id=nullif(c->>'component_library_id','')::uuid
          AND q.quote_roof_area_id IS NOT DISTINCT FROM nullif(c->>'quote_roof_area_id','')::uuid)
      AND NOT EXISTS (SELECT FROM public.quote_component_entries e WHERE e.quote_component_id=q.id AND e.page_id IS NULL);

  PERFORM public.save_takeoff_atomic(p_quote_id,p_payload||jsonb_build_object('components',payload_components));

  UPDATE public.quote_components q SET intelligence_takeoff_owned=true
  WHERE q.quote_id=p_quote_id AND q.measurement_import_line_id IS NULL
    AND EXISTS (SELECT FROM jsonb_array_elements(payload_components) c
      WHERE q.component_library_id=nullif(c->>'component_library_id','')::uuid
        AND (q.quote_roof_area_id IS NOT DISTINCT FROM nullif(c->>'quote_roof_area_id','')::uuid OR nullif(c->>'quote_roof_area_id','') IS NULL))
    AND EXISTS (SELECT FROM public.quote_component_entries e WHERE e.quote_component_id=q.id AND e.page_id=scoped_page);

  DELETE FROM public.quote_component_entries WHERE quote_component_id=ANY(removed) AND page_id=scoped_page;
  UPDATE public.quote_components q SET final_quantity=total.qty,material_cost=total.qty*q.material_rate,labour_cost=total.qty*q.labour_rate
  FROM (SELECT quote_component_id,sum(value_after_waste) qty FROM public.quote_component_entries
        WHERE quote_component_id=ANY(removed) GROUP BY quote_component_id) total WHERE q.id=total.quote_component_id;
  DELETE FROM public.quote_components q WHERE q.id=ANY(removed)
    AND NOT EXISTS (SELECT FROM public.quote_component_entries e WHERE e.quote_component_id=q.id);

  IF roof_area IS NOT NULL AND (target_id IS NULL OR target_id=roof_area) THEN
    IF NOT EXISTS (SELECT FROM jsonb_array_elements(coalesce(p_payload->'roof_areas','[]'::jsonb)) a
      WHERE nullif(a->>'quote_roof_area_id','')::uuid=roof_area) THEN
      DELETE FROM public.quote_roof_area_entries WHERE quote_roof_area_id=roof_area AND page_id=scoped_page AND source='takeoff';
    END IF;
    UPDATE public.quote_roof_areas a SET computed_sqm=v.sqm,final_value_sqm=v.sqm,calc_pitch_degrees=v.pitch
    FROM (SELECT coalesce(sum(sqm),0) sqm, CASE WHEN min(pitch_degrees)=max(pitch_degrees)
      THEN min(pitch_degrees) END pitch FROM public.quote_roof_area_entries WHERE quote_roof_area_id=roof_area) v
    WHERE a.id=roof_area AND a.quote_id=p_quote_id;
  END IF;
  SELECT coalesce(jsonb_agg(mark ORDER BY mark),'[]'::jsonb) INTO system_after
  FROM (
    SELECT jsonb_build_array(m.component_library_id,m.quote_roof_area_id,m.measurement_type,
      m.measurement_unit,m.measurement_value,m.canvas_points,m.is_visible) AS mark
    FROM public.quote_takeoff_measurements m JOIN public.component_library lib ON lib.id=m.component_library_id
    WHERE m.quote_id=p_quote_id AND m.page_id=scoped_page AND lib.company_id=m.company_id
      AND lib.is_system AND m.measurement_type='line'
  ) saved_system_lines;
  IF source_changed OR system_before IS DISTINCT FROM system_after OR EXISTS (
    SELECT FROM jsonb_array_elements(rows) m WHERE m #>> '{entry_inputs,origin}'='intelligence-canvas-v1'
      AND m #>> '{entry_inputs,intelligence_added}'='true'
  ) THEN
    UPDATE public.takeoff_pages SET intelligence_import=intelligence_import||'{"sourceEdited":true}'::jsonb WHERE id=scoped_page;
  END IF;
  IF calibration IS NOT NULL AND nullif(calibration->>'page_id','')::uuid=scoped_page THEN
    UPDATE public.takeoff_pages SET scale_calibration=calibration->'scale_calibration',
      calibration_metadata=nullif(calibration->'calibration_metadata','null'::jsonb),
      image_revision=coalesce(calibration->>'image_revision',image_revision)
    WHERE id=scoped_page;
  END IF;
END;
$$;
REVOKE ALL ON FUNCTION public.qc_save_intelligence_takeoff(uuid,jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.qc_save_intelligence_takeoff(uuid,jsonb) TO authenticated;
COMMIT;
