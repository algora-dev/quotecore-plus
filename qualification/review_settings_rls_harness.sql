-- Run only in a new disposable empty PostgreSQL database with a superuser.
-- Existing bootstrap intentionally fails if the supplied database is populated.
\set ON_ERROR_STOP 1
\ir ../tests/intelligence/reviewed-roof-handoff-db/bootstrap.sql
\ir review_settings_test_setup.sql
\ir ../backend/supabase/migrations/20261129200000_intelligence_pilot.sql
\ir review_settings_rls.sql
\ir review_settings_rls_assertions.sql
