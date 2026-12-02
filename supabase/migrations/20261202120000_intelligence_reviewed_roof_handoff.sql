-- Owner-authorized isolated additive repair. Depends on measurement imports,
-- intelligence owner pilot, current native builder schema and effective-plan RPC.
-- No backfill, no historical migration edits, no pricing formula in SQL.
BEGIN;
CREATE FUNCTION public.qc_lock_reviewed_roof_handoff(p jsonb) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public SET lock_timeout='4s' AS $$
DECLARE c uuid:=(p->>'company_id')::uuid; u uuid:=(p->>'user_id')::uuid;
 q uuid:=(p->>'quote_id')::uuid; j uuid:=(p->>'job_id')::uuid;
 lib uuid:=(p->>'library_id')::uuid; rev integer:=(p->>'job_revision')::integer;
 fp text:=p->>'fingerprint'; cur text:=p->>'currency'; actor_context jsonb;
BEGIN
 IF auth.role() IS DISTINCT FROM 'service_role' THEN RAISE EXCEPTION 'handoff_trusted_only' USING ERRCODE='42501'; END IF;
 IF c IS NULL OR u IS NULL OR q IS NULL OR j IS NULL OR lib IS NULL OR rev IS NULL OR rev<2 OR coalesce(fp,'') !~ '^[a-f0-9]{64}$' OR coalesce(cur,'') !~ '^[A-Z]{3}$' THEN RAISE EXCEPTION 'handoff_identity_invalid' USING ERRCODE='22023'; END IF;
 PERFORM 1 FROM public.users WHERE id=u AND company_id=c AND role::text IN ('owner','admin') FOR SHARE;
 IF NOT FOUND OR public.company_effective_plan_active(c) IS DISTINCT FROM true THEN RAISE EXCEPTION 'handoff_access_changed' USING ERRCODE='42501'; END IF;
 -- Reuse the existing V2 actor context and hold its permission/rollout inputs
 -- against concurrent updates. Isolated only; bounded locks.
 LOCK TABLE public.assistant_section_permissions, public.assistant_v2_rollout IN SHARE MODE;
 actor_context:=public.sa_v2_actor_context(u);
 IF actor_context->>'company_id' IS DISTINCT FROM c::text OR actor_context->'permissions'->>'components' IS DISTINCT FROM 'edit' OR actor_context->'permissions'->>'draft_quotes' IS DISTINCT FROM 'edit' OR (actor_context->>'revision')::integer IS DISTINCT FROM (p->>'permission_revision')::integer THEN RAISE EXCEPTION 'handoff_permissions_changed' USING ERRCODE='42501'; END IF;
 PERFORM 1 FROM public.companies WHERE id=c AND default_currency=cur FOR SHARE;
 IF NOT FOUND THEN RAISE EXCEPTION 'handoff_currency_changed' USING ERRCODE='40001'; END IF;
 -- The saved job must still be the exact review receipt. Never resurrect a
 -- revoked/superseded job by replaying staged rows.
 PERFORM 1 FROM public.intelligence_owner_jobs WHERE id=j AND company_id=c AND user_id=u AND revision=rev
 AND state->'roofCostReview'->>'source'=p->>'source' AND state->'roofCostReview'->>'fingerprint'=fp AND state->'roofCostReview'->>'actor'=u::text
 AND state->'roofCostReview'->>'revokedAt' IS NULL AND (state->'roofCostReview'->>'jobRevision')::integer=rev-1 FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'handoff_source_changed' USING ERRCODE='40001'; END IF;
 PERFORM 1 FROM public.quotes WHERE id=q AND company_id=c AND created_by_user_id=u AND status::text='draft'
 AND entry_mode::text='manual' AND measurement_system::text='metric' AND trade::text='roofing' AND currency=cur
 AND (component_collection_id=lib OR component_collection_id IS NULL) AND acceptance_token IS NULL AND accepted_at IS NULL AND withdrawn_at IS NULL AND declined_at IS NULL FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'handoff_destination_changed' USING ERRCODE='40001'; END IF;
 PERFORM 1 FROM public.component_collections WHERE id=lib AND company_id=c AND is_bootstrap IS TRUE AND (currency=cur OR currency IS NULL) FOR SHARE;
 IF NOT FOUND THEN RAISE EXCEPTION 'handoff_collection_changed' USING ERRCODE='40001'; END IF;
END;$$;
REVOKE ALL ON FUNCTION public.qc_lock_reviewed_roof_handoff(jsonb) FROM PUBLIC,anon,authenticated,service_role;

CREATE FUNCTION public.qc_stage_reviewed_roof_handoff(p jsonb) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public SET lock_timeout='4s' AS $$
DECLARE s jsonb:=p->'session'; rows jsonb:=p->'lines'; i uuid:=(s->>'id')::uuid; q uuid:=(p->>'quote_id')::uuid;
 c uuid:=(p->>'company_id')::uuid; u uuid:=(p->>'user_id')::uuid; x jsonb; actual jsonb;
BEGIN
 PERFORM public.qc_lock_reviewed_roof_handoff(p);
 IF i IS NULL OR s->>'quote_id' IS DISTINCT FROM q::text OR s->>'company_id' IS DISTINCT FROM c::text OR s->>'user_id' IS DISTINCT FROM u::text
 OR s->>'library_id' IS DISTINCT FROM p->>'library_id' OR s->>'default_basis' IS DISTINCT FROM 'actual' OR s->>'source_kind' IS DISTINCT FROM 'text'
 OR s->>'source_name' IS DISTINCT FROM concat('Intelligence candidate ',p->>'fingerprint',' ',p->>'job_id',' ',p->>'job_revision',' ',p->>'source')
 OR jsonb_typeof(rows) IS DISTINCT FROM 'array' OR jsonb_array_length(rows) NOT BETWEEN 1 AND 20 OR (s->>'extracted_count')::integer IS DISTINCT FROM jsonb_array_length(rows)
 THEN RAISE EXCEPTION 'handoff_stage_invalid' USING ERRCODE='22023'; END IF;
 -- All native writers create children under a quote FK. Holding the quote's
 -- FOR UPDATE lock serializes child inserts with this empty-draft check.
 IF EXISTS(SELECT 1 FROM public.quote_components WHERE quote_id=q) OR EXISTS(SELECT 1 FROM public.quote_roof_areas WHERE quote_id=q) THEN RAISE EXCEPTION 'handoff_destination_not_empty' USING ERRCODE='40001'; END IF;
 SELECT to_jsonb(t)-'created_at'-'updated_at' INTO actual FROM public.quote_measurement_imports t WHERE id=i FOR UPDATE;
 IF FOUND THEN
  IF actual IS DISTINCT FROM s THEN RAISE EXCEPTION 'handoff_existing_stage_changed' USING ERRCODE='40001'; END IF;
  SELECT coalesce(jsonb_agg(to_jsonb(t)-'id'-'component_id'-'created_at'-'updated_at' ORDER BY source_index),'[]'::jsonb) INTO actual FROM public.quote_measurement_import_lines t WHERE import_id=i;
  IF actual IS DISTINCT FROM rows THEN RAISE EXCEPTION 'handoff_existing_lines_changed' USING ERRCODE='40001'; END IF;
  RETURN;
 END IF;
 IF EXISTS(SELECT 1 FROM public.quote_measurement_imports WHERE quote_id=q) THEN RAISE EXCEPTION 'handoff_other_import_exists' USING ERRCODE='40001'; END IF;
 INSERT INTO public.quote_measurement_imports(id,quote_id,company_id,user_id,source_kind,source_name,library_id,default_basis,extracted_count)
 VALUES(i,q,c,u,'text',s->>'source_name',(s->>'library_id')::uuid,'actual',(s->>'extracted_count')::integer);
 FOR x IN SELECT value FROM jsonb_array_elements(rows) LOOP
  IF x->>'import_id' IS DISTINCT FROM i::text OR x->>'company_id' IS DISTINCT FROM c::text OR x->>'user_id' IS DISTINCT FROM u::text OR x->>'status' IS DISTINCT FROM 'candidate' THEN RAISE EXCEPTION 'handoff_line_scope_invalid' USING ERRCODE='22023'; END IF;
  INSERT INTO public.quote_measurement_import_lines(import_id,company_id,user_id,source_index,source_excerpt,status,line_data)
  VALUES(i,c,u,(x->>'source_index')::integer,x->>'source_excerpt','candidate',x->'line_data');
 END LOOP;
 SELECT coalesce(jsonb_agg(to_jsonb(t)-'id'-'component_id'-'created_at'-'updated_at' ORDER BY source_index),'[]'::jsonb) INTO actual FROM public.quote_measurement_import_lines t WHERE import_id=i;
 IF actual IS DISTINCT FROM rows THEN RAISE EXCEPTION 'handoff_stage_readback_mismatch' USING ERRCODE='40001'; END IF;
END;$$;
REVOKE ALL ON FUNCTION public.qc_stage_reviewed_roof_handoff(jsonb) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.qc_stage_reviewed_roof_handoff(jsonb) TO service_role;

CREATE FUNCTION public.qc_confirm_reviewed_roof_handoff(p jsonb) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public SET lock_timeout='4s' AS $$
DECLARE q uuid:=(p->>'quote_id')::uuid; c uuid:=(p->>'company_id')::uuid; u uuid:=(p->>'user_id')::uuid;
 i uuid:=(p->'session'->>'id')::uuid; lib uuid:=(p->>'library_id')::uuid; s jsonb; actual jsonb; item jsonb; x jsonb; e jsonb; l jsonb;
 cid uuid; lid uuid; component_count integer; line_count integer; expected jsonb; fields jsonb;
BEGIN
 IF p->'approved' IS DISTINCT FROM 'true'::jsonb THEN RAISE EXCEPTION 'handoff_confirmation_required' USING ERRCODE='22023'; END IF;
 -- The trusted server replays the current native calculation, then we lock
 -- the same source, destination and company configuration against changes.
 PERFORM public.qc_lock_reviewed_roof_handoff(p);
 -- Conservative bounded isolated locks prevent new conflicting rules and
 -- selected library changes while committing; no permanent second database.
 SELECT jsonb_build_object('id',t.id,'company_id',t.company_id,'name',t.name,'currency',t.currency,'is_bootstrap',t.is_bootstrap) INTO actual FROM public.component_collections t WHERE id=lib AND company_id=c;
 IF actual IS DISTINCT FROM p->'collection' THEN RAISE EXCEPTION 'handoff_collection_snapshot_changed' USING ERRCODE='40001'; END IF;
 LOCK TABLE public.intelligence_owner_rules IN SHARE MODE;
 SELECT coalesce(jsonb_agg(jsonb_build_object('id',r.id,'user_id',r.user_id,'record',r.record,'revoked_at',r.revoked_at) ORDER BY r.id),'[]'::jsonb) INTO actual FROM public.intelligence_owner_rules r WHERE r.company_id=c;
 IF actual IS DISTINCT FROM p->'rules' THEN RAISE EXCEPTION 'handoff_rules_changed' USING ERRCODE='40001'; END IF;
 SELECT to_jsonb(t)-'created_at'-'updated_at' INTO s FROM public.quote_measurement_imports t WHERE id=i AND quote_id=q AND company_id=c AND user_id=u FOR UPDATE;
 IF NOT FOUND OR s IS DISTINCT FROM p->'session' OR s->>'library_id' IS DISTINCT FROM lib::text OR s->>'default_basis' IS DISTINCT FROM 'actual' OR s->>'source_name' IS DISTINCT FROM concat('Intelligence candidate ',p->>'fingerprint',' ',p->>'job_id',' ',p->>'job_revision',' ',p->>'source') THEN RAISE EXCEPTION 'handoff_session_changed' USING ERRCODE='40001'; END IF;
 PERFORM 1 FROM public.quote_measurement_import_lines WHERE import_id=i FOR UPDATE;
 SELECT coalesce(jsonb_agg(jsonb_build_object('id',t.id,'source_index',t.source_index,'source_excerpt',t.source_excerpt,'status',t.status,'line_data',t.line_data,'component_id',t.component_id) ORDER BY t.source_index),'[]'::jsonb) INTO actual FROM public.quote_measurement_import_lines t WHERE import_id=i AND company_id=c AND user_id=u;
 IF actual IS DISTINCT FROM p->'lines' THEN RAISE EXCEPTION 'handoff_selection_changed' USING ERRCODE='40001'; END IF;
 IF EXISTS(SELECT 1 FROM public.quote_components WHERE quote_id=q) OR EXISTS(SELECT 1 FROM public.quote_roof_areas WHERE quote_id=q) THEN RAISE EXCEPTION 'handoff_destination_not_empty' USING ERRCODE='40001'; END IF;
 IF jsonb_typeof(p->'components') IS DISTINCT FROM 'array' OR jsonb_array_length(p->'components') NOT BETWEEN 1 AND 20 THEN RAISE EXCEPTION 'handoff_native_plan_invalid' USING ERRCODE='22023'; END IF;
 SELECT count(*) INTO line_count FROM public.quote_measurement_import_lines WHERE import_id=i AND status='selected' AND component_id IS NULL;
 IF line_count<>jsonb_array_length(p->'components') THEN RAISE EXCEPTION 'handoff_selected_count_changed' USING ERRCODE='40001'; END IF;
 FOR item IN SELECT value FROM jsonb_array_elements(p->'components') LOOP
  x:=item->'native'; e:=x->'entry'; l:=item->'library'; cid:=(x->>'id')::uuid; lid:=(item->>'line_id')::uuid;
  -- No silent reinterpretation of lineal-cover, specialist or practice prices.
  SELECT to_jsonb(t) INTO actual FROM public.component_library t WHERE id=(x->>'library_id')::uuid AND company_id=c AND collection_id=lib AND is_active IS TRUE AND pricing_setup_practice IS FALSE FOR SHARE;
  IF NOT FOUND OR actual IS DISTINCT FROM l THEN RAISE EXCEPTION 'handoff_library_changed' USING ERRCODE='40001'; END IF;
  IF x->>'input_mode' IS DISTINCT FROM 'final' OR x->>'pitch_type' IS DISTINCT FROM 'none' OR x->>'area_id' IS NOT NULL OR coalesce(x->>'measurement_type','') NOT IN ('area','lineal') OR cid IS NULL OR lid IS NULL OR (e->>'raw_value')::numeric<=0 OR (x->>'final_quantity')::numeric<=0 THEN RAISE EXCEPTION 'handoff_native_basis_invalid' USING ERRCODE='22023'; END IF;
  IF NOT EXISTS(SELECT 1 FROM public.quote_measurement_import_lines t WHERE t.id=lid AND t.import_id=i AND t.company_id=c AND t.user_id=u AND t.status='selected' AND t.component_id IS NULL AND t.line_data->>'matchedComponentId'=x->>'library_id' AND t.line_data->>'basisOverride'='actual' AND jsonb_array_length(t.line_data->'entries')=1) THEN RAISE EXCEPTION 'handoff_line_changed' USING ERRCODE='40001'; END IF;
  -- The existing native planner supplies all numerical results. This adapter
  -- writes its native fields and ordinary library display snapshots only.
  INSERT INTO public.quote_components(id,quote_id,component_library_id,name,component_type,measurement_type,input_mode,material_rate,labour_rate,waste_type,waste_percent,waste_fixed,pitch_type,calc_pitch_degrees,final_quantity,material_cost,labour_cost,priced_quantity,pack_size_snapshot,calc_audit,sort_order,measurement_import_line_id,quantity_display,cover_width_mm,quantity_spacing_m,quantity_spacing_allowance_percent,quantity_spacing_round_up,units_per_area_enabled,units_per_area)
  VALUES(cid,q,(x->>'library_id')::uuid,x->>'name',(x->>'component_type')::public.component_type,(x->>'measurement_type')::public.measurement_type,'final',(x->>'material_rate')::numeric,(x->>'labour_rate')::numeric,(x->>'waste_type')::public.waste_type,(x->>'waste_percent')::numeric,(x->>'waste_fixed')::numeric,'none',0,(x->>'final_quantity')::numeric,(x->>'material_cost')::numeric,(x->>'labour_cost')::numeric,(x->>'priced_quantity')::numeric,(x->>'pack_size_snapshot')::numeric,x->'calc_audit',(x->>'sort_order')::integer,lid,l->>'quantity_display',(l->>'cover_width_mm')::numeric,(l->>'quantity_spacing_m')::numeric,coalesce((l->>'quantity_spacing_allowance_percent')::numeric,0),coalesce((l->>'quantity_spacing_round_up')::integer,1),false,NULL);
  INSERT INTO public.quote_component_entries(id,quote_component_id,raw_value,value_after_waste,pitch_degrees,sort_order)
  VALUES((e->>'id')::uuid,cid,(e->>'raw_value')::numeric,(e->>'value_after_waste')::numeric,NULL,(e->>'sort_order')::integer);
  -- Assert actual stored precision and values before committing. Any mismatch
  -- rolls back all selected components, entries and statuses together.
  SELECT to_jsonb(t) INTO actual FROM public.quote_components t WHERE id=cid AND quote_id=q AND measurement_import_line_id=lid;
  fields:=jsonb_build_object('name',x->'name','component_library_id',x->'library_id','component_type',x->'component_type','measurement_type',x->'measurement_type','input_mode',x->'input_mode','material_rate',x->'material_rate','labour_rate',x->'labour_rate','waste_type',x->'waste_type','waste_percent',x->'waste_percent','waste_fixed',x->'waste_fixed','pitch_type',x->'pitch_type','final_quantity',x->'final_quantity','material_cost',x->'material_cost','labour_cost',x->'labour_cost','priced_quantity',x->'priced_quantity','pack_size_snapshot',x->'pack_size_snapshot','calc_audit',x->'calc_audit');
  IF actual IS NULL OR (SELECT jsonb_object_agg(k,actual->k) FROM jsonb_object_keys(fields) k) IS DISTINCT FROM fields THEN RAISE EXCEPTION 'handoff_component_readback_mismatch' USING ERRCODE='40001'; END IF;
  SELECT jsonb_build_object('id',t.id,'raw_value',t.raw_value,'value_after_waste',t.value_after_waste,'pitch_degrees',t.pitch_degrees,'sort_order',t.sort_order) INTO actual FROM public.quote_component_entries t WHERE id=(e->>'id')::uuid AND quote_component_id=cid;
  IF actual IS DISTINCT FROM e THEN RAISE EXCEPTION 'handoff_entry_readback_mismatch' USING ERRCODE='40001'; END IF;
  UPDATE public.quote_measurement_import_lines SET status='imported',component_id=cid,updated_at=now() WHERE id=lid AND import_id=i AND status='selected' AND component_id IS NULL;
  IF NOT FOUND THEN RAISE EXCEPTION 'handoff_receipt_changed' USING ERRCODE='40001'; END IF;
 END LOOP;
 -- An explicitly confirmed selected subset is the complete transfer. Other
 -- requirements remain excluded from this candidate, not silently priced.
 UPDATE public.quote_measurement_import_lines SET status='skipped',updated_at=now() WHERE import_id=i AND status='candidate';
 SELECT count(*) INTO component_count FROM public.quote_components WHERE quote_id=q;
 IF component_count<>line_count OR EXISTS(SELECT 1 FROM public.quote_measurement_import_lines WHERE import_id=i AND status='selected') THEN RAISE EXCEPTION 'handoff_final_readback_mismatch' USING ERRCODE='40001'; END IF;
END;$$;
REVOKE ALL ON FUNCTION public.qc_confirm_reviewed_roof_handoff(jsonb) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.qc_confirm_reviewed_roof_handoff(jsonb) TO service_role;
-- Serialize selection/deletion with confirmation, even across tabs.
CREATE FUNCTION public.qc_change_reviewed_roof_import(c uuid,u uuid,i uuid,l uuid,new_status text) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public SET lock_timeout='4s' AS $$
BEGIN
 IF auth.role() IS DISTINCT FROM 'service_role' THEN RAISE EXCEPTION 'handoff_trusted_only' USING ERRCODE='42501'; END IF;
 PERFORM 1 FROM public.quote_measurement_imports WHERE id=i AND company_id=c AND user_id=u AND source_name LIKE 'Intelligence candidate %' FOR UPDATE;
 IF NOT FOUND OR EXISTS(SELECT 1 FROM public.quote_measurement_import_lines WHERE import_id=i AND (status='imported' OR component_id IS NOT NULL)) THEN RAISE EXCEPTION 'handoff_terminal_or_missing' USING ERRCODE='40001'; END IF;
 IF l IS NULL AND new_status='delete' THEN
  DELETE FROM public.quote_measurement_imports WHERE id=i AND company_id=c AND user_id=u;
 ELSIF l IS NOT NULL AND new_status IN ('candidate','selected','skipped') THEN
  UPDATE public.quote_measurement_import_lines SET status=new_status,updated_at=now() WHERE id=l AND import_id=i AND company_id=c AND user_id=u AND status<>'imported' AND component_id IS NULL;
  IF NOT FOUND THEN RAISE EXCEPTION 'handoff_line_missing' USING ERRCODE='40001'; END IF;
 ELSE RAISE EXCEPTION 'handoff_status_invalid' USING ERRCODE='22023'; END IF;
END;$$;
REVOKE ALL ON FUNCTION public.qc_change_reviewed_roof_import(uuid,uuid,uuid,uuid,text) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.qc_change_reviewed_roof_import(uuid,uuid,uuid,uuid,text) TO service_role;
-- Existing policies are user-only. Retain them and additionally enforce current
-- tenant membership when the same user changes companies.
CREATE POLICY qc_measurement_import_current_company ON public.quote_measurement_imports AS RESTRICTIVE FOR SELECT TO authenticated USING (company_id=public.current_company_id());
CREATE POLICY qc_measurement_line_current_company ON public.quote_measurement_import_lines AS RESTRICTIVE FOR SELECT TO authenticated USING (company_id=public.current_company_id());
COMMIT;
