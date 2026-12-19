-- Organize existing Intelligence marks and reconcile only the imported Takeoff page.
BEGIN;
SET LOCAL lock_timeout = '5s';
ALTER TABLE public.quote_components ADD COLUMN IF NOT EXISTS intelligence_takeoff_owned boolean NOT NULL DEFAULT false;

CREATE FUNCTION public.qc_organize_intelligence_takeoff(
  p_quote uuid, p_page uuid, p_explicit boolean
) RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  page public.takeoff_pages%ROWTYPE;
  owner_company uuid;
  version_number int;
  roof_area uuid;
BEGIN
  PERFORM pg_advisory_xact_lock(('x' || substr(p_quote::text,1,8))::bit(32)::bigint);
  SELECT p.* INTO page FROM public.takeoff_pages p
    JOIN public.quotes q ON q.id=p.quote_id
    JOIN public.intelligence_native_workspaces w ON w.quote_id=q.id AND w.company_id=q.company_id
    JOIN public.users u ON u.id=auth.uid() AND u.company_id=q.company_id
    WHERE p.id=p_page AND q.id=p_quote AND q.status='draft' AND q.acceptance_token IS NULL
      AND q.accepted_at IS NULL AND q.declined_at IS NULL AND q.withdrawn_at IS NULL
      AND w.user_id=u.id AND q.created_by_user_id=u.id AND p.intelligence_import IS NOT NULL
    FOR UPDATE OF p,q;
  IF NOT FOUND THEN RAISE EXCEPTION 'Editable Intelligence Takeoff unavailable' USING ERRCODE='42501'; END IF;
  IF page.intelligence_import ? 'componentHandoff' THEN RETURN 'already-organized'; END IF;
  SELECT company_id INTO owner_company FROM public.quotes WHERE id=p_quote;
  SELECT version INTO version_number FROM public.takeoff_sessions WHERE id=page.session_id FOR UPDATE;
  IF p_explicit IS NOT TRUE AND (version_number IS DISTINCT FROM 1 OR
    EXISTS (SELECT FROM public.quote_components WHERE quote_id=p_quote) OR
    EXISTS (SELECT FROM public.quote_roof_areas WHERE quote_id=p_quote))
  THEN RETURN 'organize-available'; END IF;

  PERFORM public.ensure_ai_system_components(owner_company);
  IF EXISTS (SELECT FROM public.quote_takeoff_measurements WHERE quote_id=p_quote AND page_id=p_page
      AND company_id=owner_company AND quote_roof_area_id IS NULL AND entry_inputs->>'origin'='intelligence-canvas-v1') THEN
    INSERT INTO public.quote_roof_areas(quote_id,label,sort_order)
    VALUES(p_quote,'Roof plan',coalesce((SELECT max(sort_order)+1 FROM public.quote_roof_areas WHERE quote_id=p_quote),0))
    RETURNING id INTO roof_area;
    UPDATE public.quote_takeoff_measurements SET quote_roof_area_id=roof_area
    WHERE quote_id=p_quote AND page_id=p_page AND company_id=owner_company
      AND quote_roof_area_id IS NULL AND entry_inputs->>'origin'='intelligence-canvas-v1';
  END IF;

  UPDATE public.quote_takeoff_measurements m SET component_library_id=lib.id
  FROM LATERAL (
    SELECT DISTINCT ON (lower(name)) id,lower(name) AS name FROM public.component_library
    WHERE company_id=owner_company AND is_system AND measurement_type::text='lineal'
    ORDER BY lower(name),id
  ) lib
  WHERE m.quote_id=p_quote AND m.page_id=p_page AND m.company_id=owner_company
    AND m.component_library_id IS NULL AND m.measurement_type='line' AND m.entry_inputs->>'origin'='intelligence-canvas-v1'
    AND lib.name=CASE replace(coalesce(m.entry_inputs->>'intelligence_kind',split_part(m.entry_inputs->>'intelligence_label',' · ',2)),'_','-')
      WHEN 'ridge' THEN 'ridge' WHEN 'valley' THEN 'valley' WHEN 'hip' THEN 'hip'
      WHEN 'broken-hip' THEN 'broken hip' WHEN 'broken hip' THEN 'broken hip'
      WHEN 'barge' THEN 'barge' WHEN 'rake' THEN 'barge' WHEN 'gutter' THEN 'spouting' WHEN 'spouting' THEN 'spouting' END;

  UPDATE public.takeoff_pages SET intelligence_import=intelligence_import||
    jsonb_build_object('componentHandoff',1,'roofAreaId',roof_area,'sourceEdited',coalesce((intelligence_import->>'sourceEdited')::boolean,false) OR version_number>1,'representedKinds',(
      SELECT coalesce(jsonb_agg(DISTINCT kind),'[]'::jsonb) FROM (
        SELECT coalesce(entry_inputs->>'intelligence_kind',CASE WHEN measurement_type='point'
          THEN replace(regexp_replace(lower(entry_inputs->>'intelligence_label'),' [0-9]+$',''),' ','-')
          WHEN measurement_type='area' THEN 'roof-face'
          ELSE replace(split_part(entry_inputs->>'intelligence_label',' · ',2),' ','-') END) kind
        FROM public.quote_takeoff_measurements WHERE quote_id=p_quote AND page_id=p_page
          AND entry_inputs->>'origin'='intelligence-canvas-v1'
      ) initial
    )) WHERE id=p_page;
  UPDATE public.takeoff_sessions SET version=version+1 WHERE id=page.session_id;
  RETURN 'organized';
END;
$$;
REVOKE ALL ON FUNCTION public.qc_organize_intelligence_takeoff(uuid,uuid,boolean) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.qc_organize_intelligence_takeoff(uuid,uuid,boolean) TO authenticated;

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
