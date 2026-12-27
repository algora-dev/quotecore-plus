import type {SupabaseClient} from '@supabase/supabase-js';
import {traceComponentCalc, type CalcAudit} from '../../pricing/calcTracer';
import {measuredAllowance, type MeasuredAllowance, type SourceMaterialPurchase} from '../../pricing/source-measurement-calculation';
import {retainedSourceCalculation} from '../../pricing/source-measurement-recalc';
import {storageNumber, sumStoredMeasurements} from '../../smart-assistant/v2/storage-number';
import {canonicalJson, digest} from '../policy/approval';
import {captureActiveSource, currentSourceHash} from './job-sources';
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

type CoveringInput = {
  source?: unknown;
  entries?: ReadonlyArray<{measurement?: unknown}>;
};

/** A null purchase restores the native measured basis on the same line. */
export function cutListQuotePatch(component: Row, entries: Row[], purchase: SourceMaterialPurchase | null,
  input: CoveringInput, legacyAllowance?: MeasuredAllowance) {
  const prior = object(component.calc_audit);
  const origin = object(prior.assistant_measurement_source);
  const ordered = [...entries].sort((a, b) => Number(a.sort_order) - Number(b.sort_order));
  const priorCover = object(prior.coverBasis);
  const width = component.measurement_type === 'lineal' ? Number(priorCover.widthMm) : null;
  const strategy = prior.pricingStrategy;
  const sourceMeasure = ordered.map(entry => object(entry.entry_inputs).source_measurement);
  const previous = prior.materialPurchase as SourceMaterialPurchase | undefined;
  const savedArea = sumStoredMeasurements(ordered.map(entry => Number(entry.value_after_waste)));
  const savedQuantity = storageNumber(width && width > 0 ? savedArea / (width / 1000) : savedArea);
  if (!component.measurement_import_line_id || component.intelligence_takeoff_owned
    || component.is_quantity_overridden || component.is_pitch_overridden || component.is_waste_overridden
    || component.units_per_area_enabled || component.use_custom_pitch
    || origin.kind !== 'intelligence' || !origin.jobId || !origin.sourceHash || !origin.sourceFingerprint
    || (purchase && origin.sourceHash !== purchase.sourceHash)
    || (previous && (origin.sourceHash !== previous.sourceHash || component.waste_type !== 'none'
      || Number(component.waste_percent) !== 0 || Number(component.waste_fixed) !== 0))
    || sourceMeasure.some(m => object(m).requirement !== 'covering' || object(m).sourceHash !== origin.sourceHash
      || object(m).sourceFingerprint !== origin.sourceFingerprint)
    || canonicalJson(origin) !== canonicalJson(object(input.source))
    || ordered.some(entry => entry.page_id != null || !entry.id || entry.is_combined || entry.combined_from != null)
    || new Set(ordered.map(entry => entry.id)).size !== ordered.length
    || !input.entries?.length || canonicalJson(sourceMeasure) !== canonicalJson(input.entries.map(entry => entry.measurement))
    || savedQuantity !== Number(component.final_quantity)
    || (width !== null && (!Number.isFinite(width) || width <= 0 || width !== Number(component.cover_width_mm) || Number(priorCover.areaM2) !== savedArea))
    || (width === null && (component.measurement_type !== 'area' || prior.coverBasis != null))
    || (component.cover_width_mm != null && [purchase, previous].some(p => p && p.effectiveCoverMm !== Number(component.cover_width_mm)))
    || [component.material_rate, component.labour_rate].some(rate => rate == null || !Number.isFinite(Number(rate)) || Number(rate) < 0)
    || !['per_unit', 'per_pack_length'].includes(String(strategy))) {
    throw Error('The existing covering has different or edited measurements or pricing settings. Review that line in Quote Builder before changing sheet pricing.');
  }
  const retained = retainedSourceCalculation(component, ordered, width, purchase, legacyAllowance);
  if (!retained?.allowance || retained.labourQuantity === undefined) throw Error('The existing covering has no retained source measurements.');
  if (!previous && !purchase) return null;
  if (previous && purchase && previous.receiptFingerprint === purchase.receiptFingerprint) {
    if (canonicalJson(previous) !== canonicalJson(purchase)) throw Error('The saved sheet receipt changed. Review the linked covering in Quote Builder.');
    return null;
  }

  const allowance = purchase ? measuredAllowance('none', 0, 0) : retained.allowance;
  const area = sumStoredMeasurements(retained.calculated.map(entry => entry.afterWaste));
  const totalQuantity = width === null ? area : area / (width / 1000);
  const audit = traceComponentCalc({
    componentName: String(component.name), measurementType: String(component.measurement_type),
    entries: retained.calculated, totalQuantity, labourQuantity: retained.labourQuantity,
    materialRate: Number(component.material_rate ?? 0), labourRate: Number(component.labour_rate ?? 0),
    pricingStrategy: strategy as 'per_unit' | 'per_pack_length',
    packPrice: prior.packPrice == null ? null : Number(prior.packPrice),
    packSize: prior.packSize == null ? null : Number(prior.packSize), packCoverageM2: null,
    wasteType: allowance.waste_type, wastePercent: allowance.waste_percent, wasteFixed: allowance.waste_fixed,
    pitchType: 'none', pitchDegrees: 0,
    existingOverrides: (prior.overrides ?? []) as CalcAudit['overrides'],
    source: 'recalc', ...(width === null ? {} : {coverBasis: {areaM2: area, widthMm: width}}),
  });
  if (audit.packDataMissing || ![totalQuantity, audit.materialCost, audit.labourCost].every(Number.isFinite))
    throw Error('The saved covering rates or pack pricing need review in Quote Builder.');
  return {
    fields: {
      ...allowance,
      final_quantity: storageNumber(totalQuantity), priced_quantity: audit.pricedQuantity,
      material_cost: storageNumber(audit.materialCost), labour_cost: storageNumber(audit.labourCost),
      calc_audit: {...audit, sourceMeasurementVersion: retained.sourceMeasurementVersion,
        sourceMeasurementEntries: retained.sourceMeasurementEntries, assistant_measurement_source: origin,
        requiredUnits: component.required_units ?? null, ...(purchase ? {materialPurchase: purchase} : {})},
    },
    entries: retained.calculated.map((entry, i) => ({
      id: ordered[i].id, value_after_waste: entry.afterWaste, entry_inputs: entry.entryInputs,
    })),
  };
}

type Scope = {company_id: string; user_id: string; job_id: string};
type StockChange = {
  componentId?: string;
  purchase: SourceMaterialPurchase | null;
  previous?: SourceMaterialPurchase;
  input: () => CoveringInput | undefined;
  editRevision: () => Promise<number | null>;
};

/** Older purchases predate the allowance snapshot. The original reviewed
 * import identifies the exact library revision, even after a rate-only edit.
 * Never infer its defaults from a changed product or from the stock zeros. */
async function legacyDefaults(db: SupabaseClient, scope: Scope, component: Row) {
  const audit = object(component.calc_audit);
  const first = Array.isArray(audit.sourceMeasurementEntries) ? audit.sourceMeasurementEntries[0] : null;
  if (!audit.materialPurchase || object(object(first).native_material_purchase).measuredAllowance !== undefined) return;
  const origin = object(audit.assistant_measurement_source);
  const [line, product] = await Promise.all([
    db.from('quote_measurement_import_lines').select('source_excerpt').match({
      id: component.measurement_import_line_id, component_id: component.id,
      company_id: scope.company_id, user_id: scope.user_id, status: 'imported',
    }).maybeSingle(),
    db.from('component_library').select('*').match({id: component.component_library_id, company_id: scope.company_id}).maybeSingle(),
  ]);
  const library = product.data;
  const revision = library && digest(library);
  const prefix = `Candidate ${origin.sourceHash}; measurement ${origin.sourceFingerprint}; covering; component ${revision}; review `;
  const excerpt = line.data?.source_excerpt;
  if (line.error || product.error || !library || typeof excerpt !== 'string' || !excerpt.startsWith(prefix)
    || !/^[a-f0-9]{64}$/.test(excerpt.slice(prefix.length))) {
    throw Error('This earlier cut list has no verified original allowance. Open the linked covering in Quote Builder and review the product and waste settings.');
  }
  return {library, excerpt, allowance: measuredAllowance(library.default_waste_type ?? 'none',
    library.default_waste_percent ?? 0, library.default_waste_fixed ?? 0)};
}

/** Only a genuinely unlinked job may fall back to a job-only save. Even a
 * no-op on an existing line must commit under the same draft and job locks. */
export async function saveLinkedCutList(db: SupabaseClient, scope: Scope, revision: number, state: State, change: StockChange) {
  if (state.archivedAt) throw Error('Restore this job before changing sheet pricing.');
  const link = await db.from('intelligence_native_workspaces').select('quote_id').match(scope).maybeSingle();
  if (link.error) throw Error('Could not check the linked draft before saving the cut list.');
  if (!link.data) return null;
  if (!link.data.quote_id) throw Error('The linked draft is unavailable. Reopen Job Space to check the quote.');
  const permissionRevision = await change.editRevision();
  if (permissionRevision === null) throw Error('Changing sheet pricing requires permission to edit draft quotes and components.');
  const {componentId, purchase, previous} = change;
  const input = change.input();
  const sourceHash = currentSourceHash(state);
  if (!input || !componentId || !sourceHash || object(input.source).sourceHash !== sourceHash || object(input.source).jobId !== scope.job_id)
    throw Error('Review the current covering and source measurements in Intelligence before changing sheet pricing.');
  const quoteId = String(link.data.quote_id);
  const quote = await db.from('quotes').select('updated_at').match({
    id: quoteId, company_id: scope.company_id, created_by_user_id: scope.user_id, status: 'draft',
  }).maybeSingle();
  if (quote.error || !quote.data?.updated_at) throw Error('Reopen the linked draft to check its status and ownership.');
  const quoteUpdated = quote.data.updated_at;
  async function commit(next: State, patch: Row) {
    const {data, error} = await db.rpc('qc_sync_intelligence_cut_list', {
      p_company: scope.company_id, p_user: scope.user_id, p_job: scope.job_id, p_revision: revision,
      p_quote: quoteId, p_quote_updated_at: quoteUpdated, p_permission_revision: permissionRevision, p_state: next,
      p_patch: {operation: purchase ? 'apply' : 'clear', component_id: componentId, ...patch},
    }).single();
    if (error?.code === '40001') throw Error('The linked draft, job or Takeoff drawing changed. Reopen them before changing sheet pricing.');
    if (error?.code === '42501') throw Error('Quote editing access changed. Reopen the job and check your permissions.');
    if (error || object(data).id !== scope.job_id || object(data).revision !== revision + 1 || !object(data).state)
      throw Error('Could not confirm the sheet pricing change. Reopen the job and linked covering before trying again.');
    return data as {id: string; revision: number; state: State; updated_at: string};
  }
  const edited = await db.from('takeoff_pages').select('id').eq('quote_id', quoteId)
    .eq('intelligence_import->>sourceHash', sourceHash).eq('intelligence_import->>sourceEdited', 'true').limit(1);
  if (edited.error || !edited.data) throw Error('Could not verify the linked Digital Takeoff drawing.');
  if (edited.data.length) throw Error('This drawing was edited in Digital Takeoff. Review the linked measurements before changing sheet pricing.');
  const components = await db.from('quote_components').select('*').eq('quote_id', quoteId).eq('component_library_id', componentId);
  if (components.error) throw Error('Could not check the linked covering before saving the cut list.');
  const matches = (components.data ?? []).filter(component => coveringOrigin(component, scope.job_id));
  if (components.data?.length === 0 && state.estimatingAgent) {
    const unassigned = await db.from('intelligence_unassigned_measurements').select('*')
      .match({company_id: scope.company_id, job_id: scope.job_id, quote_id: quoteId})
      .eq('entry_inputs->evidence->>requirement', 'covering').maybeSingle();
    const inputs = unassigned.data?.entry_inputs;
    if (!unassigned.error && inputs && !inputs.attachment && inputs.evidence?.sourceHash === sourceHash
      && inputs.evidence.sourceFingerprint === object(input.source).sourceFingerprint) {
      const message = (purchase ? 'Sheet pricing saved for this job.' : 'Measured pricing selected for this job.')
        + ' The covering is unassigned in Quote Builder, so the linked prices are unchanged.';
      const next = captureActiveSource({...state, estimatingAgent: {...state.estimatingAgent, message}});
      return commit(next, {unassigned: unassigned.data});
    }
  }
  if (matches.length !== 1)
    throw Error('Open Quote Builder and check that the linked draft contains one imported covering for this product and job.');
  const component = matches[0];
  const saved = object(component.calc_audit).materialPurchase;
  if (saved && previous && canonicalJson(saved) !== canonicalJson(previous))
    throw Error('The cut lists in Intelligence and Quote Builder differ. Review the linked covering before changing sheet pricing.');
  const entries = await db.from('quote_component_entries').select('*').eq('quote_component_id', component.id).order('sort_order').order('id');
  if (entries.error) throw Error('Could not read the saved covering measurements.');
  const beforeEntries = entries.data ?? [];
  const legacy = await legacyDefaults(db, scope, component);
  const patch = cutListQuotePatch(component, beforeEntries, purchase, input, legacy?.allowance);

  return commit(state, {...patch, before_component: component, before_entries: beforeEntries,
    ...(legacy ? {legacy_library: legacy.library, legacy_excerpt: legacy.excerpt} : {})});
}
