-- Apply a server-validated purchase receipt to the existing imported covering.
-- The caller calculates costs with the native engine. This function limits the
-- write set and compares the quoted line and entries against the read snapshot.
BEGIN;
CREATE OR REPLACE FUNCTION public.qc_apply_intelligence_cut_list(
  p_company uuid, p_user uuid, p_job uuid, p_revision integer,
  p_quote uuid, p_state jsonb, p_patch jsonb
)
RETURNS TABLE (id uuid, revision integer, state jsonb, updated_at timestamptz)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' SET lock_timeout = '4s'
AS $$
DECLARE
  covering_id uuid := (p_patch->'before_component'->>'id')::uuid;
  fields jsonb := p_patch->'fields';
  replacements jsonb := p_patch->'entries';
  actual_component jsonb;
  actual_entries jsonb;
  origin jsonb;
  purchase jsonb := p_state->'agentMaterialPlan'->'purchase';
BEGIN
  -- Use the same quote lock as the native Takeoff save.
  PERFORM pg_catalog.pg_advisory_xact_lock(('x' || substr(p_quote::text,1,8))::bit(32)::bigint);
  PERFORM 1 FROM public.quotes q WHERE q.id = p_quote AND q.company_id = p_company
    AND q.created_by_user_id = p_user AND q.status = 'draft'
    AND q.entry_mode = 'manual' AND q.measurement_system = 'metric'
    AND q.acceptance_token IS NULL AND q.accepted_at IS NULL
    AND q.declined_at IS NULL AND q.withdrawn_at IS NULL
  FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'cut_list_draft_changed' USING ERRCODE = '40001'; END IF;

  PERFORM 1 FROM public.intelligence_native_workspaces w
    WHERE w.job_id = p_job AND w.company_id = p_company AND w.user_id = p_user AND w.quote_id = p_quote
  FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'cut_list_link_changed' USING ERRCODE = '40001'; END IF;
  PERFORM 1 FROM public.intelligence_owner_jobs j
    WHERE j.id = p_job AND j.company_id = p_company AND j.user_id = p_user AND j.revision = p_revision
  FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'cut_list_job_changed' USING ERRCODE = '40001'; END IF;

  SELECT to_jsonb(c) INTO actual_component FROM public.quote_components c
    WHERE c.id = covering_id AND c.quote_id = p_quote AND c.measurement_import_line_id IS NOT NULL
      AND c.intelligence_takeoff_owned IS FALSE AND c.input_mode = 'final' AND c.pitch_type = 'none'
      AND c.is_quantity_overridden IS NOT TRUE AND c.is_pitch_overridden IS NOT TRUE
      AND c.is_waste_overridden IS NOT TRUE
  FOR UPDATE;
  origin := actual_component->'calc_audit'->'assistant_measurement_source';
  IF actual_component IS NULL OR actual_component IS DISTINCT FROM p_patch->'before_component'
    OR origin->>'kind' IS DISTINCT FROM 'intelligence' OR origin->>'jobId' IS DISTINCT FROM p_job::text
    OR origin->>'sourceHash' IS DISTINCT FROM purchase->>'sourceHash'
    OR actual_component->>'component_library_id' IS DISTINCT FROM p_state->'agentMaterialPlan'->>'componentId'
    OR origin IS DISTINCT FROM fields->'calc_audit'->'assistant_measurement_source'
    OR jsonb_typeof(purchase) IS DISTINCT FROM 'object'
    OR p_state->'agentMaterialPlan'->>'status' IS DISTINCT FROM 'prepared'
    OR COALESCE(jsonb_array_length(p_state->'agentMaterialPlan'->'unplannedFaces'), 0) > 0
    OR purchase IS DISTINCT FROM fields->'calc_audit'->'materialPurchase'
  THEN RAISE EXCEPTION 'cut_list_covering_changed' USING ERRCODE = '40001'; END IF;

  SELECT COALESCE(jsonb_agg(to_jsonb(e) ORDER BY e.sort_order, e.id), '[]'::jsonb) INTO actual_entries
    FROM (SELECT * FROM public.quote_component_entries r WHERE r.quote_component_id = covering_id FOR UPDATE) e;
  IF actual_entries IS DISTINCT FROM p_patch->'before_entries'
    OR jsonb_typeof(replacements) IS DISTINCT FROM 'array'
    OR jsonb_array_length(actual_entries) NOT BETWEEN 1 AND 200
    OR jsonb_array_length(replacements) <> jsonb_array_length(actual_entries)
    OR EXISTS (
      SELECT 1 FROM jsonb_array_elements(actual_entries) WITH ORDINALITY a(old, pos)
      JOIN jsonb_array_elements(replacements) WITH ORDINALITY b(new, pos) USING (pos)
      WHERE old->>'id' IS DISTINCT FROM new->>'id' OR old->>'page_id' IS NOT NULL
        OR old->'entry_inputs'->'source_measurement'->>'requirement' IS DISTINCT FROM 'covering'
        OR (old->'entry_inputs') - ARRAY['applied_allowance','storage_rounding_adjustment','native_material_purchase']
          IS DISTINCT FROM (new->'entry_inputs') - ARRAY['applied_allowance','storage_rounding_adjustment','native_material_purchase']
        OR new->'entry_inputs' IS DISTINCT FROM fields->'calc_audit'->'sourceMeasurementEntries'->((pos-1)::integer)
    )
  THEN RAISE EXCEPTION 'cut_list_entries_changed' USING ERRCODE = '40001'; END IF;

  UPDATE public.quote_component_entries e
    SET value_after_waste = (r->>'value_after_waste')::numeric, entry_inputs = r->'entry_inputs'
    FROM jsonb_array_elements(replacements) r
    WHERE e.quote_component_id = covering_id AND e.id = (r->>'id')::uuid;

  UPDATE public.quote_components c SET
    waste_type = 'none'::public.waste_type, waste_percent = 0, waste_fixed = 0,
    final_quantity = (fields->>'final_quantity')::numeric, priced_quantity = (fields->>'priced_quantity')::numeric,
    material_cost = (fields->>'material_cost')::numeric, labour_cost = (fields->>'labour_cost')::numeric,
    calc_audit = fields->'calc_audit', updated_at = now()
  WHERE c.id = covering_id AND c.quote_id = p_quote;

  RETURN QUERY UPDATE public.intelligence_owner_jobs j SET state = p_state,
    revision = j.revision+1, updated_at = now()
    WHERE j.id = p_job AND j.company_id = p_company AND j.user_id = p_user AND j.revision = p_revision
    RETURNING j.id, j.revision, j.state, j.updated_at;
  IF NOT FOUND THEN RAISE EXCEPTION 'cut_list_job_changed' USING ERRCODE = '40001'; END IF;
END;
$$;
REVOKE ALL ON FUNCTION public.qc_apply_intelligence_cut_list(uuid,uuid,uuid,integer,uuid,jsonb,jsonb)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.qc_apply_intelligence_cut_list(uuid,uuid,uuid,integer,uuid,jsonb,jsonb) TO service_role;
COMMIT;
