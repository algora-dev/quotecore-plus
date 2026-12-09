-- R7.0: preserve source measurement groups in the existing reviewed handoff.
-- New additive definition only. No backfill or change to historical migrations.
-- Native calculators remain the only pricing authority. No live application.
BEGIN;
DO $$BEGIN
 IF to_regprocedure('public.qc_confirm_reviewed_roof_handoff(jsonb)') IS NULL OR to_regprocedure('public.qc_lock_reviewed_roof_handoff(jsonb)') IS NULL THEN RAISE EXCEPTION 'source_handoff_requires_existing_reviewed_handoff'; END IF;
 IF NOT EXISTS(SELECT 1 FROM information_schema.columns WHERE table_schema='public' AND table_name='quote_component_entries' AND column_name='entry_inputs' AND udt_name='jsonb') OR (SELECT count(*) FROM information_schema.columns WHERE table_schema='public' AND table_name='quote_components' AND column_name IN ('units_per_area_enabled','units_per_area','required_units','quantity_spacing_m','quantity_spacing_allowance_percent','quantity_spacing_round_up'))<>6 THEN RAISE EXCEPTION 'source_handoff_requires_native_quantity_columns'; END IF;
END;$$;
CREATE OR REPLACE FUNCTION public.qc_confirm_reviewed_roof_handoff(p jsonb) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public SET lock_timeout='4s' AS $$
DECLARE q uuid:=(p->>'quote_id')::uuid; c uuid:=(p->>'company_id')::uuid; u uuid:=(p->>'user_id')::uuid;
 i uuid:=(p->'session'->>'id')::uuid; lib uuid:=(p->>'library_id')::uuid; s jsonb; actual jsonb; item jsonb; x jsonb; e jsonb; l jsonb;
 cid uuid; lid uuid; component_count integer; line_count integer; expected jsonb; fields jsonb; entry_rows jsonb; source_review jsonb; entry_total integer:=0; source_mode boolean;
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
  entry_rows:=coalesce(x->'entries',jsonb_build_array(x->'entry'));source_mode:=x->'calc_audit'->>'sourceMeasurementVersion'='1';
  source_mode:=coalesce(source_mode,false);
  IF jsonb_typeof(entry_rows) IS DISTINCT FROM 'array' OR jsonb_array_length(entry_rows) NOT BETWEEN 1 AND 200 THEN RAISE EXCEPTION 'handoff_entry_plan_invalid' USING ERRCODE='22023'; END IF;
  entry_total:=entry_total+jsonb_array_length(entry_rows);
  IF entry_total>600 THEN RAISE EXCEPTION 'handoff_entry_limit' USING ERRCODE='22023'; END IF;
  -- Native source mode is reconstructed by the trusted server; legacy scalar
  -- calls retain their original shape and cannot opt into specialist behavior.
  SELECT to_jsonb(t) INTO actual FROM public.component_library t WHERE id=(x->>'library_id')::uuid AND company_id=c AND collection_id=lib AND is_active IS TRUE AND pricing_setup_practice IS FALSE FOR SHARE;
  IF NOT FOUND OR actual IS DISTINCT FROM l THEN RAISE EXCEPTION 'handoff_library_changed' USING ERRCODE='40001'; END IF;
  IF x->>'input_mode' IS DISTINCT FROM 'final' OR x->>'pitch_type' IS DISTINCT FROM 'none' OR x->>'area_id' IS NOT NULL OR cid IS NULL OR lid IS NULL OR jsonb_typeof(x->'final_quantity') IS DISTINCT FROM 'number' OR (x->>'final_quantity')::numeric<=0
  OR (NOT source_mode AND (coalesce(x->>'measurement_type','') NOT IN ('area','lineal') OR jsonb_array_length(entry_rows)<>1))
  OR (source_mode AND coalesce(x->>'measurement_type','') NOT IN ('area','lineal','multi_lineal','count','fixed','quantity_by_spacing')) THEN RAISE EXCEPTION 'handoff_native_basis_invalid' USING ERRCODE='22023'; END IF;
  IF NOT EXISTS(SELECT 1 FROM public.quote_measurement_import_lines t WHERE t.id=lid AND t.import_id=i AND t.company_id=c AND t.user_id=u AND t.status='selected' AND t.component_id IS NULL AND t.line_data->>'matchedComponentId'=x->>'library_id' AND t.line_data->>'basisOverride'='actual' AND jsonb_array_length(t.line_data->'entries')=jsonb_array_length(entry_rows)) THEN RAISE EXCEPTION 'handoff_line_changed' USING ERRCODE='40001'; END IF;
  IF source_mode THEN
   SELECT state->'roofCostReview' INTO source_review FROM public.intelligence_owner_jobs WHERE id=(p->>'job_id')::uuid AND company_id=c AND user_id=u;
   IF coalesce(source_review->>'sourceHash','') !~ '^[a-f0-9]{64}$' OR coalesce(source_review->>'sourceFingerprint','') !~ '^[a-f0-9]{64}$' OR jsonb_array_length(coalesce(x->'calc_audit'->'sourceMeasurementEntries','[]'::jsonb))<>jsonb_array_length(entry_rows) THEN RAISE EXCEPTION 'handoff_source_entries_invalid' USING ERRCODE='22023'; END IF;
   IF (SELECT count(*) FROM jsonb_array_elements(entry_rows) r CROSS JOIN LATERAL jsonb_array_elements(r->'entry_inputs'->'source_measurement'->'originals') f)<>(SELECT count(DISTINCT f->>'id') FROM jsonb_array_elements(entry_rows) r CROSS JOIN LATERAL jsonb_array_elements(r->'entry_inputs'->'source_measurement'->'originals') f) THEN RAISE EXCEPTION 'handoff_duplicate_source_feature' USING ERRCODE='22023'; END IF;
  END IF;
  FOR e IN SELECT value FROM jsonb_array_elements(entry_rows) LOOP
   IF (e->>'id')::uuid IS NULL OR jsonb_typeof(e->'raw_value') IS DISTINCT FROM 'number' OR (e->>'raw_value')::numeric<=0 OR jsonb_typeof(e->'value_after_waste') IS DISTINCT FROM 'number' OR (e->>'value_after_waste')::numeric<0 OR e->>'pitch_degrees' IS NOT NULL OR (e->>'sort_order')::integer NOT BETWEEN 0 AND jsonb_array_length(entry_rows)-1 THEN RAISE EXCEPTION 'handoff_entry_basis_invalid' USING ERRCODE='22023'; END IF;
   IF source_mode AND (jsonb_typeof(e->'entry_inputs'->'source_measurement') IS DISTINCT FROM 'object' OR e->'entry_inputs'->'source_measurement'->>'sourceHash' IS DISTINCT FROM source_review->>'sourceHash' OR e->'entry_inputs'->'source_measurement'->>'sourceFingerprint' IS DISTINCT FROM source_review->>'sourceFingerprint' OR jsonb_array_length(coalesce(e->'entry_inputs'->'source_measurement'->'originals','[]'::jsonb)) NOT BETWEEN 1 AND 600 OR e->'entry_inputs' IS DISTINCT FROM x->'calc_audit'->'sourceMeasurementEntries'->((e->>'sort_order')::integer)) THEN RAISE EXCEPTION 'handoff_entry_source_changed' USING ERRCODE='40001'; END IF;
  END LOOP;
  IF (SELECT count(DISTINCT r->>'id') FROM jsonb_array_elements(entry_rows) r)<>jsonb_array_length(entry_rows) OR (SELECT count(DISTINCT r->>'sort_order') FROM jsonb_array_elements(entry_rows) r)<>jsonb_array_length(entry_rows) THEN RAISE EXCEPTION 'handoff_entry_identity_invalid' USING ERRCODE='22023'; END IF;
  -- The existing native planner supplies all numerical results. This adapter
  -- writes its native fields and ordinary library display snapshots only.
  INSERT INTO public.quote_components(id,quote_id,component_library_id,name,component_type,measurement_type,input_mode,material_rate,labour_rate,waste_type,waste_percent,waste_fixed,pitch_type,calc_pitch_degrees,final_quantity,material_cost,labour_cost,priced_quantity,pack_size_snapshot,calc_audit,sort_order,measurement_import_line_id,quantity_display,cover_width_mm,quantity_spacing_m,quantity_spacing_allowance_percent,quantity_spacing_round_up,units_per_area_enabled,units_per_area,required_units)
  VALUES(cid,q,(x->>'library_id')::uuid,x->>'name',(x->>'component_type')::public.component_type,(x->>'measurement_type')::public.measurement_type,'final',(x->>'material_rate')::numeric,(x->>'labour_rate')::numeric,(x->>'waste_type')::public.waste_type,(x->>'waste_percent')::numeric,(x->>'waste_fixed')::numeric,'none',0,(x->>'final_quantity')::numeric,(x->>'material_cost')::numeric,(x->>'labour_cost')::numeric,(x->>'priced_quantity')::numeric,(x->>'pack_size_snapshot')::numeric,x->'calc_audit',(x->>'sort_order')::integer,lid,l->>'quantity_display',(l->>'cover_width_mm')::numeric,(l->>'quantity_spacing_m')::numeric,coalesce((l->>'quantity_spacing_allowance_percent')::numeric,0),coalesce((l->>'quantity_spacing_round_up')::integer,1),coalesce((x->>'units_per_area_enabled')::boolean,false),(x->>'units_per_area')::numeric,(x->>'required_units')::numeric);
  FOR e IN SELECT value FROM jsonb_array_elements(entry_rows) LOOP
   INSERT INTO public.quote_component_entries(id,quote_component_id,raw_value,value_after_waste,pitch_degrees,sort_order,entry_inputs)
   VALUES((e->>'id')::uuid,cid,(e->>'raw_value')::numeric,(e->>'value_after_waste')::numeric,NULL,(e->>'sort_order')::integer,e->'entry_inputs');
  END LOOP;
  -- Assert actual stored precision and values before committing. Any mismatch
  -- rolls back all selected components, entries and statuses together.
  SELECT to_jsonb(t) INTO actual FROM public.quote_components t WHERE id=cid AND quote_id=q AND measurement_import_line_id=lid;
  fields:=jsonb_build_object('name',x->'name','component_library_id',x->'library_id','component_type',x->'component_type','measurement_type',x->'measurement_type','input_mode',x->'input_mode','material_rate',x->'material_rate','labour_rate',x->'labour_rate','waste_type',x->'waste_type','waste_percent',x->'waste_percent','waste_fixed',x->'waste_fixed','pitch_type',x->'pitch_type','final_quantity',x->'final_quantity','material_cost',x->'material_cost','labour_cost',x->'labour_cost','priced_quantity',x->'priced_quantity','pack_size_snapshot',x->'pack_size_snapshot','calc_audit',x->'calc_audit');
  IF actual IS NULL OR (SELECT jsonb_object_agg(k,actual->k) FROM jsonb_object_keys(fields) k) IS DISTINCT FROM fields THEN RAISE EXCEPTION 'handoff_component_readback_mismatch' USING ERRCODE='40001'; END IF;
  IF source_mode AND (actual->'units_per_area_enabled' IS DISTINCT FROM x->'units_per_area_enabled' OR actual->'units_per_area' IS DISTINCT FROM x->'units_per_area' OR actual->'required_units' IS DISTINCT FROM x->'required_units' OR actual->'quantity_spacing_m' IS DISTINCT FROM l->'quantity_spacing_m' OR actual->'quantity_spacing_allowance_percent' IS DISTINCT FROM to_jsonb(coalesce((l->>'quantity_spacing_allowance_percent')::numeric,0)) OR actual->'quantity_spacing_round_up' IS DISTINCT FROM to_jsonb(coalesce((l->>'quantity_spacing_round_up')::integer,1))) THEN RAISE EXCEPTION 'handoff_quantity_settings_readback_mismatch' USING ERRCODE='40001'; END IF;
  FOR e IN SELECT value FROM jsonb_array_elements(entry_rows) LOOP
   SELECT jsonb_build_object('id',t.id,'raw_value',t.raw_value,'value_after_waste',t.value_after_waste,'pitch_degrees',t.pitch_degrees,'sort_order',t.sort_order)||CASE WHEN source_mode THEN jsonb_build_object('entry_inputs',t.entry_inputs) ELSE '{}'::jsonb END INTO actual FROM public.quote_component_entries t WHERE id=(e->>'id')::uuid AND quote_component_id=cid;
   IF actual IS DISTINCT FROM e THEN RAISE EXCEPTION 'handoff_entry_readback_mismatch' USING ERRCODE='40001'; END IF;
  END LOOP;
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
COMMIT;
