/** Shared native replacement planner. Measurements remain the authority; no AI,
 * DB, canvas or customer-document writes here. Used by a confirmed server action. */
import {
  applyPitchAndWaste,
  type PitchType,
  type WasteType,
  type PricingStrategy,
} from '../pricing/engine';
import { traceComponentCalc, type CalcAuditOverride } from '../pricing/calcTracer';
import { storageNumber, sumStoredMeasurements } from '../smart-assistant/v2/storage-number';
import { convertLinearToMetric, convertAreaFt2ToMetric } from '../measurements/conversions';
type Row = Record<string, any>;
export type ReplacementSnapshot = {
  quote: Row;
  component: Row;
  source: Row;
  target: Row;
  entries: Row[];
  drawings: Row[];
  related: Row[];
  session: Row | null;
  presentation: boolean;
  shared: boolean;
  collection: Row;
  sourceCollection: Row | null;
  drawingConflict: boolean;
  companyCurrency: string;
};
const simple = ['area', 'irregular_area', 'lineal', 'linear', 'multi_lineal', 'curved_line'];
const types = ['none', 'rafter', 'valley_hip'];
const waste = ['none', 'percent', 'fixed'];
const strategies = ['per_unit', 'per_pack_length', 'per_pack_area', 'per_pack_coverage'];
export class ReplacementHeld extends Error {}
const requireThat = (ok: unknown, message: string) => {
  if (!ok) throw new ReplacementHeld(message);
};
function number(value: unknown, label: string, nullable = false): number {
  if (nullable && value == null) return 0;
  requireThat(
    typeof value === 'number' && Number.isFinite(value) && value >= 0 && value <= 1e9,
    `Invalid ${label}.`,
  );
  return value as number;
}
const close = (a: number, b: number) => Math.abs(a - b) <= 0.00011;
export function compatibleReplacementType(source: string, target: string): boolean {
  // Do not change the user's drawing tool or unit basis. The legacy aliases
  // lineal/linear are the same native tool; no area-to-length conversion.
  return (
    simple.includes(source) &&
    (source === target ||
      (['lineal', 'linear'].includes(source) && ['lineal', 'linear'].includes(target)))
  );
}
function specialized(row: Row) {
  return (
    row.sold_by === 'lineal' ||
    Number(row.cover_width_mm ?? 0) > 0 ||
    row.units_per_area_enabled === true ||
    Number(row.quantity_spacing_m ?? 0) > 0 ||
    (row.height_value_mm != null && Number(row.height_value_mm) > 0) ||
    (row.depth_value_mm != null && Number(row.depth_value_mm) > 0)
  );
}
function entryBasis(e: Row, c: Row) {
  const i = e.entry_inputs ?? {};
  requireThat(
    !e.is_combined &&
      e.combined_from == null &&
      !i.shared_from &&
      !['offcuts', 'corner_all', 'corner_external', 'corner_internal'].includes(i.value_basis) &&
      i.height_m == null &&
      i.depth_m == null,
    'Combined, cut-plan or dimension-dependent measurements need native review before replacement.',
  );
  const pitch = number(e.pitch_degrees ?? c.calc_pitch_degrees ?? 0, 'pitch');
  requireThat(pitch < 90, 'Invalid pitch.');
  return {
    pitch,
    isPlan: c.input_mode === 'calculated' && i.pitch_applied !== true && i.value_basis !== 'plan',
  };
}
function drawingValue(d: Row, mt: string) {
  const i = d.entry_inputs ?? {};
  requireThat(
    !i.shared_from &&
      !['offcuts', 'corner_all', 'corner_external', 'corner_internal'].includes(i.value_basis) &&
      i.height_m == null &&
      i.depth_m == null,
    'This drawing depends on a specialised component calculation.',
  );
  const area = ['area', 'irregular_area'].includes(mt),
    linear = ['lineal', 'linear', 'multi_lineal', 'curved_line'].includes(mt);
  requireThat(
    area
      ? d.measurement_type === 'area'
      : linear
        ? ['line', 'multi_lineal'].includes(d.measurement_type)
        : d.measurement_type === 'point',
    'Drawing and component units differ.',
  );
  requireThat(['feet', 'meters'].includes(d.measurement_unit), 'Unknown drawing calibration unit.');
  const val = number(
    area && ['plan', 'pitched'].includes(i.value_basis) && typeof i.plan_value === 'number'
      ? i.plan_value
      : d.measurement_value,
    'drawing value',
  );
  return storageNumber(
    d.measurement_unit === 'feet'
      ? area
        ? convertAreaFt2ToMetric(val)
        : linear
          ? convertLinearToMetric(val)
          : val
      : val,
  );
}
/** Exact source IDs/raw values/pitches survive; only derived values and product
 * identity change. Any unsupported basis is held rather than approximated. */
export function planComponentReplacement(s: ReplacementSnapshot, actor: string, now: string) {
  const { quote: q, component: c, source: a, target: b, entries, drawings, related } = s;
  requireThat(
    q.status === 'draft' &&
      ['manual', 'digital'].includes(q.entry_mode) &&
      q.acceptance_token == null &&
      q.accepted_at == null &&
      q.withdrawn_at == null &&
      q.declined_at == null &&
      !s.presentation,
    'Only an unshared working draft before customer document editing can be changed.',
  );
  requireThat(
    c.quote_id === q.id &&
      c.component_library_id === a.id &&
      a.id !== b.id &&
      a.company_id === q.company_id &&
      a.pricing_setup_practice !== true &&
      b.company_id === q.company_id &&
      b.is_active === true &&
      b.is_system === false &&
      b.pricing_setup_practice === false &&
      c.pricing_setup_practice_snapshot === false,
    'Choose a current, verified component from this company.',
  );
  requireThat(
    s.collection.company_id === q.company_id &&
      s.collection.id === b.collection_id &&
      (q.component_collection_id == null || q.component_collection_id === b.collection_id) &&
      (s.collection.currency ?? s.companyCurrency) === q.currency &&
      (!s.sourceCollection ||
        (s.sourceCollection.company_id === q.company_id &&
          (s.sourceCollection.currency ?? s.companyCurrency) === q.currency)),
    'Choose a component in the draft collection with matching currency.',
  );
  requireThat(
    compatibleReplacementType(String(c.measurement_type), String(a.measurement_type)) &&
      compatibleReplacementType(String(c.measurement_type), String(b.measurement_type)) &&
      c.component_type === a.component_type &&
      c.component_type === b.component_type &&
      (!a.takeoff_slot ||
        !b.takeoff_slot ||
        a.takeoff_slot === 'custom' ||
        b.takeoff_slot === 'custom' ||
        a.takeoff_slot === b.takeoff_slot) &&
      !specialized(c) &&
      !specialized(a) &&
      !specialized(b),
    'Choose a like-for-like measurement type and component role; specialised calculations need the native editor.',
  );
  requireThat(
    !c.is_quantity_overridden &&
      !c.is_rate_overridden &&
      !c.is_waste_overridden &&
      !c.is_pitch_overridden &&
      !c.use_custom_pitch &&
      !s.shared &&
      !s.drawingConflict &&
      c.pricing_unit == null &&
      c.template_component_id == null &&
      c.final_value == null &&
      c.calc_raw_value == null,
    'This line has custom settings or shared measurements. Review them in the native editor first.',
  );
  requireThat(
    ['calculated', 'final'].includes(c.input_mode) &&
      types.includes(c.pitch_type) &&
      types.includes(b.default_pitch_type) &&
      waste.includes(c.waste_type) &&
      waste.includes(b.default_waste_type),
    'This measurement calculation is not supported for replacement.',
  );
  requireThat(
    (c.input_mode === 'final' && drawings.length === 0) || c.pitch_type === b.default_pitch_type,
    'Replacement would change the physical pitch basis. Choose a compatible component.',
  );
  requireThat(
    entries.length > 0 && entries.length <= 300 && drawings.length <= 300,
    'Missing or too many source measurements.',
  );
  requireThat(
    related.filter((x) => x.id === c.id).length === 1 &&
      !related.some(
        (x) =>
          x.id !== c.id &&
          (x.component_library_id === b.id ||
            (x.component_library_id === a.id &&
              (x.quote_roof_area_id === c.quote_roof_area_id ||
                x.quote_roof_area_id == null ||
                c.quote_roof_area_id == null))),
      ),
    'Another component group already uses this product, or the area ownership is ambiguous.',
  );
  if (drawings.length) {
    requireThat(
      q.entry_mode === 'digital' &&
        s.session != null &&
        Number.isSafeInteger(s.session.version) &&
        s.session.version >= 1 &&
        drawings.length === entries.length &&
        c.input_mode === 'calculated',
      'Drawn and priced measurements are not in one-to-one agreement.',
    );
    const remaining = entries.slice();
    for (const d of drawings) {
      requireThat(
        d.quote_id === q.id &&
          d.company_id === q.company_id &&
          d.component_library_id === a.id &&
          d.quote_roof_area_id === c.quote_roof_area_id &&
          d.unassigned !== true,
        'Drawing ownership is ambiguous.',
      );
      const v = drawingValue(d, String(c.measurement_type));
      const n = remaining.findIndex(
        (e) => e.page_id === d.page_id && close(number(e.raw_value, 'source value'), v),
      );
      requireThat(
        n >= 0,
        'The drawing and stored measurement differ. Reopen and reconcile the takeoff first.',
      );
      remaining.splice(n, 1);
    }
  } else requireThat(!entries.some((e) => e.page_id != null), 'The drawing geometry is missing.');
  const rate = number(b.default_material_rate, 'material rate'),
    labour = number(b.default_labour_rate, 'labour rate');
  const oldPercent = number(c.waste_percent, 'old waste percentage', true),
    oldFixed = number(c.waste_fixed, 'old fixed waste', true);
  const percent = number(b.default_waste_percent, 'waste percentage', true),
    fixed = number(b.default_waste_fixed, 'fixed waste', true);
  requireThat(percent <= 100 && oldPercent <= 100, 'Invalid waste percentage.');
  const adjusted = entries.map((e) => {
    requireThat(e.quote_component_id === c.id, 'Invalid source entry.');
    const raw = number(e.raw_value, 'raw measurement'),
      basis = entryBasis(e, c);
    const before = applyPitchAndWaste(
      raw,
      basis.isPlan,
      c.pitch_type as PitchType,
      basis.pitch,
      c.waste_type as WasteType,
      oldPercent,
      oldFixed,
    );
    requireThat(
      close(storageNumber(before.afterWaste), number(e.value_after_waste, 'saved measurement')),
      'Stored measurement does not reconcile with its original basis. Review it before replacing.',
    );
    const next = applyPitchAndWaste(
      raw,
      basis.isPlan,
      c.pitch_type as PitchType,
      basis.pitch,
      b.default_waste_type as WasteType,
      percent,
      fixed,
    );
    const after = storageNumber(next.afterWaste);
    requireThat(after > 0, 'Invalid replacement quantity.');
    return {
      id: String(e.id),
      value_after_waste: after,
      rawValue: raw,
      afterPitch: next.afterPitch,
      pitchDegrees: basis.isPlan ? basis.pitch : 0,
      sortOrder: Number(e.sort_order ?? 0),
    };
  });
  const oldTotal = sumStoredMeasurements(
    entries.map((e) => number(e.value_after_waste, 'saved measurement')),
  );
  requireThat(
    close(oldTotal, number(c.final_quantity, 'saved total')),
    'Saved total differs from its entries.',
  );
  const total = sumStoredMeasurements(adjusted.map((e) => e.value_after_waste));
  const strategy = String(b.pricing_strategy ?? 'per_unit');
  requireThat(strategies.includes(strategy), 'Unsupported purchasing strategy.');
  requireThat(
    strategy === 'per_unit' ||
      (strategy === 'per_pack_length' &&
        ['lineal', 'linear', 'multi_lineal', 'curved_line'].includes(c.measurement_type)) ||
      (['per_pack_area', 'per_pack_coverage'].includes(strategy) &&
        ['area', 'irregular_area'].includes(c.measurement_type)),
    'Purchasing units do not match the measurements.',
  );
  const optional = (v: unknown, label: string) => (v == null ? null : number(v, label));
  const packPrice = optional(b.pack_price, 'pack price'),
    packSize = optional(b.pack_size, 'pack size'),
    packCoverageM2 = optional(b.pack_coverage_m2, 'pack coverage');
  const previousOverrides = Array.isArray(c.calc_audit?.overrides)
    ? (c.calc_audit.overrides as CalcAuditOverride[])
    : [];
  requireThat(previousOverrides.length < 100, 'Calculation history limit reached.');
  const computedAudit = traceComponentCalc({
    componentName: String(b.name),
    measurementType: String(c.measurement_type),
    entries: adjusted.map((e) => ({
      ...e,
      metricValue: e.rawValue,
      afterWaste: e.value_after_waste,
    })),
    totalQuantity: total,
    materialRate: rate,
    labourRate: labour,
    pricingStrategy: strategy as PricingStrategy,
    packPrice,
    packSize,
    packCoverageM2,
    wasteType: b.default_waste_type,
    wastePercent: percent,
    wasteFixed: fixed,
    pitchType: c.pitch_type,
    pitchDegrees: c.input_mode === 'final' ? 0 : Number(c.calc_pitch_degrees ?? 0),
    source: 'recalc',
    existingOverrides: [
      ...previousOverrides,
      {
        field: 'component_library_id',
        previousValue: String(a.id),
        newValue: String(b.id),
        timestamp: now,
        userId: actor,
      },
    ],
  });
  const audit = {
    ...computedAudit,
    ...(c.calc_audit?.assistant_measurement_source !== undefined
      ? { assistant_measurement_source: c.calc_audit.assistant_measurement_source }
      : {}),
  };
  requireThat(
    !audit.packDataMissing && [audit.materialCost, audit.labourCost, total].every(Number.isFinite),
    'Replacement pricing is incomplete.',
  );
  return {
    fields: {
      component_library_id: String(b.id),
      name: String(b.name),
      material_rate: rate,
      labour_rate: labour,
      waste_type: b.default_waste_type,
      waste_percent: percent,
      waste_fixed: fixed,
      quantity_display: b.quantity_display ?? null,
      final_quantity: total,
      priced_quantity: audit.pricedQuantity,
      pack_size_snapshot: audit.packSize,
      material_cost: storageNumber(audit.materialCost),
      labour_cost: storageNumber(audit.labourCost),
      calc_audit: audit,
    },
    entries: adjusted.map((e) => ({ id: e.id, value_after_waste: e.value_after_waste })),
    summary: {
      oldName: String(c.name),
      newName: String(b.name),
      currency: String(q.currency),
      measurementType: String(c.measurement_type),
      entryCount: entries.length,
      drawingCount: drawings.length,
      rawQuantity: sumStoredMeasurements(entries.map((e) => e.raw_value)),
      measurementBasis:
        c.input_mode === 'final' ? 'actual' : 'stored input (per-entry pitch retained)',
      oldQuantity: oldTotal,
      newQuantity: total,
      oldMaterial: number(c.material_cost, 'saved material cost'),
      oldLabour: number(c.labour_cost, 'saved labour cost'),
      newMaterial: storageNumber(audit.materialCost),
      newLabour: storageNumber(audit.labourCost),
      pricedQuantity: audit.pricedQuantity,
      zeroRate: (strategy === 'per_unit' ? rate === 0 : packPrice === 0) || labour === 0,
    },
  };
}
