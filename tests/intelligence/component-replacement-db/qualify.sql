-- Synthetic transaction mechanism check; disposable PostgreSQL only.
SET request.jwt.claim.role='service_role';
DO $$
DECLARE co uuid:='10000000-0000-4000-8000-000000000001'; other uuid:='10000000-0000-4000-8000-000000000002'; u uuid:='20000000-0000-4000-8000-000000000001'; lib uuid:='30000000-0000-4000-8000-000000000001'; a uuid:='40000000-0000-4000-8000-000000000001'; b uuid:='40000000-0000-4000-8000-000000000002'; q uuid:='50000000-0000-4000-8000-000000000001'; c uuid:='60000000-0000-4000-8000-000000000001'; e uuid:='70000000-0000-4000-8000-000000000001'; d uuid:='80000000-0000-4000-8000-000000000001'; p uuid:='90000000-0000-4000-8000-000000000001'; snap jsonb; fields jsonb; entries jsonb; points jsonb:='[{"x":0,"y":0},{"x":10,"y":0}]';
BEGIN
 IF has_function_privilege('authenticated','public.qc_replace_component_atomic(uuid,uuid,uuid,uuid,uuid,jsonb,jsonb,jsonb)','EXECUTE') OR has_function_privilege('anon','public.qc_component_replacement_snapshot(uuid,uuid,uuid,uuid,uuid)','EXECUTE') THEN RAISE EXCEPTION 'untrusted execute'; END IF;
 INSERT INTO public.companies VALUES(co,'NZD'),(other,'NZD'); INSERT INTO auth.users VALUES(u); INSERT INTO public.users VALUES(u,co,'owner');
 INSERT INTO public.assistant_section_permissions VALUES(co,1,'{"draft_quotes":"edit","components":"edit"}');
 INSERT INTO public.component_collections VALUES(lib,co,'Default','NZD',true);
 INSERT INTO public.component_library(id,company_id,collection_id,is_active,pricing_setup_practice,name,component_type,measurement_type,default_pitch_type,default_waste_type,default_material_rate,default_labour_rate,default_waste_percent,default_waste_fixed) VALUES(a,co,lib,true,false,'Old gutter','main','lineal','none','none',10,2,0,0),(b,co,lib,true,false,'New gutter','main','lineal','none','percent',15,3,10,0);
 INSERT INTO public.quotes(id,company_id,created_by_user_id,status,entry_mode,measurement_system,trade,currency,component_collection_id) VALUES(q,co,u,'draft','digital','metric','roofing','NZD',lib);
 INSERT INTO public.quote_components(id,quote_id,component_library_id,name,component_type,measurement_type,input_mode,material_rate,labour_rate,waste_type,waste_percent,waste_fixed,pitch_type,calc_pitch_degrees,final_quantity,material_cost,labour_cost) VALUES(c,q,a,'Old gutter','main','lineal','calculated',10,2,'none',0,0,'none',0,10,100,20);
 INSERT INTO public.quote_component_entries(id,quote_component_id,raw_value,value_after_waste,pitch_degrees,sort_order,page_id) VALUES(e,c,10,10,0,0,p);
 INSERT INTO public.quote_takeoff_measurements(id,quote_id,company_id,component_library_id,page_id,measurement_type,measurement_unit,measurement_value,canvas_points) VALUES(d,q,co,a,p,'line','meters',10,points);
 INSERT INTO public.takeoff_sessions VALUES('a0000000-0000-4000-8000-000000000001',q,4);
 snap:=public.qc_component_replacement_snapshot(co,u,q,c,b);
 fields:=jsonb_build_object('component_library_id',b,'name','New gutter','material_rate',15,'labour_rate',3,'waste_type','percent','waste_percent',10,'waste_fixed',0,'final_quantity',11,'material_cost',165,'labour_cost',33,'priced_quantity',NULL,'pack_size_snapshot',NULL,'calc_audit','{}'::jsonb);
 entries:=jsonb_build_array(jsonb_build_object('id',e,'value_after_waste',11));
 BEGIN PERFORM public.qc_component_replacement_snapshot(other,u,q,c,b); RAISE EXCEPTION 'cross tenant access accepted' USING ERRCODE='XX000'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 UPDATE public.assistant_section_permissions SET permissions='{"draft_quotes":"read","components":"edit"}' WHERE company_id=co;
 BEGIN PERFORM public.qc_replace_component_atomic(co,u,q,c,b,snap,fields,entries); RAISE EXCEPTION 'read-only write accepted' USING ERRCODE='XX000'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 UPDATE public.assistant_section_permissions SET permissions='{"draft_quotes":"edit","components":"edit"}' WHERE company_id=co;
 UPDATE public.takeoff_sessions SET version=5 WHERE quote_id=q;
 BEGIN PERFORM public.qc_replace_component_atomic(co,u,q,c,b,snap,fields,entries); RAISE EXCEPTION 'stale version accepted' USING ERRCODE='XX000'; EXCEPTION WHEN serialization_failure THEN NULL; END;
 snap:=public.qc_component_replacement_snapshot(co,u,q,c,b);
 BEGIN PERFORM public.qc_replace_component_atomic(co,u,q,c,b,snap,jsonb_set(fields,'{final_quantity}','12'::jsonb),entries); RAISE EXCEPTION 'bad quantity accepted' USING ERRCODE='XX000'; EXCEPTION WHEN raise_exception THEN NULL; END;
 IF (SELECT value_after_waste FROM public.quote_component_entries WHERE id=e)<>10 OR (SELECT component_library_id FROM public.quote_takeoff_measurements WHERE id=d)<>a THEN RAISE EXCEPTION 'rollback failed'; END IF;
 PERFORM public.qc_replace_component_atomic(co,u,q,c,b,snap,fields,entries);
 IF NOT EXISTS(SELECT 1 FROM public.quote_components WHERE id=c AND component_library_id=b AND final_quantity=11 AND material_cost=165 AND labour_cost=33) OR NOT EXISTS(SELECT 1 FROM public.quote_component_entries WHERE id=e AND raw_value=10 AND value_after_waste=11 AND page_id=p AND pitch_degrees=0) OR NOT EXISTS(SELECT 1 FROM public.quote_takeoff_measurements WHERE id=d AND component_library_id=b AND canvas_points=points AND measurement_value=10 AND page_id=p) OR (SELECT version FROM public.takeoff_sessions WHERE quote_id=q)<>6 THEN RAISE EXCEPTION 'native readback mismatch'; END IF;
 BEGIN PERFORM public.qc_replace_component_atomic(co,u,q,c,b,snap,fields,entries); RAISE EXCEPTION 'replay accepted' USING ERRCODE='XX000'; EXCEPTION WHEN invalid_parameter_value THEN NULL; END;
END;$$;
