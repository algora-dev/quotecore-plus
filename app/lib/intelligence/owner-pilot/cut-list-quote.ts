import type {SupabaseClient} from '@supabase/supabase-js';
import {traceComponentCalc, type CalcAudit} from '../../pricing/calcTracer';
import type {SourceMaterialPurchase} from '../../pricing/source-measurement-calculation';
import {retainedSourceCalculation} from '../../pricing/source-measurement-recalc';
import {storageNumber, sumStoredMeasurements} from '../../smart-assistant/v2/storage-number';
import {canonicalJson} from '../policy/approval';
import type {State} from './core';

type Row = Record<string, unknown>;
const object = (value: unknown): Row =>
  value && typeof value === 'object' && !Array.isArray(value) ? value as Row : {};

function coveringOrigin(component: Row, jobId: string) {
  const audit = object(component.calc_audit);
  const origin = object(audit.assistant_measurement_source);
  const entries = audit.sourceMeasurementEntries;
  return origin.kind === 'intelligence' && origin.jobId === jobId && Array.isArray(entries)
    && entries.some(entry => object(object(entry).source_measurement).requirement === 'covering');
}

export function cutListQuotePatch(component: Row, entries: Row[], purchase: SourceMaterialPurchase, input: {
  source?: unknown;
  entries?: ReadonlyArray<{measurement?: unknown}>;
}) {
  const prior = object(component.calc_audit);
  const origin = object(prior.assistant_measurement_source);
  const ordered = [...entries].sort((a, b) => Number(a.sort_order) - Number(b.sort_order));
  const priorCover = object(prior.coverBasis);
  const width = component.measurement_type === 'lineal' ? Number(priorCover.widthMm) : null;
  const strategy = prior.pricingStrategy;
  const sourceMeasure = ordered.map(entry => object(entry.entry_inputs).source_measurement);
  const savedArea = sumStoredMeasurements(ordered.map(entry => Number(entry.value_after_waste)));
  const savedQuantity = storageNumber(width && width > 0 ? savedArea / (width / 1000) : savedArea);
  if (!component.measurement_import_line_id || component.intelligence_takeoff_owned
    || component.is_quantity_overridden || component.is_pitch_overridden || component.is_waste_overridden
    || component.units_per_area_enabled || component.use_custom_pitch
    || origin.kind !== 'intelligence' || origin.sourceHash !== purchase.sourceHash
    || canonicalJson(origin) !== canonicalJson(object(input.source))
    || ordered.some(entry => entry.page_id != null || !entry.id)
    || !input.entries?.length || canonicalJson(sourceMeasure) !== canonicalJson(input.entries.map(entry => entry.measurement))
    || savedQuantity !== Number(component.final_quantity)
    || (width !== null && (!Number.isFinite(width) || width <= 0 || width !== Number(component.cover_width_mm) || Number(priorCover.areaM2) !== savedArea))
    || (width === null && (component.measurement_type !== 'area' || prior.coverBasis != null))
    || !['per_unit', 'per_pack_length'].includes(String(strategy))) {
    throw Error('The existing covering has different or edited measurements or pricing settings. Review that line in Quote Builder before applying this cut list.');
  }
  const retained = retainedSourceCalculation(component, ordered, width, purchase);
  if (!retained || retained.labourQuantity === undefined) throw Error('The existing covering has no retained source measurements.');
  if (object(prior.materialPurchase).receiptFingerprint === purchase.receiptFingerprint) return null;

  const area = sumStoredMeasurements(retained.calculated.map(entry => entry.afterWaste));
  const totalQuantity = width === null ? area : area / (width / 1000);
  const audit = traceComponentCalc({
    componentName: String(component.name), measurementType: String(component.measurement_type),
    entries: retained.calculated, totalQuantity, labourQuantity: retained.labourQuantity,
    materialRate: Number(component.material_rate ?? 0), labourRate: Number(component.labour_rate ?? 0),
    pricingStrategy: strategy as 'per_unit' | 'per_pack_length',
    packPrice: prior.packPrice == null ? null : Number(prior.packPrice),
    packSize: prior.packSize == null ? null : Number(prior.packSize), packCoverageM2: null,
    wasteType: 'none', wastePercent: 0, wasteFixed: 0, pitchType: 'none', pitchDegrees: 0,
    existingOverrides: (prior.overrides ?? []) as CalcAudit['overrides'],
    source: 'recalc', ...(width === null ? {} : {coverBasis: {areaM2: area, widthMm: width}}),
  });
  if (audit.packDataMissing || ![totalQuantity, audit.materialCost, audit.labourCost].every(Number.isFinite))
    throw Error('The saved covering rates or pack pricing need review in Quote Builder.');
  return {
    fields: {
      waste_type: 'none' as const, waste_percent: 0, waste_fixed: 0,
      final_quantity: storageNumber(totalQuantity), priced_quantity: audit.pricedQuantity,
      material_cost: storageNumber(audit.materialCost), labour_cost: storageNumber(audit.labourCost),
      calc_audit: {...audit, sourceMeasurementVersion: retained.sourceMeasurementVersion,
        sourceMeasurementEntries: retained.sourceMeasurementEntries, assistant_measurement_source: origin,
        requiredUnits: component.required_units ?? null, materialPurchase: purchase},
    },
    entries: retained.calculated.map((entry, i) => ({
      id: ordered[i].id, value_after_waste: entry.afterWaste, entry_inputs: entry.entryInputs,
    })),
  };
}

/** Only the already-imported covering from this job can receive a stock update. */
export async function saveLinkedCutList(db: SupabaseClient, scope: {
  company_id: string; user_id: string; job_id: string;
}, revision: number, state: State, componentId: string, purchase: SourceMaterialPurchase,
input: Parameters<typeof cutListQuotePatch>[3] | undefined, canEdit: boolean) {
  const link = await db.from('intelligence_native_workspaces').select('quote_id').match(scope).maybeSingle();
  if (link.error) throw Error('Could not check the linked draft before saving the cut list.');
  if (!link.data?.quote_id) return null;
  const quoteId = String(link.data.quote_id);
  const components = await db.from('quote_components').select('*').eq('quote_id', quoteId).eq('component_library_id', componentId);
  if (components.error) throw Error('Could not check the linked covering before saving the cut list.');
  const matches = (components.data ?? []).filter(component => coveringOrigin(component, scope.job_id));
  if (!matches.length) return null;
  if (!canEdit || !input || matches.length !== 1)
    throw Error('Applying the cut list requires edit access to a single matching covering in the linked draft.');
  const component = matches[0];
  const entries = await db.from('quote_component_entries').select('*').eq('quote_component_id', component.id).order('sort_order').order('id');
  if (entries.error) throw Error('Could not read the saved covering measurements.');
  const beforeEntries = entries.data ?? [];
  const patch = cutListQuotePatch(component, beforeEntries, purchase, input);
  if (!patch) return null;

  const {data, error} = await db.rpc('qc_apply_intelligence_cut_list', {
    p_company: scope.company_id, p_user: scope.user_id, p_job: scope.job_id, p_revision: revision,
    p_quote: quoteId, p_state: state,
    p_patch: {...patch, before_component: component, before_entries: beforeEntries},
  }).single();
  if (error?.code === '40001') throw Error('The linked draft or job changed. Reopen it before applying this cut list.');
  if (error || !data) throw Error('Could not save the cut list to the linked draft. The existing covering was preserved.');
  return data as {id: string; revision: number; state: State; updated_at: string};
}
