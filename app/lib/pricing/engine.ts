// QuoteCore+ v2 Pricing Engine
// Unified calculation: dual input → pitch → waste → costs

import { decimalPackCount, decimalCoverPackCount, decimalPercentAllowance, decimalAdd, decimalProduct } from './decimal-quantity';

// Shared types live in app/lib/types.ts; we re-export them here so the
// pricing engine has a single source of truth for measurement/waste/pitch enums.
import type {
  ComponentType,
  MeasurementType,
  InputMode,
  WasteType,
  PitchType,
} from '@/app/lib/types';
export type { ComponentType, MeasurementType, InputMode, WasteType, PitchType };

export interface RoofArea {
  id: string; label: string; inputMode: InputMode;
  finalValueSqm?: number; calcWidthM?: number; calcLengthM?: number;
  calcPlanSqm?: number; calcPitchDegrees?: number; computedSqm?: number;
}

export interface QuoteComponent {
  id: string; quoteRoofAreaId?: string; name: string;
  componentType: ComponentType; measurementType: MeasurementType;
  inputMode: InputMode; finalValue?: number;
  calcRawValue?: number; calcPitchDegrees?: number; calcPitchFactor?: number;
  wasteType: WasteType; wastePercent: number; wasteFixed: number;
  finalQuantity?: number; pricingUnit?: string;
  materialRate: number; labourRate: number;
  materialCost?: number; labourCost?: number;
  isRateOverridden: boolean; isQuantityOverridden: boolean;
  isWasteOverridden: boolean; isPitchOverridden: boolean;
  isCustomerVisible: boolean;
}

export interface QuoteTotals {
  totalMaterials: number; totalLabour: number; subtotal: number;
  materialMargin: number; labourMargin: number;
  subtotalWithMargins: number; tax: number; grandTotal: number;
}

export interface QuoteContext {
  materialMarginPct: number; labourMarginPct: number; taxRate: number;
}

// ─── Pitch Calculations ──────────────────────────────

const RAD = Math.PI / 180;

/** Rafter pitch factor: actual = plan / cos(pitch) */
export function rafterPitchFactor(degrees: number): number {
  if (!degrees || degrees <= 0 || degrees >= 90) return 1;
  return 1 / Math.cos(degrees * RAD);
}

/** Hip/Valley pitch factor: compound angle for 45° hip/valley
 *  hip_angle = arctan(tan(pitch) × cos(45°))
 *  hip_factor = 1 / cos(hip_angle)
 *  This is equivalent to sqrt(1 + tan²(pitch)/2) - a standard roofing formula. */
export function hipValleyPitchFactor(degrees: number): number {
  if (!degrees || degrees <= 0 || degrees >= 90) return 1;
  const tangent = Math.tan(degrees * RAD);
  return Math.sqrt(1 + (tangent * tangent) / 2);
}

/** Get pitch factor based on pitch type */
export function pitchFactor(degrees: number, pitchType: PitchType = 'rafter'): number {
  if (pitchType === 'valley_hip') return hipValleyPitchFactor(degrees);
  if (pitchType === 'rafter') return rafterPitchFactor(degrees);
  return 1;
}

// ─── Waste ───────────────────────────────────────────

export function applyWaste(value: number, wasteType: WasteType, wastePercent: number, wasteFixed: number): number {
  switch (wasteType) {
    case 'percent': return decimalPercentAllowance(value, wastePercent || 0);
    case 'fixed': return decimalAdd(value, wasteFixed || 0);
    // fixed_per_segment: in manual entry (1 segment per entry) this is
    // equivalent to plain fixed. The digital takeoff path converts
    // multi-segment counts before calling this function; this fallback
    // ensures manual entries still get waste applied.
    case 'fixed_per_segment': return decimalAdd(value, wasteFixed || 0);
    default: return value;
  }
}

/** Apply pitch then waste to a raw plan value */
export function applyPitchAndWaste(
  rawValue: number,
  isPlan: boolean,
  pitchType: PitchType,
  pitchDegrees: number,
  wasteType: WasteType,
  wastePercent: number,
  wasteFixed: number,
): { afterPitch: number; afterWaste: number; pitchFactorUsed: number } {
  let pitchFactorUsed = 1;
  let afterPitch = rawValue;

  if (isPlan && pitchType !== 'none' && pitchDegrees > 0) {
    pitchFactorUsed = pitchFactor(pitchDegrees, pitchType);
    afterPitch = rawValue * pitchFactorUsed;
  }

  const afterWaste = applyWaste(afterPitch, wasteType, wastePercent, wasteFixed);
  return { afterPitch, afterWaste, pitchFactorUsed };
}

// ─── Roof Area ───────────────────────────────────────

export function computeRoofArea(area: RoofArea): number {
  if (area.inputMode === 'final') return area.finalValueSqm ?? 0;
  let planSqm = area.calcPlanSqm ?? 0;
  if (!planSqm && area.calcWidthM && area.calcLengthM) planSqm = area.calcWidthM * area.calcLengthM;
  return planSqm * rafterPitchFactor(area.calcPitchDegrees ?? 0);
}

export function totalRoofArea(areas: RoofArea[]): number {
  return areas.reduce((sum, a) => sum + (a.computedSqm ?? computeRoofArea(a)), 0);
}

// ─── Pricing Strategies (Generic Trades Phase 6) ─────

export type PricingStrategy =
  | 'per_unit'
  | 'per_pack_length'
  | 'per_pack_area'
  | 'per_pack_coverage'
  | 'per_pack_volume';

export interface MaterialCostResult {
  cost: number;
  /** True when a pack strategy had missing/invalid pack data and cost was set to 0. */
  packDataMissing: boolean;
}

/**
 * Computes material cost for a component given its purchasing strategy.
 *
 * - `per_unit`: classic `qty * cost_per_unit` (today's behaviour).
 * - `per_pack_length` / `per_pack_area` / `per_pack_volume`: roll/pack
 *   purchases. Cost = `ceil(qty / pack_size) * pack_price`. Round-up
 *   captures the next purchasable unit. Used when the user buys cable in
 *   20m rolls, underlay in 50m² rolls, or concrete in 5m³ packs.
 * - `per_pack_coverage`: paint-style. `pack_size` is the physical pack
 *   quantity (e.g. 20L) for display only; `pack_coverage_m2` is what the
 *   pack actually covers. Cost = `ceil(area_m2 / pack_coverage_m2) * pack_price`.
 *
 * Returns { cost: 0, packDataMissing: true } for nonsense inputs rather than
 * throwing - the DB ck_component_library_pack_values_positive CHECK already
 * rejects bad data on write, so this is a defensive belt at the math layer.
 * Callers should check `packDataMissing` to warn the user (e.g. ⚠ badge in
 * the quote builder) so quotes don't silently ship with £0 material cost.
 */
export type CoverPurchasingBasis = { areaM2: number; widthMm: number };
export function computeMaterialCostByStrategy(args: MaterialPurchaseArgs): MaterialCostResult {
  const { cost, packDataMissing } = computeMaterialPurchase(args);
  return { cost, packDataMissing };
}
type MaterialPurchaseArgs = {
  strategy: PricingStrategy;
  totalQuantity: number;
  materialRate: number;
  packPrice: number | null;
  packSize: number | null;
  packCoverageM2: number | null;
  coverBasis?: CoverPurchasingBasis;
};
function coverQuantityMatches(totalQuantity: number, coverBasis: CoverPurchasingBasis): boolean {
  const expected = coverBasis.areaM2 / (coverBasis.widthMm / 1000);
  // Allow 1e-4 tolerance to match Postgres numeric(*,4) storage rounding without
  // failing on exact IEEE-754 bit mismatches.
  return Math.abs(totalQuantity - expected) <= 1e-4;
}

/** One calculation supplies both stored costs and the audit purchase count. */
export function computeMaterialPurchase(args: MaterialPurchaseArgs): MaterialCostResult & { packCount: number } {
  const { strategy, totalQuantity, materialRate, packPrice, packSize, packCoverageM2, coverBasis } = args;
  const invalid = { cost: 0, packDataMissing: true, packCount: 0 };
  // A cover conversion has a different source dimension. Support the existing
  // lineal purchasing contract only, not area/volume packs on a lineal row.
  if (coverBasis && (!Number.isFinite(coverBasis.areaM2) || coverBasis.areaM2 < 0 || !Number.isFinite(coverBasis.widthMm) || coverBasis.widthMm <= 0 || !['per_unit','per_pack_length'].includes(strategy) || !Number.isFinite(totalQuantity) || (coverBasis.areaM2 > 0 && totalQuantity <= 0) || !coverQuantityMatches(totalQuantity, coverBasis))) return invalid;

  if (totalQuantity === 0) return { cost: 0, packDataMissing: false, packCount: 0 };
  if (strategy === 'per_unit') {
    // Preserve signed-rate policy and the legacy nonpositive-demand rule.
    if (totalQuantity <= 0) return { cost: 0, packDataMissing: false, packCount: 0 };
    try { return { cost: decimalProduct(totalQuantity, materialRate), packDataMissing: false, packCount: 0 }; }
    catch (error) { if (error instanceof RangeError) return invalid; throw error; }
  }
  const packs = packCountOrNull({ strategy, totalQuantity, packSize, packCoverageM2, coverBasis });
  // Schema explicitly permits a zero pack price (free samples); missing and
  // negative are not zero. Delegated zero-price approval stays upstream.
  if (packs === null || packPrice === null || !Number.isFinite(packPrice) || packPrice < 0) {
    return invalid;
  }
  try { return { cost: decimalProduct(packs, packPrice), packDataMissing: false, packCount: packs }; }
  catch (error) { if (error instanceof RangeError) return invalid; throw error; }
}

type PackCountArgs = {
  strategy: PricingStrategy;
  totalQuantity: number;
  packSize: number | null;
  packCoverageM2: number | null;
  coverBasis?: CoverPurchasingBasis;
};
function packCountOrNull({ strategy, totalQuantity, packSize, packCoverageM2, coverBasis }: PackCountArgs): number | null {
  if (strategy === 'per_unit' || totalQuantity === 0) return 0;
  const capacity = strategy === 'per_pack_coverage' ? packCoverageM2
    : ['per_pack_length', 'per_pack_area', 'per_pack_volume'].includes(strategy) ? packSize : null;
  if (!Number.isFinite(totalQuantity) || totalQuantity < 0 || capacity === null || !Number.isFinite(capacity) || capacity <= 0) return null;
  try {
    if (coverBasis) {
      if (strategy !== 'per_pack_length' || !coverQuantityMatches(totalQuantity, coverBasis)) return null;
      return decimalCoverPackCount(coverBasis.areaM2, coverBasis.widthMm, capacity);
    }
    return decimalPackCount(totalQuantity, capacity);
  } catch (error) {
    if (error instanceof RangeError) return null;
    throw error;
  }
}

/** UI count and priced pack count use the identical arithmetic. */
export function computePackCount(args: PackCountArgs): number {
  return packCountOrNull(args) ?? 0;
}

// ─── Quote Totals ────────────────────────────────────
// Uses material_cost and labour_cost already stored on components (entry-based)
// The per-component pricing_strategy switch lives in computeMaterialCostByStrategy
// above; recalc helpers call it before writing material_cost back to the row.

export function computeQuoteTotals(components: readonly Pick<QuoteComponent, 'materialCost' | 'labourCost'>[], context: QuoteContext): QuoteTotals {
  const totalMaterials = components.reduce((sum, c) => sum + (c.materialCost ?? 0), 0);
  const totalLabour = components.reduce((sum, c) => sum + (c.labourCost ?? 0), 0);
  const subtotal = totalMaterials + totalLabour;
  const materialMargin = totalMaterials * ((context.materialMarginPct || 0) / 100);
  const labourMargin = totalLabour * ((context.labourMarginPct || 0) / 100);
  const subtotalWithMargins = subtotal + materialMargin + labourMargin;
  const tax = subtotalWithMargins * ((context.taxRate || 0) / 100);
  return { totalMaterials, totalLabour, subtotal, materialMargin, labourMargin, subtotalWithMargins, tax, grandTotal: subtotalWithMargins + tax };
}
