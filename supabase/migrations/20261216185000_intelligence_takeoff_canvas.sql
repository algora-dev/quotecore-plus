-- Seed editable Takeoff geometry once, without creating quote components.
BEGIN;
SET LOCAL lock_timeout = '5s';

ALTER TABLE public.takeoff_pages ADD COLUMN intelligence_import jsonb;

CREATE FUNCTION public.qc_seed_intelligence_takeoff(p jsonb)
RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  owner_id uuid := (p->>'user_id')::uuid;
  company uuid := (p->>'company_id')::uuid;
  job uuid := (p->>'job_id')::uuid;
  quote uuid := (p->>'quote_id')::uuid;
  source_file uuid := (p->>'file_id')::uuid;
  rev integer := (p->>'job_revision')::integer;
  s public.takeoff_sessions%ROWTYPE;
  page public.takeoff_pages%ROWTYPE;
  path text;
  editable boolean;
  body jsonb := p->'marks';
  receipt jsonb := p->'receipt';
BEGIN
  PERFORM pg_advisory_xact_lock(('x' || substr(quote::text,1,8))::bit(32)::bigint);

  SELECT q.status='draft' AND q.acceptance_token IS NULL INTO editable
    FROM public.intelligence_owner_jobs j
    JOIN public.intelligence_native_workspaces w ON w.job_id=j.id
      AND w.company_id=j.company_id AND w.user_id=j.user_id
    JOIN public.quotes q ON q.id=w.quote_id AND q.company_id=j.company_id
    WHERE j.id=job AND j.company_id=company AND j.user_id=owner_id
      AND j.revision=rev AND w.context_revision=rev AND q.id=quote
      AND q.created_by_user_id=owner_id
      AND w.context #>> '{planSelection,sourceHash}'=receipt->>'sourceHash'
      AND w.context #>> '{planSelection,page}'=receipt->>'page'
    FOR UPDATE OF j,w,q;
  IF NOT FOUND THEN RAISE EXCEPTION 'Saved Intelligence drawing or draft changed'; END IF;
  IF NOT editable THEN RETURN 'existing-takeoff'; END IF;

  SELECT f.storage_path INTO path FROM public.quote_files f
    WHERE f.id=source_file AND f.quote_id=quote AND f.company_id=company
      AND f.file_type='plan' AND f.mime_type='image/png'
      AND f.storage_path=company::text||'/'||quote::text||'/intelligence-plan-p'||
        (receipt->>'page')||'-'||(receipt->>'sourceHash')||'-'||(receipt->>'imageHash')||'.png';
  IF path IS NULL THEN RAISE EXCEPTION 'Matching Takeoff image is unavailable'; END IF;

  SELECT * INTO s FROM public.takeoff_sessions WHERE quote_id=quote FOR UPDATE;
  SELECT * INTO page FROM public.takeoff_pages WHERE quote_id=quote AND page_order=1 FOR UPDATE;
  IF page.intelligence_import IS NOT NULL AND page.image_storage_path=path THEN RETURN 'already-imported'; END IF;
  IF coalesce(s.version,0)<>0
    OR EXISTS (SELECT 1 FROM public.takeoff_pages WHERE quote_id=quote AND id IS DISTINCT FROM page.id)
    OR (page.id IS NOT NULL AND (page.image_storage_path IS DISTINCT FROM path
      OR page.scale_calibration IS NOT NULL OR page.calibration_metadata IS NOT NULL OR page.ai_scan_result IS NOT NULL))
    OR EXISTS (SELECT 1 FROM public.quote_takeoff_measurements WHERE quote_id=quote)
    -- Keep genuine Takeoff areas protected. The reviewed handoff can also
    -- create an otherwise empty shell that only groups priced entries.
    OR EXISTS (
      SELECT 1 FROM public.quote_roof_areas a WHERE a.quote_id=quote
      AND NOT (
        a.final_value_sqm IS NULL AND a.calc_pitch_degrees IS NULL
        AND NOT EXISTS (SELECT 1 FROM public.quote_roof_area_entries e WHERE e.quote_roof_area_id=a.id)
        AND EXISTS (SELECT 1 FROM public.quote_components c WHERE c.quote_id=quote AND c.quote_roof_area_id=a.id)
        AND NOT EXISTS (
          SELECT 1 FROM public.quote_components c WHERE c.quote_id=quote AND c.quote_roof_area_id=a.id
          AND NOT EXISTS (
            SELECT 1 FROM public.quote_measurement_import_lines l
            JOIN public.quote_measurement_imports i ON i.id=l.import_id
            WHERE l.id=c.measurement_import_line_id AND l.component_id=c.id AND l.status='imported'
              AND i.quote_id=quote AND i.company_id=company AND i.user_id=owner_id
              AND i.source_name ~ ('^Intelligence candidate [a-f0-9]{64} '||job::text||' [0-9]+ (pdf|scan|model)$')
          )
        )
      )
    )
  THEN RETURN 'existing-takeoff'; END IF;

  IF jsonb_typeof(body) IS DISTINCT FROM 'array' OR jsonb_array_length(body) NOT BETWEEN 1 AND 1500 THEN
    RAISE EXCEPTION 'Invalid Intelligence mark count';
  END IF;
  IF EXISTS (
    SELECT 1 FROM jsonb_array_elements(body) AS m
    WHERE m->>'type' NOT IN ('line','area','point') OR jsonb_typeof(m->'points') IS DISTINCT FROM 'array'
      OR m #>> '{entry,origin}' IS DISTINCT FROM 'intelligence-canvas-v1'
      OR coalesce(m #>> '{entry,source_geometry_id}','') !~ '^[0-9a-f]{64}$'
      OR (m->>'value')::numeric NOT BETWEEN 0 AND 100000000
  ) THEN RAISE EXCEPTION 'Invalid Intelligence marks'; END IF;

  IF s.id IS NULL THEN
    INSERT INTO public.takeoff_sessions(quote_id,version) VALUES(quote,0) RETURNING * INTO s;
  END IF;
  IF page.id IS NULL THEN
    INSERT INTO public.takeoff_pages(session_id,quote_id,page_order,page_name,image_storage_path)
      VALUES(s.id,quote,1,'Roof plan',path) RETURNING * INTO page;
  END IF;

  INSERT INTO public.quote_takeoff_measurements (
    company_id,quote_id,page_id,measurement_type,measurement_unit,measurement_value,canvas_points,is_visible,entry_inputs)
  SELECT company,quote,page.id,m->>'type','meters',(m->>'value')::numeric,m->'points',true,m->'entry'
  FROM jsonb_array_elements(body) AS m;
  UPDATE public.takeoff_pages SET
    intelligence_import=receipt, scale_calibration=nullif(p->'calibration','[]'::jsonb),
    calibration_metadata=nullif(p->'calibration_metadata','null'::jsonb),
    image_revision='sha256-'||left(receipt->>'imageHash',16)||'-on1'
  WHERE id=page.id;
  UPDATE public.takeoff_sessions SET version=version+1 WHERE id=s.id;
  RETURN 'imported';
END;
$$;

REVOKE ALL ON FUNCTION public.qc_seed_intelligence_takeoff(jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.qc_seed_intelligence_takeoff(jsonb) TO service_role;

-- The ordinary native RPC deletes area rows and assigned components. Imported
-- unassigned lines and points need the same replace semantics, in its transaction.
CREATE FUNCTION public.qc_save_intelligence_takeoff(p_quote_id uuid,p_payload jsonb)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  scoped_page uuid := nullif(p_payload->>'current_page_id','')::uuid;
  target_id uuid := nullif(p_payload->>'target_roof_area_id','')::uuid;
  submitted integer := (p_payload->>'session_version')::integer;
  calibration jsonb := p_payload->'calibration';
BEGIN
  IF auth.uid() IS NULL OR submitted IS NULL OR scoped_page IS NULL THEN
    RAISE EXCEPTION 'Current Takeoff page and version required' USING ERRCODE='42501';
  END IF;
  PERFORM pg_advisory_xact_lock(('x' || substr(p_quote_id::text,1,8))::bit(32)::bigint);
  PERFORM 1 FROM public.takeoff_pages p
    JOIN public.quotes q ON q.id=p.quote_id
    JOIN public.intelligence_native_workspaces w ON w.quote_id=q.id AND w.company_id=q.company_id
    JOIN public.users u ON u.id=auth.uid() AND u.company_id=q.company_id
    WHERE q.id=p_quote_id AND q.status='draft' AND q.acceptance_token IS NULL
      AND w.user_id=u.id AND q.created_by_user_id=u.id
      AND p.id=scoped_page AND p.intelligence_import IS NOT NULL;
  IF NOT FOUND THEN RAISE EXCEPTION 'Editable Intelligence Takeoff unavailable' USING ERRCODE='42501'; END IF;
  IF EXISTS (
    SELECT 1 FROM jsonb_array_elements(p_payload->'measurements') AS m
    WHERE m #>> '{entry_inputs,origin}'='intelligence-canvas-v1'
      AND m->>'page_id' IS DISTINCT FROM scoped_page::text
  ) THEN RAISE EXCEPTION 'Intelligence marks must stay on the selected Takeoff page'; END IF;
  DELETE FROM public.quote_takeoff_measurements m
    WHERE m.quote_id=p_quote_id AND m.page_id=scoped_page
      AND m.component_library_id IS NULL AND (m.measurement_type IN ('line','point') OR m.measurement_type='area' AND m.quote_roof_area_id IS NULL)
      AND m.entry_inputs->>'origin'='intelligence-canvas-v1'
      AND (target_id IS NULL OR m.quote_roof_area_id=target_id OR (
        m.quote_roof_area_id IS NULL AND EXISTS (
          SELECT 1 FROM jsonb_array_elements(p_payload->'measurements') AS incoming
          WHERE incoming #>> '{entry_inputs,origin}'='intelligence-canvas-v1'
            AND incoming #>> '{entry_inputs,source_geometry_id}'=m.entry_inputs->>'source_geometry_id'
        )
      ));
  PERFORM public.save_takeoff_atomic(p_quote_id,p_payload);
  IF calibration IS NOT NULL AND (calibration->>'page_id')::uuid=scoped_page THEN
    UPDATE public.takeoff_pages SET
      scale_calibration=calibration->'scale_calibration',
      calibration_metadata=nullif(calibration->'calibration_metadata','null'::jsonb),
      image_revision=coalesce(calibration->>'image_revision',image_revision)
    WHERE id=scoped_page;
  END IF;
END;
$$;

REVOKE ALL ON FUNCTION public.qc_save_intelligence_takeoff(uuid,jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.qc_save_intelligence_takeoff(uuid,jsonb) TO authenticated;
COMMIT;
