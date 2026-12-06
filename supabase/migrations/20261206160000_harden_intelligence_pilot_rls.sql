-- 20261206160000: Harden Phase 1B Intelligence pilot RLS policies (Sprint 1).
-- Safe, additive, backwards-compatible with main and native-review-pilot.server.ts:
--   * Binds actor attribution columns (user_id, created_by, updated_by) to auth.uid()
--     so authenticated users cannot spoof another user's ID via PostgREST.
--   * Prevents cross-user modification of personal ('user'/'project') settings rows.
--   * Restricts company-layer ('company') settings writes to company owner/admin roles.
BEGIN;

-- 1) intelligence_scan_attempts: bind user_id = auth.uid() on INSERT
DROP POLICY IF EXISTS intelligence_scan_attempts_insert ON public.intelligence_scan_attempts;
CREATE POLICY intelligence_scan_attempts_insert ON public.intelligence_scan_attempts
  FOR INSERT TO authenticated
  WITH CHECK (
    public.user_belongs_to_company(company_id)
    AND user_id = auth.uid()
  );

-- 2) intelligence_review_publications: bind created_by = auth.uid() on INSERT
DROP POLICY IF EXISTS intelligence_review_publications_insert ON public.intelligence_review_publications;
CREATE POLICY intelligence_review_publications_insert ON public.intelligence_review_publications
  FOR INSERT TO authenticated
  WITH CHECK (
    public.user_belongs_to_company(company_id)
    AND created_by = auth.uid()
  );

-- 3) intelligence_review_pointers: bind updated_by = auth.uid() on INSERT & UPDATE
DROP POLICY IF EXISTS intelligence_review_pointers_write ON public.intelligence_review_pointers;
CREATE POLICY intelligence_review_pointers_write ON public.intelligence_review_pointers
  FOR INSERT TO authenticated
  WITH CHECK (
    public.user_belongs_to_company(company_id)
    AND updated_by = auth.uid()
  );

DROP POLICY IF EXISTS intelligence_review_pointers_update ON public.intelligence_review_pointers;
CREATE POLICY intelligence_review_pointers_update ON public.intelligence_review_pointers
  FOR UPDATE TO authenticated
  USING (public.user_belongs_to_company(company_id))
  WITH CHECK (
    public.user_belongs_to_company(company_id)
    AND updated_by = auth.uid()
  );

-- 4) intelligence_review_settings:
--    - 'user' / 'project' layers: caller may only write/update their own rows (user_id = auth.uid())
--    - 'company' layer: caller must be owner/admin of that company
DROP POLICY IF EXISTS intelligence_review_settings_write ON public.intelligence_review_settings;
CREATE POLICY intelligence_review_settings_write ON public.intelligence_review_settings
  FOR INSERT TO authenticated
  WITH CHECK (
    public.user_belongs_to_company(company_id)
    AND updated_by = auth.uid()
    AND (
      (layer IN ('user', 'project') AND user_id = auth.uid())
      OR (
        layer = 'company'
        AND EXISTS (
          SELECT 1
          FROM public.users u
          WHERE u.id = auth.uid()
            AND u.company_id = intelligence_review_settings.company_id
            AND u.role::text IN ('owner', 'admin')
        )
      )
    )
  );

DROP POLICY IF EXISTS intelligence_review_settings_update ON public.intelligence_review_settings;
CREATE POLICY intelligence_review_settings_update ON public.intelligence_review_settings
  FOR UPDATE TO authenticated
  USING (
    public.user_belongs_to_company(company_id)
    AND (
      (layer IN ('user', 'project') AND user_id = auth.uid())
      OR (
        layer = 'company'
        AND EXISTS (
          SELECT 1
          FROM public.users u
          WHERE u.id = auth.uid()
            AND u.company_id = intelligence_review_settings.company_id
            AND u.role::text IN ('owner', 'admin')
        )
      )
    )
  )
  WITH CHECK (
    public.user_belongs_to_company(company_id)
    AND updated_by = auth.uid()
    AND (
      (layer IN ('user', 'project') AND user_id = auth.uid())
      OR (
        layer = 'company'
        AND EXISTS (
          SELECT 1
          FROM public.users u
          WHERE u.id = auth.uid()
            AND u.company_id = intelligence_review_settings.company_id
            AND u.role::text IN ('owner', 'admin')
        )
      )
    )
  );

COMMIT;
