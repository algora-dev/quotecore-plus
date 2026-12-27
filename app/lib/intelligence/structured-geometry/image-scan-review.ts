/** Read-only image-scan visualization. Same current first scan and calibration as the
 * canonical scan quantity review. No new scan, persisted geometry or commercial approval. */
import {measure, parseCalibration, type Geometry, type State} from '../owner-pilot/core';
import {currentPageScan} from '../owner-pilot/page-image-binding';
import {currentImageCandidate} from '../owner-pilot/source-engine-adapters';
import {analyse, type GeometryDocument, type ModelEdge, type Surface, type Vec} from './core';
import {solveCommonEaves} from './roof-plan-review';
import {reconstruct, type PlaneEvidence} from './reconstruct';

export type ImageJoin = {
  edgeId: string;
  faceIds: string[];
  maxGapMm: number;
  residualMm: number;
};
type EaveBasis = 'gutter' | 'ridge' | 'exterior';
export type ImagePreview = {
  datum: 'preview-assumed';
  commercialAuthorized: false;
  document: GeometryDocument;
  toleranceMm: number;
  maxGapMm: number;
  eaves: {faceId: string; basis: EaveBasis; heightMm: number}[];
};
export type ImageDiagnostics = {
  supportedFaceIds: string[];
  failedJoins: ImageJoin[];
  toleranceMm?: number;
};
export type ImageReviewGroup = ImageDiagnostics & {
  id: string;
  faceIds: string[];
  document: GeometryDocument | null; // Exact native result only.
  preview: ImagePreview | null;
  reason: string | null;
  datum: 'unconfirmed' | 'preview-assumed';
  commercialAuthorized: false;
  sheetDirections: {id: string; pitch: number; downhill: number}[];
};

type Direction = {
  plane: PlaneEvidence;
  basis: EaveBasis;
  at: (point: Vec) => number;
};
type Join = {edgeId: string; edge: ModelEdge; left: number; right: number};
const nativeGap = 1e-6;

// A scan may contain a reversed edge or one long stroke covering several sides.
// Match the projected span, never a nearby corner or a crossing stroke. These
// two pixels are for interpreting labels only and never join separate faces.
function traceLabels(geometry: Geometry, scale: number, edgeIds:readonly string[]) {
  const marks = geometry.edges.map(({kind, points}, i) => ({
    id: edgeIds[i], kind,
    points: points.map(p => [p.x * scale, -p.y * scale, 0] as Vec),
  }));
  return (a: Vec, b: Vec) => {
    const dx = b[0] - a[0], dy = b[1] - a[1], length = Math.hypot(dx,dy);
    const along = (p: Vec) => ((p[0]-a[0])*dx + (p[1]-a[1])*dy) / length;
    const normal = (p: Vec) => ((p[0]-a[0])*dy - (p[1]-a[1])*dx) / length;
    return marks.filter(({points: [p,q]}) => {
      const start = along(p), end = along(q), span = Math.abs(end-start);
      const overlap = Math.min(length, Math.max(start,end)) - Math.max(0, Math.min(start,end));
      return span > 0 && overlap >= Math.min(length, span) * 0.8 &&
        Math.abs(normal(p)-normal(q)) <= span * 0.05 &&
        Math.max(Math.abs(normal(p)), Math.abs(normal(q))) <= 2 * scale;
    });
  };
}

function directions(face: Surface, pitch: number | null, edges: ModelEdge[], labels: ReturnType<typeof traceLabels>) {
  if (!pitch || pitch < 0) return [];
  const options: Direction[] = [];
  for (let i = 0; i < face.outer.length; i++) {
    const a = face.outer[i], b = face.outer[(i+1) % face.outer.length];
    const dx = b[0]-a[0], dy = b[1]-a[1], length = Math.hypot(dx,dy);
    const along = (p: Vec) => ((p[0]-a[0])*dx + (p[1]-a[1])*dy) / length;
    const normal = (p: Vec) => ((p[0]-a[0])*dy - (p[1]-a[1])*dx) / length;
    const boundary = edges.filter(e => e.faces.includes(face.id) && [e.a,e.b].every(
      p => Math.abs(normal(p)) <= nativeGap && along(p) >= -nativeGap && along(p) <= length + nativeGap,
    ));
    const marks = labels(a,b);
    if (marks.some(m => m.kind === 'barge')) continue;
    const outside = boundary.length > 0 && boundary.every(e => e.faces.length === 1);
    const ridge = !outside && boundary.some(e => e.faces.length === 2) && marks.some(m => m.kind === 'ridge');
    if (!outside && !ridge) continue;
    // A ridge supplies the opposite normal when a gable face has no exposed eave.
    // Its lowest vertex is a relative anchor only. No barge is used as a gutter.
    const spans = face.outer.map(normal);
    if (Math.min(...spans) < -nativeGap && Math.max(...spans) > nativeGap) continue;
    const sign = (Math.max(...spans) > nativeGap ? -1 : 1) * (ridge ? -1 : 1);
    const downhill = (Math.atan2(-sign*dx, sign*dy)*180/Math.PI+360)%360;
    const anchorVertex = ridge ? spans.indexOf(sign > 0 ? Math.max(...spans) : Math.min(...spans)) : i;
    const basis = ridge ? 'ridge' : marks.some(m => m.kind === 'gutter') ? 'gutter' : 'exterior';
    const at = (p: Vec) => -Math.tan(pitch*Math.PI/180)*sign*(normal(p)-spans[anchorVertex]);
    const plane = {id:face.id,pitch,downhill,anchorVertex,height:0,reference:`Image preview based on ${basis}`};
    options.push({plane, basis, at});
  }
  for (const basis of ['gutter','ridge','exterior']) {
    const preferred = options.filter(o => o.basis === basis);
    if (preferred.length) return preferred.filter((o,i) => preferred.findIndex(
      p => Math.abs(Math.sin((o.plane.downhill-p.plane.downhill)*Math.PI/360)) < 1e-8,
    ) === i);
  }
  return [];
}

// Usually the trace identifies one normal per face. On unlabelled sides, rank
// plausible alternatives by their common-eave endpoint errors. An ambiguous
// minimum or exhausted search cannot establish a direction for the preview.
function chooseDirections(options: Direction[][], joins: Join[]) {
  let best: Direction[] | null = null, score = Infinity, tied = false, visits = 0;
  const chosen: Direction[] = [];
  const visit = (i: number, error: number) => {
    if (++visits > 20000 || error > score + 1e-12) return;
    if (i === options.length) {
      tied = Math.abs(error-score) <= 1e-12;
      if (!tied) { best = [...chosen]; score = error; }
      return;
    }
    for (const option of options[i]) {
      chosen[i] = option;
      let next = error;
      for (const {left,right,edge} of joins) {
        if (Math.max(left,right) !== i) continue;
        const a = chosen[left], b = chosen[right];
        if (Math.abs(a.plane.pitch-b.plane.pitch)<1e-8 &&
            Math.abs(Math.sin((a.plane.downhill-b.plane.downhill)*Math.PI/360))<1e-8) {
          next = Infinity;
          break;
        }
        for (const p of [edge.a,edge.b]) next += (a.at(p)-b.at(p))**2;
      }
      if (Number.isFinite(next)) visit(i+1,next);
      if (visits > 20000) return;
    }
  };
  visit(0,0);
  return visits > 20000 || tied ? null : best as Direction[] | null;
}

function fitPreview(doc: GeometryDocument, layer: string, choices: Direction[], joins: Join[], tolerance: number) {
  const constraints = joins.map(join => {
    const {left,right,edge} = join;
    const diffs = [edge.a,edge.b].map(p => choices[left].at(p)-choices[right].at(p));
    return {...join, low: Math.min(...diffs), high: Math.max(...diffs)};
  });
  // Fit h[right] - h[left] to the two endpoint differences of each join.
  // The least-squares normal matrix is a graph Laplacian. Pinning the first
  // eave makes it positive definite within this connected group (at most 24
  // faces). Every cycle contributes, without shifting any vertices in plan.
  const n = choices.length;
  const rows = choices.map(() => new Float64Array(n+1));
  rows[0][0] = 1;
  for (const {left,right,low,high} of constraints) {
    const target = (low+high)/2;
    rows[left][left]++;
    rows[right][right]++;
    rows[left][right]--;
    rows[right][left]--;
    rows[left][n] -= target;
    rows[right][n] += target;
  }
  for (let i=0; i<n; i++) {
    const pivot = rows[i][i];
    if (pivot <= 0) return {failedJoins:[],preview:null};
    for (let k=i; k<=n; k++) rows[i][k] /= pivot;
    for (let j=0; j<n; j++) {
      if (i === j) continue;
      const factor = rows[j][i];
      for (let k=i; k<=n; k++) rows[j][k] -= factor*rows[i][k];
    }
  }
  const heights = rows.map(row => row[n]);
  const minimum = Math.min(...heights);
  const planes = choices.map(({plane},i) => ({...plane,height:heights[i]-minimum}));
  const gaps = constraints.map(({edgeId,edge,left,right,low,high}) => {
    const delta = heights[right]-heights[left];
    return {edgeId,faceIds:edge.faces,maxGapMm:1000*Math.max(Math.abs(low),Math.abs(high)),
      residualMm:1000*Math.max(Math.abs(low-delta),Math.abs(high-delta))};
  });
  const failedJoins = gaps.filter(g => Math.max(g.maxGapMm,g.residualMm) > nativeGap*1000);
  const maxGapMm = Math.max(...gaps.map(g => g.residualMm));
  const held = {failedJoins,preview:null};
  if (maxGapMm > tolerance*1000 || planes.some(p => p.height > 10000)) return held;
  // The strict solver still reports its original gaps. Its conditionalSurface
  // is deliberately never read or used to supply quantities on this path.
  const result = reconstruct(doc,layer,{sourceHash:doc.sourceHash,layer,planes});
  if (result.gaps.some(g => g.maxGap > tolerance) || result.metrics.overlap > 1e-7 ||
      result.metrics.issues.includes('Non-manifold or ambiguous shared boundary')) return held;
  const preview: ImagePreview = {
    datum:'preview-assumed',commercialAuthorized:false,toleranceMm:tolerance*1000,maxGapMm,
    eaves:planes.map((p,i) => ({faceId:p.id,basis:choices[i].basis,heightMm:p.height*1000})),
    document:{...result.document,engine:'Conditional 3D Preview',issues:[
      'Assumed image directions and relative eave heights for this group only. Excluded from quantities and pricing.',
    ]},
  };
  return {failedJoins,preview};
}
export function imageScanReview(s: State, {conditionalPreview = true, previewWithoutFace}: {conditionalPreview?:boolean;previewWithoutFace?:string} = {}) {
 if(!s.source||!s.plan||!s.calibration||s.source.kind==='image'&&s.source.hash!==s.plan.hash)return null;
 if(s.scanCalibration&&(s.scanCalibration.sourceHash!==s.source.hash||s.scanCalibration.imageHash!==s.plan.hash||s.scanCalibration.page!==s.plan.page))return null;
 const scan=currentPageScan(s);
 if(!scan)return null;
 const candidate=currentImageCandidate(s.source,s.plan,scan,s.imagePitchCorrection,s.imageJunctionDecisions);
 // The optional face filter is used only by the viewer. It is not a scope decision.
 const faceIds=candidate.pricingFaceIds.filter(id=>id!==previewWithoutFace);
 const geometry=previewWithoutFace?{...candidate.pricingGeometry,faces:candidate.pricingGeometry.faces.filter((_,index)=>candidate.pricingFaceIds[index]!==previewWithoutFace)}
  :candidate.pricingGeometry;
 const calibration=parseCalibration(s.calibration,s.plan),m=measure(geometry,calibration);
 if(!Number.isFinite(m.scale)||m.scale<=0)throw Error('Invalid image calibration');
 const vertices=geometry.faces.reduce((n,f)=>n+f.points.length,0);if(vertices>1200)throw Error('Image roof exceeds native preview limit');
 const layer=`scan:${scan.requestId}:${s.plan.hash}:${JSON.stringify(calibration)}`;
 const plan:GeometryDocument={schemaVersion:1,format:'image',basis:'planar-linework',sourceHash:s.source.hash,engine:'Calibrated image scan / native plane preview',units:'candidate metres from confirmed image scale',origin:[0,0,0],faces:geometry.faces.map((f,i)=>({id:faceIds[i],sourceRefs:[`Image scan ${scan.requestId}: face ${faceIds[i].slice(10)}`],outer:f.points.map(p=>[p.x*m.scale,-p.y*m.scale,0] as Vec),holes:[]})),inventory:{faces:geometry.faces.length},layers:{},issues:['Image interpretation; unknown openings, concealed surfaces and levels. Relative common eave is an unconfirmed hypothesis.']};
 const labels = traceLabels(geometry,m.scale,candidate.pricingEdgeIds);
 const base = {
   plan,scale:m.scale,scanId:scan.requestId,projected:m.plan,gross:m.surface,groupResults:[] as ImageReviewGroup[],
   preview:null,commercialAuthorized:false as const,supportedFaceIds:[] as string[],failedJoins:[] as ImageJoin[],
 };
 const planar=analyse(plan);if(planar.overlap>1e-7||planar.issues.includes('Non-manifold or ambiguous shared boundary'))return {...base,document:null,reason:'Roof boundaries overlap or have ambiguous shared edges.'};
 // Each disconnected group can be inspected using the same native solver, but
 // independently chosen zero eaves never imply a common surveyed height.
 const groups:string[][]=[],unseen=new Set(plan.faces.map(f=>f.id));
 while(unseen.size){const ids=[unseen.values().next().value!];unseen.delete(ids[0]);for(let i=0;i<ids.length;i++)for(const e of planar.edges.filter(e=>e.faces.length===2&&e.faces.includes(ids[i])))for(const id of e.faces)if(unseen.delete(id))ids.push(id);groups.push(ids);}
 const groupResults:ImageReviewGroup[]=groups.map((ids,index)=>{
  const subset={...plan,faces:plan.faces.filter(f=>ids.includes(f.id))},indices=subset.faces.map(f=>plan.faces.findIndex(p=>p.id===f.id)),id=`image-group-${index+1}`;
  const groupEdges = planar.edges.filter(e => e.faces.every(f => ids.includes(f)));
  const options = subset.faces.map((f,i) => directions(f,geometry.faces[indices[i]].pitch,groupEdges,labels));
  const supportedFaceIds = subset.faces.filter((_,i) => options[i].length).map(f => f.id);
  // A uniquely supported fall is usable for cutting this face even if adjacent
  // planes cannot share an elevation. Keep height and join tolerances out of it.
  const sheetDirections = options.flatMap(o => o.length === 1 ? [o[0].plane] : []);
  const held = (reason:string): ImageReviewGroup => ({
    id,faceIds:ids,document:null,preview:null,reason,datum:'unconfirmed',commercialAuthorized:false,
    supportedFaceIds,failedJoins:[],sheetDirections,
  });
  if (indices.some(i => geometry.faces[i].pitch === null || geometry.faces[i].pitch! <= 0))
    return held('One or more roof pitches are missing or flat. No 3D arrangement is assumed.');
  const pitch = geometry.faces[indices[0]].pitch!;
  const overrides = indices.map(i => ({face:plan.faces[i].id,pitch:geometry.faces[i].pitch!}));
  // A single isolated face has no neighbouring plane to check its fall against.
  const hints = ids.length === 1 ? [] : options.flatMap(o => o.length === 1 && o[0].basis === 'gutter'
    ? [{face:o[0].plane.id,edge:o[0].plane.anchorVertex}] : []);
  const solved = solveCommonEaves(subset,layer,pitch,0,
    'Unconfirmed common relative eave hypothesis from the current calibrated image scan',hints,overrides);
  const exact = solved.reconstruction;
  if (exact && exact.planes.every(p => {
    const ring = subset.faces.find(f => f.id === p.id)!.outer;
    return !labels(ring[p.anchorVertex],ring[(p.anchorVertex+1)%ring.length]).some(e => e.kind === 'barge');
  })) {
    const result = reconstruct(subset,layer,exact);
    const expected = indices.reduce((n,i) => n+m.faces[i].surface!,0);
    const delta = Math.abs((result.conditionalSurface??Infinity)-expected);
    if (result.selected !== subset.faces.length || result.gaps.length ||
        result.conditionalSurface === null || delta > Math.max(1e-6,expected*1e-8))
      return held('Native geometry and scan measurements disagree. Model withheld.');
    return {...held(''),document:result.document,reason:null,supportedFaceIds:ids,sheetDirections:exact.planes.map((plane,i)=>options[i].length===1?options[i][0].plane:plane)};
  }
  const reason = solved.reason ?? 'An inferred eave conflicts with a scanned barge.';
  if (!conditionalPreview || ids.length < 2 || supportedFaceIds.length !== ids.length) return held(reason);
  const joins = groupEdges.filter(e => e.faces.length === 2).map((edge,i) => {
    const matches = labels(edge.a,edge.b);
    const [left,right] = edge.faces.map(id => subset.faces.findIndex(f => f.id === id));
    return {edge, left, right,edgeId:matches.length === 1 ? matches[0].id : `${id}-join-${i+1}`};
  });
  const choices = chooseDirections(options,joins);
  if (!choices) return held(reason);
  // Display-only envelope: 0.5% of the retained raster's long side, limited
  // to 4% of this group's diagonal and 400 mm even on large scans.
  const vertices = subset.faces.flatMap(f => f.outer);
  const extent = (axis:number) => Math.max(...vertices.map(p=>p[axis]))-Math.min(...vertices.map(p=>p[axis]));
  const tolerance = Math.min(.4, .005*m.scale*Math.max(s.plan!.width,s.plan!.height),
    .04*Math.hypot(extent(0),extent(1)));
  const fit = fitPreview(subset,layer,choices,joins,tolerance);
  const worst = Math.max(0,...fit.failedJoins.map(join => join.residualMm));
  const message = !fit.preview && worst > tolerance*1000
    ? `The remaining join gap of ${worst.toFixed(1)} mm exceeds this image’s preview limit of ${(1000*tolerance).toFixed(1)} mm.`
    : reason;
  return {...held(message),...fit,toleranceMm:tolerance*1000,datum:fit.preview ? 'preview-assumed' : 'unconfirmed',
    sheetDirections:fit.preview ? choices.map(({plane})=>plane) : sheetDirections};
 });
 const single = groupResults.length === 1 ? groupResults[0] : null;
 return {
   ...base,groupResults,document:single?.document??null,preview:single?.preview??null,
   supportedFaceIds:groupResults.flatMap(g => g.supportedFaceIds),
   failedJoins:groupResults.flatMap(g => g.failedJoins),
   reason:groupResults.length>1
     ? 'Separate or disconnected roof groups have no established relative height. Inspect each supported group separately and compare with the original plan.'
     : single ? single.reason : 'No supported image roof group.',
 };
}
