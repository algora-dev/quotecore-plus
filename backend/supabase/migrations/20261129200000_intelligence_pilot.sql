-- 20261129200000: Intelligence pilot persistence (R6.5B3.7.7 Phase 1B).
-- Owner-approved 2026-11-29: shared Supabase, additive/isolated tables only.
--
-- Purpose: DB-backed persistence for the isolated Intelligence measurement
-- pilot, replacing the operator POSIX-filesystem publication design so the
-- owner-facing flow works on the serverless isolated deployment:
--   * intelligence_scan_attempts  - immutable native acquisition receipts
--     (source hash + attachment revision + page + raster binding, raw input,
--     readings, findings, failure) - genuinely independent A/B scans.
--   * intelligence_review_publications - immutable hash-named reviewed
--     snapshots (ports pilot-publication content-addressed entries).
--   * intelligence_review_pointers - atomic current-snapshot pointer per
--     pilot quote (ports the review-current.json pointer swap).
--   * intelligence_review_settings - revisioned rescan-tolerance layers
--     (company/user/project), default recommended 1% (enforced in app code).
--
-- Safety: additive/nullable only, no drops, no triggers on existing tables.
-- No commercial pricing, quote-component or takeoff-page writes originate
-- here. RLS is company-scoped and deny-by-default like the rest of the app.

-- 1) Scan attempts: immutable receipts, one row per acquisition slot.
CREATE TABLE IF NOT EXISTS public.intelligence_scan_attempts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id uuid NOT NULL REFERENCES public.companies(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  quote_id uuid NOT NULL REFERENCES public.quotes(id) ON DELETE CASCADE,
  attempt_no integer NOT NULL CHECK (attempt_no BETWEEN 1 AND 10),
  engine text NOT NULL CHECK (engine IN ('native-vector')),
  engine_version text NOT NULL,
  source_id uuid NOT NULL,
  source_sha256 text NOT NULL CHECK (source_sha256 ~ '^[0-9a-f]{64}$'),
  attachment_revision text NOT NULL,
  page_index integer NOT NULL CHECK (page_index >= 0),
  raster_sha256 text NOT NULL CHECK (raster_sha256 ~ '^[0-9a-f]{64}$'),
  raster_width integer NOT NULL CHECK (raster_width > 0 AND raster_width <= 20000),
  raster_height integer NOT NULL CHECK (raster_height > 0 AND raster_height <= 20000),
  status text NOT NULL DEFAULT 'running'
    CHECK (status IN ('running','complete','failed')),
  head text CHECK (head IS NULL OR head ~ '^[0-9a-f]{64}$'),
  capture_sha256 text CHECK (capture_sha256 IS NULL OR capture_sha256 ~ '^[0-9a-f]{64}$'),
  -- Exact UTF-8 serialisation of the fingerprint-less MeasurementRevision
  -- record; text (not jsonb) so sha256(revision_payload) round-trips byte-exact.
  revision_payload text CHECK (revision_payload IS NULL OR length(revision_payload) <= 1000000),
  -- Exact capture-record bytes (captureRecord() shape) for artifact verification.
  capture_record text CHECK (capture_record IS NULL OR length(capture_record) <= 1000000),
  raw_readings jsonb,
  findings jsonb NOT NULL DEFAULT '[]'::jsonb,
  error text,
  started_at timestamptz NOT NULL DEFAULT now(),
  completed_at timestamptz,
  CONSTRAINT intelligence_scan_attempts_slot_key UNIQUE (company_id, quote_id, attempt_no)
);

ALTER TABLE public.intelligence_scan_attempts ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS intelligence_scan_attempts_select ON public.intelligence_scan_attempts;
CREATE POLICY intelligence_scan_attempts_select ON public.intelligence_scan_attempts
  FOR SELECT TO authenticated
  USING (public.user_belongs_to_company(company_id));

DROP POLICY IF EXISTS intelligence_scan_attempts_insert ON public.intelligence_scan_attempts;
CREATE POLICY intelligence_scan_attempts_insert ON public.intelligence_scan_attempts
  FOR INSERT TO authenticated
  WITH CHECK (public.user_belongs_to_company(company_id));

-- No UPDATE/DELETE policies: attempts are immutable evidence. Corrections
-- happen through new ledger revisions, never by editing a receipt.
GRANT SELECT, INSERT ON public.intelligence_scan_attempts TO authenticated;

-- 2) Reviewed-snapshot publications: immutable, content-addressed by hash.
--    snapshot is the exact UTF-8 byte stream (JSON + trailing newline as
--    produced by prepareReviewedPublication); sha256(snapshot) must equal
--    snapshot_sha256. Text (not jsonb) preserves byte-exact content addressing.
CREATE TABLE IF NOT EXISTS public.intelligence_review_publications (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id uuid NOT NULL REFERENCES public.companies(id) ON DELETE CASCADE,
  quote_id uuid NOT NULL REFERENCES public.quotes(id) ON DELETE CASCADE,
  snapshot_sha256 text NOT NULL CHECK (snapshot_sha256 ~ '^[0-9a-f]{64}$'),
  snapshot text NOT NULL CHECK (length(snapshot) BETWEEN 1 AND 2000000),
  created_by uuid NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT intelligence_review_publications_entry_key
    UNIQUE (company_id, quote_id, snapshot_sha256)
);

ALTER TABLE public.intelligence_review_publications ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS intelligence_review_publications_select ON public.intelligence_review_publications;
CREATE POLICY intelligence_review_publications_select ON public.intelligence_review_publications
  FOR SELECT TO authenticated
  USING (public.user_belongs_to_company(company_id));

DROP POLICY IF EXISTS intelligence_review_publications_insert ON public.intelligence_review_publications;
CREATE POLICY intelligence_review_publications_insert ON public.intelligence_review_publications
  FOR INSERT TO authenticated
  WITH CHECK (public.user_belongs_to_company(company_id));

GRANT SELECT, INSERT ON public.intelligence_review_publications TO authenticated;

-- 3) Current pointer per pilot quote: atomic replace (single-row upsert).
CREATE TABLE IF NOT EXISTS public.intelligence_review_pointers (
  company_id uuid NOT NULL REFERENCES public.companies(id) ON DELETE CASCADE,
  quote_id uuid NOT NULL REFERENCES public.quotes(id) ON DELETE CASCADE,
  snapshot_sha256 text NOT NULL CHECK (snapshot_sha256 ~ '^[0-9a-f]{64}$'),
  updated_by uuid NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (company_id, quote_id)
);

ALTER TABLE public.intelligence_review_pointers ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS intelligence_review_pointers_select ON public.intelligence_review_pointers;
CREATE POLICY intelligence_review_pointers_select ON public.intelligence_review_pointers
  FOR SELECT TO authenticated
  USING (public.user_belongs_to_company(company_id));

DROP POLICY IF EXISTS intelligence_review_pointers_write ON public.intelligence_review_pointers;
CREATE POLICY intelligence_review_pointers_write ON public.intelligence_review_pointers
  FOR INSERT TO authenticated
  WITH CHECK (public.user_belongs_to_company(company_id));

DROP POLICY IF EXISTS intelligence_review_pointers_update ON public.intelligence_review_pointers;
CREATE POLICY intelligence_review_pointers_update ON public.intelligence_review_pointers
  FOR UPDATE TO authenticated
  USING (public.user_belongs_to_company(company_id))
  WITH CHECK (public.user_belongs_to_company(company_id));

GRANT SELECT, INSERT, UPDATE ON public.intelligence_review_pointers TO authenticated;

-- 4) Revisioned rescan-tolerance settings layers. user_id/quote_id are
--    NULL when the layer does not scope to them (company layer) so real FK
--    integrity is preserved; the unique key treats NULL as the shared
--    sentinel via COALESCE, and layer shape is enforced by CHECK.
CREATE TABLE IF NOT EXISTS public.intelligence_review_settings (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id uuid NOT NULL REFERENCES public.companies(id) ON DELETE CASCADE,
  layer text NOT NULL CHECK (layer IN ('company','user','project')),
  user_id uuid REFERENCES public.users(id) ON DELETE CASCADE,
  quote_id uuid REFERENCES public.quotes(id) ON DELETE CASCADE,
  revision integer NOT NULL CHECK (revision >= 1),
  rescan_policy jsonb NOT NULL,
  updated_by uuid NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT intelligence_review_settings_layer_shape CHECK (
    (layer = 'company' AND user_id IS NULL AND quote_id IS NULL) OR
    (layer = 'user' AND user_id IS NOT NULL AND quote_id IS NULL) OR
    (layer = 'project' AND user_id IS NOT NULL AND quote_id IS NOT NULL)
  )
);

CREATE UNIQUE INDEX IF NOT EXISTS intelligence_review_settings_layer_key
  ON public.intelligence_review_settings (
    company_id, layer,
    COALESCE(user_id, '00000000-0000-0000-0000-000000000000'::uuid),
    COALESCE(quote_id, '00000000-0000-0000-0000-000000000000'::uuid)
  );

ALTER TABLE public.intelligence_review_settings ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS intelligence_review_settings_select ON public.intelligence_review_settings;
CREATE POLICY intelligence_review_settings_select ON public.intelligence_review_settings
  FOR SELECT TO authenticated
  USING (public.user_belongs_to_company(company_id));

DROP POLICY IF EXISTS intelligence_review_settings_write ON public.intelligence_review_settings;
CREATE POLICY intelligence_review_settings_write ON public.intelligence_review_settings
  FOR INSERT TO authenticated
  WITH CHECK (public.user_belongs_to_company(company_id));

DROP POLICY IF EXISTS intelligence_review_settings_update ON public.intelligence_review_settings;
CREATE POLICY intelligence_review_settings_update ON public.intelligence_review_settings
  FOR UPDATE TO authenticated
  USING (public.user_belongs_to_company(company_id))
  WITH CHECK (public.user_belongs_to_company(company_id));

GRANT SELECT, INSERT, UPDATE ON public.intelligence_review_settings TO authenticated;
