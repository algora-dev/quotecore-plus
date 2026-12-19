import { canEnterChapter } from '@/app/lib/demo/guide';
import { requireCompanyContext, createSupabaseServerClient } from '@/app/lib/supabase/server';
import { createAdminClient } from '@/app/lib/supabase/admin';
import { getSignedUrl } from '@/app/lib/storage/helpers';
import { BUCKETS } from '@/app/lib/storage/buckets';
import { TakeoffPage } from './TakeoffPage';
import { loadTakeoffHydrationData } from './actions';
import { notFound, redirect } from 'next/navigation';
import { isReservedPilotQuote } from '@/app/lib/intelligence/quantities/pilot-takeoff-guard';
import { loadCompanyEntitlements } from '@/app/lib/billing/entitlements';
import { companyHasAiCalibration } from '@/app/lib/takeoff/calibrationFlag';
import { companyHasTakeoffTouch } from '@/app/lib/takeoff/takeoffTouchFlag';
import { getActiveDemoContext } from '@/app/lib/demo/context';
import { DemoFeatureGate } from '@/app/components/demo/DemoFeatureGate';

export default async function Page({
  params,
  searchParams,
}: {
  params: Promise<{ workspaceSlug: string; id: string }>;
  searchParams: Promise<{ planFile?: string | string[] }>;
}) {
  const { workspaceSlug, id: quoteId } = await params;
  const profile = await requireCompanyContext();
  const demoContext = await getActiveDemoContext(profile.company_id);
  if (demoContext && (!canEnterChapter(demoContext.tutorialState, 'takeoff') || demoContext.tutorialState.guided_takeoff_job_id !== quoteId)) {
    return <DemoFeatureGate title="Try Digital Takeoff" description="Digital Takeoff is available through the guided demo. We’ll use the prepared fictional roof plan so you can experience the full workflow without setting anything up." chapter="takeoff" workspaceSlug={workspaceSlug} href={`/${workspaceSlug}/quotes`} secondaryHref="https://quote-core.com/free-roof-takeoff" secondaryLabel="Measure your own plan in the Free Takeoff Tool" />;
  }
  const supabase = await createSupabaseServerClient();

  // Load quote
  const { data: quote, error: quoteError } = await supabase
    .from('quotes')
    .select('*')
    .eq('id', quoteId)
    .eq('company_id', profile.company_id)
    .single();

  if (quoteError || !quote) {
    notFound();
  }

  if (isReservedPilotQuote(quoteId)) redirect(`/${workspaceSlug}/quotes/${quoteId}/intelligence-review`);

  const ent = await loadCompanyEntitlements(profile.company_id);
  const isOverStorage = ent.isOverStorage;

  // P2 AI-assisted calibration: per-company flag (defaults false until the P4 migration).
  const aiCalibrationEnabled = !demoContext && await companyHasAiCalibration(profile.company_id);

  // M2: mobile takeoff touch workspace dark-launch flag (patch_051 pattern).
  // Demo (2026-10-07): the demo rides the SAME touch experience as flagged
  // accounts. A fresh demo company has no takeoff_touch row, which served the
  // desktop canvas to phones. Demo forces the flag on; the auto view-mode
  // heuristic still resolves desktop for pointer-fine visitors.
  const takeoffTouchEnabled = !!demoContext || (await companyHasTakeoffTouch(profile.company_id));

  // M2 §3.4/L08: compact required-notice lines for the touch top strip. The
  // full banners in layout.tsx remain untouched; the touch shell surfaces the
  // same required facts compactly while immersive.
  const takeoffCompactNotices: string[] = demoContext ? ['PREPARED MEASURED PLAN · Already measured for you · Example prices only'] : [];
  if (isOverStorage) takeoffCompactNotices.push('Storage limit reached');
  if ('isBeingImpersonated' in profile && profile.isBeingImpersonated) {
    takeoffCompactNotices.push('Impersonation active');
  }

  // AI Takeoff: load company trade + kill switch for the AI Assist button.
  const { data: companyRow } = await supabase
    .from('companies')
    .select('default_trade')
    .eq('id', profile.company_id)
    .single();
  const aiTakeoffEnabled = process.env.AI_TAKEOFF_ENABLED === 'true';
  const isRoofingCompany = companyRow?.default_trade === 'roofing';
  // Demo lands pre-measured (owner 2026-10-04): the staged scan walkthrough is
  // gone and a fresh Scan would replace the seeded entries - no AI button.
  const aiTakeoffAvailable = !demoContext && aiTakeoffEnabled && isRoofingCompany;

  // AI Assist points: fetch current usage for UI display.
  // Privileged RPCs (service-role only after the 20261013110000 hardening).
  const admin = createAdminClient();
  let aiAssistPoints: { used: number; limit: number; remaining: number; isBlocked: boolean } | null = null;
  if (aiTakeoffAvailable && !demoContext) {
    const { data: pointsData } = await admin
      .rpc('get_ai_assist_points_status', { p_company_id: profile.company_id });
    if (pointsData) {
      const rows = pointsData as { used: number; point_limit: number | null; remaining: number; is_blocked: boolean }[];
      const p = rows[0];
      if (p) {
        aiAssistPoints = {
          used: p.used,
          limit: p.point_limit ?? 0,
          remaining: p.remaining,
          isBlocked: p.is_blocked,
        };
      }
    }
  }

  // AI Takeoff: lazily seed the 6 system placeholder components (Hip, Valley,
  // Ridge, Barge, Spouting, Roof Area) before the component fetch. Idempotent -
  // early-returns if already seeded. Awaited so the rows are guaranteed present.
  if (aiTakeoffAvailable) {
    await admin.rpc('ensure_ai_system_components', { p_company_id: profile.company_id });
  }

  // Native pages without an explicit path use the earliest plan. Intelligence
  // supplies a specific retained image. Never swap a different drawing under
  // an existing page's calibration or annotations.
  const requestedId = (await searchParams).planFile;
  if (requestedId !== undefined && (typeof requestedId !== 'string' || !/^[a-f0-9-]{36}$/i.test(requestedId))) notFound();
  const plans = () => supabase.from('quote_files')
    .select('id, storage_path, mime_type')
    .eq('company_id', profile.company_id)
    .eq('quote_id', quoteId)
    .eq('file_type', 'plan');
  const { data: firstPlan } = await plans().order('uploaded_at', { ascending: true }).limit(1).maybeSingle();
  let planFile = firstPlan;
  if (requestedId) {
    const { data: requested } = await plans().eq('id', requestedId).eq('mime_type', 'image/png').maybeSingle();
    if (!requested || !requested.storage_path.startsWith(`${profile.company_id}/${quoteId}/intelligence-plan-p`)) notFound();
    const { data: pages, error } = await supabase.from('takeoff_pages')
      .select('image_storage_path').eq('quote_id', quoteId).order('page_order').limit(2);
    const firstPath = pages?.[0]?.image_storage_path ?? firstPlan?.storage_path;
    if (error || !pages || pages.length > 1 || (pages.length === 1 && firstPath !== requested.storage_path)) {
      return (
        <section className="mx-auto max-w-xl px-4 py-16">
          <h2 className="text-base font-semibold text-slate-900">Review the existing takeoff</h2>
          <p className="mt-2 text-sm text-slate-500">This Job Space has an existing plan or multiple pages. Open its takeoff to review the saved measurements before changing drawings.</p>
          <a href={`/${workspaceSlug}/quotes/${quoteId}/takeoff`} className="qc-button mt-5" data-qc-variant="primary">Open existing takeoff</a>
        </section>
      );
    }
    planFile = requested;
  }

  if (!planFile) {
    // Recovery state (bug 2026-09-21): the quote exists but its plan file
    // record is missing - the measure-first creation chain (create quote ->
    // storage.move -> saveFileMetadata) was interrupted before committing.
    // Returning 404 here left these quotes permanently unreachable.
    return (
      <div className="mx-auto max-w-xl px-4 py-16">
        <div className="rounded-xl border border-dashed border-slate-200 px-6 py-12 text-center">
          <h2 className="text-base font-semibold text-slate-900">No plan attached yet</h2>
          <p className="mt-2 text-sm text-slate-500">
            This job was created but its plan file did not finish attaching. Open
            the quote and upload the plan to start measuring.
          </p>
          <a
            href={`/${workspaceSlug}/quotes/${quoteId}`}
            className="qc-button mt-5"
            data-qc-variant="primary"
          >
            Open quote
          </a>
        </div>
      </div>
    );
  }

  // Load components from component library (includes is_system rows so
  // TakeoffWorkstation can render AI placeholder groups; the manual
  // add-component selector filters them out client-side).
  // Active filter: only active components are available for new selection.
  // System rows are always included (AI takeoff placeholders, not customer-facing).
  const { data: components } = await supabase
    .from('component_library')
    .select('id, name, measurement_type, collection_id, is_system, is_active, quantity_display, cover_width_mm')
    .eq('company_id', profile.company_id)
    .or('is_active.eq.true,is_system.eq.true')
    .order('name');

  // Named component libraries
  const { data: collectionsRaw } = await supabase
    .from('component_collections')
    .select('id, name')
    .eq('company_id', profile.company_id)
    .order('name');
  const collections = collectionsRaw ?? [];

  // Batch 4: unified entry - always load everything, no mode branching.
  const planUrl = await getSignedUrl(BUCKETS.QUOTE_DOCUMENTS, planFile.storage_path);
  const hydrationData = await loadTakeoffHydrationData(quoteId);

  // Load ALL roof areas for the area switcher
  const { data: allAreasRaw } = await supabase
    .from('quote_roof_areas')
    .select('id, label, calc_pitch_degrees, final_value_sqm')
    .eq('quote_id', quoteId)
    .order('sort_order', { ascending: true });
  const allRoofAreas = (allAreasRaw ?? []).map(a => ({
    id: a.id,
    label: a.label,
    pitch: a.calc_pitch_degrees ?? 0,
    area: a.final_value_sqm ?? 0,
  }));

  // For backward compat: pass existingRoofAreas so the hydration logic
  // (isExistingAreaMode etc.) still works for saved quotes.
  const existingRoofAreas = allRoofAreas.map(a => ({ id: a.id, label: a.label }));

  return (
    <TakeoffPage
      demoFinishHref={demoContext ? `/${workspaceSlug}/demo-guide/finish` : undefined}
      workspaceSlug={workspaceSlug}
      quoteId={quoteId}
      quote={quote}
      planUrl={planUrl}
      initialPlanPath={requestedId ? planFile.storage_path : undefined}
      components={components || []}
      collections={collections}
      hydrationData={hydrationData}
      initialRoofAreaId={hydrationData?.pages.find(page=>page.imagePath===planFile.storage_path)?.intelligenceRoofAreaId}
      existingRoofAreas={existingRoofAreas}
      isOverStorage={isOverStorage}
      allRoofAreas={allRoofAreas}
      aiTakeoffAvailable={aiTakeoffAvailable}
      aiAssistPoints={aiAssistPoints}
      customUsageBilling={ent.billingModel === 'custom_setup'}
      aiCalibrationEnabled={aiCalibrationEnabled}
      takeoffTouchEnabled={takeoffTouchEnabled}
      takeoffCompactNotices={takeoffCompactNotices}
    />
  );
}
