-- Owner directive 2026-12-01: only the new custom billing system may cap Smart Components.
-- Additive migration; run in isolated environment first, after both migration roots.
-- No existing component rows are changed or deleted. No other quota is changed.
BEGIN;

-- Keep the legacy column for compatibility with historical schema/readers, but retire it.
UPDATE public.subscription_plans SET component_limit = NULL WHERE component_limit IS NOT NULL;
ALTER TABLE public.subscription_plans ADD CONSTRAINT subscription_plans_component_limit_retired CHECK (component_limit IS NULL);
COMMENT ON COLUMN public.subscription_plans.component_limit IS 'Retired: always NULL. Smart Component capacity comes exclusively from custom billing purchased_entitlements.componentLimit.';

-- September 29 already removed these triggers; ensure no divergent isolated DB retains them.
DROP TRIGGER IF EXISTS component_library_enforce_cap ON public.component_library;
DROP TRIGGER IF EXISTS component_library_enforce_cap_reactivate ON public.component_library;

-- Compatibility for old scheduled/administrative callers: never deactivate components.
CREATE OR REPLACE FUNCTION public.reconcile_company_component_limit(p_company_id uuid)
RETURNS TABLE(deactivated_count integer)
LANGUAGE sql SECURITY DEFINER SET search_path = pg_catalog, public
AS $$ SELECT 0::integer $$;
REVOKE ALL ON FUNCTION public.reconcile_company_component_limit(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.reconcile_company_component_limit(uuid) TO service_role;
COMMENT ON FUNCTION public.reconcile_company_component_limit(uuid) IS 'Retired legacy compatibility no-op; never deactivates component rows.';

-- One authoritative count for the existing custom total-row policy. Inactive, system,
-- imported and ordinary rows are all counted (matching prior custom createComponent).
CREATE OR REPLACE FUNCTION public.company_component_count(p_company_id uuid)
RETURNS integer LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public
AS $$ SELECT count(*)::integer FROM public.component_library WHERE company_id = p_company_id $$;
COMMENT ON FUNCTION public.company_component_count(uuid) IS 'Total component_library rows for company; custom billing total capacity, not active legacy slots.';
-- All checked-in count callers use the service client. Avoid extending the old
-- SECURITY DEFINER cross-company count surface to inactive/system data.
REVOKE ALL ON FUNCTION public.company_component_count(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.company_component_count(uuid) TO service_role;

-- VOLATILE is intentional: the insert trigger must see a fresh READ COMMITTED
-- snapshot after waiting for the company lock. Do not replace with a STABLE count.
CREATE FUNCTION public.custom_component_capacity(p_company_id uuid)
RETURNS jsonb LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, public
AS $$
DECLARE v_model text; v_ent jsonb; v_raw jsonb; v_limit numeric; v_used bigint;
BEGIN
  SELECT billing_model INTO v_model FROM public.companies WHERE id = p_company_id;
  IF NOT FOUND OR v_model IS NULL OR v_model NOT IN ('legacy','custom_setup') THEN
    RAISE EXCEPTION 'component_capacity_unavailable' USING ERRCODE = 'QCC01';
  END IF;
  IF v_model = 'custom_setup' THEN
    SELECT purchased_entitlements INTO v_ent FROM public.company_custom_billing WHERE company_id = p_company_id;
    IF NOT FOUND OR jsonb_typeof(v_ent) IS DISTINCT FROM 'object' THEN
      RAISE EXCEPTION 'component_capacity_unavailable' USING ERRCODE = 'QCC01';
    END IF;
    -- An absent key preserves existing uncapped custom team-grant semantics.
    -- Explicit null/string/zero/negative/fractional/malformed values are not unlimited.
    IF v_ent ? 'componentLimit' THEN
      v_raw := v_ent->'componentLimit';
      IF jsonb_typeof(v_raw) IS DISTINCT FROM 'number' THEN
        RAISE EXCEPTION 'component_capacity_unavailable' USING ERRCODE = 'QCC01';
      END IF;
      v_limit := (v_raw #>> '{}')::numeric;
      IF v_limit < 1 OR v_limit > 2147483647 OR trunc(v_limit) <> v_limit THEN
        RAISE EXCEPTION 'component_capacity_unavailable' USING ERRCODE = 'QCC01';
      END IF;
    END IF;
  END IF;
  SELECT count(*) INTO v_used FROM public.component_library WHERE company_id = p_company_id;
  RETURN jsonb_build_object('used', v_used, 'limit', v_limit);
END $$;
REVOKE ALL ON FUNCTION public.custom_component_capacity(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.custom_component_capacity(uuid) TO service_role;

-- Keep the existing supplier-import preflight RPC and its active-subscription gate.
-- It is advisory only; the write trigger below is the atomic enforcement boundary.
CREATE OR REPLACE FUNCTION public.require_component_slot(p_company_id uuid)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public
AS $$
DECLARE v_capacity jsonb;
BEGIN
  IF public.company_effective_plan_active(p_company_id) IS DISTINCT FROM true THEN
    RAISE EXCEPTION 'subscription_inactive' USING ERRCODE = 'P0001';
  END IF;
  v_capacity := public.custom_component_capacity(p_company_id);
  IF (v_capacity->>'limit') IS NOT NULL AND (v_capacity->>'used')::bigint >= (v_capacity->>'limit')::bigint THEN
    RAISE EXCEPTION 'component_limit_reached' USING ERRCODE = 'P0010';
  END IF;
END $$;
REVOKE ALL ON FUNCTION public.require_component_slot(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.require_component_slot(uuid) TO service_role;
COMMENT ON FUNCTION public.require_component_slot(uuid) IS 'Subscription preflight and custom total-row cap only; actual inserts enforced atomically by custom capacity trigger.';

-- Internal lock protocol also reusable by the future atomic Intelligence commit.
-- Lock company before registry. NO KEY UPDATE is compatible with FK key-share.
-- A stronger isolation level can retain stale count snapshots after a lock wait;
-- reject such write transactions instead of pretending the check is safe.
CREATE FUNCTION public.lock_custom_component_capacity(p_company_id uuid)
RETURNS jsonb LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, public
AS $$
BEGIN
  IF current_setting('transaction_isolation') <> 'read committed' THEN
    RAISE EXCEPTION 'component_capacity_requires_read_committed' USING ERRCODE = 'QCC01';
  END IF;
  PERFORM 1 FROM public.companies WHERE id = p_company_id FOR NO KEY UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'component_capacity_unavailable' USING ERRCODE = 'QCC01'; END IF;
  PERFORM 1 FROM public.company_custom_billing WHERE company_id = p_company_id FOR NO KEY UPDATE;
  RETURN public.custom_component_capacity(p_company_id);
END $$;
REVOKE ALL ON FUNCTION public.lock_custom_component_capacity(uuid) FROM PUBLIC, anon, authenticated, service_role;

-- AFTER INSERT counts actual inserted rows (including multi-row statements), not
-- attempted ON CONFLICT DO NOTHING rows. Also enforce moves into another company.
-- No bypass GUC, is_active or is_system exemptions. Updates within a company and
-- deletion remain possible even after a downgrade; no forced deactivation.
CREATE FUNCTION public.tg_enforce_custom_component_capacity()
RETURNS trigger LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, public
AS $$
DECLARE v_capacity jsonb;
BEGIN
  IF TG_OP = 'UPDATE' THEN
    IF NEW.company_id IS NOT DISTINCT FROM OLD.company_id THEN RETURN NEW; END IF;
  END IF;
  v_capacity := public.lock_custom_component_capacity(NEW.company_id);
  IF (v_capacity->>'limit') IS NOT NULL AND (v_capacity->>'used')::bigint > (v_capacity->>'limit')::bigint THEN
    RAISE EXCEPTION 'component_limit_reached' USING ERRCODE = 'P0010';
  END IF;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.tg_enforce_custom_component_capacity() FROM PUBLIC, anon, authenticated, service_role;
CREATE TRIGGER component_library_custom_capacity
AFTER INSERT OR UPDATE OF company_id ON public.component_library
FOR EACH ROW EXECUTE FUNCTION public.tg_enforce_custom_component_capacity();
COMMIT;
