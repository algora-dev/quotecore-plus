-- QC018 REVIEW PROPOSAL ONLY. Not an automatically applied application migration.
-- Review and run the disposable harness first; no hosted change is implied.
-- Add restrictive policies to the exact source-defined settings table/policies.
-- Existing permissive policies, grants, records and service-role access remain.
BEGIN;
SET LOCAL lock_timeout = '5s';
SET LOCAL statement_timeout = '30s';

DO $preflight$
DECLARE
  target oid := to_regclass('public.intelligence_review_settings');
  authenticated_oid oid; p record; names text[]; expression text;
BEGIN
  IF target IS NULL OR to_regclass('public.users') IS NULL OR to_regclass('public.quotes') IS NULL
     OR to_regprocedure('auth.uid()') IS NULL THEN
    RAISE EXCEPTION 'QC018 preflight: required native tables/auth function absent';
  END IF;
  SELECT oid INTO authenticated_oid FROM pg_roles WHERE rolname='authenticated';
  IF authenticated_oid IS NULL OR NOT EXISTS(SELECT 1 FROM pg_roles WHERE rolname='service_role' AND rolbypassrls)
     OR NOT EXISTS(SELECT 1 FROM pg_class WHERE oid=target AND relrowsecurity AND relkind='r') THEN
    RAISE EXCEPTION 'QC018 preflight: unexpected roles or RLS state';
  END IF;
  IF EXISTS (
    SELECT 1 FROM (VALUES
      ('id','uuid'),('company_id','uuid'),('layer','text'),('user_id','uuid'),
      ('quote_id','uuid'),('revision','integer'),('rescan_policy','jsonb'),
      ('updated_by','uuid'),('updated_at','timestamp with time zone')
    ) expected(name,typename)
    WHERE NOT EXISTS(SELECT 1 FROM pg_attribute a WHERE a.attrelid=target AND a.attname=expected.name
      AND NOT a.attisdropped AND format_type(a.atttypid,a.atttypmod)=expected.typename)
  ) OR NOT EXISTS(SELECT 1 FROM pg_constraint WHERE conrelid=target
    AND conname='intelligence_review_settings_layer_shape' AND contype='c' AND convalidated)
    OR NOT EXISTS(SELECT 1 FROM pg_index i JOIN pg_class c ON c.oid=i.indexrelid
      WHERE i.indrelid=target AND c.relname='intelligence_review_settings_layer_key'
      AND i.indisunique AND i.indisvalid) THEN
    RAISE EXCEPTION 'QC018 preflight: settings column/constraint/index shape differs; reconcile first';
  END IF;
  SELECT array_agg(polname::text ORDER BY polname) INTO names FROM pg_policy WHERE polrelid=target;
  IF names IS DISTINCT FROM ARRAY['intelligence_review_settings_select','intelligence_review_settings_update','intelligence_review_settings_write']::text[] THEN
    RAISE EXCEPTION 'QC018 preflight: policy inventory differs or proposal already applied; do not overwrite';
  END IF;
  FOR p IN SELECT * FROM pg_policy WHERE polrelid=target LOOP
    IF NOT p.polpermissive OR p.polroles IS DISTINCT FROM ARRAY[authenticated_oid] THEN
      RAISE EXCEPTION 'QC018 preflight: policy role/mode differs';
    END IF;
    IF (p.polname='intelligence_review_settings_select' AND (p.polcmd<>'r' OR p.polwithcheck IS NOT NULL OR p.polqual IS NULL))
      OR (p.polname='intelligence_review_settings_write' AND (p.polcmd<>'a' OR p.polqual IS NOT NULL OR p.polwithcheck IS NULL))
      OR (p.polname='intelligence_review_settings_update' AND (p.polcmd<>'w' OR p.polqual IS NULL OR p.polwithcheck IS NULL)) THEN
      RAISE EXCEPTION 'QC018 preflight: policy command differs';
    END IF;
    IF p.polqual IS NOT NULL THEN
      expression:=replace(regexp_replace(pg_get_expr(p.polqual,target),'[[:space:]()]','','g'),'public.','');
      IF expression IS DISTINCT FROM 'user_belongs_to_companycompany_id' THEN
        RAISE EXCEPTION 'QC018 preflight: existing read/update condition differs';
      END IF;
    END IF;
    IF p.polwithcheck IS NOT NULL THEN
      expression:=replace(regexp_replace(pg_get_expr(p.polwithcheck,target),'[[:space:]()]','','g'),'public.','');
      IF expression IS DISTINCT FROM 'user_belongs_to_companycompany_id' THEN
        RAISE EXCEPTION 'QC018 preflight: existing write condition differs';
      END IF;
    END IF;
  END LOOP;
  IF NOT has_table_privilege('authenticated',target,'SELECT')
    OR NOT has_table_privilege('authenticated',target,'INSERT')
    OR NOT has_table_privilege('authenticated',target,'UPDATE')
    OR has_table_privilege('authenticated',target,'DELETE')
    OR has_table_privilege('anon',target,'SELECT,INSERT,UPDATE,DELETE') THEN
    RAISE EXCEPTION 'QC018 preflight: settings grants differ; reconcile first';
  END IF;
END
$preflight$;

LOCK TABLE public.intelligence_review_settings IN SHARE MODE;
DO $data_preflight$
BEGIN
  IF EXISTS (
    SELECT 1 FROM public.intelligence_review_settings s
    LEFT JOIN public.users actor ON actor.id=s.updated_by AND actor.company_id=s.company_id
    LEFT JOIN public.users scoped_user ON scoped_user.id=s.user_id AND scoped_user.company_id=s.company_id
    LEFT JOIN public.quotes q ON q.id=s.quote_id AND q.company_id=s.company_id
    WHERE actor.id IS NULL OR (s.user_id IS NOT NULL AND scoped_user.id IS NULL)
      OR (s.quote_id IS NOT NULL AND q.id IS NULL)
      OR NOT ((s.layer='company' AND s.user_id IS NULL AND s.quote_id IS NULL)
        OR (s.layer='user' AND s.user_id IS NOT NULL AND s.quote_id IS NULL)
        OR (s.layer='project' AND s.user_id IS NOT NULL AND s.quote_id IS NOT NULL))
  ) THEN
    RAISE EXCEPTION 'QC018 preflight: existing settings have inconsistent actor/user/quote scope; review rows, do not auto-repair';
  END IF;
END
$data_preflight$;

CREATE POLICY qc018_settings_read_scope ON public.intelligence_review_settings
  AS RESTRICTIVE FOR SELECT TO authenticated
  USING (
    EXISTS (SELECT 1 FROM public.users actor WHERE actor.id=auth.uid()
      AND actor.company_id=intelligence_review_settings.company_id)
    AND (
      (layer='company' AND user_id IS NULL AND quote_id IS NULL)
      OR (layer='user' AND user_id=auth.uid() AND quote_id IS NULL)
      OR (layer='project' AND user_id=auth.uid() AND quote_id IS NOT NULL
        AND EXISTS (SELECT 1 FROM public.quotes q WHERE q.id=intelligence_review_settings.quote_id
          AND q.company_id=intelligence_review_settings.company_id))
    )
  );

CREATE POLICY qc018_settings_insert_scope ON public.intelligence_review_settings
  AS RESTRICTIVE FOR INSERT TO authenticated
  WITH CHECK (
    updated_by=auth.uid()
    AND EXISTS (SELECT 1 FROM public.users actor WHERE actor.id=auth.uid()
      AND actor.company_id=intelligence_review_settings.company_id)
    AND (
      (layer='company' AND user_id IS NULL AND quote_id IS NULL
        AND EXISTS (SELECT 1 FROM public.users actor WHERE actor.id=auth.uid()
          AND actor.company_id=intelligence_review_settings.company_id AND actor.role::text IN ('owner','admin')))
      OR (layer='user' AND user_id=auth.uid() AND quote_id IS NULL)
      OR (layer='project' AND user_id=auth.uid() AND quote_id IS NOT NULL
        AND EXISTS (SELECT 1 FROM public.quotes q WHERE q.id=intelligence_review_settings.quote_id
          AND q.company_id=intelligence_review_settings.company_id))
    )
  );

CREATE POLICY qc018_settings_update_scope ON public.intelligence_review_settings
  AS RESTRICTIVE FOR UPDATE TO authenticated
  USING (
    EXISTS (SELECT 1 FROM public.users actor WHERE actor.id=auth.uid()
      AND actor.company_id=intelligence_review_settings.company_id)
    AND (
      (layer='company' AND user_id IS NULL AND quote_id IS NULL
        AND EXISTS (SELECT 1 FROM public.users actor WHERE actor.id=auth.uid()
          AND actor.company_id=intelligence_review_settings.company_id AND actor.role::text IN ('owner','admin')))
      OR (layer='user' AND user_id=auth.uid() AND quote_id IS NULL)
      OR (layer='project' AND user_id=auth.uid() AND quote_id IS NOT NULL
        AND EXISTS (SELECT 1 FROM public.quotes q WHERE q.id=intelligence_review_settings.quote_id
          AND q.company_id=intelligence_review_settings.company_id))
    )
  )
  WITH CHECK (
    updated_by=auth.uid()
    AND EXISTS (SELECT 1 FROM public.users actor WHERE actor.id=auth.uid()
      AND actor.company_id=intelligence_review_settings.company_id)
    AND (
      (layer='company' AND user_id IS NULL AND quote_id IS NULL
        AND EXISTS (SELECT 1 FROM public.users actor WHERE actor.id=auth.uid()
          AND actor.company_id=intelligence_review_settings.company_id AND actor.role::text IN ('owner','admin')))
      OR (layer='user' AND user_id=auth.uid() AND quote_id IS NULL)
      OR (layer='project' AND user_id=auth.uid() AND quote_id IS NOT NULL
        AND EXISTS (SELECT 1 FROM public.quotes q WHERE q.id=intelligence_review_settings.quote_id
          AND q.company_id=intelligence_review_settings.company_id))
    )
  );

COMMIT;
