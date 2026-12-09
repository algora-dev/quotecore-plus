import { getActiveDemoContext } from '@/app/lib/demo/context';
import { requireCompanyContext, createSupabaseServerClient } from '@/app/lib/supabase/server';
import { loadQuote, loadQuoteRoofAreas, loadQuoteComponents, loadAllEntriesForQuote, loadCustomerQuoteLines, loadCustomerQuoteTemplates } from '../../actions';
import { loadQuoteTaxes, loadCompanyTaxes } from '@/app/lib/taxes/actions';
import { loadComponentCollections, loadComponentLibrary } from '../../../components/actions';
import { CustomerQuoteEditor } from './CustomerQuoteEditor';
import { isFreeWorkspaceCompany } from '@/app/lib/billing/free-workspace';
import { getEffectiveCurrency } from '@/app/lib/currency/currencies';
import { NativeWorkspaceSource } from '@/app/components/intelligence/NativeWorkspaceSource';

export default async function CustomerQuoteEditPage({
  params,
}: {
  params: Promise<{ workspaceSlug: string; id: string }>;
}) {
  const { workspaceSlug, id } = await params;
  const profile = await requireCompanyContext();
  const demo = await getActiveDemoContext(profile.company_id);

  const supabase = await createSupabaseServerClient();
  const { data: profileForCatalogs } = await supabase.from('users').select('company_id').single();
  const [quote, roofAreas, components, componentEntries, savedLines, templates, quoteTaxes, companyTaxes, collections, companyComponents, catalogList] = await Promise.all([
    loadQuote(id),
    loadQuoteRoofAreas(id),
    loadQuoteComponents(id),
    loadAllEntriesForQuote(id),
    loadCustomerQuoteLines(id),
    loadCustomerQuoteTemplates(),
    loadQuoteTaxes(id),
    loadCompanyTaxes(),
    loadComponentCollections(),
    loadComponentLibrary(),
    supabase.from('catalogs').select('id, name').eq('company_id', profileForCatalogs?.company_id ?? '').order('name').then(r => r.data ?? []),
  ]);
  
  // Server-derived practice status: a previous quote must remain clearly marked
  // even after the library component is changed or verified.
  let quoteUsesPracticePricing = false;
  if (process.env.NEXT_PUBLIC_PRICING_SETUP_ENABLED === 'true') {
    const { data: practiceRows, error: practiceError } = await supabase.from('quote_components')
      .select('id').eq('quote_id', id).eq('pricing_setup_practice_snapshot', true).limit(1);
    quoteUsesPracticePricing = Boolean(practiceError || practiceRows?.length);
  }

  // Load company default currency
  const { data: company } = await supabase
    .from('companies')
    .select('default_currency')
    .eq('id', quote.company_id)
    .single();
  const companyDefaultCurrency = company?.default_currency || 'NZD';
  // Free Workspace watermark flag (owner 2026-11-03).
  const showWatermark = await isFreeWorkspaceCompany(quote.company_id);
  const effectiveCurrency = getEffectiveCurrency(quote.currency, companyDefaultCurrency);
  
  // Load company logo (if exists)
  let companyLogoUrl: string | null = null;
  if (!quote.cq_company_logo_url) {
    const { data: logoFile } = await supabase
      .from('quote_files')
      .select('storage_path')
      .eq('company_id', quote.company_id)
      .eq('file_type', 'logo')
      .order('uploaded_at', { ascending: false })
      .limit(1)
      .maybeSingle();
    
    if (logoFile) {
      const { data: urlData } = supabase.storage
        .from('company-logos')
        .getPublicUrl(logoFile.storage_path);
      companyLogoUrl = urlData.publicUrl;
    }
  }

  return (
    <>{demo && <div className="border-b border-orange-200 bg-orange-50 px-4 py-3 text-sm font-semibold text-orange-900">DEMO - NOT A REAL QUOTE · Example pricing only. Open the safe customer preview from the guide.</div>}
    {quoteUsesPracticePricing && <div role="alert" className="border-b border-amber-300 bg-amber-50 px-4 py-3 text-sm font-semibold text-amber-950">PRACTICE QUOTE – Contains illustrative, unverified material and labour rates. For internal learning only. Customer sending and acceptance links are blocked. Verify your pricing, then create a new quote to send.</div>}
    <NativeWorkspaceSource quoteId={id} companyId={quote.company_id} workspaceSlug={workspaceSlug}/>
    <CustomerQuoteEditor
      practicePricing={quoteUsesPracticePricing}
      showWatermark={showWatermark}
      quote={quote}
      roofAreas={roofAreas}
      components={components}
      componentEntries={componentEntries}
      savedLines={savedLines}
      templates={templates}
      workspaceSlug={workspaceSlug}
      currency={effectiveCurrency}
      defaultLogoUrl={companyLogoUrl}
      initialTaxes={quoteTaxes}
      companyTaxes={companyTaxes.map((t) => ({
        id: t.id,
        name: t.name,
        rate_percent: Number(t.rate_percent),
      }))}
      taxAudience="quote"
      collections={(collections ?? []).map((c) => ({ id: c.id, name: c.name }))}
      componentLibrary={(companyComponents ?? []).filter(c => c.is_active !== false).map((c) => ({
        id: c.id as string,
        name: c.name as string,
        collection_id: (c.collection_id as string | null) ?? null,
      }))}
      catalogs={catalogList.map((c) => ({ id: c.id, name: c.name }))}
    /></>
  );
}
