-- MANUAL isolated rollback, operator-approved only. Not a migration.
-- Disable QC_INTELLIGENCE_BIP_NATIVE_APPROVAL_QUALIFIED, stop all pilot requests,
-- back up and verify the database. This removes private configuration approvals;
-- the older stage/preparation and ordinary native data are retained.
begin;
revoke execute on function public.approve_bip_native_configuration(jsonb,jsonb,text) from service_role;
lock table public.intelligence_owner_jobs in access exclusive mode;
lock table public.intelligence_bip_native_stages in access exclusive mode;
lock table public.intelligence_bip_native_configuration_approvals in access exclusive mode;
drop function public.approve_bip_native_configuration(jsonb,jsonb,text);
drop table public.intelligence_bip_native_configuration_approvals;
commit;
-- If also rolling back the older stage migration, run its manual rollback AFTER this one.
