-- QC024 / R7.2: owner-authorized additive completion adapter.
-- Prepared for reviewed deployment; no historical migration or pricing engine changed.
BEGIN;
CREATE TABLE public.intelligence_native_workspaces (
 job_id uuid PRIMARY KEY REFERENCES public.intelligence_owner_jobs(id),
 company_id uuid NOT NULL REFERENCES public.companies(id),
 user_id uuid NOT NULL REFERENCES public.users(id),
 quote_id uuid UNIQUE REFERENCES public.quotes(id) ON DELETE SET NULL,
 created_revision integer NOT NULL CHECK(created_revision>0),
 context_revision integer NOT NULL CHECK(context_revision>0),
 context jsonb NOT NULL,
 preference_receipt text NOT NULL CHECK(preference_receipt ~ '^[a-f0-9]{64}$'),
 preference_snapshot jsonb NOT NULL,
 created_at timestamptz NOT NULL DEFAULT now(),
 updated_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.intelligence_native_workspaces ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.intelligence_native_workspaces FROM PUBLIC,anon,authenticated,service_role;
GRANT SELECT ON public.intelligence_native_workspaces TO authenticated;
GRANT SELECT,INSERT,UPDATE ON public.intelligence_native_workspaces TO service_role;
CREATE POLICY intelligence_native_workspace_read ON public.intelligence_native_workspaces FOR SELECT TO authenticated
 USING(user_id=auth.uid() AND company_id=public.current_company_id());

CREATE FUNCTION public.qc_ensure_intelligence_native_workspace(p jsonb) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public SET lock_timeout='4s' AS $$
DECLARE c uuid:=(p->>'company_id')::uuid;u uuid:=(p->>'user_id')::uuid;j uuid:=(p->>'job_id')::uuid;
 rev integer:=(p->>'job_revision')::integer;actor jsonb;link public.intelligence_native_workspaces;new_quote uuid;
 defaults jsonb:=p->'defaults';payload jsonb:=p->'payload';actual jsonb;template jsonb:=p->'template';cur text;
BEGIN
 IF auth.role() IS DISTINCT FROM 'service_role' THEN RAISE EXCEPTION 'workspace_trusted_only' USING ERRCODE='42501';END IF;
 IF c IS NULL OR u IS NULL OR j IS NULL OR rev IS NULL OR rev<1 OR jsonb_typeof(p->'context') IS DISTINCT FROM 'object' OR length((p->'context')::text)>60000 OR p->'context'->>'jobId' IS DISTINCT FROM j::text OR (p->'context'->>'jobRevision')::integer IS DISTINCT FROM rev THEN RAISE EXCEPTION 'workspace_identity_invalid' USING ERRCODE='22023';END IF;
 PERFORM 1 FROM public.users WHERE id=u AND company_id=c AND role::text IN('owner','admin') FOR SHARE;
 IF NOT FOUND OR public.company_effective_plan_active(c) IS DISTINCT FROM true THEN RAISE EXCEPTION 'workspace_access_changed' USING ERRCODE='42501';END IF;
 LOCK TABLE public.assistant_section_permissions,public.assistant_v2_rollout IN SHARE MODE;
 actor:=public.sa_v2_actor_context(u);
 IF actor->>'company_id' IS DISTINCT FROM c::text OR actor->'permissions'->>'draft_quotes' IS DISTINCT FROM 'edit' OR (actor->>'revision')::integer IS DISTINCT FROM (p->>'permission_revision')::integer THEN RAISE EXCEPTION 'workspace_permissions_changed' USING ERRCODE='42501';END IF;
 -- Link is outside state: opening a workspace does not change the reviewed CAS.
 PERFORM 1 FROM public.intelligence_owner_jobs WHERE id=j AND company_id=c AND user_id=u AND revision=rev FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'workspace_job_changed' USING ERRCODE='40001';END IF;
 SELECT * INTO link FROM public.intelligence_native_workspaces WHERE job_id=j FOR UPDATE;
 IF FOUND THEN
  IF link.company_id<>c OR link.user_id<>u OR link.quote_id IS NULL THEN RAISE EXCEPTION 'workspace_link_unavailable' USING ERRCODE='40001';END IF;
  PERFORM 1 FROM public.quotes WHERE id=link.quote_id AND company_id=c AND created_by_user_id=u FOR SHARE;
  IF NOT FOUND THEN RAISE EXCEPTION 'workspace_quote_unavailable' USING ERRCODE='42501';END IF;
  UPDATE public.intelligence_native_workspaces SET context=p->'context',context_revision=rev,updated_at=now() WHERE job_id=j;
  RETURN link.quote_id;
 END IF;
 IF p->'existing_only'='true'::jsonb THEN RAISE EXCEPTION 'workspace_link_changed' USING ERRCODE='40001';END IF;
 IF coalesce(p->>'preference_receipt','') !~ '^[a-f0-9]{64}$' OR jsonb_typeof(defaults) IS DISTINCT FROM 'object' OR jsonb_typeof(payload) IS DISTINCT FROM 'object'
 OR payload->>'entry_mode' IS DISTINCT FROM 'manual' OR payload->>'measurement_system' IS DISTINCT FROM 'metric' OR payload->>'trade' IS DISTINCT FROM 'roofing'
 OR coalesce(payload->>'customer_name','')='' OR payload->>'template_id' IS NOT NULL
 OR EXISTS(SELECT 1 FROM jsonb_object_keys(defaults) k WHERE k NOT IN('show_quantity_column','hide_line_prices','hide_totals','material_margin_percent','material_margin_enabled','labor_margin_percent','labor_margin_enabled','cq_company_name','cq_company_address','cq_company_phone','cq_company_email','cq_company_logo_url','cq_footer_text'))
 THEN RAISE EXCEPTION 'workspace_creation_invalid' USING ERRCODE='22023';END IF;
 SELECT default_currency INTO cur FROM public.companies WHERE id=c FOR SHARE;
 IF cur IS DISTINCT FROM payload->>'currency' THEN RAISE EXCEPTION 'workspace_currency_changed' USING ERRCODE='40001';END IF;
 IF payload->>'component_collection_id' IS NOT NULL THEN
  PERFORM 1 FROM public.component_collections WHERE id=(payload->>'component_collection_id')::uuid AND company_id=c AND is_bootstrap IS TRUE AND (currency=cur OR currency IS NULL) FOR SHARE;
  IF NOT FOUND THEN RAISE EXCEPTION 'workspace_collection_changed' USING ERRCODE='40001';END IF;
 END IF;
 -- Approved preferences are bound to the same current native snapshots.
 LOCK TABLE public.intelligence_owner_rules IN SHARE MODE;
 SELECT coalesce(jsonb_agg(jsonb_build_object('id',r.id,'user_id',r.user_id,'record',r.record,'revoked_at',r.revoked_at) ORDER BY r.id),'[]'::jsonb) INTO actual FROM public.intelligence_owner_rules r WHERE r.company_id=c;
 IF actual IS DISTINCT FROM p->'rules' THEN RAISE EXCEPTION 'workspace_preferences_changed' USING ERRCODE='40001';END IF;
 IF template IS NOT NULL AND template<>'null'::jsonb THEN
  SELECT jsonb_build_object('id',t.id,'company_id',t.company_id,'name',t.name,'company_name',t.company_name,'company_address',t.company_address,'company_phone',t.company_phone,'company_email',t.company_email,'company_logo_url',t.company_logo_url,'footer_text',t.footer_text)
  INTO actual FROM public.customer_quote_templates t WHERE t.id=(template->>'id')::uuid AND t.company_id=c FOR SHARE;
  IF NOT FOUND OR actual IS DISTINCT FROM template THEN RAISE EXCEPTION 'workspace_template_changed' USING ERRCODE='40001';END IF;
 END IF;
 -- The installed native billing gateway and triggers remain authoritative.
 -- A rollback below also rolls back its creation/usage reservation.
 new_quote:=public.create_quote_atomic(c,u,payload);
 IF new_quote IS NULL THEN RAISE EXCEPTION 'workspace_creation_missing' USING ERRCODE='40001';END IF;
 PERFORM 1 FROM public.quotes WHERE id=new_quote AND company_id=c AND created_by_user_id=u AND status::text='draft' AND entry_mode::text='manual' FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'workspace_creation_readback' USING ERRCODE='40001';END IF;
 UPDATE public.quotes SET
 show_quantity_column=CASE WHEN defaults?'show_quantity_column' THEN (defaults->>'show_quantity_column')::boolean ELSE show_quantity_column END,
 hide_line_prices=CASE WHEN defaults?'hide_line_prices' THEN (defaults->>'hide_line_prices')::boolean ELSE hide_line_prices END,
 hide_totals=CASE WHEN defaults?'hide_totals' THEN (defaults->>'hide_totals')::boolean ELSE hide_totals END
 WHERE id=new_quote AND company_id=c;
 -- Same native tax snapshot as other create paths, inside this transaction so
 -- a lost response/retry cannot seed a second set or silently lose the first.
 INSERT INTO public.quote_taxes(quote_id,source_tax_id,name,rate_percent,sort_order,include_in_quote,include_in_labor)
 SELECT new_quote,id,name,rate_percent,sort_order,true,true FROM public.company_taxes WHERE company_id=c AND archived_at IS NULL;
 INSERT INTO public.intelligence_native_workspaces(job_id,company_id,user_id,quote_id,created_revision,context_revision,context,preference_receipt,preference_snapshot)
 VALUES(j,c,u,new_quote,rev,rev,p->'context',p->>'preference_receipt',p->'preference_snapshot');
 RETURN new_quote;
END;$$;
REVOKE ALL ON FUNCTION public.qc_ensure_intelligence_native_workspace(jsonb) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.qc_ensure_intelligence_native_workspace(jsonb) TO service_role;

-- One explicit completion click selects the exact unchanged reviewed candidate
-- using existing source/library/permission locks. No component writer is added.
CREATE FUNCTION public.qc_select_intelligence_reviewed_handoff(p jsonb) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public SET lock_timeout='4s' AS $$
DECLARE i uuid:=(p->'session'->>'id')::uuid;q uuid:=(p->>'quote_id')::uuid;c uuid:=(p->>'company_id')::uuid;u uuid:=(p->>'user_id')::uuid;actual jsonb;
BEGIN
 IF p->'approved' IS DISTINCT FROM 'true'::jsonb THEN RAISE EXCEPTION 'workspace_completion_approval_required' USING ERRCODE='22023';END IF;
 PERFORM public.qc_lock_reviewed_roof_handoff(p);
 PERFORM 1 FROM public.intelligence_native_workspaces WHERE job_id=(p->>'job_id')::uuid AND company_id=c AND user_id=u AND quote_id=q FOR SHARE;
 IF NOT FOUND THEN RAISE EXCEPTION 'workspace_completion_link_changed' USING ERRCODE='40001';END IF;
 SELECT to_jsonb(t)-'created_at'-'updated_at' INTO actual FROM public.quote_measurement_imports t WHERE id=i AND quote_id=q AND company_id=c AND user_id=u FOR UPDATE;
 IF NOT FOUND OR actual IS DISTINCT FROM p->'session' THEN RAISE EXCEPTION 'workspace_completion_session_changed' USING ERRCODE='40001';END IF;
 PERFORM 1 FROM public.quote_measurement_import_lines WHERE import_id=i FOR UPDATE;
 SELECT coalesce(jsonb_agg(jsonb_build_object('id',t.id,'source_index',t.source_index,'source_excerpt',t.source_excerpt,'status',t.status,'line_data',t.line_data,'component_id',t.component_id) ORDER BY source_index),'[]'::jsonb) INTO actual FROM public.quote_measurement_import_lines t WHERE import_id=i AND company_id=c AND user_id=u;
 IF actual IS DISTINCT FROM p->'lines' OR jsonb_array_length(actual)=0 OR EXISTS(SELECT 1 FROM public.quote_measurement_import_lines WHERE import_id=i AND (status NOT IN('candidate','selected') OR component_id IS NOT NULL))
 OR (EXISTS(SELECT 1 FROM public.quote_measurement_import_lines WHERE import_id=i AND status='candidate') AND EXISTS(SELECT 1 FROM public.quote_measurement_import_lines WHERE import_id=i AND status='selected'))
 THEN RAISE EXCEPTION 'workspace_completion_selection_changed' USING ERRCODE='40001';END IF;
 UPDATE public.quote_measurement_import_lines SET status='selected',updated_at=now() WHERE import_id=i AND company_id=c AND user_id=u AND status='candidate';
END;$$;
REVOKE ALL ON FUNCTION public.qc_select_intelligence_reviewed_handoff(jsonb) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.qc_select_intelligence_reviewed_handoff(jsonb) TO service_role;
COMMIT;
