import { replacementVisible } from '@/app/lib/quotes/component-replacement.server';
import { redirect } from 'next/navigation';
import { loadQuote, loadQuoteRoofAreas, loadQuoteComponents, loadAllEntriesForQuote, loadAllRoofAreaEntriesForQuote } from '../actions';
import { loadComponentLibrary, loadComponentCollections } from '../../components/actions';
import { QuoteBuilder } from './quote-builder';
import { createSupabaseServerClient } from '@/app/lib/supabase/server';
import { getSignedUrl, getSignedUrls } from '@/app/lib/storage/helpers';
import { BUCKETS } from '@/app/lib/storage/buckets';
import { loadTakeoffMeasurements } from './takeoff/actions';
import { loadCompanyEntitlements } from '@/app/lib/billing/entitlements';
import { loadNativeWorkspaceSource } from '@/app/components/intelligence/NativeWorkspaceSource';

export default async function QuoteBuilderPage({
  params,
}: {
  params: Promise<{ workspaceSlug: string; id: string }>;
}) {
  const { workspaceSlug, id } = await params;
  
  // Check entry mode and redirect away when this page isn't the right one
  // for the quote's mode:
  //   - digital: the takeoff/builder flow lives under /build?step=roof-areas.
  //   - blank:   skips the builder entirely; the customer quote editor is
  //              the master/source for this quote. Anyone arriving here
  //              (typically via the Summary 'Edit Quote' button on an old
  //              link, or a bookmarked URL) gets bounced to the editor.
  const quote = await loadQuote(id);
  if (quote.entry_mode === 'digital') {
    redirect(`/${workspaceSlug}/quotes/${id}/build?step=roof-areas`);
  }
  if (quote.entry_mode === 'blank') {
    redirect(`/${workspaceSlug}/quotes/${id}/blank-build`);
  }
  // Load remaining data for v1 (manual mode). Company defaults + plan file
  // join the parallel batch (owner 2026-10-02: they ran sequentially after
  // it, which was the visible blank gap while opening a quote).
  const supabase = await createSupabaseServerClient();
  const [roofAreas, roofAreaEntries, components, libraryComponents, entries, takeoffData, ent, collections, companyRes, planFileRes, intelligenceSource] = await Promise.all([
    loadQuoteRoofAreas(id),
    loadAllRoofAreaEntriesForQuote(id),
    loadQuoteComponents(id),
    loadComponentLibrary((quote as { component_collection_id?: string | null }).component_collection_id),
    loadAllEntriesForQuote(id),
    loadTakeoffMeasurements(id),
    loadCompanyEntitlements(quote.company_id),
    loadComponentCollections(),
    supabase
      .from('companies')
      .select('default_currency, default_measurement_system, default_trade')
      .eq('id', quote.company_id)
      .single(),
    supabase
      .from('quote_files')
      .select('storage_path, file_name')
      .eq('quote_id', id)
      .eq('file_type', 'plan')
      .order('uploaded_at', { ascending: false })
      .limit(1)
      .maybeSingle(),
    loadNativeWorkspaceSource({quoteId:id,companyId:quote.company_id,workspaceSlug}),
  ]);
  
  console.log('[QuoteBuilderPage] Loaded components:', components.length, components.map(c => c.name));
  
  const company = companyRes.data;
  const companyDefaultCurrency = company?.default_currency || 'NZD';
  const companyMeasurementSystem = (company as { default_measurement_system?: string } | null)?.default_measurement_system || 'metric';
  const companyDefaultTrade = (company as { default_trade?: string } | null)?.default_trade || 'roofing';
  
  const planFile = planFileRes.data;
  
  // QUOTE-DOCUMENTS is private; mint signed URLs at render time.
  let planUrl: string | null = null;
  let planName: string | null = null;
  if (planFile) {
    planUrl = await getSignedUrl(BUCKETS.QUOTE_DOCUMENTS, planFile.storage_path);
    planName = planFile.file_name;
  }
  
  // Load supporting files
  const { data: supportingFilesData } = await supabase
    .from('quote_files')
    .select('id, file_name, file_size, storage_path, uploaded_at')
    .eq('quote_id', id)
    .eq('file_type', 'supporting')
    .order('uploaded_at', { ascending: false });
  
  const supportingPaths = (supportingFilesData || []).map((f) => f.storage_path);
  const supportingSigned = supportingPaths.length > 0
    ? await getSignedUrls(BUCKETS.QUOTE_DOCUMENTS, supportingPaths)
    : [];
  const signedByPath = new Map(supportingSigned.map((s) => [s.path, s.signedUrl]));
  const supportingFiles = (supportingFilesData || []).map((file) => ({
    id: file.id,
    storagePath: file.storage_path,
    fileName: file.file_name,
    fileSize: file.file_size,
    url: signedByPath.get(file.storage_path) ?? '',
    uploadedAt: file.uploaded_at,
  }));

  return (
    <QuoteBuilder
      intelligenceSource={intelligenceSource}
      quote={quote}
      initialRoofAreas={roofAreas}
      initialRoofAreaEntries={roofAreaEntries}
      initialComponents={components}
      componentReplacementEnabled={await replacementVisible(quote.company_id,quote.id)}
      initialEntries={entries}
      libraryComponents={libraryComponents.filter(c => c.is_active !== false)}
      workspaceSlug={workspaceSlug}
      companyDefaultCurrency={companyDefaultCurrency}
      companyMeasurementSystem={companyMeasurementSystem as any}
      companyDefaultTrade={companyDefaultTrade}
      collections={collections}
      planUrl={planUrl}
      planName={planName}
      supportingFiles={supportingFiles}
      takeoffData={takeoffData}
      isOverStorage={ent.isOverStorage}
    />
  );
}
