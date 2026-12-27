import type {State} from '../owner-pilot/core';
import type {DrainageRule} from '../owner-pilot/drainage-rule';
import type {XY} from './pdf-evidence';
import type {RoofReviewEdge,RoofReviewFace,RoofReviewView} from './roof-review-view';
import type {PerimeterPointFeature,PerimeterSummary} from './roof-perimeter-features';

type End = {point: XY; edge: RoofReviewEdge; faces: RoofReviewFace[]; height: number | null};
export type DownpipeRun = {
  id: string;
  binding: string;
  edges: RoofReviewEdge[];
  faces: RoofReviewFace[];
  projectedM2: number | null;
  slopingM2: number | null;
  count: number | null;
  dropM: number | null;
  reason: string;
  marker?: PerimeterPointFeature;
};

export type DownpipeDraft = {runId:string;binding:string;count:number|null;dropM:number|null};

/** A reviewed quantity can cover many outlets on one run. Only the original
 * candidate has coordinates. Leaving a count blank means it is still unknown. */
export function reviewedDownpipeRuns(runs:readonly DownpipeRun[],drafts:readonly DownpipeDraft[]=[]){
  const items=runs.map(run=>{
    const draft=drafts.find(item=>item.runId===run.id&&item.binding===run.binding);
    const count=draft?draft.count:run.count;
    return {run,draft,count,dropM:draft?draft.dropM:run.dropM,marker:count!==null&&count>0?run.marker:undefined};
  });
  return {
    items,markers:items.flatMap(item=>item.marker?[item.marker]:[]),
    total:items.reduce((sum,item)=>sum+(item.count??0),0),
    pendingRuns:items.filter(item=>item.count===null).length,
  };
}

export function drawingOutletNotes(state: State,view: RoofReviewView) {
  if (state.dossier?.sourceHash !== view.sourceHash) return [];
  return state.dossier.pages.filter(page=>!page.drawingIndex).flatMap(page=>
    page.hits.filter(hit=>/\b(?:down[ -]?pipes?|rainwater outlets?|rwp|scuppers?|rainheads?|dp|(?:max(?:imum)?|allowable)\s+(?:roof\s+)?catchment)\b/i.test(hit.excerpt))
      .map(hit=>({page:page.page,excerpt:hit.excerpt})));
}

export function saveDownpipeDraft(existing: DownpipeDraft[],runs: DownpipeRun[],value: unknown): DownpipeDraft[] {
  if (!value || typeof value!=='object') throw Error('Choose a gutter run to review.');
  const draft = value as Record<string,unknown>;
  const run = runs.find(candidate=>candidate.id===draft.runId&&candidate.binding===draft.binding);
  if (!run) throw Error('The gutter run changed. Reopen Measurements and review the current drawing.');
  const count = draft.count, dropM = draft.dropM;
  if (count!==null && (typeof count!=='number'||!Number.isInteger(count)||count<0||count>1000) ||
      dropM!==null && (typeof dropM!=='number'||!Number.isFinite(dropM)||dropM<=0||dropM>100) ||
      (count===0 && dropM!==null)) throw Error('Enter a whole outlet count between 0 and 1,000 and an optional drop up to 100 m.');
  const rest = existing.filter(item=>item.binding!==run.binding);
  if (draft.reset===true) return rest;
  if (rest.length>=200) throw Error('This drawing has reached the saved gutter review limit.');
  return [...rest,{runId:run.id,binding:run.binding,count:count as number|null,dropM:dropM as number|null}];
}

const distance = (a: XY,b: XY) => Math.hypot(a[0]-b[0],a[1]-b[1]);

function onSegment(point: XY, a: XY, b: XY, tolerance: number) {
  const length = distance(a,b);
  if (length <= tolerance) return false;
  const x = point[0]-a[0], y = point[1]-a[1];
  const dx = (b[0]-a[0])/length, dy = (b[1]-a[1])/length;
  const along = x*dx+y*dy;
  return Math.abs(x*dy-y*dx) <= tolerance && along >= -tolerance && along <= length+tolerance;
}

function adjacentFaces(edge: RoofReviewEdge, faces: RoofReviewFace[], tolerance: number) {
  if (edge.faces.length) return faces.filter(face => edge.faces.includes(face.id));
  return faces.filter(face => face.ring.some((a,index) => {
    const b = face.ring[(index+1)%face.ring.length];
    return onSegment(edge.a,a,b,tolerance) && onSegment(edge.b,a,b,tolerance);
  }));
}

function knownHeight(view: RoofReviewView, point: XY, faces: RoofReviewFace[], tolerance: number) {
  if (view.method === 'image-scan') return null;
  const heights = [];
  for (const face of faces) {
    const index = face.ring.findIndex(vertex => distance(vertex,point) <= tolerance);
    for (const group of view.groups) {
      if (group.datum !== 'source' && group.datum !== 'evidenced') continue;
      const source = group.document?.faces.find(candidate => candidate.id === face.id);
      if (index >= 0 && source?.outer.length === face.ring.length) heights.push(source.outer[index][2]);
    }
  }
  return heights.length && Math.max(...heights)-Math.min(...heights) <= 0.02 ? heights[0] : null;
}

const total = (faces: RoofReviewFace[], key: 'projected'|'gross') =>
  faces.length && faces.every(face => face[key] !== null)
    ? faces.reduce((sum,face) => sum+face[key]!,0) : null;

export function deriveDownpipeRuns(view: RoofReviewView, perimeter: PerimeterSummary, rule: DrainageRule, drawingNotes: string[]): DownpipeRun[] {
  if (!rule.enabled) return [];
  // The scan's reconstructed overlay duplicates interpreted edges and assumes a common eave.
  const edges = view.edges.filter(edge => view.method !== 'image-scan' || !edge.id.startsWith('native-scan-edge-'));
  const points = edges.flatMap(edge => [edge.a,edge.b]);
  if (!points.length) return [];
  const xs = points.map(point => point[0]), ys = points.map(point => point[1]);
  const tolerance = Math.max(0.00001, Math.max(Math.max(...xs)-Math.min(...xs),Math.max(...ys)-Math.min(...ys))*0.0001);
  const gutterIds = new Set(perimeter.spoutingEdgeIds), rakeIds = new Set(perimeter.bargeEdgeIds);
  const gutter = edges.filter(edge => gutterIds.has(edge.id) && distance(edge.a,edge.b)>tolerance && edge.faces.length<=1);
  const rakes = edges.filter(edge => rakeIds.has(edge.id));
  const associations = new Map(edges.map(edge => [edge.id,adjacentFaces(edge,view.faces,tolerance)]));
  const end = (edge: RoofReviewEdge,point: XY): End => {
    const faces = associations.get(edge.id) ?? [];
    return {point,edge,faces,height:knownHeight(view,point,faces,tolerance)};
  };
  const connects = (a: End,b: End) => {
    if (a.edge.id === b.edge.id || distance(a.point,b.point)>tolerance) return false;
    if (a.height !== null && b.height !== null && Math.abs(a.height-b.height)>0.02) return false;
    const aGroups = a.faces.flatMap(face => face.groups), bGroups = b.faces.flatMap(face => face.groups);
    return view.method === 'image-scan' || !aGroups.length || !bGroups.length ||
      aGroups.some(group => bGroups.includes(group)) || (a.height !== null && b.height !== null);
  };
  const ends = gutter.flatMap(edge => [end(edge,edge.a),end(edge,edge.b)]);
  const rakeEnds = rakes.flatMap(edge => [end(edge,edge.a),end(edge,edge.b)]);
  const neighbors = ends.map(first => ends.filter(second => connects(first,second)));
  const visited = new Set<string>();
  const runs = [];
  for (const first of gutter) {
    if (visited.has(first.id)) continue;
    const queue = [first];
    const runEdges = [];
    visited.add(first.id);
    for (const edge of queue) {
      runEdges.push(edge);
      for (const next of [...neighbors[gutter.indexOf(edge)*2],...neighbors[gutter.indexOf(edge)*2+1]]) {
        if (visited.has(next.edge.id)) continue;
        visited.add(next.edge.id);
        queue.push(next.edge);
      }
    }
    const runEnds = runEdges.flatMap(edge => {
      const index = gutter.indexOf(edge)*2;
      return [index,index+1];
    });
    const open = runEnds.filter(index => !neighbors[index].length).map(index => ends[index]);
    const gableEnds = open.filter(tip => rakeEnds.some(rake => connects(tip,rake)));
    const faceMap = new Map(runEdges.flatMap(edge => associations.get(edge.id) ?? []).map(face => [face.id,face]));
    const faces = [...faceMap.values()];
    const branched = runEnds.some(index => neighbors[index].length>1);
    const complete = runEdges.every(edge => associations.get(edge.id)?.length === 1);
    const closed = !open.length && runEdges.length>=3 && !branched;
    runs.push({runEdges,faces,gableEnds,branched,complete,closed});
  }
  const faceUse = new Map<string,number>();
  for (const run of runs) {
    for (const face of run.faces) faceUse.set(face.id,(faceUse.get(face.id) ?? 0)+1);
  }
  // Unlocated explicit outlet/spec evidence goes to review before a generic allowance.
  const hasOutletEvidence = drawingNotes.length>0;
  const hasUnassignedFaces = view.faces.some(face => !faceUse.has(face.id));
  return runs.map(({runEdges,faces,gableEnds,branched,complete,closed},index) => {
    const shared = faces.some(face => (faceUse.get(face.id) ?? 0)>1);
    const projectedM2 = complete && !shared ? total(faces,'projected') : null;
    const slopingM2 = complete && !shared ? total(faces,'gross') : null;
    let count: number | null = null;
    let reason: string;
    if (hasOutletEvidence) reason = 'Match the drawing’s outlet notes and locations to this run.';
    else if (branched) reason = 'Check the gutter junction and any separate levels.';
    else if (gableEnds.length) {
      count = 1;
      reason = 'Independent run ends at a gable. Check the fall and discharge point.';
    } else if (!closed) reason = 'Check the outlet at the end of this open run.';
    else if (rule.continuousAreaM2 === null) reason = 'Continuous gutter. The area allowance is off.';
    else if (view.provisional || hasUnassignedFaces || slopingM2 === null || slopingM2<=0) reason = 'Establish the full sloping catchment and any split falls.';
    else {
      count = Math.ceil(slopingM2/rule.continuousAreaM2);
      reason = `Continuous gutter allowance of ${rule.continuousAreaM2} m² of sloping roof per outlet. Check positions and falls.`;
    }
    const id = runEdges.map(edge => edge.id).sort().join(',');
    // A unique gable endpoint gives a review target. Two possible ends need fall evidence.
    const marker: PerimeterPointFeature | undefined = count === 1 && gableEnds.length === 1 ? {
      id: `downpipe-${id}`, kind: 'downpipe', label: `Gutter run ${index+1} · possible outlet`,
      point: gableEnds[0].point, incidentEdgeIds: runEdges.map(edge => edge.id),
      systems: ['spouting','drainage'], reviewCandidate: true,
      evidence: `Pending position. ${faces.length ? 'Adjacent faces '+faces.map(face => face.label).join(', ')+'. ' : ''}${reason}`,
    } : undefined;
    const binding = JSON.stringify([view.sourceHash,view.page??null,view.method,
      view.original.kind==='image'?view.original.hash:null,
      runEdges.map(edge=>[edge.id,edge.a,edge.b]),faces.map(face=>face.id)]);
    return {id,binding,edges:runEdges,faces,projectedM2,slopingM2,count,
      dropM:count === null ? null : rule.storeyHeightM,reason,marker};
  });
}
