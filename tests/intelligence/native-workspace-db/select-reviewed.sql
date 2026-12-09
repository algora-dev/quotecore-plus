-- Exercise the new select-all adapter together with the existing native stage.
SET request.jwt.claim.role='service_role';
DO $$
DECLARE j uuid:='60000000-0000-4000-8000-000000000002';q uuid;p jsonb;i uuid:='70000000-0000-4000-8000-000000000002';s jsonb;rows jsonb;identity jsonb;selected jsonb;line_id uuid;
BEGIN
 q:=public.qc_ensure_intelligence_native_workspace(public.fixture_workspace_request(j));
 UPDATE public.intelligence_owner_jobs SET revision=2,state=jsonb_build_object('roofCostReview',jsonb_build_object('source','model','fingerprint',repeat('d',64),'actor','20000000-0000-4000-8000-000000000001','jobRevision',1)) WHERE id=j;
 identity:=jsonb_build_object('company_id','10000000-0000-4000-8000-000000000001','user_id','20000000-0000-4000-8000-000000000001','job_id',j,'job_revision',2,'quote_id',q,'source','model','fingerprint',repeat('d',64),'currency','NZD','library_id','30000000-0000-4000-8000-000000000001','permission_revision',1);
 s:=jsonb_build_object('id',i,'quote_id',q,'company_id','10000000-0000-4000-8000-000000000001','user_id','20000000-0000-4000-8000-000000000001','source_kind','text','source_name',concat('Intelligence candidate ',repeat('d',64),' ',j,' 2 model'),'library_id','30000000-0000-4000-8000-000000000001','default_basis','actual','extracted_count',2);
 SELECT jsonb_agg(jsonb_build_object('import_id',i,'company_id','10000000-0000-4000-8000-000000000001','user_id','20000000-0000-4000-8000-000000000001','source_index',n,'source_excerpt','synthetic reviewed length','status','candidate','line_data',jsonb_build_object('entries',jsonb_build_array(jsonb_build_object('value',n)))) ORDER BY n) INTO rows FROM generate_series(1,2)n;
 PERFORM public.qc_stage_reviewed_roof_handoff(identity||jsonb_build_object('session',s,'lines',rows));
 SELECT jsonb_agg(jsonb_build_object('id',t.id,'source_index',t.source_index,'source_excerpt',t.source_excerpt,'status',t.status,'line_data',t.line_data,'component_id',t.component_id) ORDER BY t.source_index) INTO rows FROM public.quote_measurement_import_lines t WHERE import_id=i;
 p:=identity||jsonb_build_object('session',s,'lines',rows,'approved',true);
 BEGIN PERFORM public.qc_select_intelligence_reviewed_handoff(p-'approved');RAISE EXCEPTION 'missing explicit completion accepted';EXCEPTION WHEN invalid_parameter_value THEN NULL;END;
 BEGIN PERFORM public.qc_select_intelligence_reviewed_handoff(jsonb_set(p,'{fingerprint}',to_jsonb(repeat('e',64))));RAISE EXCEPTION 'changed source accepted';EXCEPTION WHEN serialization_failure THEN NULL;END;
 PERFORM public.qc_select_intelligence_reviewed_handoff(p);
 IF (SELECT count(*) FROM public.quote_measurement_import_lines WHERE import_id=i AND status='selected')<>2 OR EXISTS(SELECT 1 FROM public.quote_components WHERE quote_id=q) THEN RAISE EXCEPTION 'selection wrote components or lost lines';END IF;
 BEGIN PERFORM public.qc_select_intelligence_reviewed_handoff(p);RAISE EXCEPTION 'stale candidate snapshot accepted';EXCEPTION WHEN serialization_failure THEN NULL;END;
 SELECT jsonb_agg(jsonb_build_object('id',t.id,'source_index',t.source_index,'source_excerpt',t.source_excerpt,'status',t.status,'line_data',t.line_data,'component_id',t.component_id) ORDER BY t.source_index) INTO selected FROM public.quote_measurement_import_lines t WHERE import_id=i;
 PERFORM public.qc_select_intelligence_reviewed_handoff(jsonb_set(p,'{lines}',selected));
 SELECT id INTO line_id FROM public.quote_measurement_import_lines WHERE import_id=i AND source_index=2;
 UPDATE public.quote_measurement_import_lines SET status='skipped' WHERE id=line_id;
 SELECT jsonb_agg(jsonb_build_object('id',t.id,'source_index',t.source_index,'source_excerpt',t.source_excerpt,'status',t.status,'line_data',t.line_data,'component_id',t.component_id) ORDER BY t.source_index) INTO selected FROM public.quote_measurement_import_lines t WHERE import_id=i;
 BEGIN PERFORM public.qc_select_intelligence_reviewed_handoff(jsonb_set(p,'{lines}',selected));RAISE EXCEPTION 'manual skipped selection overridden';EXCEPTION WHEN serialization_failure THEN NULL;END;
END;$$;
