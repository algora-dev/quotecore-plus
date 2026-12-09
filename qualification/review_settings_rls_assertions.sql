-- Transactional assertions after the original source schema + proposed policies.
\set ON_ERROR_STOP 1
BEGIN;
-- The source migration does not grant service_role explicitly; hosted Supabase
-- commonly supplies defaults. Make only that harness privilege explicit here.
GRANT SELECT,INSERT,UPDATE ON public.intelligence_review_settings TO service_role;

SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claim.sub','22222222-2222-2222-2222-222222222222',true);
-- Owner creates a company default.
INSERT INTO public.intelligence_review_settings(id,company_id,layer,revision,rescan_policy,updated_by)
 VALUES('a0000000-0000-4000-a000-000000000001','11111111-1111-1111-1111-111111111111','company',1,'{"limitPercent":1}','22222222-2222-2222-2222-222222222222');

SELECT set_config('request.jwt.claim.sub','44444444-4444-4444-4444-444444444444',true);
-- Member reads the company default and creates own personal/project overrides.
DO $$BEGIN IF (SELECT count(*) FROM public.intelligence_review_settings)<>1 THEN RAISE EXCEPTION 'member company read'; END IF; END$$;
INSERT INTO public.intelligence_review_settings(id,company_id,layer,user_id,quote_id,revision,rescan_policy,updated_by) VALUES
 ('a0000000-0000-4000-a000-000000000002','11111111-1111-1111-1111-111111111111','user','44444444-4444-4444-4444-444444444444',NULL,1,'{"limitPercent":1}','44444444-4444-4444-4444-444444444444'),
 ('a0000000-0000-4000-a000-000000000003','11111111-1111-1111-1111-111111111111','project','44444444-4444-4444-4444-444444444444','66666666-6666-6666-6666-666666666666',1,'{"limitPercent":0}','44444444-4444-4444-4444-444444444444');
DO $$DECLARE changed integer; BEGIN
 UPDATE public.intelligence_review_settings SET revision=2 WHERE id='a0000000-0000-4000-a000-000000000002';
 GET DIAGNOSTICS changed=ROW_COUNT;IF changed<>1 THEN RAISE EXCEPTION 'own user update denied'; END IF;
 UPDATE public.intelligence_review_settings SET revision=2,updated_by=auth.uid() WHERE layer='company';
 GET DIAGNOSTICS changed=ROW_COUNT;IF changed<>0 THEN RAISE EXCEPTION 'member edited company defaults'; END IF;
END$$;

-- Every inner block must fail at RLS, not a missing FK or uniqueness constraint.
DO $$BEGIN
 BEGIN
  INSERT INTO public.intelligence_review_settings(company_id,layer,user_id,revision,rescan_policy,updated_by)
   VALUES('11111111-1111-1111-1111-111111111111','user','55555555-5555-5555-5555-555555555555',1,'{}',auth.uid());
  RAISE EXCEPTION 'forged other-user setting accepted';
 EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 BEGIN
  INSERT INTO public.intelligence_review_settings(company_id,layer,user_id,quote_id,revision,rescan_policy,updated_by)
   VALUES('11111111-1111-1111-1111-111111111111','project',auth.uid(),'77777777-7777-7777-7777-777777777777',1,'{}',auth.uid());
  RAISE EXCEPTION 'foreign-company quote accepted';
 EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 BEGIN
  INSERT INTO public.intelligence_review_settings(company_id,layer,user_id,revision,rescan_policy,updated_by)
   VALUES('99999999-9999-9999-9999-999999999999','user',auth.uid(),1,'{}',auth.uid());
  RAISE EXCEPTION 'foreign-company setting accepted';
 EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 BEGIN
  UPDATE public.intelligence_review_settings SET updated_by='55555555-5555-5555-5555-555555555555'
   WHERE id='a0000000-0000-4000-a000-000000000002';
  RAISE EXCEPTION 'forged updated_by accepted';
 EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 BEGIN
  UPDATE public.intelligence_review_settings SET user_id='55555555-5555-5555-5555-555555555555'
   WHERE id='a0000000-0000-4000-a000-000000000002';
  RAISE EXCEPTION 'personal row reassigned to another user';
 EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 BEGIN
  UPDATE public.intelligence_review_settings SET quote_id='77777777-7777-7777-7777-777777777777'
   WHERE id='a0000000-0000-4000-a000-000000000003';
  RAISE EXCEPTION 'project moved to foreign company quote';
 EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 BEGIN
  INSERT INTO public.intelligence_review_settings(company_id,layer,revision,rescan_policy,updated_by)
   VALUES('11111111-1111-1111-1111-111111111111','company',1,'{}',auth.uid());
  RAISE EXCEPTION 'member inserted company default';
 EXCEPTION WHEN insufficient_privilege THEN NULL; END;
END$$;

SELECT set_config('request.jwt.claim.sub','55555555-5555-5555-5555-555555555555',true);
DO $$DECLARE changed integer; BEGIN
 IF (SELECT count(*) FROM public.intelligence_review_settings)<>1 THEN RAISE EXCEPTION 'another member saw personal/project rows'; END IF;
 UPDATE public.intelligence_review_settings SET revision=8,updated_by=auth.uid() WHERE layer<>'company';
 GET DIAGNOSTICS changed=ROW_COUNT;IF changed<>0 THEN RAISE EXCEPTION 'another member edited private rows'; END IF;
END$$;

SELECT set_config('request.jwt.claim.sub','33333333-3333-3333-3333-333333333333',true);
DO $$DECLARE changed integer; BEGIN
 UPDATE public.intelligence_review_settings SET revision=3,updated_by=auth.uid() WHERE layer='company';
 GET DIAGNOSTICS changed=ROW_COUNT;IF changed<>1 THEN RAISE EXCEPTION 'admin company update denied'; END IF;
 IF (SELECT count(*) FROM public.intelligence_review_settings)<>1 THEN RAISE EXCEPTION 'admin inherited private-user settings'; END IF;
END$$;

SELECT set_config('request.jwt.claim.sub','88888888-8888-8888-8888-888888888888',true);
DO $$BEGIN IF EXISTS(SELECT 1 FROM public.intelligence_review_settings) THEN RAISE EXCEPTION 'foreign tenant read'; END IF; END$$;

RESET ROLE;
SET LOCAL ROLE service_role;
DO $$DECLARE changed integer; BEGIN
 IF (SELECT count(*) FROM public.intelligence_review_settings)<>3 THEN RAISE EXCEPTION 'native service role lost read access'; END IF;
 UPDATE public.intelligence_review_settings SET revision=4 WHERE id='a0000000-0000-4000-a000-000000000002';
 GET DIAGNOSTICS changed=ROW_COUNT;IF changed<>1 THEN RAISE EXCEPTION 'native service role lost update access'; END IF;
END$$;
RESET ROLE;
SET LOCAL ROLE anon;
DO $$BEGIN
 BEGIN
  PERFORM 1 FROM public.intelligence_review_settings;
  RAISE EXCEPTION 'anonymous settings read accepted';
 EXCEPTION WHEN insufficient_privilege THEN NULL; END;
END$$;
RESET ROLE;
ROLLBACK;
\echo QC018 review-settings RLS assertions passed; test rows rolled back.
