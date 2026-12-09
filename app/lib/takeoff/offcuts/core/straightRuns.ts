/** Optional practical stock-length policy. The exact roof, cut requirement and
 * effective cover remain authoritative; only a purchased rectangular blank can
 * grow. Source-supported ridge/eave runs are qualified before native fitting.
 * Source geometry is never straightened: ordering a common sufficient blank
 * retains the actual required shape and each original length. */
import type { Demand, Issue, Profile, Region, RoofEdge, StraightRunPolicy } from './types';
import { EPS, fingerprint } from './math';
import { area, bounds, components, isMonotone, rectangle, subtract } from './regions';
import { sameStockData } from './stockEnds';

export const STRAIGHT_RUN_MODEL = 'straight-run-longest-v2' as const;
const LEGACY_MODEL = 'straight-run-longest-v1' as const;
/** Historical v1 guards are retained only to replay old proofs. V2 uses the
 * actual same-face ridge/eave section, without arbitrary spread/angle caps. */
export const STRAIGHT_RUN_GUARDS = Object.freeze({ maxBoundaryAngleDeg: .5, maxRelativeSpread: .01, minSheets: 2 });
export interface StraightRunProof {
  model: typeof STRAIGHT_RUN_MODEL | typeof LEGACY_MODEL;
  groupId: string;
  sourceRevision: string;
  sourceFingerprint: string;
  demandIds: string[];
  policy: StraightRunPolicy;
  /** Boundaries are in the face's calibrated surface frame, not display pixels. */
  ridgeBoundary: RoofEdge;
  eaveBoundary: RoofEdge;
  ridgeEdgeId: string;
  eaveEdgeId: string;
  originalBlank: Region;
  originalLengthMm: number;
  orderLengthMm: number;
  addedLengthMm: number;
  /** Actual per-lane requirement bounds, including the existing end allowance.
   * These are NOT the bank blank length or an altered measured roof length. */
  minRequiredLengthMm: number;
  maxRequiredLengthMm: number;
}

export function validStraightRunPolicy(value: unknown): value is StraightRunPolicy {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const p = value as Record<string, unknown>;
  if(p.version===2)return Object.keys(p).every(k=>k==='version'||k==='mode')&&(p.mode==='longest'||p.mode==='exact');
  return Object.keys(p).every(k => k === 'version' || k === 'maxSpreadMm') && p.version === 1 &&
    typeof p.maxSpreadMm === 'number' && Number.isFinite(p.maxSpreadMm) && p.maxSpreadMm >= 0 && p.maxSpreadMm <= 100;
}

const tolerance = 1e-5; // Floating-point geometry equality, not a fit allowance.
interface Candidate {
  demand: Demand;
  ridge: RoofEdge;
  eave: RoofEdge;
  requiredLengthMm: number;
  originalLengthMm: number;
}
function finiteRegion(r: Region): boolean {
  return !!r.length && r.every(b => [b.x0, b.x1, b.top0, b.top1, b.bottom0, b.bottom1].every(Number.isFinite));
}
function supports(edge: RoofEdge, left: number, right: number, legacy: boolean): boolean {
  return [edge.a.x, edge.a.y, edge.b.x, edge.b.y].every(Number.isFinite) &&
    Math.min(edge.a.x, edge.b.x) <= left + tolerance && Math.max(edge.a.x, edge.b.x) >= right - tolerance &&
    Math.abs(edge.b.x-edge.a.x)>EPS && (!legacy ||
    Math.atan2(Math.abs(edge.b.y - edge.a.y), Math.abs(edge.b.x - edge.a.x)) * 180 / Math.PI <= STRAIGHT_RUN_GUARDS.maxBoundaryAngleDeg + EPS);
}
function lineY(edge: RoofEdge, x: number): number {
  return edge.a.y + (edge.b.y - edge.a.y) * (x - edge.a.x) / (edge.b.x - edge.a.x);
}
function matchesEnd(r: Region, d: Demand, edge: RoofEdge, upper: boolean, allowance = 0): boolean {
  return r.every(b => [
    [b.x0 + d.origin.x, (upper ? b.top0 : b.bottom0) + d.origin.y],
    [b.x1 + d.origin.x, (upper ? b.top1 : b.bottom1) + d.origin.y],
  ].every(([x, y]) => Math.abs(y - lineY(edge, x) - (upper ? -allowance : allowance)) <= tolerance));
}
function candidate(d: Demand, p: Profile, boundary: RoofEdge[], legacy: boolean): Candidate | null {
  if (d.straightRunProof || d.stockEndProof || !Array.isArray(d.cutEdges) || d.cutEdges.length || d.reusableCut !== false ||
      !finiteRegion(d.cover) || !finiteRegion(d.required) || !finiteRegion(d.blank) || d.blank.length !== 1 ||
      !isMonotone(d.cover) || !isMonotone(d.required) || components(d.cover).length !== 1 || components(d.required).length !== 1) return null;
  const cover = bounds(d.cover), required = bounds(d.required), blank = bounds(d.blank);
  const length = blank.maxY - blank.minY;
  // A clipped edge strip, opening, disconnected lane or physical side fragment
  // cannot become evidence for a full straight-sheet ordering group.
  if (Math.abs(cover.maxX - cover.minX - p.coverMm) > tolerance || Math.abs(required.minX) > tolerance ||
      Math.abs(required.maxX - d.widthMm) > tolerance || Math.abs(d.widthMm - p.coverMm - p.leftLapMm - p.rightLapMm) > tolerance ||
      Math.abs(blank.minX) > tolerance || Math.abs(blank.maxX - d.widthMm) > tolerance || length <= 0 || length > p.maxLengthMm + EPS ||
      area(subtract(d.required, d.blank)) > .001 ||
      area(subtract(rectangle(blank.minX, blank.minY, blank.maxX, blank.maxY), d.blank)) > .001) return null;
  const left = required.minX + d.origin.x, right = required.maxX + d.origin.x;
  const ridges = boundary.filter(e => e.kind === 'ridge' && supports(e, left, right, legacy) &&
    matchesEnd(d.cover, d, e, true) && matchesEnd(d.required, d, e, true, p.endAllowanceMm));
  const eaves = boundary.filter(e => e.kind === 'spouting' && supports(e, left, right, legacy) &&
    matchesEnd(d.cover, d, e, false) && matchesEnd(d.required, d, e, false, p.endAllowanceMm));
  if (ridges.length !== 1 || eaves.length !== 1) return null;
  // Both ends must also be near parallel to each other. Two opposite small
  // slopes are a taper even when each is individually near the cross-sheet axis.
  const slope = (e: RoofEdge) => Math.atan((e.b.y - e.a.y) / (e.b.x - e.a.x)) * 180 / Math.PI;
  if (legacy && Math.abs(slope(ridges[0]) - slope(eaves[0])) > STRAIGHT_RUN_GUARDS.maxBoundaryAngleDeg + EPS) return null;
  return { demand: d, ridge: ridges[0], eave: eaves[0], requiredLengthMm: required.maxY - required.minY, originalLengthMm: length };
}
function adjacent(a: Candidate, b: Candidate, profile: Profile): boolean {
  const x = a.demand, y = b.demand;
  return x.faceId === y.faceId && x.lap === y.lap && y.laneIndex === x.laneIndex + 1 &&
    x.materialBankId === y.materialBankId && x.stockRole === y.stockRole && x.zoneRole === y.zoneRole &&
    Math.abs(y.origin.x - x.origin.x - profile.coverMm) <= tolerance &&
    sameStockData(x.frame, y.frame) && sameStockData(a.ridge, b.ridge) && sameStockData(a.eave, b.eave);
}
/** Boundary input is generated by the EXISTING approved-face classifier and
 * transformed into the same surface frame as the demands by material.ts.
 * Absence of policy returns the original array and objects unchanged. */
export function normaliseStraightRunLengths(demands: Demand[], profile: Profile, policy: StraightRunPolicy | undefined,
  boundary: RoofEdge[], sourceRevision: string): Demand[] {
  if (policy === undefined) return demands;
  if (!validStraightRunPolicy(policy)) throw new Error('Choose longest in each straight section or individual exact lengths.');
  if(policy.version===2&&policy.mode==='exact')return demands;
  const changed = new Map<string, Demand>();
  const apply = (run: Candidate[]): void => {
    if (run.length < STRAIGHT_RUN_GUARDS.minSheets) return;
    const minRequired = Math.min(...run.map(c => c.requiredLengthMm)), maxRequired = Math.max(...run.map(c => c.requiredLengthMm));
    const requiredSpread = maxRequired - minRequired;
    // Check the entire contiguous physical run. Never manufacture small buckets
    // from a genuine taper that exceeds this total-spread limit.
    if (minRequired <= 0 || policy.version===1 && (requiredSpread > policy.maxSpreadMm + EPS ||
        requiredSpread > minRequired * STRAIGHT_RUN_GUARDS.maxRelativeSpread + EPS)) return;
    const model=policy.version===1?LEGACY_MODEL:STRAIGHT_RUN_MODEL;
    const longest = Math.max(...run.map(c => c.originalLengthMm));
    // Keep any productive bank envelope or pre-existing allowance. No blank is
    // shortened, and the real supplier increment is applied upward exactly once.
    const orderLength = Math.ceil(longest / profile.lengthIncrementMm - 1e-10) * profile.lengthIncrementMm;
    if (!Number.isFinite(orderLength) || orderLength > profile.maxLengthMm + EPS || orderLength < longest - EPS) return;
    const boundDemands = run.map(({ demand }) => { const { lap: _lap, ...geometry } = demand; return geometry; });
    // Final native optimisation may flip the lap for the whole face. Geometry,
    // profile, calibration, source, original blanks and policy remain bound.
    const sourceFingerprint = fingerprint([model, sourceRevision, profile, policy, run[0].ridge, run[0].eave, boundDemands]);
    const groupId = `straight:${run[0].demand.faceId}:${sourceFingerprint}`;
    const common = { model, groupId, sourceRevision, sourceFingerprint,
      demandIds: run.map(c => c.demand.id), policy: structuredClone(policy),
      ridgeBoundary: structuredClone(run[0].ridge), eaveBoundary: structuredClone(run[0].eave),
      ridgeEdgeId: run[0].ridge.id, eaveEdgeId: run[0].eave.id,
      minRequiredLengthMm: minRequired, maxRequiredLengthMm: maxRequired, orderLengthMm: orderLength };
    for (const c of run) {
      const d = c.demand, b = bounds(d.blank), added = Math.max(0, orderLength - c.originalLengthMm);
      const blank = added > EPS ? rectangle(0, b.minY, d.widthMm, b.minY + orderLength) : d.blank;
      if (area(subtract(d.blank, blank)) > .001 || area(subtract(d.required, blank)) > .001) return;
    }
    for (const c of run) {
      const d = c.demand, b = bounds(d.blank), added = Math.max(0, orderLength - c.originalLengthMm);
      changed.set(d.id, { ...d, blank: added > EPS ? rectangle(0, b.minY, d.widthMm, b.minY + orderLength) : d.blank,
        straightRunProof: { ...common, originalBlank: structuredClone(d.blank), originalLengthMm: c.originalLengthMm, addedLengthMm: added } });
    }
  };
  let run: Candidate[] = [];
  // Generation is face/lane ordered; explicit sort does not reorder the output.
  const ordered = [...demands].sort((a, b) => a.faceId.localeCompare(b.faceId) || a.laneIndex - b.laneIndex);
  for (const d of ordered) {
    const next = candidate(d, profile, boundary, policy.version===1);
    if (!next || run.length && !adjacent(run[run.length - 1], next, profile)) { apply(run); run = []; }
    if (next) run.push(next);
  }
  apply(run);
  return changed.size ? demands.map(d => changed.get(d.id) ?? d) : demands;
}

/** Replays the exact proof for saved/imported solutions. validateDraft also
 * regenerates all demands from the reviewed source polygons, so an imported
 * boundary or original blank cannot redefine the roof geometry. */
export function validateStraightRunProofs(demands: Demand[], profile: Profile, policy: StraightRunPolicy | undefined, sourceRevision: string): Issue[] {
  const issues: Issue[] = [], groups = new Map<string, Demand[]>();
  const error = (id?: string) => issues.push({ severity: 'error' as const, code: 'STRAIGHT_RUN_PROOF', objectId: id,
    message: 'The common straight-sheet length no longer matches its original geometry, complete run, product, or grouping policy. Recalculate the material plan.' });
  if (policy !== undefined && !validStraightRunPolicy(policy)) { error(); return issues; }
  for (const d of demands) if (d.straightRunProof) {
    const group = groups.get(d.straightRunProof.groupId) ?? []; group.push(d); groups.set(d.straightRunProof.groupId, group);
  }
  for (const [id, members] of groups) {
    try {
      if (!policy || members.length < STRAIGHT_RUN_GUARDS.minSheets) { error(id); continue; }
      const originals = members.map(d => { const { straightRunProof, ...rest } = d; return { ...rest, blank: structuredClone(straightRunProof!.originalBlank) }; });
      const first = members[0].straightRunProof!;
      const replayed = normaliseStraightRunLengths(originals, profile, policy, [first.ridgeBoundary, first.eaveBoundary], sourceRevision);
      if (replayed.length !== members.length || replayed.some((d, i) => !d.straightRunProof || !sameStockData(d, members[i]))) error(id);
    } catch { error(id); }
  }
  return issues;
}
