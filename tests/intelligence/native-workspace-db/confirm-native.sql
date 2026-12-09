-- Full linked flow through the installed native confirmation, with no second
-- component writer. Native calculation values are synthetic known fixtures.
SET request.jwt.claim.role='service_role';
INSERT INTO public.component_library VALUES('40000000-0000-4000-8000-000000000005','10000000-0000-4000-8000-000000000001','30000000-0000-4000-8000-000000000001',true,false,NULL,NULL,NULL,0,1);
DO $$
DECLARE c uuid:='10000000-0000-4000-8000-000000000001';u uuid:='20000000-0000-4000-8000-000000000001';lib uuid:='30000000-0000-4000-8000-000000000001';item uuid:='40000000-0000-4000-8000-000000000005';j uuid:='60000000-0000-4000-8000-000000000005';q uuid;i uuid:='70000000-0000-4000-8000-000000000005';component uuid:='80000000-0000-4000-8000-000000000005';e uuid:='90000000-0000-4000-8000-000000000005';l uuid;s jsonb;identity jsonb;rows jsonb;native jsonb;good jsonb;bad jsonb;
BEGIN
 q:=public.qc_ensure_intelligence_native_workspace(public.fixture_workspace_request(j));
 UPDATE public.intelligence_owner_jobs SET revision=2,state=jsonb_build_object('roofCostReview',jsonb_build_object('source','model','fingerprint',repeat('f',64),'actor',u,'jobRevision',1)) WHERE id=j;
 identity:=jsonb_build_object('company_id',c,'user_id',u,'quote_id',q,'job_id',j,'job_revision',2,'fingerprint',repeat('f',64),'source','model','currency','NZD','library_id',lib,'permission_revision',1);
 s:=jsonb_build_object('id',i,'quote_id',q,'company_id',c,'user_id',u,'source_kind','text','source_name',concat('Intelligence candidate ',repeat('f',64),' ',j,' 2 model'),'library_id',lib,'default_basis','actual','extracted_count',1);
 rows:=jsonb_build_array(jsonb_build_object('import_id',i,'company_id',c,'user_id',u,'source_index',0,'source_excerpt','synthetic known measured component','status','candidate','line_data',jsonb_build_object('matchedComponentId',item,'basisOverride','actual','entries',jsonb_build_array(jsonb_build_object('value',100)))));
 PERFORM public.qc_stage_reviewed_roof_handoff(identity||jsonb_build_object('session',s,'lines',rows));
 SELECT jsonb_agg(jsonb_build_object('id',t.id,'source_index',t.source_index,'source_excerpt',t.source_excerpt,'status',t.status,'line_data',t.line_data,'component_id',t.component_id) ORDER BY t.source_index) INTO rows FROM public.quote_measurement_import_lines t WHERE import_id=i;
 PERFORM public.qc_select_intelligence_reviewed_handoff(identity||jsonb_build_object('approved',true,'session',s,'lines',rows));
 SELECT id INTO l FROM public.quote_measurement_import_lines WHERE import_id=i;
 SELECT jsonb_agg(jsonb_build_object('id',t.id,'source_index',t.source_index,'source_excerpt',t.source_excerpt,'status',t.status,'line_data',t.line_data,'component_id',t.component_id) ORDER BY t.source_index) INTO rows FROM public.quote_measurement_import_lines t WHERE import_id=i;
 native:=jsonb_build_object('id',component,'library_id',item,'name','Known native covering','component_type','main','measurement_type','area','input_mode','final','area_id',NULL,'material_rate',12,'labour_rate',8,'waste_type','percent','waste_percent',10,'waste_fixed',0,'pitch_type','none','calc_pitch_degrees',0,'final_quantity',110,'material_cost',1320,'labour_cost',880,'priced_quantity',NULL,'pack_size_snapshot',NULL,'calc_audit','{}'::jsonb,'sort_order',0,'entry',jsonb_build_object('id',e,'raw_value',100,'value_after_waste',110,'pitch_degrees',NULL,'sort_order',0));
 good:=identity||jsonb_build_object('approved',true,'session',s,'lines',rows,'rules','[]'::jsonb,'collection',(SELECT to_jsonb(t) FROM public.component_collections t WHERE id=lib),'components',jsonb_build_array(jsonb_build_object('line_id',l,'native',native,'library',(SELECT to_jsonb(t) FROM public.component_library t WHERE id=item))));
 bad:=jsonb_set(good,'{components,0,native,material_cost}','1320.00001');
 BEGIN PERFORM public.qc_confirm_reviewed_roof_handoff(bad);RAISE EXCEPTION 'changed native precision accepted';EXCEPTION WHEN serialization_failure THEN NULL;END;
 IF EXISTS(SELECT 1 FROM public.quote_components WHERE quote_id=q) OR EXISTS(SELECT 1 FROM public.quote_component_entries WHERE quote_component_id=component) THEN RAISE EXCEPTION 'native rollback incomplete';END IF;
 UPDATE public.assistant_section_permissions SET permissions='{"draft_quotes":"read","components":"edit"}' WHERE company_id=c;
 BEGIN PERFORM public.qc_confirm_reviewed_roof_handoff(good);RAISE EXCEPTION 'revoked quote editing accepted';EXCEPTION WHEN insufficient_privilege THEN NULL;END;
 UPDATE public.assistant_section_permissions SET permissions='{"draft_quotes":"edit","components":"edit"}' WHERE company_id=c;
 PERFORM public.qc_confirm_reviewed_roof_handoff(good);
 IF NOT EXISTS(SELECT 1 FROM public.quote_components WHERE quote_id=q AND id=component AND final_quantity=110 AND material_cost=1320 AND labour_cost=880 AND measurement_import_line_id=l) OR NOT EXISTS(SELECT 1 FROM public.quote_component_entries WHERE id=e AND quote_component_id=component AND raw_value=100 AND value_after_waste=110) OR NOT EXISTS(SELECT 1 FROM public.quote_measurement_import_lines WHERE id=l AND status='imported' AND component_id=component) THEN RAISE EXCEPTION 'native confirmation receipt differs';END IF;
 BEGIN PERFORM public.qc_confirm_reviewed_roof_handoff(good);RAISE EXCEPTION 'terminal native write repeated';EXCEPTION WHEN serialization_failure THEN NULL;END;
 IF public.qc_ensure_intelligence_native_workspace(public.fixture_workspace_request(j,2))<>q OR (SELECT count(*) FROM public.fixture_native_creation_calls WHERE quote_id=q)<>1 OR (SELECT count(*) FROM public.quote_components WHERE quote_id=q)<>1 THEN RAISE EXCEPTION 'terminal workspace replay duplicated quote or component';END IF;
END;$$;
