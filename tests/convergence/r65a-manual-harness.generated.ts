// GENERATED TEST HARNESS ONLY. Do not deploy.
import { sumDecimalQuantities } from '../../app/lib/pricing/decimal-quantity';
import { calculateRequiredAreaUnits } from '../../app/lib/pricing/quantityCalculations';
type FixtureResult = { data: any; error: Error | null };
type FixtureQuery = Promise<FixtureResult> & { single(): Promise<FixtureResult>; maybeSingle(): Promise<FixtureResult>; select(columns: string): FixtureQuery };
type FixtureClient = { from(table: string): { select(columns: 'id'): { eq(column: string, value: string): Promise<{ data: Array<{id: string}> | null; error: Error | null }> }; select(columns: string): { eq(column: string, value: string): FixtureQuery }; update(row: unknown): { eq(column: string, value: string): FixtureQuery } } };
let client: FixtureClient;
export function setManualClient(value: unknown) { client=value as FixtureClient; }
async function createSupabaseServerClient(): Promise<FixtureClient> { return client; }
export async function recalcAllQuoteComponents(quoteId: string): Promise<void> {
  const supabase = await createSupabaseServerClient();
  const { data: components, error: componentsError } = await supabase
    .from('quote_components')
    .select('id')
    .eq('quote_id', quoteId);
  if (componentsError || !components) throw new Error('Cannot load quote components for recalculation');
  if (!components.length) return;
  await Promise.all(components.map((c) => recalcComponentFromEntries(c.id)));
}
export async function recalcComponentFromEntries(quoteComponentId: string): Promise<{ final_quantity: number; priced_quantity: number | null; material_cost: number; labour_cost: number; required_units: number | null }> {
  const supabase = await createSupabaseServerClient();
  // Fetch entries with full detail for calc audit tracing.
  const { data: entries, error: entriesError } = await supabase
    .from('quote_component_entries')
    .select('value_after_waste, raw_value, sort_order, is_combined, combined_from, pitch_degrees')
    .eq('quote_component_id', quoteComponentId) as unknown as { data: Array<{
      value_after_waste: number;
      raw_value: number;
      sort_order: number | null;
      is_combined?: boolean | null;
      combined_from?: Array<{ raw: number; after: number; sort: number }> | null;
      pitch_degrees?: number | string | null;
    }> | null; error: Error | null };
  if (entriesError || !entries) throw new Error('Cannot load component measurement entries for recalculation');
  if (entries.some(e => e.value_after_waste == null || !Number.isFinite(Number(e.value_after_waste)))) throw new Error('Missing component entry quantity');
  const totalQtyRaw = sumDecimalQuantities(entries.map(e => Number(e.value_after_waste)));
  const { data: comp, error: compError } = await supabase
    .from('quote_components')
    .select('*')
    .eq('id', quoteComponentId)
    .single();
  if (compError || !comp) throw new Error('Cannot load component for recalculation');

  // Phase 6: pricing_strategy + pack_* live on component_library, not the
  // attached quote_components row. Look them up via the FK so the strategy
  // switch in computeMaterialCostByStrategy can apply. Components with no
  // library link (custom one-off components) fall through to per_unit.
  // database.types.ts is stale on these Phase 2 columns; cast at boundary.
  let strategy: 'per_unit' | 'per_pack_length' | 'per_pack_area' | 'per_pack_coverage' | 'per_pack_volume' = 'per_unit';
  let packPrice: number | null = null;
  let packSize: number | null = null;
  let packCoverageM2: number | null = null;
  let libSoldBy: string | null = null;
  let libCoverWidthMm = 0;
  if (comp?.component_library_id) {
    const { data: libRow, error: libraryError } = await (supabase as unknown as {
      from: (t: string) => {
        select: (cols: string) => {
          eq: (col: string, val: string) => {
            maybeSingle: () => Promise<{
              data: {
                pricing_strategy?: typeof strategy | null;
                pack_price?: number | null;
                pack_size?: number | null;
                pack_coverage_m2?: number | null;
                sold_by?: string | null;
                cover_width_mm?: number | null;
              } | null;
              error: Error | null;
            }>;
          };
        };
      };
    })
      .from('component_library')
      .select('pricing_strategy, pack_price, pack_size, pack_coverage_m2, sold_by, cover_width_mm')
      .eq('id', comp.component_library_id)
      .maybeSingle();
    if (libraryError || !libRow) throw new Error('Cannot load linked component pricing for recalculation');
    if (libRow) {
      strategy = libRow.pricing_strategy ?? 'per_unit';
      packPrice = libRow.pack_price == null ? null : Number(libRow.pack_price);
      packSize = libRow.pack_size == null ? null : Number(libRow.pack_size);
      packCoverageM2 = libRow.pack_coverage_m2 == null ? null : Number(libRow.pack_coverage_m2);
      libSoldBy = libRow.sold_by ?? null;
      libCoverWidthMm = Number(libRow.cover_width_mm ?? 0) || 0;
    }
  }

  // Lineal-with-cover basis (owner directive 2026-10-09): sold-by-lineal
  // components convert the m2 entry total to lineal metres at the line
  // level: qty_lm = qty_m2 / cover_m. Line rates already hold the per-lm
  // figure (rate_m2 x cover from the takeoff save path), so only the
  // quantity converts here.
  const compConfig = comp as unknown as Record<string, unknown> | null;
  // value_after_waste already contains the generated unit count for
  // quantity-by-spacing entries. Re-applying spacing here would divide units
  // by the spacing distance a second time and inflate pricing.
  if (libSoldBy === 'lineal' && (!Number.isFinite(libCoverWidthMm) || libCoverWidthMm <= 0)) throw new Error('Missing or invalid effective cover width');
  // An existing lineal-cover row stores area entries and a lineal rate. Do not
  // reinterpret those entries or the rate after a library width/basis change.
  const savedWidth = compConfig?.cover_width_mm == null ? null : Number(compConfig.cover_width_mm);
  const coverBasis = libSoldBy === 'lineal' ? { areaM2: totalQtyRaw, widthMm: libCoverWidthMm } : undefined;
  if (savedWidth !== null && (!Number.isFinite(savedWidth) || savedWidth < 0)) throw new Error('Invalid saved effective cover width');
  if (coverBasis && (String(comp.measurement_type) !== 'lineal' || savedWidth !== libCoverWidthMm)) throw new Error('Saved lineal-cover basis differs from library; review saved width and rate before recalculation');
  if (!coverBasis && savedWidth !== null && savedWidth > 0 && String(comp.measurement_type) === 'lineal') throw new Error('Saved lineal-cover basis differs from library; review saved width and rate before recalculation');
  const totalQty = coverBasis ? totalQtyRaw / (coverBasis.widthMm / 1000) : totalQtyRaw;
  const needsAreaUnits = (String(comp?.measurement_type) === 'area' || !!coverBasis) && compConfig?.units_per_area_enabled === true;
  const requiredUnits = needsAreaUnits
    ? calculateRequiredAreaUnits(totalQtyRaw, compConfig?.units_per_area == null ? null : Number(compConfig.units_per_area)) : null;
  if (needsAreaUnits && requiredUnits === null) throw new Error('Missing or invalid units-per-area calculation');

  const { rafterPitchFactor, hipValleyPitchFactor } = await import('@/app/lib/pricing/engine');
  if (totalQty < 0 || ![totalQty, Number(comp.material_rate ?? 0), Number(comp.labour_rate ?? 0)].every(Number.isFinite)) throw new Error('Invalid component quantity or rate');

  // ── Calc audit trace ──────────────────────────────
  // Build the audit object from the current calculation and persist it.
  // Preserve existing overrides from the prior audit.
  const { traceComponentCalc, savedPurchaseConflict } = await import('@/app/lib/pricing/calcTracer');
  type CalcAudit = import('@/app/lib/pricing/calcTracer').CalcAudit;
  const existingAudit = (comp as { calc_audit?: { overrides?: CalcAudit['overrides'] } } | null)?.calc_audit;
  const existingOverrides = existingAudit?.overrides ?? [];
  if (savedPurchaseConflict(existingAudit, {pricingStrategy:strategy,packPrice,packSize,packCoverageM2})) throw new Error('Saved purchasing settings differ from the library; review before replacing existing costs');

  // Per-entry pitch (2026-07-08): entries store the pitch they were actually
  // calculated at (RPC v7). Fall back to the component-level pitch for legacy
  // rows. afterPitch is recomputed with the same engine factor functions so
  // the audit shows the true raw → pitched → wasted progression instead of
  // lumping the pitch factor invisibly into the waste step.
  const compPitchType = (comp as { pitch_type?: string } | null)?.pitch_type ?? 'none';
  const compPitchDegrees = Number(comp?.calc_pitch_degrees ?? 0);
  const pitchFactorFor = (deg: number) =>
    compPitchType !== 'none' && deg > 0
      ? (compPitchType === 'valley_hip' ? hipValleyPitchFactor(deg) : rafterPitchFactor(deg))
      : 1;

  const audit = traceComponentCalc({
    componentName: comp?.name ?? '',
    measurementType: comp?.measurement_type ?? '',
    entries: (entries ?? []).map((e) => {
      const entryPitch = e.pitch_degrees != null ? Number(e.pitch_degrees) : compPitchDegrees;
      return {
        rawValue: Number(e.raw_value ?? 0),
        metricValue: Number(e.raw_value ?? 0),
        afterPitch: Number(e.raw_value ?? 0) * pitchFactorFor(entryPitch),
        afterWaste: Number(e.value_after_waste ?? 0),
        pitchDegrees: entryPitch,
        sortOrder: e.sort_order ?? 0,
        isCombined: e.is_combined ?? false,
        combinedFrom: e.combined_from ?? undefined,
      };
    }),
    totalQuantity: totalQty,
    materialRate: Number(comp?.material_rate ?? 0),
    labourRate: Number(comp?.labour_rate ?? 0),
    pricingStrategy: strategy,
    packPrice,
    packSize,
    packCoverageM2,
    wasteType: (comp as { waste_type?: string })?.waste_type ?? 'none',
    wastePercent: (comp as { waste_percent?: number })?.waste_percent ?? 0,
    wasteFixed: (comp as { waste_fixed?: number })?.waste_fixed ?? 0,
    pitchType: (comp as { pitch_type?: string })?.pitch_type ?? 'none',
    pitchDegrees: Number(comp?.calc_pitch_degrees ?? 0),
    source: 'recalc',
    existingOverrides,
    coverBasis,
  });

  if (audit.packDataMissing) throw new Error(`Component pack pricing is missing or invalid (${strategy}); existing totals were not replaced`);
  const { materialCost, labourCost, pricedQuantity } = audit;
  // Preserve physical pack-size snapshot semantics for existing exports.
  const packSizeForDisplay = audit.packSize;
  if (![totalQty, materialCost, labourCost].every(Number.isFinite)) throw new Error('Invalid component calculation');
  const { data: updated, error: updateError } = await supabase
    .from('quote_components')
    .update({
      final_quantity: totalQty,
      priced_quantity: pricedQuantity,
      pack_size_snapshot: packSizeForDisplay,
      material_cost: materialCost,
      labour_cost: labourCost,
      required_units: requiredUnits,
      calc_audit: audit as unknown as never,
    })
    .eq('id', quoteComponentId).select('id').single();
  if (updateError || updated?.id !== quoteComponentId) throw new Error('Could not persist recalculated component');
  return { final_quantity: totalQty, priced_quantity: pricedQuantity, material_cost: materialCost, labour_cost: labourCost, required_units: requiredUnits };
}
