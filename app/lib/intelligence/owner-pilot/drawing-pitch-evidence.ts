import type {Plan, Point} from './core';

export type DrawingPitchObservation = {
  view: string;
  kind: 'elevation' | 'printed';
  a: Point;
  b: Point;
  degrees: number;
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
    required: ['view', 'kind', 'a', 'b', 'printedDegrees'],
    properties: {
      view: {type: 'string'},
      kind: {type: 'string', enum: ['elevation', 'printed']},
      a: point,
      b: point,
      printedDegrees: {type: ['number', 'null']},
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
export function readDrawingPitchObservations(raw: unknown, plan: Pick<Plan, 'width' | 'height' | 'renderFrame'>): DrawingPitchObservation[] {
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
    observations.push({view: view.trim(), kind, a: {x: a.x, y: a.y}, b: {x: b.x, y: b.y}, degrees: Math.round(angle * 10) / 10});
  }
  return observations;
}
