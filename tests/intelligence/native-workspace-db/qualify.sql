SET request.jwt.claim.role='service_role';
INSERT INTO public.companies(id,default_currency) VALUES('10000000-0000-4000-8000-000000000001','NZD'),('10000000-0000-4000-8000-000000000002','NZD');
INSERT INTO auth.users VALUES('20000000-0000-4000-8000-000000000001'),('20000000-0000-4000-8000-000000000002');
INSERT INTO public.users VALUES('20000000-0000-4000-8000-000000000001','10000000-0000-4000-8000-000000000001','owner'),('20000000-0000-4000-8000-000000000002','10000000-0000-4000-8000-000000000002','owner');
INSERT INTO public.assistant_section_permissions VALUES('10000000-0000-4000-8000-000000000001',1,'{"draft_quotes":"edit","components":"edit"}'),('10000000-0000-4000-8000-000000000002',1,'{"draft_quotes":"edit","components":"edit"}');
INSERT INTO public.component_collections VALUES('30000000-0000-4000-8000-000000000001','10000000-0000-4000-8000-000000000001','Default','NZD',true);
INSERT INTO public.company_taxes VALUES('40000000-0000-4000-8000-000000000001','10000000-0000-4000-8000-000000000001','GST',15,0,NULL);
INSERT INTO public.intelligence_owner_jobs SELECT ('60000000-0000-4000-8000-'||lpad(n::text,12,'0'))::uuid,'10000000-0000-4000-8000-000000000001','20000000-0000-4000-8000-000000000001',1,'{"title":"Synthetic roof","provisionalScale":100}' FROM generate_series(1,6)n;
CREATE FUNCTION public.fixture_workspace_request(j uuid,rev integer DEFAULT 1) RETURNS jsonb LANGUAGE sql AS $$
 SELECT jsonb_build_object('company_id','10000000-0000-4000-8000-000000000001','user_id','20000000-0000-4000-8000-000000000001','job_id',j,'job_revision',rev,'permission_revision',1,'context',jsonb_build_object('version',1,'jobId',j,'jobRevision',rev,'title','Synthetic roof','sourceFingerprint',repeat('a',64),'reviewFingerprint',repeat('b',64),'sources','[]'::jsonb,'findings',jsonb_build_array(jsonb_build_object('id','scale','status','held','title','Confirm scale','found','Provisional 1:100','how',jsonb_build_array('Measure a known dimension'))),'preferenceIssues','[]'::jsonb,'sourceContextOnly',true,'createdFrom','intelligence'),'payload',jsonb_build_object('entry_mode','manual','measurement_system','metric','trade','roofing','template_id',NULL,'component_collection_id','30000000-0000-4000-8000-000000000001','currency','NZD','customer_name','Customer to confirm','job_name','Synthetic roof','tax_rate',15,'cq_company_name','Saved company branding','material_margin_percent',25,'material_margin_enabled',true),'defaults',jsonb_build_object('show_quantity_column',true,'hide_line_prices',true),'preference_receipt',repeat('c',64),'preference_snapshot',jsonb_build_object('synthetic',true),'rules','[]'::jsonb,'template',NULL)
$$;
DO $$
DECLARE j uuid:='60000000-0000-4000-8000-000000000001';q uuid;p jsonb:=public.fixture_workspace_request(j);bad jsonb;before_count integer;
BEGIN
 IF has_function_privilege('authenticated','public.qc_ensure_intelligence_native_workspace(jsonb)','EXECUTE') OR has_function_privilege('anon','public.qc_select_intelligence_reviewed_handoff(jsonb)','EXECUTE') THEN RAISE EXCEPTION 'untrusted function grant';END IF;
 q:=public.qc_ensure_intelligence_native_workspace(p);
 IF public.qc_ensure_intelligence_native_workspace(p)<>q OR (SELECT count(*) FROM public.fixture_native_creation_calls)<>1 OR (SELECT count(*) FROM public.quote_taxes WHERE quote_id=q)<>1 THEN RAISE EXCEPTION 'repeat created duplicate quote or tax';END IF;
 IF (SELECT revision FROM public.intelligence_owner_jobs WHERE id=j)<>1 OR EXISTS(SELECT 1 FROM public.quote_components WHERE quote_id=q) OR EXISTS(SELECT 1 FROM public.quote_roof_areas WHERE quote_id=q) THEN RAISE EXCEPTION 'manual workspace changed review or invented quantity';END IF;
 IF NOT EXISTS(SELECT 1 FROM public.quotes WHERE id=q AND show_quantity_column AND hide_line_prices AND NOT hide_totals AND cq_company_name='Saved company branding' AND material_margin_percent=25 AND material_margin_enabled) THEN RAISE EXCEPTION 'native defaults not applied';END IF;
 UPDATE public.quotes SET cq_company_name='Manual branding',show_quantity_column=false,hide_line_prices=false,material_margin_percent=18 WHERE id=q;
 UPDATE public.intelligence_owner_jobs SET revision=2 WHERE id=j;
 IF public.qc_ensure_intelligence_native_workspace(public.fixture_workspace_request(j,2))<>q THEN RAISE EXCEPTION 'new revision duplicated link';END IF;
 IF NOT EXISTS(SELECT 1 FROM public.quotes WHERE id=q AND NOT show_quantity_column AND NOT hide_line_prices AND cq_company_name='Manual branding' AND material_margin_percent=18) THEN RAISE EXCEPTION 'reopen overwrote native edits';END IF;
 IF (SELECT context_revision FROM public.intelligence_native_workspaces WHERE job_id=j)<>2 THEN RAISE EXCEPTION 'findings not refreshed';END IF;
 BEGIN PERFORM public.qc_ensure_intelligence_native_workspace(p);RAISE EXCEPTION 'stale job accepted';EXCEPTION WHEN serialization_failure THEN NULL;END;
 BEGIN PERFORM public.qc_ensure_intelligence_native_workspace(jsonb_set(public.fixture_workspace_request(j,2),'{company_id}','"10000000-0000-4000-8000-000000000002"'));RAISE EXCEPTION 'wrong company accepted';EXCEPTION WHEN insufficient_privilege THEN NULL;END;
 BEGIN PERFORM public.qc_ensure_intelligence_native_workspace(jsonb_set(public.fixture_workspace_request(j,2),'{user_id}','"20000000-0000-4000-8000-000000000002"'));RAISE EXCEPTION 'wrong user accepted';EXCEPTION WHEN insufficient_privilege THEN NULL;END;
 BEGIN PERFORM public.qc_ensure_intelligence_native_workspace(jsonb_set(public.fixture_workspace_request(j,2),'{permission_revision}','2'));RAISE EXCEPTION 'stale permission accepted';EXCEPTION WHEN insufficient_privilege THEN NULL;END;
 bad:=public.fixture_workspace_request('60000000-0000-4000-8000-000000000002');before_count:=(SELECT count(*) FROM public.quotes);
 BEGIN PERFORM public.qc_ensure_intelligence_native_workspace(jsonb_set(bad,'{payload,customer_name}','"Reject by native billing"'));RAISE EXCEPTION 'billing rejection bypassed';EXCEPTION WHEN no_data_found THEN NULL;END;
 IF (SELECT count(*) FROM public.quotes)<>before_count OR EXISTS(SELECT 1 FROM public.intelligence_native_workspaces WHERE job_id='60000000-0000-4000-8000-000000000002') THEN RAISE EXCEPTION 'billing failure left partial workspace';END IF;
 BEGIN PERFORM public.qc_ensure_intelligence_native_workspace(jsonb_set(bad,'{defaults,show_quantity_column}','"bad boolean"'));RAISE EXCEPTION 'post-create failure accepted';EXCEPTION WHEN invalid_text_representation THEN NULL;END;
 IF (SELECT count(*) FROM public.quotes)<>before_count OR (SELECT count(*) FROM public.fixture_native_creation_calls)<>1 OR (SELECT count(*) FROM public.quote_taxes)<>1 THEN RAISE EXCEPTION 'post-create rollback leaked quote usage or tax';END IF;
 BEGIN PERFORM public.qc_ensure_intelligence_native_workspace(jsonb_set(bad,'{rules}','[{"changed":true}]'));RAISE EXCEPTION 'changed memory snapshot accepted';EXCEPTION WHEN serialization_failure THEN NULL;END;
 BEGIN PERFORM public.qc_ensure_intelligence_native_workspace(bad||'{"existing_only":true}');RAISE EXCEPTION 'read replay created missing workspace';EXCEPTION WHEN serialization_failure THEN NULL;END;
 BEGIN PERFORM public.qc_ensure_intelligence_native_workspace(jsonb_set(bad,'{context,jobRevision}','7'));RAISE EXCEPTION 'context from wrong revision accepted';EXCEPTION WHEN invalid_parameter_value THEN NULL;END;
END;$$;
-- Authenticated source context is scoped by current tenant and owner.
SET request.jwt.claim.sub='20000000-0000-4000-8000-000000000001';
SET ROLE authenticated;
DO $$BEGIN IF (SELECT count(*) FROM public.intelligence_native_workspaces)<>1 THEN RAISE EXCEPTION 'own source linkage hidden';END IF;END;$$;
RESET ROLE;
SET request.jwt.claim.sub='20000000-0000-4000-8000-000000000002';
SET ROLE authenticated;
DO $$BEGIN IF EXISTS(SELECT 1 FROM public.intelligence_native_workspaces) THEN RAISE EXCEPTION 'foreign source context visible';END IF;END;$$;
RESET ROLE;
UPDATE public.users SET company_id='10000000-0000-4000-8000-000000000002' WHERE id='20000000-0000-4000-8000-000000000001';
SET request.jwt.claim.sub='20000000-0000-4000-8000-000000000001';
SET ROLE authenticated;
DO $$BEGIN IF EXISTS(SELECT 1 FROM public.intelligence_native_workspaces) THEN RAISE EXCEPTION 'former tenant source context visible';END IF;END;$$;
RESET ROLE;
UPDATE public.users SET company_id='10000000-0000-4000-8000-000000000001' WHERE id='20000000-0000-4000-8000-000000000001';
