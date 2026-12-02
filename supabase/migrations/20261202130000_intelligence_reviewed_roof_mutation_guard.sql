-- Additive isolated hardening. Do not rewrite the previous migration.
-- The selection/delete adapter is callable only through the trusted server.
-- Enforce current tenant, owner/admin and draft state even if access changed
-- between the application check and RPC. Deletion is cleanup only.
BEGIN;
CREATE OR REPLACE FUNCTION public.qc_change_reviewed_roof_import(c uuid,u uuid,i uuid,l uuid,new_status text) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public SET lock_timeout='4s' AS $$
DECLARE q uuid; actor_context jsonb;
BEGIN
 IF auth.role() IS DISTINCT FROM 'service_role' THEN RAISE EXCEPTION 'handoff_trusted_only' USING ERRCODE='42501'; END IF;
 IF c IS NULL OR u IS NULL OR i IS NULL OR new_status IS NULL OR NOT ((l IS NULL AND new_status='delete') OR (l IS NOT NULL AND new_status IN ('candidate','selected','skipped'))) THEN RAISE EXCEPTION 'handoff_status_invalid' USING ERRCODE='22023'; END IF;
 PERFORM 1 FROM public.users WHERE id=u AND company_id=c AND role::text IN ('owner','admin') FOR SHARE;
 IF NOT FOUND OR public.company_effective_plan_active(c) IS DISTINCT FROM true THEN RAISE EXCEPTION 'handoff_access_changed' USING ERRCODE='42501'; END IF;
 IF new_status<>'delete' THEN
  LOCK TABLE public.assistant_section_permissions, public.assistant_v2_rollout IN SHARE MODE;
  actor_context:=public.sa_v2_actor_context(u);
  IF actor_context->>'company_id' IS DISTINCT FROM c::text OR actor_context->'permissions'->>'components' IS DISTINCT FROM 'edit' OR actor_context->'permissions'->>'draft_quotes' IS DISTINCT FROM 'edit' THEN RAISE EXCEPTION 'handoff_permissions_changed' USING ERRCODE='42501'; END IF;
 END IF;
 SELECT quote_id INTO q FROM public.quote_measurement_imports WHERE id=i AND company_id=c AND user_id=u AND source_name LIKE 'Intelligence candidate %';
 IF NOT FOUND THEN RAISE EXCEPTION 'handoff_terminal_or_missing' USING ERRCODE='40001'; END IF;
 -- Same lock order as confirmation: quote before import. Recheck ownership
 -- and draft status after waiting; no mutation of accepted/sent quotes.
 PERFORM 1 FROM public.quotes WHERE id=q AND company_id=c AND created_by_user_id=u AND status::text='draft' AND acceptance_token IS NULL AND accepted_at IS NULL AND withdrawn_at IS NULL AND declined_at IS NULL FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'handoff_destination_changed' USING ERRCODE='40001'; END IF;
 PERFORM 1 FROM public.quote_measurement_imports WHERE id=i AND quote_id=q AND company_id=c AND user_id=u AND source_name LIKE 'Intelligence candidate %' FOR UPDATE;
 IF NOT FOUND OR EXISTS(SELECT 1 FROM public.quote_measurement_import_lines WHERE import_id=i AND (status='imported' OR component_id IS NOT NULL)) THEN RAISE EXCEPTION 'handoff_terminal_or_missing' USING ERRCODE='40001'; END IF;
 IF new_status='delete' THEN
  DELETE FROM public.quote_measurement_imports WHERE id=i AND company_id=c AND user_id=u;
 ELSE
  UPDATE public.quote_measurement_import_lines SET status=new_status,updated_at=now() WHERE id=l AND import_id=i AND company_id=c AND user_id=u AND status<>'imported' AND component_id IS NULL;
  IF NOT FOUND THEN RAISE EXCEPTION 'handoff_line_missing' USING ERRCODE='40001'; END IF;
 END IF;
END;$$;
REVOKE ALL ON FUNCTION public.qc_change_reviewed_roof_import(uuid,uuid,uuid,uuid,text) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.qc_change_reviewed_roof_import(uuid,uuid,uuid,uuid,text) TO service_role;
COMMIT;
