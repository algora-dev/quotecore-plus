-- Sprint 5: Strictly additive monthly Intelligence job metering tables & atomic credit RPC.
-- Backwards-compatible with main (touches no existing tables).

CREATE TABLE IF NOT EXISTS public.intelligence_job_usage (
  company_id uuid NOT NULL REFERENCES public.companies(id) ON DELETE CASCADE,
  period_start date NOT NULL,
  jobs_used integer NOT NULL DEFAULT 0 CHECK (jobs_used >= 0),
  jobs_limit integer NOT NULL DEFAULT 0 CHECK (jobs_limit >= 0),
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (company_id, period_start)
);

CREATE TABLE IF NOT EXISTS public.intelligence_job_credits (
  job_id uuid PRIMARY KEY REFERENCES public.intelligence_owner_jobs(id) ON DELETE CASCADE,
  company_id uuid NOT NULL REFERENCES public.companies(id) ON DELETE CASCADE,
  period_start date NOT NULL,
  charged_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_intelligence_job_credits_company_period
  ON public.intelligence_job_credits (company_id, period_start);

ALTER TABLE public.intelligence_job_usage ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.intelligence_job_credits ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.intelligence_job_usage FROM PUBLIC, anon, authenticated;
REVOKE ALL ON TABLE public.intelligence_job_credits FROM PUBLIC, anon, authenticated;
GRANT ALL ON TABLE public.intelligence_job_usage TO service_role;
GRANT ALL ON TABLE public.intelligence_job_credits TO service_role;

CREATE OR REPLACE FUNCTION public.claim_intelligence_job_credit(
  p_company_id uuid,
  p_job_id uuid,
  p_jobs_limit integer,
  p_period_start date DEFAULT (date_trunc('month', now() AT TIME ZONE 'UTC'))::date
)
RETURNS TABLE (
  allowed boolean,
  already_charged boolean,
  jobs_used integer,
  jobs_limit integer
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_period date := COALESCE(p_period_start, (date_trunc('month', now() AT TIME ZONE 'UTC'))::date);
  v_limit integer := GREATEST(0, COALESCE(p_jobs_limit, 0));
  v_existing_period date;
  v_used integer;
BEGIN
  -- Ensure period row exists and lock it for atomic check-and-increment.
  INSERT INTO public.intelligence_job_usage (company_id, period_start, jobs_used, jobs_limit)
  VALUES (p_company_id, v_period, 0, v_limit)
  ON CONFLICT (company_id, period_start)
  DO UPDATE SET
    jobs_limit = GREATEST(public.intelligence_job_usage.jobs_limit, EXCLUDED.jobs_limit),
    updated_at = now();

  SELECT u.jobs_used, u.jobs_limit
  INTO v_used, v_limit
  FROM public.intelligence_job_usage u
  WHERE u.company_id = p_company_id AND u.period_start = v_period
  FOR UPDATE;

  -- Idempotency check: if this job was already credited (e.g. rescan/retry), never double-charge.
  SELECT c.period_start
  INTO v_existing_period
  FROM public.intelligence_job_credits c
  WHERE c.job_id = p_job_id;

  IF v_existing_period IS NOT NULL THEN
    RETURN QUERY SELECT true, true, v_used, v_limit;
    RETURN;
  END IF;

  IF v_limit <= 0 OR v_used >= v_limit THEN
    RETURN QUERY SELECT false, false, v_used, v_limit;
    RETURN;
  END IF;

  INSERT INTO public.intelligence_job_credits (job_id, company_id, period_start)
  VALUES (p_job_id, p_company_id, v_period);

  UPDATE public.intelligence_job_usage
  SET jobs_used = jobs_used + 1, updated_at = now()
  WHERE company_id = p_company_id AND period_start = v_period
  RETURNING public.intelligence_job_usage.jobs_used INTO v_used;

  RETURN QUERY SELECT true, false, v_used, v_limit;
END;
$$;

REVOKE ALL ON FUNCTION public.claim_intelligence_job_credit(uuid, uuid, integer, date) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.claim_intelligence_job_credit(uuid, uuid, integer, date) TO service_role;
