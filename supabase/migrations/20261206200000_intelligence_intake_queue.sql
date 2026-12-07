-- Sprint 4: Strictly additive async intake queue for Intelligence inbound email & background processing.
-- Backwards-compatible with main (touches no existing tables).

CREATE TABLE IF NOT EXISTS public.intelligence_intake_queue (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id uuid NOT NULL REFERENCES public.companies(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  job_id uuid NOT NULL REFERENCES public.intelligence_owner_jobs(id) ON DELETE CASCADE,
  source_kind text NOT NULL CHECK (source_kind IN ('email', 'upload')),
  sender_email text,
  subject text,
  body_text text,
  attachment_meta jsonb NOT NULL DEFAULT '{}'::jsonb,
  status text NOT NULL DEFAULT 'queued' CHECK (status IN ('queued', 'processing', 'ready', 'failed')),
  attempts integer NOT NULL DEFAULT 0 CHECK (attempts >= 0),
  max_attempts integer NOT NULL DEFAULT 3 CHECK (max_attempts BETWEEN 1 AND 10),
  last_error text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  completed_at timestamptz
);

CREATE INDEX IF NOT EXISTS idx_intelligence_intake_queue_pending
  ON public.intelligence_intake_queue (status, created_at)
  WHERE status IN ('queued', 'processing');

CREATE INDEX IF NOT EXISTS idx_intelligence_intake_queue_company
  ON public.intelligence_intake_queue (company_id, created_at DESC);

ALTER TABLE public.intelligence_intake_queue ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.intelligence_intake_queue FROM PUBLIC, anon, authenticated;
GRANT ALL ON TABLE public.intelligence_intake_queue TO service_role;

CREATE OR REPLACE FUNCTION public.claim_intelligence_intake_job(
  p_stale_after_seconds integer DEFAULT 300
)
RETURNS SETOF public.intelligence_intake_queue
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_id uuid;
  v_stale interval := make_interval(secs => GREATEST(30, LEAST(COALESCE(p_stale_after_seconds, 300), 3600)));
BEGIN
  SELECT q.id
  INTO v_id
  FROM public.intelligence_intake_queue q
  WHERE (
    q.status = 'queued'
    OR (q.status = 'processing' AND q.updated_at < now() - v_stale)
  )
    AND q.attempts < q.max_attempts
  ORDER BY q.created_at ASC
  LIMIT 1
  FOR UPDATE SKIP LOCKED;

  IF v_id IS NULL THEN
    RETURN;
  END IF;

  RETURN QUERY
  UPDATE public.intelligence_intake_queue
  SET
    status = 'processing',
    attempts = attempts + 1,
    updated_at = now()
  WHERE id = v_id
  RETURNING *;
END;
$$;

REVOKE ALL ON FUNCTION public.claim_intelligence_intake_job(integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.claim_intelligence_intake_job(integer) TO service_role;
