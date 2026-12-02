-- Additive, isolated qualification only. No table, RLS, billing or prior migration changes.
-- Native server calculates the new costs; this transaction preserves the measurement
-- identities, serializes with native takeoff saves, and compares the exact snapshot.
BEGIN;
DO $precision$
DECLARE item record; actual_scale integer;
BEGIN
 FOR item IN SELECT * FROM (VALUES ('quote_components','material_rate'),('quote_components','labour_rate'),('quote_components','material_cost'),('quote_components','labour_cost'),('quote_components','final_quantity'),('quote_component_entries','raw_value'),('quote_component_entries','value_after_waste')) AS fields(table_name,column_name) LOOP
   SELECT c.numeric_scale INTO actual_scale FROM information_schema.columns c WHERE c.table_schema='public' AND c.table_name=item.table_name AND c.column_name=item.column_name;
   IF actual_scale IS DISTINCT FROM 4 THEN RAISE EXCEPTION 'Component replacement requires existing native numeric(*,4) schema'; END IF;
 END LOOP;
END;
$precision$;
CREATE FUNCTION public.qc_component_replacement_snapshot(p_company uuid,p_user uuid,p_quote uuid,p_component uuid,p_target uuid) RETURNS jsonb
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=pg_catalog,pg_temp SET lock_timeout='4s' AS $$
DECLARE q public.quotes%ROWTYPE; c public.quote_components%ROWTYPE; a public.component_library%ROWTYPE; b public.component_library%ROWTYPE; e jsonb; d jsonb; r jsonb; s jsonb; col jsonb; src_col jsonb; cc text; present boolean; shared boolean; conflict boolean; actor_context jsonb;
BEGIN
 IF auth.role() IS DISTINCT FROM 'service_role' OR NOT EXISTS(SELECT 1 FROM public.users u WHERE u.id=p_user AND u.company_id=p_company AND u.role::text IN ('owner','admin')) THEN RAISE EXCEPTION 'denied' USING ERRCODE='42501'; END IF;
 actor_context:=public.sa_v2_actor_context(p_user);
 IF public.company_effective_plan_active(p_company) IS DISTINCT FROM true OR actor_context->>'company_id' IS DISTINCT FROM p_company::text OR actor_context->'permissions'->>'components' IS DISTINCT FROM 'edit' OR actor_context->'permissions'->>'draft_quotes' IS DISTINCT FROM 'edit' THEN RAISE EXCEPTION 'permissions_changed' USING ERRCODE='42501'; END IF;
 SELECT * INTO q FROM public.quotes WHERE id=p_quote AND company_id=p_company;
 IF NOT FOUND OR q.status::text<>'draft' OR q.acceptance_token IS NOT NULL OR q.accepted_at IS NOT NULL OR q.withdrawn_at IS NOT NULL OR q.declined_at IS NOT NULL THEN RAISE EXCEPTION 'working_draft_required' USING ERRCODE='42501'; END IF;
 SELECT * INTO c FROM public.quote_components WHERE id=p_component AND quote_id=p_quote;
 IF NOT FOUND OR c.component_library_id IS NULL OR c.component_library_id=p_target THEN RAISE EXCEPTION 'component_unavailable' USING ERRCODE='22023'; END IF;
 SELECT * INTO a FROM public.component_library WHERE id=c.component_library_id AND company_id=p_company;
 IF NOT FOUND THEN RAISE EXCEPTION 'source_unavailable' USING ERRCODE='22023'; END IF;
 SELECT * INTO b FROM public.component_library WHERE id=p_target AND company_id=p_company AND is_active AND NOT is_system AND NOT pricing_setup_practice;
 IF NOT FOUND THEN RAISE EXCEPTION 'target_unavailable' USING ERRCODE='22023'; END IF;
 SELECT default_currency INTO cc FROM public.companies WHERE id=p_company;
 SELECT to_jsonb(t) INTO col FROM public.component_collections t WHERE t.id=b.collection_id AND t.company_id=p_company;
 SELECT to_jsonb(t) INTO src_col FROM public.component_collections t WHERE t.id=a.collection_id AND t.company_id=p_company;
 IF col IS NULL OR (q.component_collection_id IS NOT NULL AND q.component_collection_id IS DISTINCT FROM b.collection_id) OR (a.collection_id IS NOT NULL AND src_col IS NULL) THEN RAISE EXCEPTION 'collection_unavailable'; END IF;
 SELECT coalesce(jsonb_agg(to_jsonb(x) ORDER BY x.id),'[]'::jsonb) INTO e FROM (SELECT * FROM public.quote_component_entries WHERE quote_component_id=c.id ORDER BY id LIMIT 301) x;
 SELECT coalesce(jsonb_agg(to_jsonb(x) ORDER BY x.id),'[]'::jsonb) INTO d FROM (SELECT * FROM public.quote_takeoff_measurements WHERE quote_id=q.id AND component_library_id=a.id AND quote_roof_area_id IS NOT DISTINCT FROM c.quote_roof_area_id ORDER BY id LIMIT 301) x;
 SELECT coalesce(jsonb_agg(to_jsonb(x) ORDER BY x.id),'[]'::jsonb) INTO r FROM (SELECT id,component_library_id,quote_roof_area_id FROM public.quote_components WHERE quote_id=q.id AND component_library_id IN (a.id,b.id) ORDER BY id LIMIT 301) x;
 SELECT to_jsonb(x) INTO s FROM public.takeoff_sessions x WHERE x.quote_id=q.id;
 SELECT EXISTS(SELECT 1 FROM public.customer_quote_lines WHERE quote_id=q.id) OR EXISTS(SELECT 1 FROM public.labor_sheet_lines WHERE quote_id=q.id) OR q.original_summary_snapshot IS NOT NULL INTO present;
 SELECT EXISTS(SELECT 1 FROM public.quote_shared_measurements WHERE quote_id=q.id AND source_component_id=c.id) INTO shared;
 SELECT EXISTS(SELECT 1 FROM public.quote_takeoff_measurements WHERE quote_id=q.id AND (component_library_id=b.id OR component_library_id=a.id AND quote_roof_area_id IS DISTINCT FROM c.quote_roof_area_id AND (quote_roof_area_id IS NULL OR c.quote_roof_area_id IS NULL))) INTO conflict;
 IF jsonb_array_length(e)>300 OR jsonb_array_length(d)>300 OR jsonb_array_length(r)>300 THEN RAISE EXCEPTION 'replacement_limit'; END IF;
 RETURN jsonb_build_object('quote',jsonb_build_object('id',q.id,'company_id',q.company_id,'status',q.status,'entry_mode',q.entry_mode,'trade',q.trade,'component_collection_id',q.component_collection_id,'currency',coalesce(q.currency,cc),'acceptance_token',q.acceptance_token,'accepted_at',q.accepted_at,'withdrawn_at',q.withdrawn_at,'declined_at',q.declined_at,'updated_at',q.updated_at),'component',to_jsonb(c),'source',to_jsonb(a),'target',to_jsonb(b),'entries',e,'drawings',d,'related',r,'session',s,'presentation',present,'shared',shared,'collection',col,'sourceCollection',src_col,'drawingConflict',conflict,'companyCurrency',cc,'permissionRevision',actor_context->'revision');
END;
$$;
REVOKE ALL ON FUNCTION public.qc_component_replacement_snapshot(uuid,uuid,uuid,uuid,uuid) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.qc_component_replacement_snapshot(uuid,uuid,uuid,uuid,uuid) TO service_role;
CREATE FUNCTION public.qc_replace_component_atomic(p_company uuid,p_user uuid,p_quote uuid,p_component uuid,p_target uuid,p_expected jsonb,p_fields jsonb,p_entries jsonb) RETURNS uuid
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=pg_catalog,pg_temp SET lock_timeout='4s' AS $$
DECLARE actual jsonb; old_id uuid; area_id uuid; item jsonb; affected integer; planned numeric; saved_total numeric; c public.quote_components%ROWTYPE; b public.component_library%ROWTYPE;
BEGIN
 IF auth.role() IS DISTINCT FROM 'service_role' THEN RAISE EXCEPTION 'denied' USING ERRCODE='42501'; END IF;
 IF p_expected IS NULL OR p_fields IS NULL OR p_entries IS NULL OR pg_column_size(p_expected)>1000000 OR pg_column_size(p_fields)>1000000 OR jsonb_typeof(p_entries)<>'array' OR jsonb_array_length(p_entries) NOT BETWEEN 1 AND 300 THEN RAISE EXCEPTION 'invalid_replacement'; END IF;
 -- Same lock key as native save_takeoff_atomic and area updates. Hold the quote
 -- and component parents against concurrent FK inserts, and all affected rows.
 PERFORM pg_advisory_xact_lock(('x'||substr(p_quote::text,1,8))::bit(32)::bigint);
 PERFORM 1 FROM public.users WHERE id=p_user AND company_id=p_company AND role::text IN ('owner','admin') FOR SHARE;
 IF NOT FOUND THEN RAISE EXCEPTION 'denied' USING ERRCODE='42501'; END IF;
 LOCK TABLE public.assistant_section_permissions,public.assistant_v2_rollout IN SHARE MODE;
 PERFORM 1 FROM public.quotes WHERE id=p_quote AND company_id=p_company FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'denied' USING ERRCODE='42501'; END IF;
 SELECT * INTO c FROM public.quote_components WHERE id=p_component AND quote_id=p_quote FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'component_unavailable'; END IF;
 old_id:=c.component_library_id; area_id:=c.quote_roof_area_id;
 PERFORM 1 FROM public.component_library WHERE id IN (old_id,p_target) ORDER BY id FOR SHARE;
 PERFORM 1 FROM public.component_collections WHERE id IN (SELECT collection_id FROM public.component_library WHERE id IN (old_id,p_target)) ORDER BY id FOR SHARE;
 PERFORM 1 FROM public.companies WHERE id=p_company FOR SHARE;
 PERFORM 1 FROM public.quote_components WHERE quote_id=p_quote AND component_library_id IN (old_id,p_target) ORDER BY id FOR UPDATE;
 PERFORM 1 FROM public.quote_component_entries WHERE quote_component_id=p_component ORDER BY id FOR UPDATE;
 PERFORM 1 FROM public.quote_takeoff_measurements WHERE quote_id=p_quote AND component_library_id IN (old_id,p_target) ORDER BY id FOR UPDATE;
 PERFORM 1 FROM public.takeoff_sessions WHERE quote_id=p_quote FOR UPDATE;
 actual:=public.qc_component_replacement_snapshot(p_company,p_user,p_quote,p_component,p_target);
 IF actual IS DISTINCT FROM p_expected THEN RAISE EXCEPTION 'replacement_changed' USING ERRCODE='40001'; END IF;
 IF (actual->>'presentation')::boolean OR (actual->>'shared')::boolean OR (actual->>'drawingConflict')::boolean OR jsonb_array_length(actual->'entries')<>jsonb_array_length(p_entries) OR c.is_quantity_overridden OR c.is_rate_overridden OR c.is_waste_overridden OR c.is_pitch_overridden OR c.use_custom_pitch OR c.pricing_setup_practice_snapshot THEN RAISE EXCEPTION 'replacement_held'; END IF;
 SELECT * INTO b FROM public.component_library WHERE id=p_target AND company_id=p_company;
 IF c.component_type IS DISTINCT FROM b.component_type OR NOT(c.measurement_type::text=b.measurement_type::text OR c.measurement_type::text IN ('lineal','linear') AND b.measurement_type::text IN ('lineal','linear')) OR (c.input_mode::text<>'final' OR jsonb_array_length(actual->'drawings')>0) AND c.pitch_type IS DISTINCT FROM b.default_pitch_type THEN RAISE EXCEPTION 'measurement_basis_changed'; END IF;
 IF p_fields->>'component_library_id' IS DISTINCT FROM p_target::text OR p_fields->>'name' IS DISTINCT FROM b.name OR (p_fields->>'material_rate')::numeric IS DISTINCT FROM b.default_material_rate OR (p_fields->>'labour_rate')::numeric IS DISTINCT FROM b.default_labour_rate OR p_fields->>'waste_type' IS DISTINCT FROM b.default_waste_type::text OR (p_fields->>'waste_percent')::numeric IS DISTINCT FROM coalesce(b.default_waste_percent,0) OR (p_fields->>'waste_fixed')::numeric IS DISTINCT FROM coalesce(b.default_waste_fixed,0) THEN RAISE EXCEPTION 'library_changed'; END IF;
 IF EXISTS(SELECT 1 FROM jsonb_array_elements(actual->'related') x WHERE x->>'id'<>p_component::text AND (x->>'component_library_id'=p_target::text OR x->>'component_library_id'=old_id::text AND (x->>'quote_roof_area_id' IS NOT DISTINCT FROM area_id::text OR x->>'quote_roof_area_id' IS NULL OR area_id IS NULL))) THEN RAISE EXCEPTION 'component_group_conflict'; END IF;
 IF (SELECT count(DISTINCT x->>'id') FROM jsonb_array_elements(p_entries) x)<>jsonb_array_length(p_entries) THEN RAISE EXCEPTION 'duplicate_entry'; END IF;
 FOR item IN SELECT value FROM jsonb_array_elements(p_entries) LOOP
   planned:=(item->>'value_after_waste')::numeric;
   IF planned IS NULL OR planned<=0 OR planned>1000000000 THEN RAISE EXCEPTION 'invalid_quantity'; END IF;
   UPDATE public.quote_component_entries SET value_after_waste=planned WHERE id=(item->>'id')::uuid AND quote_component_id=p_component;
   IF NOT FOUND THEN RAISE EXCEPTION 'entry_changed'; END IF;
 END LOOP;
 SELECT sum(value_after_waste) INTO saved_total FROM public.quote_component_entries WHERE quote_component_id=p_component;
 IF saved_total IS DISTINCT FROM (p_fields->>'final_quantity')::numeric THEN RAISE EXCEPTION 'quantity_storage_mismatch'; END IF;
 UPDATE public.quote_components SET component_library_id=p_target,name=b.name,material_rate=b.default_material_rate,labour_rate=b.default_labour_rate,
   waste_type=b.default_waste_type,waste_percent=coalesce(b.default_waste_percent,0),waste_fixed=coalesce(b.default_waste_fixed,0),quantity_display=b.quantity_display,
   final_quantity=saved_total,priced_quantity=(p_fields->>'priced_quantity')::numeric,pack_size_snapshot=(p_fields->>'pack_size_snapshot')::numeric,
   material_cost=(p_fields->>'material_cost')::numeric,labour_cost=(p_fields->>'labour_cost')::numeric,calc_audit=p_fields->'calc_audit'
 WHERE id=p_component AND quote_id=p_quote;
 UPDATE public.quote_takeoff_measurements SET component_library_id=p_target WHERE quote_id=p_quote AND company_id=p_company AND component_library_id=old_id AND quote_roof_area_id IS NOT DISTINCT FROM area_id;
 GET DIAGNOSTICS affected=ROW_COUNT;
 IF affected<>jsonb_array_length(actual->'drawings') THEN RAISE EXCEPTION 'drawing_changed'; END IF;
 -- Verify stored rows and derived costs before committing (trigger/schema drift
 -- cannot silently adjust the result). All raw fields are untouched by UPDATE.
 IF NOT EXISTS(SELECT 1 FROM public.quote_components WHERE id=p_component AND component_library_id=p_target AND final_quantity=saved_total AND material_cost=(p_fields->>'material_cost')::numeric AND labour_cost=(p_fields->>'labour_cost')::numeric AND priced_quantity IS NOT DISTINCT FROM (p_fields->>'priced_quantity')::numeric AND pack_size_snapshot IS NOT DISTINCT FROM (p_fields->>'pack_size_snapshot')::numeric) THEN RAISE EXCEPTION 'replacement_storage_mismatch'; END IF;
 UPDATE public.takeoff_sessions SET version=version+1 WHERE quote_id=p_quote;
 RETURN p_component;
END;
$$;
REVOKE ALL ON FUNCTION public.qc_replace_component_atomic(uuid,uuid,uuid,uuid,uuid,jsonb,jsonb,jsonb) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.qc_replace_component_atomic(uuid,uuid,uuid,uuid,uuid,jsonb,jsonb,jsonb) TO service_role;
COMMIT;
