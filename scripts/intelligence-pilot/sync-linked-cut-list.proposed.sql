-- Review proposal only. Additive successor to qc_apply_intelligence_cut_list.
-- Install before the paired app. The native server computes all prices.
-- Only a verified imported covering can change. A verified unassigned
-- measurement or already-current line advances the job under the same locks.
BEGIN;
CREATE OR REPLACE FUNCTION public.qc_sync_intelligence_cut_list(
  p_company uuid, p_user uuid, p_job uuid, p_revision integer,
  p_quote uuid, p_quote_updated_at timestamptz, p_permission_revision integer,
  p_state jsonb, p_patch jsonb
)
RETURNS TABLE (id uuid, revision integer, state jsonb, updated_at timestamptz)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' SET lock_timeout = '4s'
AS $$
DECLARE
  actor jsonb;
  prior_job jsonb;
  operation text := p_patch->>'operation';
  product_id uuid := nullif(p_patch->>'component_id','')::uuid;
  covering_id uuid := nullif(p_patch #>> '{before_component,id}','')::uuid;
  fields jsonb := p_patch->'fields';
  replacements jsonb := p_patch->'entries';
  plan jsonb := p_state->'agentMaterialPlan';
  purchase jsonb := plan->'purchase';
  source_hash text;
  actual_component jsonb;
  actual_entries jsonb;
  origin jsonb;
  previous jsonb;
  allowance jsonb;
  excerpt text;
  touched integer;
BEGIN
  IF auth.role() IS DISTINCT FROM 'service_role' OR p_permission_revision IS NULL THEN
    RAISE EXCEPTION 'cut_list_trusted_only' USING ERRCODE = '42501';
  END IF;
  -- Takeoff and measurement attachment take this quote lock first.
  PERFORM pg_catalog.pg_advisory_xact_lock(('x' || substr(p_quote::text,1,8))::bit(32)::bigint);
  PERFORM 1 FROM public.users u WHERE u.id = p_user AND u.company_id = p_company
    AND u.role::text IN ('owner','admin') FOR SHARE;
  IF NOT FOUND OR public.company_effective_plan_active(p_company) IS DISTINCT FROM true THEN
    RAISE EXCEPTION 'cut_list_actor_changed' USING ERRCODE = '42501';
  END IF;
  LOCK TABLE public.assistant_section_permissions, public.assistant_v2_rollout IN SHARE MODE;
  actor := public.sa_v2_actor_context(p_user);
  IF actor->>'company_id' IS DISTINCT FROM p_company::text
    OR actor #>> '{permissions,draft_quotes}' IS DISTINCT FROM 'edit'
    OR actor #>> '{permissions,components}' IS DISTINCT FROM 'edit'
    OR (actor->>'revision')::integer IS DISTINCT FROM p_permission_revision
  THEN RAISE EXCEPTION 'cut_list_access_changed' USING ERRCODE = '42501'; END IF;

  SELECT j.state INTO prior_job FROM public.intelligence_owner_jobs j
    WHERE j.id = p_job AND j.company_id = p_company AND j.user_id = p_user AND j.revision = p_revision
      AND j.state->>'archivedAt' IS NULL AND p_state->>'archivedAt' IS NULL
  FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'cut_list_job_changed' USING ERRCODE = '40001'; END IF;
  PERFORM 1 FROM public.intelligence_native_workspaces w
    WHERE w.job_id = p_job AND w.company_id = p_company AND w.user_id = p_user AND w.quote_id = p_quote
  FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'cut_list_link_changed' USING ERRCODE = '40001'; END IF;
  PERFORM 1 FROM public.quotes q WHERE q.id = p_quote AND q.company_id = p_company
    AND q.created_by_user_id = p_user AND q.status = 'draft' AND q.updated_at = p_quote_updated_at
    AND q.entry_mode = 'manual' AND q.trade = 'roofing'
    AND q.measurement_system::text IN ('metric','imperial_ft','imperial_rs')
    AND q.acceptance_token IS NULL AND q.accepted_at IS NULL
    AND q.declined_at IS NULL AND q.withdrawn_at IS NULL
  FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'cut_list_draft_changed' USING ERRCODE = '40001'; END IF;

  source_hash := coalesce(prior_job #>> '{source,hash}', prior_job #>> '{structured,source,hash}');
  IF coalesce(source_hash,'') !~ '^[a-f0-9]{64}$' OR product_id IS NULL
    OR source_hash IS DISTINCT FROM coalesce(p_state #>> '{source,hash}', p_state #>> '{structured,source,hash}')
    OR source_hash IS DISTINCT FROM prior_job #>> '{estimatingAgent,sourceHash}'
    OR source_hash IS DISTINCT FROM p_state #>> '{estimatingAgent,sourceHash}'
    OR (p_state #>> '{estimatingAgent,revision}')::integer IS DISTINCT FROM p_revision + 1
    OR prior_job #>> '{jobSources,activeId}' IS DISTINCT FROM prior_job #>> '{jobSources,primaryId}'
    OR prior_job #>> '{jobSources,activeId}' IS DISTINCT FROM p_state #>> '{jobSources,activeId}'
    OR EXISTS (SELECT 1 FROM public.takeoff_pages t WHERE t.quote_id = p_quote
      AND t.intelligence_import->>'sourceHash' = source_hash AND t.intelligence_import->>'sourceEdited' = 'true')
  THEN RAISE EXCEPTION 'cut_list_source_changed' USING ERRCODE = '40001'; END IF;

  IF operation = 'apply' THEN
    IF plan->>'status' IS DISTINCT FROM 'prepared' OR plan->'provisional' IS DISTINCT FROM 'false'::jsonb
      OR plan->>'sourceHash' IS DISTINCT FROM source_hash OR plan->>'componentId' IS DISTINCT FROM product_id::text
      OR p_state #>> '{agentMaterialSettings,componentId}' IS DISTINCT FROM product_id::text
      OR p_state #>> '{agentMaterialSettings,sourceHash}' IS DISTINCT FROM source_hash
      OR plan->>'componentRevision' IS DISTINCT FROM p_state #>> '{agentMaterialSettings,componentRevision}'
      OR coalesce(jsonb_array_length(plan->'unplannedFaces'), 0) <> 0
      OR coalesce(jsonb_array_length(plan->'pendingPitchFaces'), 0) <> 0
      OR jsonb_typeof(purchase) IS DISTINCT FROM 'object' OR purchase->>'sourceHash' IS DISTINCT FROM source_hash
    THEN RAISE EXCEPTION 'cut_list_plan_changed' USING ERRCODE = '40001'; END IF;
  ELSIF operation = 'clear' THEN
    IF plan IS NOT NULL OR p_state ? 'agentMaterialSettings'
      OR p_state #>> '{agentMaterialPreferenceDismissal,sourceHash}' IS DISTINCT FROM source_hash
      OR coalesce(prior_job #>> '{agentMaterialPlan,componentId}', prior_job #>> '{agentMaterialSettings,componentId}',
        p_state #>> '{agentMaterialPreferenceDismissal,componentId}') IS DISTINCT FROM product_id::text
    THEN RAISE EXCEPTION 'cut_list_clear_changed' USING ERRCODE = '40001'; END IF;
  ELSE RAISE EXCEPTION 'cut_list_unknown_operation' USING ERRCODE = '22023';
  END IF;

  -- A missing, deleted, manually attached or ambiguous line must never
  -- silently downgrade to a successful job-only save.
  IF p_patch ? 'unassigned' THEN
    PERFORM 1 FROM public.intelligence_unassigned_measurements m
      WHERE m.job_id = p_job AND m.company_id = p_company AND m.quote_id = p_quote
        AND m.entry_inputs #>> '{evidence,sourceHash}' = source_hash
        AND m.entry_inputs #>> '{evidence,requirement}' = 'covering'
        AND NOT (m.entry_inputs ? 'attachment') AND to_jsonb(m) = p_patch->'unassigned'
    FOR UPDATE;
    IF NOT FOUND OR covering_id IS NOT NULL OR fields IS NOT NULL OR replacements IS NOT NULL
      OR EXISTS (SELECT 1 FROM public.quote_components c WHERE c.quote_id = p_quote
        AND (c.component_library_id = product_id OR c.calc_audit ? 'materialPurchase'
          OR c.calc_audit->'sourceMeasurementEntries' @> '[{"source_measurement":{"requirement":"covering"}}]'::jsonb))
      OR EXISTS (SELECT 1 FROM public.quote_measurement_import_lines l JOIN public.quote_measurement_imports i ON i.id=l.import_id
        WHERE i.quote_id=p_quote AND l.status='imported' AND l.source_excerpt LIKE '%; covering; component %')
    THEN RAISE EXCEPTION 'cut_list_assignment_changed' USING ERRCODE = '40001'; END IF;
  ELSE
    SELECT to_jsonb(c) INTO actual_component FROM public.quote_components c
      WHERE c.id = covering_id AND c.quote_id = p_quote AND c.component_library_id = product_id
        AND c.measurement_import_line_id IS NOT NULL AND c.intelligence_takeoff_owned IS FALSE
        AND c.input_mode = 'final' AND c.pitch_type = 'none' AND c.use_custom_pitch IS NOT TRUE
        AND c.is_quantity_overridden IS NOT TRUE AND c.is_pitch_overridden IS NOT TRUE
        AND c.is_waste_overridden IS NOT TRUE AND c.units_per_area_enabled IS NOT TRUE
    FOR UPDATE;
    origin := actual_component #> '{calc_audit,assistant_measurement_source}';
    previous := actual_component #> '{calc_audit,materialPurchase}';
    IF actual_component IS NULL OR actual_component IS DISTINCT FROM p_patch->'before_component'
      OR origin->>'kind' IS DISTINCT FROM 'intelligence' OR origin->>'jobId' IS DISTINCT FROM p_job::text
      OR origin->>'sourceHash' IS DISTINCT FROM source_hash
      OR coalesce(origin->>'sourceFingerprint','') !~ '^[a-f0-9]{64}$'
      OR (previous IS NOT NULL AND prior_job #> '{agentMaterialPlan,purchase}' IS NOT NULL
        AND previous IS DISTINCT FROM prior_job #> '{agentMaterialPlan,purchase}')
      OR EXISTS (SELECT 1 FROM public.quote_components c WHERE c.quote_id = p_quote AND c.id <> covering_id
        AND c.calc_audit #>> '{assistant_measurement_source,jobId}' = p_job::text
        AND c.calc_audit->'sourceMeasurementEntries' @> '[{"source_measurement":{"requirement":"covering"}}]'::jsonb)
    THEN RAISE EXCEPTION 'cut_list_covering_changed' USING ERRCODE = '40001'; END IF;
    SELECT l.source_excerpt INTO excerpt FROM public.quote_measurement_import_lines l
      JOIN public.quote_measurement_imports i ON i.id = l.import_id
      WHERE l.id = (actual_component->>'measurement_import_line_id')::uuid AND l.component_id = covering_id
        AND i.quote_id = p_quote AND i.company_id = p_company AND i.user_id = p_user
        AND l.company_id = p_company AND l.user_id = p_user AND l.status = 'imported'
        AND l.source_excerpt LIKE ('Candidate ' || source_hash || '; measurement ' ||
          (origin->>'sourceFingerprint') || '; covering; component %')
    FOR SHARE OF l,i;
    IF NOT FOUND THEN RAISE EXCEPTION 'cut_list_import_changed' USING ERRCODE = '40001'; END IF;

    SELECT coalesce(jsonb_agg(to_jsonb(e) ORDER BY e.sort_order, e.id), '[]'::jsonb) INTO actual_entries
      FROM (SELECT * FROM public.quote_component_entries r WHERE r.quote_component_id = covering_id FOR UPDATE) e;
    IF actual_entries IS DISTINCT FROM p_patch->'before_entries' OR jsonb_array_length(actual_entries) NOT BETWEEN 1 AND 200
      OR EXISTS (SELECT 1 FROM jsonb_array_elements(actual_entries) WITH ORDINALITY a(old, pos)
        WHERE old->>'page_id' IS NOT NULL OR old #>> '{entry_inputs,source_measurement,requirement}' IS DISTINCT FROM 'covering'
          OR old #>> '{entry_inputs,source_measurement,sourceHash}' IS DISTINCT FROM source_hash
          OR old #>> '{entry_inputs,source_measurement,sourceFingerprint}' IS DISTINCT FROM origin->>'sourceFingerprint'
          OR old->'entry_inputs' IS DISTINCT FROM actual_component #> ARRAY['calc_audit','sourceMeasurementEntries',(pos-1)::text])
    THEN RAISE EXCEPTION 'cut_list_entries_changed' USING ERRCODE = '40001'; END IF;

    IF fields IS NULL THEN
      IF replacements IS NOT NULL OR previous IS DISTINCT FROM purchase
      THEN RAISE EXCEPTION 'cut_list_missing_change' USING ERRCODE = '40001'; END IF;
    ELSE
      IF previous IS NULL THEN
        allowance := jsonb_build_object('waste_type',actual_component->'waste_type',
          'waste_percent',actual_component->'waste_percent','waste_fixed',actual_component->'waste_fixed');
      ELSE
        allowance := actual_entries #> '{0,entry_inputs,native_material_purchase,measuredAllowance}';
        IF allowance IS NULL THEN
          -- Legacy: the server matched the library digest to the original
          -- reviewed excerpt. Lock both snapshots before using its defaults.
          SELECT jsonb_build_object('waste_type',coalesce(l.default_waste_type::text,'none'),
            'waste_percent',coalesce(l.default_waste_percent,0),'waste_fixed',coalesce(l.default_waste_fixed,0))
            INTO allowance FROM public.component_library l
            WHERE l.company_id = p_company AND l.id = product_id AND to_jsonb(l) = p_patch->'legacy_library'
              AND excerpt = p_patch->>'legacy_excerpt' FOR SHARE;
          IF NOT FOUND THEN RAISE EXCEPTION 'cut_list_legacy_changed' USING ERRCODE = '40001'; END IF;
        END IF;
      END IF;
      IF jsonb_typeof(fields) IS DISTINCT FROM 'object' OR jsonb_typeof(replacements) IS DISTINCT FROM 'array'
        OR jsonb_array_length(replacements) <> jsonb_array_length(actual_entries)
        OR origin IS DISTINCT FROM fields #> '{calc_audit,assistant_measurement_source}'
        OR purchase IS DISTINCT FROM fields #> '{calc_audit,materialPurchase}'
        OR fields #> '{calc_audit,materialRate}' IS DISTINCT FROM actual_component->'material_rate'
        OR fields #> '{calc_audit,labourRate}' IS DISTINCT FROM actual_component->'labour_rate'
        OR fields #> '{calc_audit,pricingStrategy}' IS DISTINCT FROM actual_component #> '{calc_audit,pricingStrategy}'
        OR fields #> '{calc_audit,overrides}' IS DISTINCT FROM actual_component #> '{calc_audit,overrides}'
        OR (operation = 'apply' AND NOT (fields @> '{"waste_type":"none","waste_percent":0,"waste_fixed":0}'::jsonb))
        OR (operation = 'clear' AND (previous IS NULL OR NOT (fields @> allowance)))
        OR EXISTS (
          SELECT 1 FROM jsonb_array_elements(actual_entries) WITH ORDINALITY a(old, pos)
          JOIN jsonb_array_elements(replacements) WITH ORDINALITY b(new, pos) USING (pos)
          WHERE old->>'id' IS DISTINCT FROM new->>'id'
            OR (old->'entry_inputs') - ARRAY['applied_allowance','storage_rounding_adjustment','native_material_purchase']
              IS DISTINCT FROM (new->'entry_inputs') - ARRAY['applied_allowance','storage_rounding_adjustment','native_material_purchase']
            OR new->'entry_inputs' IS DISTINCT FROM fields #> ARRAY['calc_audit','sourceMeasurementEntries',(pos-1)::text]
            OR (operation = 'clear' AND (new->'entry_inputs') ? 'native_material_purchase')
            OR (operation = 'apply' AND (new #> '{entry_inputs,native_material_purchase,measuredAllowance}' IS DISTINCT FROM allowance
              OR new #>> '{entry_inputs,native_material_purchase,receiptFingerprint}' IS DISTINCT FROM purchase->>'receiptFingerprint'))
        )
      THEN RAISE EXCEPTION 'cut_list_patch_changed' USING ERRCODE = '40001'; END IF;

      UPDATE public.quote_component_entries e
        SET value_after_waste = (r->>'value_after_waste')::numeric, entry_inputs = r->'entry_inputs'
        FROM jsonb_array_elements(replacements) r
        WHERE e.quote_component_id = covering_id AND e.id = (r->>'id')::uuid;
      GET DIAGNOSTICS touched = ROW_COUNT;
      IF touched <> jsonb_array_length(replacements) THEN RAISE EXCEPTION 'cut_list_entries_incomplete' USING ERRCODE = '40001'; END IF;
      UPDATE public.quote_components c SET
        waste_type = (fields->>'waste_type')::public.waste_type,
        waste_percent = (fields->>'waste_percent')::numeric, waste_fixed = (fields->>'waste_fixed')::numeric,
        final_quantity = (fields->>'final_quantity')::numeric, priced_quantity = (fields->>'priced_quantity')::numeric,
        material_cost = (fields->>'material_cost')::numeric, labour_cost = (fields->>'labour_cost')::numeric,
        calc_audit = fields->'calc_audit', updated_at = now()
      WHERE c.id = covering_id AND c.quote_id = p_quote RETURNING to_jsonb(c) INTO actual_component;
      IF NOT FOUND OR NOT (actual_component @> fields)
        OR EXISTS (SELECT 1 FROM jsonb_array_elements(replacements) r
          WHERE NOT EXISTS (SELECT 1 FROM public.quote_component_entries e
            WHERE e.quote_component_id = covering_id AND e.id = (r->>'id')::uuid AND to_jsonb(e) @> r))
      THEN RAISE EXCEPTION 'cut_list_storage_mismatch' USING ERRCODE = '40001'; END IF;
      UPDATE public.quotes q SET updated_at = now() WHERE q.id = p_quote;
    END IF;
  END IF;

  RETURN QUERY UPDATE public.intelligence_owner_jobs j SET state = p_state,
    revision = j.revision+1, updated_at = now()
    WHERE j.id = p_job AND j.company_id = p_company AND j.user_id = p_user AND j.revision = p_revision
    RETURNING j.id, j.revision, j.state, j.updated_at;
  IF NOT FOUND THEN RAISE EXCEPTION 'cut_list_job_changed' USING ERRCODE = '40001'; END IF;
END;
$$;
REVOKE ALL ON FUNCTION public.qc_sync_intelligence_cut_list(uuid,uuid,uuid,integer,uuid,timestamptz,integer,jsonb,jsonb)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.qc_sync_intelligence_cut_list(uuid,uuid,uuid,integer,uuid,timestamptz,integer,jsonb,jsonb)
  TO service_role;
COMMIT;
