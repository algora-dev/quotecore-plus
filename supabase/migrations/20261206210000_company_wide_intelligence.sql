-- Sprint 5: Strictly additive company-wide Intelligence Profile (BIP) table & company-wide job index.
-- Backwards-compatible with main (touches no existing tables).

CREATE TABLE IF NOT EXISTS public.company_intelligence_profiles (
  company_id uuid PRIMARY KEY REFERENCES public.companies(id) ON DELETE CASCADE,
  revision integer NOT NULL DEFAULT 1 CHECK (revision >= 1),
  state jsonb NOT NULL,
  updated_by uuid REFERENCES public.users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_intelligence_owner_jobs_company_updated
  ON public.intelligence_owner_jobs (company_id, updated_at DESC);

ALTER TABLE public.company_intelligence_profiles ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.company_intelligence_profiles FROM PUBLIC, anon, authenticated;
GRANT ALL ON TABLE public.company_intelligence_profiles TO service_role;
