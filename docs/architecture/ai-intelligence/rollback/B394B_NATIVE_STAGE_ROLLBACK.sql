-- MANUAL, isolated-only rollback after explicit operator approval. NOT an automatic migration.
-- First disable QC_INTELLIGENCE_BIP_NATIVE_STAGE_QUALIFIED, stop pilot requests and take a verified backup.
-- Preserve historical BIP preparation receipts; remove only exact unconfirmed stage copies.
begin;
revoke execute on function public.stage_bip_native_review(jsonb) from service_role;
lock table public.intelligence_owner_jobs in access exclusive mode;
lock table public.intelligence_bip_native_stages in access exclusive mode;
do $$
declare r public.intelligence_bip_native_stages;
begin
 for r in select * from public.intelligence_bip_native_stages for update loop
  if exists(select 1 from public.component_library where pricing_setup_draft_id=r.draft_id) or not exists(select 1 from public.pricing_setup_drafts where id=r.draft_id and session_id=r.session_id and company_id=r.company_id and user_id=r.user_id and status='candidate' and confirmed_hash is null and confirmed_at is null and component_id is null) or (select count(*) from public.pricing_setup_drafts where session_id=r.session_id)<>1 then raise exception 'Unexpected candidate state; stop and reconcile without deleting commercial data'; end if;
  delete from public.intelligence_bip_native_stages where session_id=r.session_id;
  delete from public.pricing_setup_sessions where id=r.session_id and company_id=r.company_id and user_id=r.user_id and 'bip-private-native-review-v1'=any(context_types);
  if not found or exists(select 1 from public.pricing_setup_drafts where id=r.draft_id) then raise exception 'Native candidate cleanup not verified'; end if;
 end loop;
 if exists(select 1 from public.pricing_setup_sessions where 'bip-private-native-review-v1'=any(context_types)) then raise exception 'Untracked BIP review session; stop and reconcile'; end if;
end;$$;
drop trigger bip_native_profile_revoke on public.intelligence_owner_jobs;
drop trigger bip_native_guard_component on public.component_library;
drop trigger bip_native_guard_draft on public.pricing_setup_drafts;
drop trigger bip_native_guard_session on public.pricing_setup_sessions;
drop policy bip_native_draft_private on public.pricing_setup_drafts;
drop policy bip_native_session_private on public.pricing_setup_sessions;
drop function public.stage_bip_native_review(jsonb);
drop function public.revoke_bip_native_on_profile_change();
drop function public.guard_bip_native_component();
drop function public.guard_bip_native_candidate();
drop table public.intelligence_bip_native_stages;
commit;
