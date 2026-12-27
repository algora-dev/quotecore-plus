/** Shared by the workbench and native costing. Only the server builds a
 * product binding from the active collection. No solver or DB dependencies. */
import { classifyRoofComponent, coveringDrawingPage, type ProfileFamily, type RoofComponentMetadata } from './component-vocabulary';
import type { State } from '../owner-pilot/core';

export type SheetProduct = {
  version: 1;
  componentId: string;
  componentRevision: string;
  family: ProfileFamily | null;
  coverMm: number | null;
  lineal: boolean;
  supported: boolean;
};
export function allowSheetEndForEnd(product:SheetProduct|undefined,override?:boolean):boolean {
  return override??(product?.supported===true&&product.family==='corrugated');
}

type DrawingProfile = ProfileFamily | 'ambiguous' | null;
type Geometry = { faces: readonly { pitch: number | null; gross: number | null }[] };
const nonSheet = (family: DrawingProfile) =>
  family === 'tile' || family === 'shingle' || family === 'membrane';

/** An owner can quote an alternative for this job only. A business preference,
 * agent choice, or confirmation for an earlier product cannot substitute it. */
export function ownerConfirmedSubstitution(
  state: State, profile: DrawingProfile, product: SheetProduct | undefined,
): boolean {
  const agent = state.estimatingAgent, page = coveringDrawingPage(state);
  return !!profile && profile !== 'ambiguous' && !!product && product.family !== profile &&
    !!state.source && !!agent && agent.sourceHash === state.source.hash &&
    (agent.page === null || agent.page === page) &&
    !!agent.componentSelections?.some(choice => choice.origin === 'owner' && choice.requirement === 'covering' &&
      choice.libraryId === product.componentId && choice.libraryRevision === product.componentRevision &&
      choice.substitutedProfile === profile);
}

export function coveringEstimateMismatch(
  state:State,profile:DrawingProfile,product:SheetProduct|undefined,
  line:{componentId:string;componentRevision:string}|undefined,
):boolean{
  return !!profile&&!!line&&(!product||line.componentId!==product.componentId||line.componentRevision!==product.componentRevision||
    profile!==product.family&&!ownerConfirmedSubstitution(state,profile,product));
}

export function sheetProductBinding(row: Record<string, unknown>, revision: string, metadata?: RoofComponentMetadata): SheetProduct {
  const identity = classifyRoofComponent(row, metadata);
  const lineal = row.sold_by === 'lineal';
  const coverMm = typeof row.cover_width_mm === 'number' && Number.isFinite(row.cover_width_mm) &&
    row.cover_width_mm >= 100 && row.cover_width_mm <= 3000 ? row.cover_width_mm : null;
  const sheetProfile = identity.family === 'trapezoidal' || identity.family === 'corrugated' || identity.family === 'standing-seam';
  return {
    version: 1, componentId: String(row.id), componentRevision: revision, family: identity.family, coverMm, lineal,
    supported: !identity.conflict && identity.requirement === 'covering' && row.measurement_type === 'area' &&
      row.is_active === true && row.is_system === false && row.pricing_setup_practice === false &&
      !nonSheet(identity.family) && row.units_per_area_enabled !== true &&
      (lineal || sheetProfile) && coverMm !== null &&
      (row.pricing_strategy === 'per_unit' || (lineal && row.pricing_strategy === 'per_pack_length')),
  };
}

/** A whole-roof stock receipt cannot represent a subset of a mixed roof.
 * The solver still validates topology, fall, openings and full coverage. */
export function sheetPlanningIssue(
  product: SheetProduct | undefined,
  profile: DrawingProfile,
  roof?: Geometry | null,
  state?: State,
): string | null {
  if (state && product?.family && ownerConfirmedSubstitution(state, profile, product)) profile = product.family;
  if (profile === 'ambiguous') return 'Separate the roof systems before planning sheet lengths for a mixed roof.';
  if (nonSheet(profile) || (product && nonSheet(product.family)))
    return 'This covering uses material quantities and its product pricing units. Sheet planning only applies to long-run roofing.';
  if (!product || product.version !== 1) return 'Choose a current long-run covering and refresh prices to check sheet planning.';
  if (!product.supported || !product.coverMm) return 'Sheet planning needs a compatible long-run product with a verified effective cover width.';
  if (profile && product.family !== profile) return 'Match the covering to the drawing profile before planning sheets.';
  if (roof !== undefined && (!roof?.faces.length || roof.faces.some(f =>
    f.pitch === null || !(f.pitch > 0 && f.pitch <= 75) || f.gross === null || !(f.gross > 0))))
    return 'Confirm the pitch and surface of every roof face before planning sheet lengths.';
  return null;
}
