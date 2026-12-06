import 'server-only';
import { headers } from 'next/headers';
import { createSupabaseServerClient } from '@/app/lib/supabase/server';
import { assertComponentCompatibleWithQuote } from '@/app/lib/trades/assertCompatible';
import { isReservedPilotQuote } from '@/app/lib/intelligence/quantities/pilot-takeoff-guard';
import { digest } from '@/app/lib/intelligence/policy/approval';
import { isUuid } from '@/app/lib/smart-assistant/v2/contracts';
import {
  planComponentReplacement,
  ReplacementHeld,
  type ReplacementSnapshot,
} from './component-replacement';
import { supportTrace } from '@/app/lib/intelligence/owner-pilot/diagnostics';
import type { QuoteComponentRow, QuoteComponentEntryRow } from '@/app/lib/types';
async function access() {
  if (
    process.env.QC_INTELLIGENCE_COMPONENT_REPLACE_QUALIFIED !== 'true' ||
    process.env.VERCEL_ENV === 'production'
  )
    throw new ReplacementHeld('Component replacement is not enabled for this workspace.');
  const host = (await headers()).get('host') ?? '';
  const { authorize } = await import('@/app/lib/intelligence/owner-pilot/server');
  return { ...(await authorize(host)), host };
}
export async function replacementVisible(company: string, quote: string) {
  if (
    process.env.QC_INTELLIGENCE_COMPONENT_REPLACE_QUALIFIED !== 'true' ||
    isReservedPilotQuote(quote)
  )
    return false;
  try {
    return (await access()).company === company;
  } catch {
    return false;
  }
}
/** One trusted command boundary, usable from the native UI or an explicitly
 * authorized future Assistant confirmation adapter. No model-generated costs,
 * measurement data, or library snapshots are accepted from the caller. */
export async function replacementCommand(
  quoteId: string,
  componentId: string,
  targetId: string,
  confirmation?: { fingerprint: string; zeroRateApproved: boolean },
) {
  if (![quoteId, componentId, targetId].every(isUuid) || isReservedPilotQuote(quoteId))
    throw new ReplacementHeld('Choose an eligible working draft and component.');
  const a = await access(),
    trace = supportTrace(a.company, a.host, 'native-component-replace');
  const ids = {
    p_company: a.company,
    p_user: a.user,
    p_quote: quoteId,
    p_component: componentId,
    p_target: targetId,
  };
  const client = await createSupabaseServerClient();
  // Independent authenticated ownership/read visibility, not only service role.
  const visible = await client
    .from('quote_components')
    .select('id,quote_id')
    .eq('quote_id', quoteId)
    .eq('id', componentId)
    .maybeSingle();
  const library = await client
    .from('component_library')
    .select('id')
    .eq('company_id', a.company)
    .eq('id', targetId)
    .maybeSingle();
  if (
    visible.error ||
    visible.data?.id !== componentId ||
    library.error ||
    library.data?.id !== targetId
  )
    throw new ReplacementHeld('Component is not available in this workspace.');
  await assertComponentCompatibleWithQuote({
    quoteId,
    componentId: targetId,
    companyId: a.company,
  });
  const result = await a.db.rpc('qc_component_replacement_snapshot', ids);
  if (result.error || !result.data) {
    trace.log('validate', 'error', result.error);
    throw new ReplacementHeld(
      trace.message('Replacement unavailable. Check the draft, library and isolated migration.'),
    );
  }
  const snapshot = result.data as ReplacementSnapshot;
  if (
    snapshot.quote.company_id !== a.company ||
    snapshot.quote.id !== quoteId ||
    snapshot.component.id !== componentId ||
    snapshot.target.id !== targetId
  )
    throw new ReplacementHeld('Replacement scope changed.');
  const fingerprint = digest({ version: 1, actor: a.user, snapshot });
  const plan = planComponentReplacement(snapshot, a.user, new Date().toISOString());
  if (!confirmation) return { kind: 'preview' as const, fingerprint, summary: plan.summary };
  if (confirmation.fingerprint !== fingerprint)
    throw new ReplacementHeld('The quote, measurements or library changed. Preview again.');
  if (plan.summary.zeroRate && confirmation.zeroRateApproved !== true)
    throw new ReplacementHeld('Explicitly confirm the zero material or labour rate.');
  const fresh = await access();
  if (fresh.user !== a.user || fresh.company !== a.company)
    throw new ReplacementHeld('Workspace access changed.');
  trace.log('confirm', 'start');
  const written = await a.db.rpc('qc_replace_component_atomic', {
    ...ids,
    p_expected: snapshot,
    p_fields: plan.fields,
    p_entries: plan.entries,
  });
  if (written.error || written.data !== componentId) {
    trace.log('confirm', 'error', written.error);
    throw new ReplacementHeld(
      trace.message('Replacement could not be verified. Reopen the draft before retrying.'),
    );
  }
  trace.log('confirm', 'ok');
  const [component, entries] = await Promise.all([
    client
      .from('quote_components')
      .select('*')
      .eq('quote_id', quoteId)
      .eq('id', componentId)
      .single(),
    client
      .from('quote_component_entries')
      .select('*')
      .eq('quote_component_id', componentId)
      .order('sort_order'),
  ]);
  if (
    component.error ||
    entries.error ||
    !component.data ||
    !entries.data ||
    component.data.component_library_id !== targetId ||
    Number(component.data.final_quantity) !== plan.fields.final_quantity ||
    Number(component.data.material_cost) !== plan.fields.material_cost ||
    Number(component.data.labour_cost) !== plan.fields.labour_cost ||
    entries.data.length !== plan.entries.length ||
    !entries.data.every(
      (e) =>
        plan.entries.some(
          (p) => p.id === e.id && p.value_after_waste === Number(e.value_after_waste),
        ) &&
        snapshot.entries.some(
          (p) =>
            p.id === e.id &&
            p.raw_value === e.raw_value &&
            p.pitch_degrees === e.pitch_degrees &&
            p.page_id === e.page_id,
        ),
    )
  ) {
    trace.log('readback', 'error');
    throw new ReplacementHeld(
      trace.message(
        'Replacement saved but readback could not be verified. Reopen the draft; do not retry automatically.',
      ),
    );
  }
  if (snapshot.drawings.length) {
    const drawings = await client
      .from('quote_takeoff_measurements')
      .select('*')
      .eq('quote_id', quoteId)
      .in(
        'id',
        snapshot.drawings.map((d) => d.id),
      );
    if (
      drawings.error ||
      drawings.data?.length !== snapshot.drawings.length ||
      !drawings.data.every(
        (d) =>
          d.component_library_id === targetId &&
          snapshot.drawings.some(
            (old) =>
              old.id === d.id &&
              digest({
                points: old.canvas_points,
                value: old.measurement_value,
                unit: old.measurement_unit,
                page: old.page_id,
                area: old.quote_roof_area_id,
                inputs: old.entry_inputs,
              }) ===
                digest({
                  points: d.canvas_points,
                  value: d.measurement_value,
                  unit: d.measurement_unit,
                  page: d.page_id,
                  area: d.quote_roof_area_id,
                  inputs: d.entry_inputs,
                }),
          ),
      )
    ) {
      trace.log('readback', 'error');
      throw new ReplacementHeld(
        trace.message('Drawing readback could not be verified. Reopen the takeoff before editing.'),
      );
    }
  }
  trace.log('readback', 'ok');
  return {
    kind: 'committed' as const,
    component: component.data as QuoteComponentRow,
    entries: entries.data as QuoteComponentEntryRow[],
  };
}
