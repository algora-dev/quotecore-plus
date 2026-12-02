import Link from 'next/link';
import { headers } from 'next/headers';
import { ownerPilotEnabled } from '@/app/lib/intelligence/owner-pilot/access';
import '@/app/components/ui/v2/qc-tooltip.css';
import '@/app/components/quote-entry/quote-entry.css';
import { requireCompanyContext, createSupabaseServerClient } from '@/app/lib/supabase/server';
import { QuoteDetailsForm } from './QuoteDetailsForm';
import { loadCompanyContext } from '@/app/lib/data/company-context';
import { normalizeMeasurementSystem } from '@/app/lib/types';
import { loadCompanyEntitlements } from '@/app/lib/billing/entitlements';

export default async function NewQuotePage({
  params,
}: {
  params: Promise<{ workspaceSlug: string }>;
}) {
  const { workspaceSlug } = await params;
  const profile = await requireCompanyContext();
  const supabase = await createSupabaseServerClient();

  // Load templates for dropdown
  const { data: templates, error: templatesError } = await supabase
    .from('templates')
    .select('id, name, description')
    .eq('company_id', profile.company_id)
    .eq('is_active', true)
    .order('name');

  // Surface the company's default measurement system so the new-quote form
  // can pre-select the right radio. Normalised so legacy 'imperial' doesn't
  // leak into the UI.
  const { company } = await loadCompanyContext();
  const defaultMeasurementSystem = normalizeMeasurementSystem(company.default_measurement_system);
  const ent = await loadCompanyEntitlements(profile.company_id);
  const monthlyQuoteAtCap = ent.monthlyQuoteUsed >= ent.monthlyQuoteLimit;

  // Phase 8 (Generic Trades): load collections + default trade for the
  // trade/collection pickers. Only needed when the client flag is on, but
  // cheap enough to load always so the server component stays simple.
  const { data: componentCollections } = await supabase
    .from('component_collections')
    .select('id, name, is_bootstrap')
    .eq('company_id', profile.company_id)
    .order('is_bootstrap', { ascending: false }) // bootstrap first
    .order('name', { ascending: true });
  const defaultTrade = (company as { default_trade?: string }).default_trade ?? 'roofing';

  return (
    <div data-qc-ui="v2" className="qce-page">
        <header className="qce-page-header">
          <Link href={`/${workspaceSlug}/quotes`} className="qce-back">← Quotes</Link>
          <h1>Start a quote</h1>
          <p>Your measurements. Your pricing. One place to build the quote.</p>
        </header>

        {ownerPilotEnabled(profile.company_id,(await headers()).get('host')??'') && ['owner','admin'].includes(profile.role) && !('isImpersonating' in profile) && !('isBeingImpersonated' in profile) && <Link href={`/${workspaceSlug}/intelligence?new=1`} className="qce-path mb-4 min-h-0" aria-label="Start with Intelligence"><span className="qce-path-copy"><strong>Start with Intelligence</strong><span>Upload a PDF and describe your roofing scope. Review candidate measurements, materials and knowledge in an isolated test job.</span><small>Open Intelligence →</small></span></Link>}
        <QuoteDetailsForm
          workspaceSlug={workspaceSlug}
          templates={templates || []}
          templatesLoadError={!!templatesError}
          companyId={profile.company_id}
          defaultMeasurementSystem={defaultMeasurementSystem}
          digitalTakeoffAvailable={ent.features.digital_takeoff}
          measurementsImportEnabled={process.env.NEXT_PUBLIC_MEASUREMENT_IMPORT_ENABLED === 'true'}
          monthlyQuoteAtCap={monthlyQuoteAtCap}
          monthlyQuoteUsed={ent.monthlyQuoteUsed}
          monthlyQuoteLimit={ent.monthlyQuoteLimit}
          effectivePlanCode={ent.effectivePlanCode}
          defaultTrade={defaultTrade}
          componentCollections={componentCollections ?? []}
          isOverStorage={ent.isOverStorage}
        />
    </div>
  );
}
