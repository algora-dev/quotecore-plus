-- Move Intelligence draft quantities out of native Digital Takeoff storage.
-- Apply only with the matching app rollout. The previous app cannot write draft quantities after this migration.
BEGIN;
SET LOCAL lock_timeout = '5s';

ALTER TABLE public.intelligence_native_workspaces
  ADD CONSTRAINT intelligence_workspace_measurement_link UNIQUE (company_id, job_id, quote_id);

CREATE TABLE public.intelligence_unassigned_measurements (
  id uuid PRIMARY KEY,
  company_id uuid NOT NULL,
  job_id uuid NOT NULL,
  quote_id uuid NOT NULL REFERENCES public.quotes(id) ON DELETE CASCADE,
  measurement_value numeric NOT NULL CHECK (
    measurement_value > 0 AND measurement_value <= 100000000 AND
    measurement_value = round(measurement_value, 4)
  ),
  source_geometry_id text NOT NULL CHECK (source_geometry_id ~ '^[a-f0-9]{64}$'),
  entry_inputs jsonb NOT NULL CHECK (
    entry_inputs->>'origin' IS NOT DISTINCT FROM 'intelligence-draft-v1' AND
    entry_inputs #>> '{evidence,jobId}' IS NOT DISTINCT FROM job_id::text
  ),
  updated_at timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (company_id, job_id, quote_id)
    REFERENCES public.intelligence_native_workspaces(company_id, job_id, quote_id)
    ON DELETE CASCADE DEFERRABLE INITIALLY DEFERRED
);

CREATE INDEX intelligence_measurements_workspace_idx
  ON public.intelligence_unassigned_measurements(company_id, job_id, quote_id, id);

ALTER TABLE public.intelligence_unassigned_measurements ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.intelligence_unassigned_measurements FROM PUBLIC, anon, authenticated, service_role;
GRANT SELECT ON public.intelligence_unassigned_measurements TO authenticated;
GRANT SELECT, INSERT, UPDATE ON public.intelligence_unassigned_measurements TO service_role;

CREATE POLICY intelligence_workspace_measurement_read
  ON public.intelligence_unassigned_measurements FOR SELECT TO authenticated
  USING (
    company_id = public.current_company_id() AND EXISTS (
      SELECT 1 FROM public.intelligence_native_workspaces w
      WHERE w.company_id = intelligence_unassigned_measurements.company_id
        AND w.job_id = intelligence_unassigned_measurements.job_id
        AND w.quote_id = intelligence_unassigned_measurements.quote_id
        AND w.user_id = auth.uid()
    )
  );

-- Reject further legacy writes while preserving normal canvas and import rows.
ALTER TABLE public.quote_takeoff_measurements
  ADD CONSTRAINT takeoff_measurements_exclude_intelligence_drafts
  CHECK (entry_inputs->>'origin' IS DISTINCT FROM 'intelligence-draft-v1') NOT VALID;

INSERT INTO public.intelligence_unassigned_measurements (
  id, company_id, job_id, quote_id, measurement_value, source_geometry_id, entry_inputs, updated_at
)
SELECT m.id, m.company_id, w.job_id, m.quote_id, m.measurement_value, m.source_geometry_id, m.entry_inputs, coalesce(m.updated_at, now())
FROM public.quote_takeoff_measurements m
JOIN public.intelligence_native_workspaces w ON w.company_id = m.company_id
  AND w.quote_id = m.quote_id AND w.job_id::text = (m.entry_inputs #>> '{evidence,jobId}')
WHERE m.entry_inputs->>'origin' = 'intelligence-draft-v1'
  AND m.component_library_id IS NULL AND m.page_id IS NULL AND m.quote_roof_area_id IS NULL
  AND m.canvas_points IS NULL AND m.unassigned IS TRUE AND m.is_visible IS FALSE;

-- Delete only the rows whose exact payload was copied. Validation fails and rolls back
-- the entire move if any legacy draft row is still present for investigation.
DELETE FROM public.quote_takeoff_measurements m
USING public.intelligence_unassigned_measurements d
WHERE m.id = d.id AND m.company_id = d.company_id AND m.quote_id = d.quote_id
  AND m.entry_inputs = d.entry_inputs AND m.source_geometry_id = d.source_geometry_id
  AND m.measurement_value = d.measurement_value;

ALTER TABLE public.quote_takeoff_measurements
  VALIDATE CONSTRAINT takeoff_measurements_exclude_intelligence_drafts;
COMMIT;
