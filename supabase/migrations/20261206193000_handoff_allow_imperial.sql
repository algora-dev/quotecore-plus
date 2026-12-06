-- 20261206193000: Allow metric and imperial measurement systems in reviewed roof handoff (Sprint 3).
-- Strictly backwards-compatible with main on shared DB; preserves all existing lock/auth/scope checks.
BEGIN;

CREATE OR REPLACE FUNCTION public.qc_lock_reviewed_roof_handoff(p jsonb) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public SET lock_timeout='4s' AS $$
DECLARE c uuid:=(p->>'company_id')::uuid; u uuid:=(p->>'user_id')::uuid;
 q uuid:=(p->>'quote_id')::uuid; j uuid:=(p->>'job_id')::uuid;
 lib uuid:=(p->>'library_id')::uuid; rev integer:=(p->>'job_revision')::integer;
 fp text:=p->>'fingerprint'; cur text:=p->>'currency'; actor_context jsonb;
BEGIN
 IF auth.role() IS DISTINCT FROM 'service_role' THEN RAISE EXCEPTION 'handoff_trusted_only' USING ERRCODE='42501'; END IF;
 IF c IS NULL OR u IS NULL OR q IS NULL OR j IS NULL OR lib IS NULL OR rev IS NULL OR rev<2 OR coalesce(fp,'') !~ '^[a-f0-9]{64}$' OR coalesce(cur,'') !~ '^[A-Z]{3}$' THEN RAISE EXCEPTION 'handoff_identity_invalid' USING ERRCODE='22023'; END IF;
 PERFORM 1 FROM public.users WHERE id=u AND company_id=c AND role::text IN ('owner','admin') FOR SHARE;
 IF NOT FOUND OR public.company_effective_plan_active(c) IS DISTINCT FROM true THEN RAISE EXCEPTION 'handoff_access_changed' USING ERRCODE='42501'; END IF;
 LOCK TABLE public.assistant_section_permissions, public.assistant_v2_rollout IN SHARE MODE;
 actor_context:=public.sa_v2_actor_context(u);
 IF actor_context->>'company_id' IS DISTINCT FROM c::text OR actor_context->'permissions'->>'components' IS DISTINCT FROM 'edit' OR actor_context->'permissions'->>'draft_quotes' IS DISTINCT FROM 'edit' OR (actor_context->>'revision')::integer IS DISTINCT FROM (p->>'permission_revision')::integer THEN RAISE EXCEPTION 'handoff_permissions_changed' USING ERRCODE='42501'; END IF;
 PERFORM 1 FROM public.companies WHERE id=c AND default_currency=cur FOR SHARE;
 IF NOT FOUND THEN RAISE EXCEPTION 'handoff_currency_changed' USING ERRCODE='40001'; END IF;
 PERFORM 1 FROM public.intelligence_owner_jobs WHERE id=j AND company_id=c AND user_id=u AND revision=rev
 AND state->'roofCostReview'->>'source'=p->>'source' AND state->'roofCostReview'->>'fingerprint'=fp AND state->'roofCostReview'->>'actor'=u::text
 AND state->'roofCostReview'->>'revokedAt' IS NULL AND (state->'roofCostReview'->>'jobRevision')::integer=rev-1 FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'handoff_source_changed' USING ERRCODE='40001'; END IF;
 PERFORM 1 FROM public.quotes WHERE id=q AND company_id=c AND created_by_user_id=u AND status::text='draft'
 AND entry_mode::text='manual' AND measurement_system::text IN ('metric','imperial_ft','imperial_rs') AND trade::text='roofing' AND currency=cur
 AND (component_collection_id=lib OR component_collection_id IS NULL) AND acceptance_token IS NULL AND accepted_at IS NULL AND withdrawn_at IS NULL AND declined_at IS NULL FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'handoff_destination_changed' USING ERRCODE='40001'; END IF;
 PERFORM 1 FROM public.component_collections WHERE id=lib AND company_id=c AND is_bootstrap IS TRUE AND (currency=cur OR currency IS NULL) FOR SHARE;
 IF NOT FOUND THEN RAISE EXCEPTION 'handoff_collection_changed' USING ERRCODE='40001'; END IF;
END;$$;
REVOKE ALL ON FUNCTION public.qc_lock_reviewed_roof_handoff(jsonb) FROM PUBLIC,anon,authenticated,service_role;

COMMIT;
