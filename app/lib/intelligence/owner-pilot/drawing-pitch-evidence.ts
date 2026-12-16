import type {Plan, Point} from './core';

export type DrawingPitchObservation = {
  view: string;
  kind: 'elevation' | 'printed';
  a: Point;
  b: Point;
  degrees: number;
  faceMatches?: {faceNumber: number; reason: string; inferred?: boolean}[];
};

const point = {
  type: 'object',
  additionalProperties: false,
  required: ['x', 'y'],
  properties: {x: {type: 'number'}, y: {type: 'number'}},
};

export const drawingPitchObservationSchema = {
  type: 'array',
  items: {
    type: 'object',
    additionalProperties: false,
    required: ['view', 'kind', 'a', 'b', 'printedDegrees', 'faceMatches'],
    properties: {
      view: {type: 'string'},
      kind: {type: 'string', enum: ['elevation', 'printed']},
      a: point,
      b: point,
      printedDegrees: {type: ['number', 'null']},
      faceMatches: {
        type: 'array',
        items: {
          type: 'object',
          additionalProperties: false,
          required: ['faceNumber', 'reason', 'inferred'],
          properties: {faceNumber: {type: 'integer'}, reason: {type: 'string'}, inferred: {type: 'boolean'}},
        },
      },
    },
  },
};

function insideFrame(value: unknown, plan: Pick<Plan, 'width' | 'height'>): value is Point {
  if (!value || typeof value !== 'object') return false;
  const {x, y} = value as Point;
  return Number.isFinite(x) && Number.isFinite(y) && x >= 0 && y >= 0 && x <= plan.width && y <= plan.height;
}

/** Derive rise/run in the undistorted retained frame. A PDF's stated scale
 * cancels from the ratio. The endpoints still require visual review. */
export function readDrawingPitchObservations(raw: unknown, plan: Pick<Plan, 'width' | 'height' | 'renderFrame'>, faceCount = 0): DrawingPitchObservation[] {
  if (!Array.isArray(raw) || raw.length > 12) return [];
  const xUnit = plan.renderFrame ? plan.renderFrame.width / plan.width : 1;
  const yUnit = plan.renderFrame ? plan.renderFrame.height / plan.height : 1;
  const seen = new Set<string>();
  const observations: DrawingPitchObservation[] = [];
  for (const value of raw) {
    if (!value || typeof value !== 'object') continue;
    const {view, kind, a, b, printedDegrees} = value;
    if (typeof view !== 'string' || !view.trim() || view.length > 160 ||
        (kind !== 'elevation' && kind !== 'printed') || !insideFrame(a, plan) || !insideFrame(b, plan)) continue;
    const run = Math.abs(b.x - a.x);
    const rise = Math.abs(b.y - a.y);
    if (kind === 'elevation' ? printedDegrees !== null || run < Math.max(20, plan.width * 0.01) || rise < 2 : run < 2 || rise < 2) continue;
    const angle = kind === 'elevation' ? Math.atan2(rise * yUnit, run * xUnit) * 180 / Math.PI : printedDegrees;
    if (typeof angle !== 'number' || !Number.isFinite(angle) || angle < 0 || angle > 75) continue;
    const key = JSON.stringify([kind, ...[[a.x, a.y], [b.x, b.y]].sort()]);
    if (seen.has(key)) continue;
    seen.add(key);
    const matches = new Map<number, NonNullable<DrawingPitchObservation['faceMatches']>[number]>();
    if (Array.isArray(value.faceMatches) && value.faceMatches.length <= 24) {
      for (const match of value.faceMatches) {
        if (!match || typeof match !== 'object') continue;
        const {faceNumber, reason, inferred} = match;
        if (!Number.isInteger(faceNumber) || faceNumber < 1 || faceNumber > faceCount ||
            typeof reason !== 'string' || !reason.trim() || reason.length > 220 ||
            (inferred !== undefined && typeof inferred !== 'boolean')) continue;
        matches.set(faceNumber, {faceNumber, reason: reason.trim(), ...(inferred ? {inferred:true} : {})});
      }
    }
    const faceMatches = [...matches.values()];
    observations.push({
      view: view.trim(), kind, a: {x: a.x, y: a.y}, b: {x: b.x, y: b.y}, degrees: Math.round(angle * 10) / 10,
      ...(faceMatches.length ? {faceMatches} : {}),
    });
  }
  return observations;
}

const estimatedPitchTolerance = 2;

export function suggestedDrawingPitch(observations: readonly DrawingPitchObservation[], faceNumber: number) {
  const linked = observations.filter(item => item.faceMatches?.some(match => match.faceNumber === faceNumber));
  const direct = linked.filter(item => item.faceMatches?.some(match => match.faceNumber === faceNumber && !match.inferred));
  const readings = direct.length ? direct : linked;
  const angles = readings.map(item => item.degrees);
  const printed = readings.filter(item => item.kind === 'printed');
  // A distinct printed value is meaningful even inside the tolerance for measured angles.
  const conflicts = new Set(printed.map(item => item.degrees)).size > 1 ||
    (angles.length > 1 && Math.round((Math.max(...angles) - Math.min(...angles)) * 10) > estimatedPitchTolerance * 10);
  return {preferred: conflicts ? undefined : printed[0] ?? readings[0], conflicts};
}

/** Share the review value across similar estimates. Keep the individual source
 * readings and their face associations for review and keep printed values exact. */
export function suggestedRoofPitches(observations: readonly DrawingPitchObservation[], faceCount: number) {
  const faces = Array.from({length: faceCount}, (_, index) => {
    const suggestion = suggestedDrawingPitch(observations, index + 1);
    const match = suggestion.preferred?.faceMatches?.find(item => item.faceNumber === index + 1);
    return {...suggestion, degrees: suggestion.preferred?.degrees, match};
  });
  const estimates = faces.filter(face => face.preferred?.kind === 'elevation')
    .sort((a, b) => a.preferred!.degrees - b.preferred!.degrees);
  const groups = estimates.map(face => ({low: face.degrees!, high: face.degrees!, faces: [face]}));
  // Merge the tightest pair first. Bound the whole group so a near estimate
  // cannot break up a tighter pair or chain across distinct slopes.
  for (;;) {
    let closest = -1;
    let span = estimatedPitchTolerance * 10 + 1;
    for (let index = 0; index < groups.length - 1; index++) {
      const combined = Math.round((groups[index + 1].high - groups[index].low) * 10);
      if (combined < span) {
        closest = index;
        span = combined;
      }
    }
    if (closest < 0) break;
    const left = groups[closest];
    const [right] = groups.splice(closest + 1, 1);
    left.high = right.high;
    left.faces.push(...right.faces);
  }
  for (const {low, high, faces} of groups) {
    const midpoint = (low + high) / 2;
    const whole = Math.round(midpoint);
    const shared = whole >= low && whole <= high ? whole : Math.round(midpoint * 10) / 10;
    for (const face of faces) face.degrees = shared;
  }
  return faces;
}
