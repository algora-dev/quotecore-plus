type Point = [number, number];
type Edge = {id: string; a: Point; b: Point; kind: string};
type Face = {id: string; ring: Point[]; pitch: number; downhill: number};
export type RoofJunction = {
  faceId: string; point: Point; end?: Point; kind: 'valley' | 'hip';
  edgeIds: [string, string]; holdReuse: boolean;
};

const subtract = (a: Point, b: Point): Point => [a[0]-b[0], a[1]-b[1]];
const length = (p: Point) => Math.hypot(...p);
const dot = (a: Point, b: Point) => a[0]*b[0]+a[1]*b[1];
const cross = (a: Point, b: Point) => a[0]*b[1]-a[1]*b[0];
const EPS = .025; // Metres. Match snapped scan lines without joining separated ends.
const nearby = (a: Point, b: Point) => length(subtract(a,b)) <= EPS;
const vector = (p: Point): Point => [p[0]/length(p), p[1]/length(p)];
const hip = (e: Edge) => e.kind === 'hip' || e.kind === 'broken_hip';

function covers(side: [Point, Point], edge: Edge) {
  const axis = subtract(side[1],side[0]), span = length(axis);
  if (span <= EPS) return false;
  const unit = vector(axis);
  return [edge.a,edge.b].every(p => {
    const d = subtract(p,side[0]), at = dot(d,unit);
    return Math.abs(cross(d,unit)) <= EPS && at >= -EPS && at <= span+EPS;
  });
}

function onSegment(point: Point, a: Point, b: Point) {
  const axis = subtract(b,a), span = length(axis);
  if (span<=EPS) return false;
  const unit = vector(axis), delta = subtract(point,a), position = dot(delta,unit);
  return Math.abs(cross(delta,unit))<=EPS && position>=-EPS && position<=span+EPS;
}

function gradient(face: Face): Point {
  const fall = face.downhill*Math.PI/180, slope = Math.tan(face.pitch*Math.PI/180);
  return [-slope*Math.cos(fall), -slope*Math.sin(fall)];
}

function inside(p: Point, ring: Point[]) {
  return ring.reduce((hit,[x,y],i) => {
    const [px,py] = ring[(i+ring.length-1)%ring.length];
    return (y>p[1])!==(py>p[1]) && p[0]<(px-x)*(p[1]-y)/(py-y)+x ? !hit : hit;
  },false);
}

function ridgeEnd(point: Point, direction: Point, ring: Point[], edges: Edge[]) {
  const intersections = ring.flatMap((a,i) => {
    const b = ring[(i+1)%ring.length], segment = subtract(b,a), from = subtract(a,point);
    const det = cross(direction,segment);
    if (Math.abs(det)<1e-8) return [];
    const distance = cross(from,segment)/det, portion = cross(from,direction)/det;
    const end: Point = [point[0]+distance*direction[0],point[1]+distance*direction[1]];
    return distance>.15 && portion>=0 && portion<=1 ? [{distance,end,side:[a,b] as [Point,Point]}] : [];
  }).sort((a,b) => a.distance-b.distance);
  const first = intersections[0];
  if (!first || !inside([point[0]+direction[0]*first.distance/2,point[1]+direction[1]*first.distance/2],ring)) return;
  // A crest cannot be projected through a known gutter or other classified cut.
  const known = edges.filter(e => covers(first.side,e) && onSegment(first.end,e.a,e.b));
  if (!known.some(e => e.kind==='unknown' || e.kind==='uncertain' || e.kind==='barge')
    || known.some(e => !['unknown','uncertain','barge'].includes(e.kind))) return;
  return first.end;
}

/** Missing-ridge candidates never become measured edges. The stronger stock
 * hold requires both valley joins to disagree with the inferred single plane. */
export function possibleRoofJunctions(faces: Face[], edges: Edge[]): RoofJunction[] {
  const sides = new Map(faces.map(f => [f.id,f.ring.map((a,i) => [a,f.ring[(i+1)%f.ring.length]] as [Point,Point])]));
  const onFace = (f: Face,e: Edge) => sides.get(f.id)!.some(side => covers(side,e));
  const findings: RoofJunction[] = [];
  for (const face of faces) for (const [i,point] of face.ring.entries()) {
    const before = face.ring[(i+face.ring.length-1)%face.ring.length], after = face.ring[(i+1)%face.ring.length];
    const atPoint = edges.filter(e => nearby(point,e.a) || nearby(point,e.b));
    const left = atPoint.find(e => covers([point,before],e) && (e.kind==='valley' || hip(e)));
    const right = atPoint.find(e => covers([point,after],e) && (e.kind==='valley' || hip(e)));
    if (!left || !right || left===right || hip(left)!==hip(right)) continue;
    const kind = hip(left) ? 'hip' : 'valley';
    if (kind==='hip' && atPoint.filter(hip).length>2) continue; // Hip apex can close without a ridge.
    const u = vector(subtract(before,point)), v = vector(subtract(after,point));
    const bisector: Point = [u[0]+v[0],u[1]+v[1]];
    if (Math.abs(cross(u,v))<.12 || length(bisector)<.15) continue;
    const axis = vector(bisector);
    const hasRidge = atPoint.some(e => {
      if (e.kind!=='ridge') return false;
      const delta = subtract(nearby(point,e.a)?e.b:e.a,point);
      return length(delta)>EPS && Math.abs(dot(vector(delta),axis))>.8;
    });
    if (hasRidge) continue;
    const incompatible = [left,right].every(edge => {
      const neighbors = faces.filter(f => f.id!==face.id && onFace(f,edge));
      const span = subtract(edge.b,edge.a);
      return neighbors.length===1 && Math.abs(dot(subtract(gradient(face),gradient(neighbors[0])),span))>Math.max(.15,.08*length(span));
    });
    if (!incompatible) continue;
    const end = ridgeEnd(point,axis,face.ring,edges);
    // A pair of hips may close at a point. Draw a line only with an
    // independent terminal boundary capable of carrying a ridge.
    findings.push({faceId:face.id,point,...(end?{end}:{}),kind,edgeIds:[left.id,right.id],holdReuse:incompatible && kind==='valley'});
  }
  return findings;
}
