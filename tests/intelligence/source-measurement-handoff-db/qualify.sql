-- Run after the original reviewed-roof handoff qualification, which leaves one
-- legacy imported row and changes the synthetic owner company for an RLS check.
UPDATE public.users SET company_id='10000000-0000-4000-8000-000000000001';
SET request.jwt.claim.role='service_role';
-- Nullable unused spacing fields must snapshot the same native defaults0/1.
UPDATE public.component_library SET quantity_spacing_allowance_percent=NULL,quantity_spacing_round_up=NULL WHERE id='40000000-0000-4000-8000-000000000001';
INSERT INTO public.quotes(id,company_id,created_by_user_id,status,entry_mode,measurement_system,trade,currency,component_collection_id) VALUES('50000000-0000-4000-8000-000000000002','10000000-0000-4000-8000-000000000001','20000000-0000-4000-8000-000000000001','draft','manual','metric','roofing','NZD','30000000-0000-4000-8000-000000000001');
INSERT INTO public.intelligence_owner_jobs VALUES('60000000-0000-4000-8000-000000000002','10000000-0000-4000-8000-000000000001','20000000-0000-4000-8000-000000000001',6,jsonb_build_object('roofCostReview',jsonb_build_object('source','model','fingerprint',repeat('b',64),'sourceHash',repeat('c',64),'sourceFingerprint',repeat('d',64),'actor','20000000-0000-4000-8000-000000000001','jobRevision',5)));
INSERT INTO public.component_library VALUES('40000000-0000-4000-8000-000000000002','10000000-0000-4000-8000-000000000001','30000000-0000-4000-8000-000000000001',true,false,NULL,NULL,0.5,10,5),('40000000-0000-4000-8000-000000000003','10000000-0000-4000-8000-000000000001','30000000-0000-4000-8000-000000000001',true,false,NULL,NULL,NULL,0,1);
DO $$
DECLARE c uuid:='10000000-0000-4000-8000-000000000001';u uuid:='20000000-0000-4000-8000-000000000001';lib uuid:='30000000-0000-4000-8000-000000000001';q uuid:='50000000-0000-4000-8000-000000000002';j uuid:='60000000-0000-4000-8000-000000000002';i uuid:='70000000-0000-4000-8000-000000000002';s jsonb;ident jsonb;rows jsonb;req jsonb;good jsonb;bad jsonb;components jsonb:='[]';native jsonb;entries jsonb;metadata jsonb;originals jsonb;line_id uuid;item uuid;component uuid;n integer;k integer;
BEGIN
 ident:=jsonb_build_object('company_id',c,'user_id',u,'quote_id',q,'job_id',j,'job_revision',6,'fingerprint',repeat('b',64),'source','model','currency','NZD','library_id',lib,'permission_revision',1);
 s:=jsonb_build_object('id',i,'quote_id',q,'company_id',c,'user_id',u,'source_kind','text','source_name',concat('Intelligence candidate ',repeat('b',64),' ',j,' 6 model'),'library_id',lib,'default_basis','actual','extracted_count',3);
 rows:='[]';
 FOR n IN 1..3 LOOP
  item:=('40000000-0000-4000-8000-'||lpad(n::text,12,'0'))::uuid;
  rows:=rows||jsonb_build_array(jsonb_build_object('import_id',i,'company_id',c,'user_id',u,'source_index',n,'source_excerpt','retained synthetic source measurements','status','candidate','line_data',jsonb_build_object('matchedComponentId',item,'basisOverride','actual','entries',CASE WHEN n<3 THEN '[{"value":5},{"value":4}]'::jsonb ELSE '[{"value":100}]'::jsonb END)));
 END LOOP;
 req:=ident||jsonb_build_object('session',s,'lines',rows);
 PERFORM public.qc_stage_reviewed_roof_handoff(req);PERFORM public.qc_stage_reviewed_roof_handoff(req);
 IF (SELECT count(*) FROM public.quote_measurement_import_lines WHERE import_id=i)<>3 THEN RAISE EXCEPTION 'source stage duplicated'; END IF;
 FOR n IN 1..3 LOOP
  item:=('40000000-0000-4000-8000-'||lpad(n::text,12,'0'))::uuid;component:=('80000000-0000-4000-8000-'||lpad((n+1)::text,12,'0'))::uuid;
  SELECT id INTO line_id FROM public.quote_measurement_import_lines WHERE import_id=i AND source_index=n;
  PERFORM public.qc_change_reviewed_roof_import(c,u,i,line_id,'selected');entries:='[]';metadata:='[]';
  FOR k IN 1..CASE WHEN n<3 THEN 2 ELSE 1 END LOOP
   originals:=jsonb_build_array(jsonb_build_object('id',concat('feature-',n,'-',k),'label','source','kind',CASE WHEN n=3 THEN 'face' ELSE 'edge' END,'sourceRefs','["synthetic"]'::jsonb,'faces','[]'::jsonb,'projected',CASE WHEN n=3 THEN 100 ELSE CASE WHEN k=1 THEN 5 ELSE 4 END END,'physical',CASE WHEN n=3 THEN 100 ELSE CASE WHEN k=1 THEN 5 ELSE 4 END END,'unit',CASE WHEN n=3 THEN 'm2' ELSE 'm' END,'basis',CASE WHEN n=3 THEN 'gross-surface' ELSE 'physical-length' END));
   metadata:=metadata||jsonb_build_array(jsonb_build_object('pitch_applied',true,'source_measurement',jsonb_build_object('version',1,'sourceHash',repeat('c',64),'sourceFingerprint',repeat('d',64),'requirement',CASE WHEN n=1 THEN 'ridge' WHEN n=2 THEN 'fascia' ELSE 'fixings' END,'groupId',concat('group-',n,'-',k),'label','Source group','allowanceBasis','per-feature','originals',originals)));
   entries:=entries||jsonb_build_array(jsonb_build_object('id',('90000000-0000-4000-8000-'||lpad((n*10+k)::text,12,'0'))::uuid,'raw_value',CASE WHEN n=3 THEN 100 WHEN k=1 THEN 5 ELSE 4 END,'value_after_waste',CASE WHEN n=3 THEN 110 WHEN n=2 THEN CASE WHEN k=1 THEN 15 ELSE 10 END ELSE CASE WHEN k=1 THEN 5.5 ELSE 4.5 END END,'pitch_degrees',NULL,'sort_order',k-1,'entry_inputs',metadata->(k-1)));
  END LOOP;
  native:=jsonb_build_object('id',component,'library_id',item,'name','Synthetic retained source','component_type','main','measurement_type',CASE WHEN n=1 THEN 'lineal' WHEN n=2 THEN 'quantity_by_spacing' ELSE 'area' END,'input_mode','final','area_id',NULL,'material_rate',2,'labour_rate',1,'waste_type',CASE WHEN n=1 THEN 'fixed' WHEN n=2 THEN 'none' ELSE 'percent' END,'waste_percent',CASE WHEN n=3 THEN 10 ELSE 0 END,'waste_fixed',CASE WHEN n=1 THEN 0.5 ELSE 0 END,'pitch_type','none','calc_pitch_degrees',0,'final_quantity',CASE WHEN n=3 THEN 110 WHEN n=2 THEN 25 ELSE 10 END,'material_cost',CASE WHEN n=3 THEN 220 WHEN n=2 THEN 50 ELSE 20 END,'labour_cost',CASE WHEN n=3 THEN 110 WHEN n=2 THEN 25 ELSE 10 END,'priced_quantity',NULL,'pack_size_snapshot',NULL,'units_per_area_enabled',n=3,'units_per_area',CASE WHEN n=3 THEN 7.5 ELSE NULL END,'required_units',CASE WHEN n=3 THEN 825 ELSE NULL END,'calc_audit',jsonb_build_object('sourceMeasurementVersion',1,'sourceMeasurementEntries',metadata),'sort_order',n-1,'entry',entries->0,'entries',entries);
  components:=components||jsonb_build_array(jsonb_build_object('line_id',line_id,'native',native,'library',(SELECT to_jsonb(t) FROM public.component_library t WHERE id=item)));
 END LOOP;
 SELECT jsonb_agg(jsonb_build_object('id',t.id,'source_index',t.source_index,'source_excerpt',t.source_excerpt,'status',t.status,'line_data',t.line_data,'component_id',t.component_id) ORDER BY t.source_index) INTO rows FROM public.quote_measurement_import_lines t WHERE import_id=i;
 good:=ident||jsonb_build_object('approved',true,'session',s,'lines',rows,'rules','[]'::jsonb,'collection',(SELECT to_jsonb(t) FROM public.component_collections t WHERE id=lib),'components',components);
 bad:=jsonb_set(good,'{components,2,native,material_cost}','220.00001'::jsonb);
 BEGIN PERFORM public.qc_confirm_reviewed_roof_handoff(bad);RAISE EXCEPTION 'precision drift accepted';EXCEPTION WHEN serialization_failure THEN NULL;END;
 IF EXISTS(SELECT 1 FROM public.quote_components WHERE quote_id=q) OR EXISTS(SELECT 1 FROM public.quote_measurement_import_lines WHERE import_id=i AND status<>'selected') THEN RAISE EXCEPTION 'partial grouped transaction';END IF;
 bad:=jsonb_set(good,'{components,0,native,entries,0,entry_inputs,source_measurement,sourceHash}',to_jsonb(repeat('e',64)));
 BEGIN PERFORM public.qc_confirm_reviewed_roof_handoff(bad);RAISE EXCEPTION 'stale source accepted';EXCEPTION WHEN serialization_failure THEN NULL;END;
 bad:=jsonb_set(good,'{components,0,native,entries,1,entry_inputs,source_measurement,originals,0,id}','"feature-1-1"');
 BEGIN PERFORM public.qc_confirm_reviewed_roof_handoff(bad);RAISE EXCEPTION 'duplicate feature accepted';EXCEPTION WHEN invalid_parameter_value THEN NULL;END;
 BEGIN PERFORM public.qc_confirm_reviewed_roof_handoff(jsonb_set(good,'{job_revision}','5'));RAISE EXCEPTION 'stale job accepted';EXCEPTION WHEN serialization_failure THEN NULL;END;
 BEGIN PERFORM public.qc_confirm_reviewed_roof_handoff(jsonb_set(good,'{company_id}','"10000000-0000-4000-8000-000000000002"'));RAISE EXCEPTION 'other company accepted';EXCEPTION WHEN insufficient_privilege THEN NULL;END;
 BEGIN PERFORM public.qc_confirm_reviewed_roof_handoff(jsonb_set(good,'{user_id}','"20000000-0000-4000-8000-000000000009"'));RAISE EXCEPTION 'other user accepted';EXCEPTION WHEN insufficient_privilege THEN NULL;END;
 PERFORM public.qc_confirm_reviewed_roof_handoff(good);
 IF (SELECT count(*) FROM public.quote_components WHERE quote_id=q)<>3 OR (SELECT count(*) FROM public.quote_component_entries e JOIN public.quote_components c ON c.id=e.quote_component_id WHERE c.quote_id=q)<>5 THEN RAISE EXCEPTION 'source entries collapsed';END IF;
 IF (SELECT count(*) FROM public.quote_component_entries e JOIN public.quote_components c ON c.id=e.quote_component_id WHERE c.quote_id=q AND e.entry_inputs->'source_measurement'->>'sourceHash'=repeat('c',64))<>5 THEN RAISE EXCEPTION 'source metadata lost';END IF;
 IF NOT EXISTS(SELECT 1 FROM public.quote_components WHERE quote_id=q AND measurement_type='quantity_by_spacing' AND quantity_spacing_m=0.5 AND quantity_spacing_allowance_percent=10 AND quantity_spacing_round_up=5 AND final_quantity=25) OR NOT EXISTS(SELECT 1 FROM public.quote_components WHERE quote_id=q AND units_per_area_enabled AND units_per_area=7.5 AND required_units=825) THEN RAISE EXCEPTION 'native quantity snapshots lost';END IF;
 BEGIN PERFORM public.qc_confirm_reviewed_roof_handoff(good);RAISE EXCEPTION 'duplicate confirmation accepted';EXCEPTION WHEN serialization_failure THEN NULL;END;
 IF (SELECT count(*) FROM public.quote_components WHERE quote_id=q)<>3 THEN RAISE EXCEPTION 'replay duplicated';END IF;
END;$$;
