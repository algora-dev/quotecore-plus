/** R6.5B3.4: dimension-driven, read-only reconstruction. All physical coordinates
 * are metres in a common x/y-down datum, NOT calibrated scene coordinates.
 * Input associations are supplied by an authorized, independently reviewed
 * source adapter; this module neither recognizes annotations nor authenticates
 * documents. Never persist its results as native measurements or pricing. */
import {parseDistanceSuggestion,UNIT_TO_METERS} from './calibrationCandidates';
import type {DistanceUnit,Point} from './calibrationTypes';
import {canonicalFingerprint,containsPoint,distance,dot,projection,signedArea,sub,unit,validateRing} from './offcuts/core/math';
import {area,fromRing,intersect,subtract,unionAll} from './offcuts/core/regions';
import {sceneToSurface} from './offcuts/core/material';
import {buildSharedTopology} from './offcuts/core/sharedTopology';
import type {RoofFace,RoofInput} from './offcuts/core/types';
export type Source={id:string;documentHash:string;revision:string;pageIndex:number;viewId:string;kind:'plan'|'elevation'|'section'|'specification'};
export type Citation={sourceId:string;locator:string;raw:string};
export type Station={id:string;pixel:number}; // independently associated axis station, not snapped from Scan Assist
export type GridPoint={x:string;y:string};
export type Dimension={id:string;axis:'x'|'y';from:string;to:string;text:string;unitNote?:DistanceUnit;unitEvidence?:Citation;cite:Citation};
export type RingRef={id:string;points:GridPoint[];cite:Citation};
export type Face=RingRef&{pitchDeg:number|null;downhill?:{from:GridPoint;to:GridPoint};pitchEvidence?:Citation;directionEvidence:Citation};
export type Height={id:string;faceId:string;at:GridPoint;metres:number;cite:Citation};
export type PitchCheck={id:string;faceId:string;degrees:number;cite:Citation};
export type Opening=RingRef&{faceId:string};
export type ReconstructionInput={revision:string;sources:Source[];planId:string;rasterSha256:string;sourceWidth:number;sourceHeight:number;stations:{x:Station[];y:Station[]};dimensions:Dimension[];footprints:RingRef[];faces:Face[];heights:Height[];pitchChecks?:PitchCheck[];openings:Opening[];scope:{facesComplete:boolean;openingsComplete:boolean;cite:Citation};declaredNotToScale?:Citation;scaleSpreadLimitPct:number};
export type Binding={revision:string;sources:Source[];planId:string;rasterSha256:string;sourceWidth:number;sourceHeight:number};
export type Finding={code:string;ids:string[];residual?:number;detail?:string};
export type ScaleRow={id:string;axis:'x'|'y';metresPerPixel:number;spanM:number;spanPx:number;cite:Citation};
export type PhysicalFace={id:string;points:Point[];sourcePoints:Point[];pitchDeg:number;downhill:Point;gradient:Point;datumM:number;pitchEvidence:Citation[];directionEvidence:Citation;planM2:number;grossM2:number;openingM2:number;netM2:number|null};
export type Edge={id:string;faces:string[];a:Point&{z:number};b:Point&{z:number};lengthM:number;kind:'perimeter'|'ridge'|'hip'|'valley'|'coplanar'|'unclassified'};
export type Result={state:'held'|'plan_candidate'|'roof_candidate';revision:string;rasterSha256:string;sourceWidth:number;sourceHeight:number;planId:string;planViewId:string|null;findings:Finding[];scaleRows:ScaleRow[];scaleStatus:'not_assessed'|'declared_not_to_scale'|'inconsistent_proportions'|'nonuniform_axes'|'consistent_with_references';stations:{x:Record<string,number>;y:Record<string,number>};footprints:{id:string;points:Point[];sourcePoints:Point[]}[];faces:PhysicalFace[];openings:{id:string;faceId:string;points:Point[];sourcePoints:Point[]}[];edges:Edge[];totals:{planM2:number;grossM2:number|null;openingM2:number|null;netM2:number|null;openingCount:number|null;openingPerimeterM:number|null;edgeM:Record<Edge['kind'],number>|null}|null;writeAuthorized:false;quantityApproved:false};
const EPS=1e-7; // numerical only, not an accepted field tolerance
const validId=(s:unknown):s is string=>typeof s==='string'&&/^[A-Za-z0-9][A-Za-z0-9_.:-]{0,127}$/.test(s)&&!['constructor','prototype'].includes(s);
const sha=(s:unknown)=>typeof s==='string'&&/^[a-f0-9]{64}$/.test(s);
const uniq=(xs:string[])=>new Set(xs).size===xs.length;
const near=(a:number,b:number)=>Math.abs(a-b)<=EPS;
const allFinite=(xs:number[])=>xs.every(Number.isFinite);
const allowedUnits=Object.keys(UNIT_TO_METERS);
type Constraint={id:string;a:string;b:string;delta:number};
/** Solve exact difference constraints, verify EVERY redundant equation. An
 * independent chain can recover a missing span; conflicting cycles are not
 * resolved by arbitrary source ranking, averaging, or dropping an outlier. */
function solve(nodes:string[],constraints:Constraint[],anchor:string,findings:Finding[],code:string):Map<string,number>|null{
 const graph=new Map(nodes.map(n=>[n,[] as {id:string;to:string;delta:number}[]]));
 for(const c of constraints){graph.get(c.a)!.push({id:c.id,to:c.b,delta:c.delta});graph.get(c.b)!.push({id:c.id,to:c.a,delta:-c.delta});}
 const values=new Map<string,number>([[anchor,0]]),queue=[anchor];
 for(let i=0;i<queue.length;i++)for(const e of graph.get(queue[i])!){if(!values.has(e.to)){values.set(e.to,values.get(queue[i])!+e.delta);queue.push(e.to);}}
 const missing=nodes.filter(n=>!values.has(n));if(missing.length)findings.push({code:`${code}_underdetermined`,ids:missing});
 let conflict=false;for(const c of constraints){if(!values.has(c.a)||!values.has(c.b))continue;const residual=values.get(c.b)!-values.get(c.a)!-c.delta;if(!near(residual,0)){conflict=true;findings.push({code:`${code}_conflict`,ids:[c.id,c.a,c.b],residual});}}
 return conflict||missing.length?null:values;
}
export function reconstructDimensionGeometry(expected:Binding,input:ReconstructionInput):Result{
 const r:Result={state:'held',revision:expected?.revision??'',rasterSha256:expected?.rasterSha256??'',sourceWidth:expected?.sourceWidth??0,sourceHeight:expected?.sourceHeight??0,planId:expected?.planId??'',planViewId:null,findings:[],scaleRows:[],scaleStatus:'not_assessed',stations:{x:{},y:{}},footprints:[],faces:[],openings:[],edges:[],totals:null,writeAuthorized:false,quantityApproved:false};
 const fail=(code:string,ids:string[]=[],detail?:string)=>{r.findings.push({code,ids,detail});return r;};
 try{
 if(!expected||!input||!validId(expected.revision)||input.revision!==expected.revision||!sha(expected.rasterSha256)||input.rasterSha256!==expected.rasterSha256||input.planId!==expected.planId||input.sourceWidth!==expected.sourceWidth||input.sourceHeight!==expected.sourceHeight||![expected.sourceWidth,expected.sourceHeight].every(n=>Number.isSafeInteger(n)&&n>0&&n<=20000)||!Array.isArray(expected.sources)||!Array.isArray(input.sources)||expected.sources.length>32||canonicalFingerprint(expected.sources)!==canonicalFingerprint(input.sources)||JSON.stringify(expected.sources)!==JSON.stringify(input.sources))return fail('stale_or_wrong_source');
 const sources=new Map(expected.sources.map(s=>[s.id,s]));if(sources.size!==expected.sources.length||expected.sources.some(s=>!validId(s.id)||!sha(s.documentHash)||!validId(s.revision)||!validId(s.viewId)||!Number.isSafeInteger(s.pageIndex)||s.pageIndex<0||!['plan','elevation','section','specification'].includes(s.kind))||sources.get(input.planId)?.kind!=='plan')return fail('invalid_source_register');
 r.planViewId=sources.get(input.planId)!.viewId;
 const citation=(c:Citation)=>c&&sources.has(c.sourceId)&&typeof c.locator==='string'&&c.locator.trim().length>0&&c.locator.length<=256&&typeof c.raw==='string'&&c.raw.trim().length>0&&c.raw.length<=512;
 if(!input.scope||!citation(input.scope.cite)||typeof input.scope.facesComplete!=='boolean'||typeof input.scope.openingsComplete!=='boolean'||!Number.isFinite(input.scaleSpreadLimitPct)||input.scaleSpreadLimitPct<=0||input.scaleSpreadLimitPct>20||input.declaredNotToScale&&!citation(input.declaredNotToScale))return fail('invalid_scope_or_policy');
 if(![input.dimensions,input.footprints,input.faces,input.heights,input.openings].every(Array.isArray)||input.dimensions.length>256||input.heights.length>128||input.footprints.length<1||input.footprints.length>8||input.faces.length>24||input.openings.length>24)return fail('geometry_budget_or_scope');
 const rings=[...input.footprints,...input.faces,...input.openings];if(!rings.every(g=>validId(g.id)&&citation(g.cite)&&g.cite.sourceId===input.planId&&Array.isArray(g.points)&&g.points.length>=3&&g.points.length<=48)||rings.reduce((n,g)=>n+g.points.length,0)>192||!uniq(rings.map(g=>g.id))||!uniq([...input.dimensions,...input.heights].map(g=>g.id)))return fail('invalid_ring_or_duplicate_identity');
 const stationMaps={x:new Map<string,number>(),y:new Map<string,number>()},solved={x:new Map<string,number>(),y:new Map<string,number>()};
 if(!input.dimensions.every(d=>validId(d.id)&&['x','y'].includes(d.axis)&&citation(d.cite)&&d.text===d.cite.raw&&(!d.unitNote||allowedUnits.includes(d.unitNote)&&citation(d.unitEvidence!))))return fail('invalid_dimension_evidence');
 let axisFailure=false;
 for(const axis of ['x','y'] as const){const st=input.stations?.[axis];if(!Array.isArray(st)||st.length<2||st.length>64||!st.every(s=>validId(s.id)&&Number.isFinite(s.pixel)&&s.pixel>=0&&s.pixel<=(axis==='x'?input.sourceWidth:input.sourceHeight))||!uniq(st.map(s=>s.id)))return fail('invalid_station_register',[axis]);
  const sorted=[...st].sort((a,b)=>a.pixel-b.pixel);if(sorted.some((s,i)=>i>0&&s.pixel<=sorted[i-1].pixel))return fail('ambiguous_station_order',[axis]);
  const map=stationMaps[axis];for(const s of sorted)map.set(s.id,s.pixel);
  const cs:Constraint[]=[];for(const d of input.dimensions.filter(d=>d.axis===axis)){
   const parsed=parseDistanceSuggestion(d.text,d.unitNote??null);const a=map.get(d.from),b=map.get(d.to);if(!parsed||a===undefined||b===undefined||a===b)return fail('unreadable_or_unassociated_dimension',[d.id]);
   const m=parsed.distance*UNIT_TO_METERS[parsed.unit];if(!Number.isFinite(m)||m<=EPS||m>10000)return fail('invalid_dimension_value',[d.id]);
   cs.push({id:d.id,a:d.from,b:d.to,delta:Math.sign(b-a)*m});if(d.cite.sourceId===input.planId)r.scaleRows.push({id:d.id,axis,metresPerPixel:m/Math.abs(b-a),spanM:m,spanPx:Math.abs(b-a),cite:d.cite});
  }
  const s=solve(sorted.map(s=>s.id),cs,sorted[0].id,r.findings,`dimension_${axis}`);if(!s){axisFailure=true;continue;}
  if(sorted.some((p,i)=>i>0&&s.get(p.id)!-s.get(sorted[i-1].id)!<=EPS)||s.get(sorted.at(-1)!.id)!>10000)return fail('physical_station_order_conflict',[axis]);
  solved[axis]=s;r.stations[axis]=Object.fromEntries(s);
  for(let i=1;i<sorted.length;i++){const a=sorted[i-1].id,b=sorted[i].id;if(!cs.some(c=>c.a===a&&c.b===b||c.a===b&&c.b===a)){const paths=new Map<string,string[]>([[a,[]]]),queue=[a];for(let k=0;k<queue.length&&!paths.has(b);k++)for(const c of cs){const next=c.a===queue[k]?c.b:c.b===queue[k]?c.a:null;if(next&&!paths.has(next)){paths.set(next,[...paths.get(queue[k])!,c.id]);queue.push(next);}}r.findings.push({code:'span_recovered_from_chain',ids:[axis,a,b,...(paths.get(b)??[])],detail:`${s.get(b)!-s.get(a)!} m`});}}
 }
 const spread=(xs:number[])=>xs.length>1?(Math.max(...xs)/Math.min(...xs)-1)*100:0;
 const xs=r.scaleRows.filter(s=>s.axis==='x').map(s=>s.metresPerPixel),ys=r.scaleRows.filter(s=>s.axis==='y').map(s=>s.metresPerPixel);
 const limit=input.scaleSpreadLimitPct;r.scaleStatus=input.declaredNotToScale?'declared_not_to_scale':spread(xs)>limit||spread(ys)>limit?'inconsistent_proportions':xs.length&&ys.length?(spread([...xs,...ys])>limit?'nonuniform_axes':'consistent_with_references'):'not_assessed';
 if(r.scaleStatus!=='consistent_with_references')r.findings.push({code:r.scaleStatus,ids:r.scaleRows.map(s=>s.id)});
 if(axisFailure)return r;
 const point=(p:GridPoint):Point=>{if(!p||!solved.x.has(p.x)||!solved.y.has(p.y))throw Error('unconstrained_vertex');return {x:solved.x.get(p.x)!,y:solved.y.get(p.y)!};};
 const sourcePoint=(p:GridPoint):Point=>({x:stationMaps.x.get(p.x)!,y:stationMaps.y.get(p.y)!});
 const ring=(g:RingRef)=>{const points=g.points.map(point);if(validateRing(points)||Math.abs(signedArea(points))<=EPS)throw Error('invalid_physical_ring:'+g.id);return {id:g.id,points,sourcePoints:g.points.map(sourcePoint)};};
 const footprints=input.footprints.map(ring),fr=footprints.map(f=>fromRing(f.points)),master=unionAll(fr),planM2=area(master);
 if(!Number.isFinite(planM2)||planM2<=EPS||Math.abs(fr.reduce((n,g)=>n+area(g),0)-planM2)>EPS)return fail('overlapping_or_invalid_footprints');
 r.footprints=footprints;r.state='plan_candidate';r.totals={planM2,grossM2:null,openingM2:null,netM2:null,openingCount:null,openingPerimeterM:null,edgeM:null};
 if(!input.scope.facesComplete||!input.faces.length)return fail('face_scope_incomplete');
 // Separate layers and overlapping decks need independently identified physical
 // scope; this release does not interpret a plan overlap as a second roof.
 const faces=input.faces.map(f=>{if(!citation(f.directionEvidence))throw Error('invalid_direction_evidence:'+f.id);
  const g=ring(f);const flow=f.pitchDeg===0&&!f.downhill?{x:0,y:1}:unit(sub(point(f.downhill!.to),point(f.downhill!.from)));
  let pitch=f.pitchDeg;let pitchEvidence:Citation[]=[];
  if(pitch===null){const hs=input.heights.filter(h=>h.faceId===f.id);if(hs.some(h=>!citation(h.cite)||!Number.isFinite(h.metres)||!containsPoint(g.points,point(h.at))))throw Error('invalid_height_evidence:'+f.id);
   let best:{a:Height;b:Height;run:number}|null=null;for(let i=0;i<hs.length;i++)for(let j=0;j<i;j++){const run=dot(sub(point(hs[i].at),point(hs[j].at)),flow);if(Math.abs(run)>EPS&&(!best||Math.abs(run)>Math.abs(best.run)))best={a:hs[j],b:hs[i],run};}
   if(!best)throw Error('pitch_underdetermined:'+f.id);const slope=-(best.b.metres-best.a.metres)/best.run;if(slope<0)throw Error('height_and_flow_conflict:'+f.id);pitch=Math.atan(slope)*180/Math.PI;pitchEvidence=[best.a.cite,best.b.cite];r.findings.push({code:'pitch_recovered_from_height_difference',ids:[f.id,best.a.id,best.b.id]});
  }else{if(!citation(f.pitchEvidence!))throw Error('invalid_pitch_evidence:'+f.id);pitchEvidence=[f.pitchEvidence!];}
  if(!Number.isFinite(pitch)||pitch<0||pitch>=85)throw Error('invalid_pitch:'+f.id);
  const slope=Math.tan(pitch*Math.PI/180);const gradient={x:-flow.x*slope,y:-flow.y*slope};const plan=area(fromRing(g.points));
  const frame={origin:g.points[0],u:{x:flow.y,y:-flow.x},v:flow,mmPerSceneUnit:1000,pitchCos:Math.cos(pitch*Math.PI/180)};
  const gross=Math.abs(signedArea(g.points.map(p=>sceneToSurface(p,frame))))/1e6;if(!allFinite([gross,plan])||Math.abs(gross-plan/frame.pitchCos)>Math.max(EPS,gross*1e-10))throw Error('surface_area_reconciliation_failed:'+f.id);
  return {...g,pitchDeg:pitch,downhill:flow,gradient,datumM:0,pitchEvidence,directionEvidence:f.directionEvidence,planM2:plan,grossM2:gross,openingM2:0,netM2:null} as PhysicalFace;
 });
 const pitchChecks=input.pitchChecks??[];if(!Array.isArray(pitchChecks)||pitchChecks.length>128||!uniq(pitchChecks.map(p=>p.id)))return fail('invalid_pitch_check_register');
 for(const p of pitchChecks){const f=faces.find(f=>f.id===p.faceId);if(!f||!validId(p.id)||!citation(p.cite)||!Number.isFinite(p.degrees)||p.degrees<0||p.degrees>=85)return fail('invalid_pitch_check',[p.id]);if(!near(f.pitchDeg,p.degrees)){r.findings.push({code:'pitch_evidence_conflict',ids:[p.id,p.faceId],residual:p.degrees-f.pitchDeg});return r;}}
 const regions=faces.map(f=>fromRing(f.points)),covered=unionAll(regions);const gap=area(subtract(master,covered)),outside=area(subtract(covered,master)),overlap=regions.reduce((n,g)=>n+area(g),0)-area(covered);
 if(Math.max(gap,outside,overlap)>EPS){for(const [code,residual] of [['face_gap',gap],['face_outside',outside],['face_overlap',overlap]] as const)if(residual>EPS)r.findings.push({code,ids:faces.map(f=>f.id),residual});return r;}
 // Reuse native shared-edge noding, including a long edge split by shorter
 // neighbouring faces. All native quantities are here in metres (scale=1000).
 const roof:RoofInput={schemaVersion:1,quoteId:'review-only',pageId:input.planId,areaScopeId:null,imageRevision:input.revision,sourceRevision:input.revision,sceneWidth:10000,sceneHeight:10000,mmPerSceneUnit:1000,calibrationConfirmed:false,outlines:footprints.map(f=>({id:f.id,name:f.id,polygon:f.points})),edges:[]};
 const nativeFaces:RoofFace[]=faces.map(f=>({id:f.id,name:f.id,polygon:f.points,boundary:[],flow:f.downhill,pitchDeg:f.pitchDeg,lap:1,lapLocked:false,laneOffsetMm:0,confirmed:false,provenance:'manual'}));
 const mesh=buildSharedTopology(roof,nativeFaces),nodes=new Map(mesh.nodes.map(n=>[n.id,n.point])),byFace=new Map(faces.map(f=>[f.id,f]));
 if(nodes.size!==mesh.nodes.length||mesh.edges.some(e=>e.a===e.b||!nodes.has(e.a)||!nodes.has(e.b)||e.faceIds.length<1||e.faceIds.length>2))return fail('invalid_native_topology');
 const constraints:Constraint[]=[],datum='@absolute';
 for(const h of input.heights){const f=byFace.get(h.faceId);if(!validId(h.id)||!f||!citation(h.cite)||!Number.isFinite(h.metres)||Math.abs(h.metres)>10000||!containsPoint(f.points,point(h.at)))return fail('invalid_height_evidence',[h.id]);constraints.push({id:h.id,a:datum,b:f.id,delta:h.metres-dot(f.gradient,point(h.at))});}
 for(const e of mesh.edges.filter(e=>e.faceIds.length===2)){const [f,g]=e.faceIds.map(id=>byFace.get(id)!);const a=nodes.get(e.a)!,b=nodes.get(e.b)!;const da=dot(sub(f.gradient,g.gradient),a),db=dot(sub(f.gradient,g.gradient),b);if(!near(da,db))return fail('shared_edge_pitch_discontinuity',[e.id,f.id,g.id],`${da-db} m`);constraints.push({id:e.id,a:f.id,b:g.id,delta:da});}
 const heights=solve([datum,...faces.map(f=>f.id)],constraints,datum,r.findings,'elevation');if(!heights)return r;
 for(const f of faces){f.datumM=heights.get(f.id)!;if(!input.heights.some(h=>h.faceId===f.id))r.findings.push({code:'face_elevation_recovered_from_continuity',ids:[f.id]});}
 const z=(f:PhysicalFace,p:Point)=>f.datumM+dot(f.gradient,p);
 const edges:Edge[]=mesh.edges.map(e=>{const a=nodes.get(e.a)!,b=nodes.get(e.b)!,[f,g]=e.faceIds.map(id=>byFace.get(id)!);let kind:Edge['kind']='perimeter';
  if(g){const normal={x:-(b.y-a.y),y:b.x-a.x};const inward=(face:PhysicalFace)=>{const i=face.points.findIndex((p,i)=>projection(a,p,face.points[(i+1)%face.points.length]).distance<EPS&&projection(b,p,face.points[(i+1)%face.points.length]).distance<EPS);if(i<0)throw Error('edge_not_on_face');const v=sub(face.points[(i+1)%face.points.length],face.points[i]);return Math.sign(signedArea(face.points))*Math.sign(dot(v,sub(b,a)))*dot(face.gradient,unit(normal));};const s=inward(f),t=inward(g);kind=near(s,0)&&near(t,0)?'coplanar':s<-EPS&&t<-EPS?(near(z(f,a),z(f,b))?'ridge':'hip'):s>EPS&&t>EPS?'valley':near(f.gradient.x,g.gradient.x)&&near(f.gradient.y,g.gradient.y)?'coplanar':'unclassified';}
  const za=z(f,a),zb=z(f,b);return {id:e.id,faces:[...e.faceIds],a:{...a,z:za},b:{...b,z:zb},lengthM:Math.hypot(b.x-a.x,b.y-a.y,zb-za),kind};});
 // Check native mesh length conservation on each face, as well as endpoint z.
 for(const f of faces){const nativeLen=edges.filter(e=>e.faces.includes(f.id)).reduce((n,e)=>n+e.lengthM,0),direct=f.points.reduce((n,a,i)=>{const b=f.points[(i+1)%f.points.length];return n+Math.hypot(distance(a,b),z(f,b)-z(f,a));},0);if(Math.abs(nativeLen-direct)>EPS||edges.some(e=>e.faces.includes(f.id)&&(!near(e.a.z,z(f,e.a))||!near(e.b.z,z(f,e.b)))))return fail('edge_conservation_or_height_conflict',[f.id]);}
 const openings=input.openings.map(o=>({...ring(o),faceId:o.faceId}));const openingRegions=openings.map(o=>fromRing(o.points));
 for(let i=0;i<openings.length;i++){const o=openings[i],f=byFace.get(o.faceId);if(!f||area(subtract(openingRegions[i],fromRing(f.points)))>EPS||o.points.some(p=>!containsPoint(f.points,p,false))||f.points.some((a,j)=>o.points.some((p,k)=>{const b=f.points[(j+1)%f.points.length],q=o.points[(k+1)%o.points.length];return projection(a,p,q).distance<EPS||projection(p,a,b).distance<EPS;})))return fail('opening_outside_or_on_face_boundary',[o.id]);
  for(let j=0;j<i;j++)if(area(intersect(openingRegions[i],openingRegions[j]))>EPS)return fail('overlapping_openings',[o.id,openings[j].id]);f.openingM2+=area(openingRegions[i])/Math.cos(f.pitchDeg*Math.PI/180);
 }
 const gross=faces.reduce((n,f)=>n+f.grossM2,0),deduct=faces.reduce((n,f)=>n+f.openingM2,0);if(!allFinite([gross,deduct])||deduct>=gross)return fail('invalid_opening_deduction');
 for(const f of faces)f.netM2=input.scope.openingsComplete?f.grossM2-f.openingM2:null;
 const edgeM:Record<Edge['kind'],number>={perimeter:0,ridge:0,hip:0,valley:0,coplanar:0,unclassified:0};for(const e of edges)edgeM[e.kind]+=e.lengthM;
 r.faces=faces;r.openings=openings;r.edges=edges;r.state='roof_candidate';r.totals={planM2,grossM2:gross,openingM2:deduct,netM2:input.scope.openingsComplete?gross-deduct:null,openingCount:input.scope.openingsComplete?openings.length:null,openingPerimeterM:input.scope.openingsComplete?openings.reduce((n,o)=>{const f=byFace.get(o.faceId)!;return n+o.points.reduce((sum,a,i)=>{const b=o.points[(i+1)%o.points.length];return sum+Math.hypot(distance(a,b),z(f,b)-z(f,a));},0);},0):null,edgeM};if(!input.scope.openingsComplete)r.findings.push({code:'opening_scope_incomplete',ids:[]});if(edgeM.unclassified>EPS)r.findings.push({code:'unclassified_shared_edges',ids:edges.filter(e=>e.kind==='unclassified').map(e=>e.id)});return r;
 }catch(e){return fail('reconstruction_held',[],e instanceof Error?e.message:'invalid input');}
}
