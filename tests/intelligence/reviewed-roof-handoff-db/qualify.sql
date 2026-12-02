-- Exercise the actual migration against a synthetic contract. Full installed
-- migrations/RLS/authenticated SDK/browser still must be separately qualified.
SET request.jwt.claim.role='service_role';
INSERT INTO public.companies VALUES('10000000-0000-4000-8000-000000000001','NZD'),('10000000-0000-4000-8000-000000000002','NZD');
INSERT INTO auth.users VALUES('20000000-0000-4000-8000-000000000001');
INSERT INTO public.users VALUES('20000000-0000-4000-8000-000000000001','10000000-0000-4000-8000-000000000001','owner');
INSERT INTO public.assistant_section_permissions VALUES('10000000-0000-4000-8000-000000000001',1,'{"draft_quotes":"edit","components":"edit"}');
INSERT INTO public.component_collections VALUES('30000000-0000-4000-8000-000000000001','10000000-0000-4000-8000-000000000001','Default','NZD',true);
INSERT INTO public.component_library VALUES('40000000-0000-4000-8000-000000000001','10000000-0000-4000-8000-000000000001','30000000-0000-4000-8000-000000000001',true,false,NULL,NULL,NULL,0,1);
INSERT INTO public.quotes(id,company_id,created_by_user_id,status,entry_mode,measurement_system,trade,currency,component_collection_id) VALUES('50000000-0000-4000-8000-000000000001','10000000-0000-4000-8000-000000000001','20000000-0000-4000-8000-000000000001','draft','manual','metric','roofing','NZD','30000000-0000-4000-8000-000000000001');
INSERT INTO public.intelligence_owner_jobs VALUES('60000000-0000-4000-8000-000000000001','10000000-0000-4000-8000-000000000001','20000000-0000-4000-8000-000000000001',4,jsonb_build_object('roofCostReview',jsonb_build_object('source','model','fingerprint',repeat('a',64),'actor','20000000-0000-4000-8000-000000000001','jobRevision',3)));
DO $$
DECLARE c uuid:='10000000-0000-4000-8000-000000000001';u uuid:='20000000-0000-4000-8000-000000000001';lib uuid:='30000000-0000-4000-8000-000000000001';item uuid:='40000000-0000-4000-8000-000000000001';q uuid:='50000000-0000-4000-8000-000000000001';j uuid:='60000000-0000-4000-8000-000000000001';i uuid:='70000000-0000-4000-8000-000000000001';component uuid:='80000000-0000-4000-8000-000000000001';e uuid:='90000000-0000-4000-8000-000000000001';l uuid; s jsonb; ident jsonb; rows jsonb; req jsonb; native jsonb; good jsonb; bad jsonb;
BEGIN
 IF has_function_privilege('authenticated','public.qc_stage_reviewed_roof_handoff(jsonb)','EXECUTE') OR has_function_privilege('anon','public.qc_confirm_reviewed_roof_handoff(jsonb)','EXECUTE') THEN RAISE EXCEPTION 'untrusted RPC permission'; END IF;
 ident:=jsonb_build_object('company_id',c,'user_id',u,'quote_id',q,'job_id',j,'job_revision',4,'fingerprint',repeat('a',64),'source','model','currency','NZD','library_id',lib,'permission_revision',1);
 s:=jsonb_build_object('id',i,'quote_id',q,'company_id',c,'user_id',u,'source_kind','text','source_name',concat('Intelligence candidate ',repeat('a',64),' ',j,' 4 model'),'library_id',lib,'default_basis','actual','extracted_count',2);
 SELECT jsonb_agg(jsonb_build_object('import_id',i,'company_id',c,'user_id',u,'source_index',n,'source_excerpt','synthetic','status','candidate','line_data',jsonb_build_object('matchedComponentId',item,'basisOverride','actual','entries',jsonb_build_array(jsonb_build_object('value',100)))) ORDER BY n) INTO rows FROM generate_series(1,2) n;
 req:=ident||jsonb_build_object('session',s,'lines',rows);
 PERFORM public.qc_stage_reviewed_roof_handoff(req);
 PERFORM public.qc_stage_reviewed_roof_handoff(req);
 IF (SELECT count(*) FROM public.quote_measurement_import_lines)<>2 THEN RAISE EXCEPTION 'stage duplicate'; END IF;
 SELECT id INTO l FROM public.quote_measurement_import_lines WHERE import_id=i AND source_index=1;
 -- Test downgrade, permission revocation and sent-draft rejection before selection.
 UPDATE public.users SET role='member' WHERE id=u;
 BEGIN PERFORM public.qc_change_reviewed_roof_import(c,u,i,l,'selected'); RAISE EXCEPTION 'downgraded role accepted'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 BEGIN PERFORM public.qc_change_reviewed_roof_import(c,u,i,NULL,'delete'); RAISE EXCEPTION 'downgraded cleanup accepted'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 UPDATE public.users SET role='owner' WHERE id=u;
 UPDATE public.assistant_section_permissions SET permissions='{"draft_quotes":"read","components":"edit"}' WHERE company_id=c;
 BEGIN PERFORM public.qc_change_reviewed_roof_import(c,u,i,l,'selected'); RAISE EXCEPTION 'read-only selection accepted'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 UPDATE public.assistant_section_permissions SET permissions='{"draft_quotes":"edit","components":"edit"}' WHERE company_id=c;
 UPDATE public.quotes SET status='sent' WHERE id=q;
 BEGIN PERFORM public.qc_change_reviewed_roof_import(c,u,i,l,'selected'); RAISE EXCEPTION 'sent quote selection accepted'; EXCEPTION WHEN serialization_failure THEN NULL; END;
 BEGIN PERFORM public.qc_change_reviewed_roof_import(c,u,i,NULL,'delete'); RAISE EXCEPTION 'sent quote cleanup accepted'; EXCEPTION WHEN serialization_failure THEN NULL; END;
 UPDATE public.quotes SET status='draft' WHERE id=q;
 PERFORM public.qc_change_reviewed_roof_import(c,u,i,l,'selected');
 SELECT jsonb_agg(jsonb_build_object('id',t.id,'source_index',t.source_index,'source_excerpt',t.source_excerpt,'status',t.status,'line_data',t.line_data,'component_id',t.component_id) ORDER BY t.source_index) INTO rows FROM public.quote_measurement_import_lines t WHERE import_id=i;
 native:=jsonb_build_object('id',component,'library_id',item,'name','Synthetic covering','component_type','main','measurement_type','area','input_mode','final','area_id',NULL,'material_rate',12,'labour_rate',8,'waste_type','percent','waste_percent',10,'waste_fixed',0,'pitch_type','none','calc_pitch_degrees',0,'final_quantity',110,'material_cost',1320,'labour_cost',880,'priced_quantity',NULL,'pack_size_snapshot',NULL,'calc_audit','{}'::jsonb,'sort_order',0,'entry',jsonb_build_object('id',e,'raw_value',100,'value_after_waste',110,'pitch_degrees',NULL,'sort_order',0));
 good:=ident||jsonb_build_object('approved',true,'session',s,'lines',rows,'rules','[]'::jsonb,'collection',(SELECT to_jsonb(t) FROM public.component_collections t WHERE id=lib),'components',jsonb_build_array(jsonb_build_object('line_id',l,'native',native,'library',(SELECT to_jsonb(t) FROM public.component_library t WHERE id=item))));
 bad:=jsonb_set(good,'{components,0,native,material_cost}','1320.00001'::jsonb);
 BEGIN PERFORM public.qc_confirm_reviewed_roof_handoff(bad); RAISE EXCEPTION 'precision mismatch accepted'; EXCEPTION WHEN serialization_failure THEN NULL; END;
 IF EXISTS(SELECT 1 FROM public.quote_components) OR EXISTS(SELECT 1 FROM public.quote_component_entries) OR (SELECT status FROM public.quote_measurement_import_lines WHERE id=l)<>'selected' THEN RAISE EXCEPTION 'partial transaction'; END IF;
 BEGIN PERFORM public.qc_confirm_reviewed_roof_handoff(jsonb_set(good,'{permission_revision}','2'::jsonb)); RAISE EXCEPTION 'stale permissions accepted'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 PERFORM public.qc_confirm_reviewed_roof_handoff(good);
 IF (SELECT count(*) FROM public.quote_components WHERE quote_id=q AND measurement_import_line_id=l AND final_quantity=110 AND material_cost=1320 AND labour_cost=880)<>1 OR (SELECT count(*) FROM public.quote_component_entries WHERE quote_component_id=component AND raw_value=100 AND value_after_waste=110)<>1 OR (SELECT count(*) FROM public.quote_measurement_import_lines WHERE import_id=i AND status='skipped')<>1 THEN RAISE EXCEPTION 'confirmation mismatch'; END IF;
 BEGIN PERFORM public.qc_confirm_reviewed_roof_handoff(good); RAISE EXCEPTION 'terminal replay accepted'; EXCEPTION WHEN serialization_failure THEN NULL; END;
 BEGIN PERFORM public.qc_change_reviewed_roof_import(c,u,i,NULL,'delete'); RAISE EXCEPTION 'terminal deletion accepted'; EXCEPTION WHEN serialization_failure THEN NULL; END;
 IF (SELECT count(*) FROM public.quote_components)<>1 THEN RAISE EXCEPTION 'terminal replay duplicated'; END IF;
END;$$;
-- RLS: original user-only policy plus restrictive current-company policy.
GRANT SELECT ON public.quote_measurement_imports,public.quote_measurement_import_lines TO authenticated;
SET request.jwt.claim.sub='20000000-0000-4000-8000-000000000001';
SET ROLE authenticated;
DO $$BEGIN IF (SELECT count(*) FROM public.quote_measurement_imports)<>1 THEN RAISE EXCEPTION 'same tenant read blocked'; END IF; END;$$;
RESET ROLE;
UPDATE public.users SET company_id='10000000-0000-4000-8000-000000000002';
SET ROLE authenticated;
DO $$BEGIN IF EXISTS(SELECT 1 FROM public.quote_measurement_imports) OR EXISTS(SELECT 1 FROM public.quote_measurement_import_lines) THEN RAISE EXCEPTION 'cross tenant read'; END IF; END;$$;
RESET ROLE;
