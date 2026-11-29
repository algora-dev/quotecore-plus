/** Parser-neutral, read-only plan evidence. Input MUST be loaded by an authorized
 * server-side adapter from immutable bytes, never supplied as trusted by a model.
 * One selected view; no claim that a PDF page or vector drawing is to scale. */
import {applyAffine,buildSourceToScene,distance,isPointInRaster} from './calibrationCoordinates';
import {parseDistanceSuggestion} from './calibrationCandidates';
import type {Affine2D,CalibrationImageDescriptor,DistanceUnit,Point} from './calibrationTypes';
export type Box={x:number;y:number;width:number;height:number};
export type PlanIdentity={documentHash:string;pageIndex:number;pageId:string;imageRevision:string;viewId:string};
export type PlanLabel={id:string;text:string;center:Point;direction:Point};
export type PlanSegment={id:string;p1:Point;p2:Point};
export type PlanSource={identity:PlanIdentity;sourceWidth:number;sourceHeight:number;view:Box};
export type PlanEvidence=PlanSource&{labels:PlanLabel[];segments:PlanSegment[];complete:boolean};
export type ReferenceProposal={id:string;labelId:string;segmentId:string;label:string;sceneP1:Point;sceneP2:Point;confirmedDistance:number;confirmedUnit:DistanceUnit;sourceLabelCenter?:Point;endpointWitnessIds?:readonly [string,string];segmentIds?:readonly string[];assemblyWitnessIds?:readonly string[]};
export type PlanExtraction={state:'candidate';identity:PlanIdentity;scene:CalibrationImageDescriptor;references:ReferenceProposal[];diagnostics:string[];writeAuthorized:false}|{state:'held';reason:string;writeAuthorized:false};
const hold=(reason:string):PlanExtraction=>({state:'held',reason,writeAuthorized:false});
const validId=(x:unknown):x is string=>typeof x==='string'&&x.length>0&&x.length<=256;
const validPoint=(p:Point)=>!!p&&Number.isFinite(p.x)&&Number.isFinite(p.y);
const sameIdentity=(a:PlanIdentity,b:PlanIdentity)=>!!a&&!!b&&/^[a-f0-9]{64}$/.test(a.documentHash)&&Number.isSafeInteger(a.pageIndex)&&a.pageIndex>=0&&validId(a.pageId)&&validId(a.imageRevision)&&validId(a.viewId)&&a.documentHash===b.documentHash&&a.pageIndex===b.pageIndex&&a.pageId===b.pageId&&a.imageRevision===b.imageRevision&&a.viewId===b.viewId;
const inside=(p:Point,b:Box)=>validPoint(p)&&isPointInRaster({x:p.x-b.x,y:p.y-b.y},b.width,b.height);
/** PDF.js viewport transform already accounts for crop, rotation and PDF y-axis.
 * Do not stretch into rounded canvas extents. Adapter supplies the EXACT viewport
 * used to render the immutable raster; canvas padding remains blank. */
export function pdfPointToSource(viewport:Affine2D,p:Point):Point {return applyAffine(viewport,p);}
/** PDF.js text item projection. Only complete individual explicit-unit labels
 * are eligible downstream. Split text, angled/vertical writing and ambiguous
 * font metrics are not reconstructed here. Native parser may supply better spans. */
export function projectPdfTextItem(item:{str:string;transform:Affine2D;width:number; height:number;dir?:string},viewport:Affine2D,id:string):PlanLabel|null {
 if(!Array.isArray(viewport)||viewport.length!==6||!viewport.every(Number.isFinite)||!item||typeof item.str!=='string'||item.str.length>128||item.dir==='ttb'||!Array.isArray(item.transform)||item.transform.length!==6||!item.transform.every(Number.isFinite)||!Number.isFinite(item.width)||item.width<=0||!Number.isFinite(item.height)||item.height<=0)return null;
 const [a,b,c,d,x,y]=item.transform;const len=Math.hypot(a,b),h=Math.hypot(c,d);if(!len||!h)return null;
 const origin={x:x+a/len*item.width/2+c/h*item.height/2,y:y+b/len*item.width/2+d/h*item.height/2};
 if(!validPoint(origin))return null;
 const center=pdfPointToSource(viewport,origin),end=pdfPointToSource(viewport,{x:origin.x+a/len,y:origin.y+b/len});
 const direction={x:end.x-center.x,y:end.y-center.y};return validPoint(center)&&validPoint(direction)?{id,text:item.str,center,direction}:null;
}
/** Conservative candidate association: centered, parallel label near exactly
 * one straight span. Not a dimension-symbol detector. Ambiguity is preserved.
 * Only explicit units; no country/unit inference or use of printed scale ratio. */
export function extractPlanReferences(expected:PlanSource,input:PlanEvidence,unitByLabel?:ReadonlyMap<string,DistanceUnit>,strictWitnesses=false,assemblyWitnesses=false):PlanExtraction {
 if(!expected||!input||!sameIdentity(expected.identity,input.identity))return hold('stale_or_wrong_source');
 if(input.complete!==true)return hold('incomplete_parser_evidence');
 const {sourceWidth:w,sourceHeight:h,view,labels,segments}=input;
 if(!expected.view||w!==expected.sourceWidth||h!==expected.sourceHeight||!view||['x','y','width','height'].some(k=>view[k as keyof Box]!==expected.view[k as keyof Box]))return hold('scene_binding_mismatch');
 if(!Number.isSafeInteger(w)||!Number.isSafeInteger(h)||w<=0||h<=0||w>20000||h>20000||w*h>100_000_000||!view||![view.x,view.y,view.width,view.height].every(Number.isFinite)||view.width<=0||view.height<=0||!isPointInRaster({x:view.x,y:view.y},w,h)||!isPointInRaster({x:view.x+view.width,y:view.y+view.height},w,h))return hold('invalid_scene');
 if(!Array.isArray(labels)||!Array.isArray(segments)||labels.length>500||segments.length>5000||labels.length*segments.length>500_000)return hold('extraction_budget_exceeded');
 if(!Array.from(labels).every(l=>l&&validId(l.id)&&typeof l.text==='string'&&l.text.length<=128&&validPoint(l.center)&&isPointInRaster(l.center,w,h)&&validPoint(l.direction)&&Math.hypot(l.direction.x,l.direction.y)>0)||!Array.from(segments).every(s=>s&&validId(s.id)&&validPoint(s.p1)&&validPoint(s.p2)&&isPointInRaster(s.p1,w,h)&&isPointInRaster(s.p2,w,h))||new Set(labels.map(l=>l.id)).size!==labels.length||new Set(segments.map(s=>s.id)).size!==segments.length)return hold('invalid_parser_evidence');
 const mapped=buildSourceToScene(w,h);const scale=mapped.transform[0];
 const scene:CalibrationImageDescriptor={pageId:expected.identity.pageId,imageRevision:expected.identity.imageRevision,frameKey:`${expected.identity.pageId}:${expected.identity.imageRevision}:${w}x${h}`,sourceWidth:w,sourceHeight:h,sceneWidth:mapped.sceneWidth,sceneHeight:mapped.sceneHeight,sourceToScene:mapped.transform,coordinateFrame:'takeoff-scene-v1',geometryVersion:1};
 const diagnostics:string[]=[];const references:ReferenceProposal[]=[];let witnessChecks=0,pairChecks=0;
 const spans=segments.filter(s=>inside(s.p1,view)&&inside(s.p2,view)).map(s=>({...s,length:distance(s.p1,s.p2),segmentIds:[s.id]})).filter(s=>s.length*scale>=20);
 for(const l of labels.filter(l=>inside(l.center,view))){
  const parsed=parseDistanceSuggestion(l.text,unitByLabel?.get(l.id)??null);if(!parsed||!Number.isFinite(parsed.distance)||parsed.distance<=0)continue;
  const dn=Math.hypot(l.direction.x,l.direction.y);
  const matches=spans.filter(s=>{if(s.length*scale<40)return false;const dx=s.p2.x-s.p1.x,dy=s.p2.y-s.p1.y,ux=dx/s.length,uy=dy/s.length;const vx=l.center.x-s.p1.x,vy=l.center.y-s.p1.y;const along=vx*ux+vy*uy,off=Math.abs(vx*uy-vy*ux);return Math.abs((ux*l.direction.x+uy*l.direction.y)/dn)>=0.985&&Math.abs(along/s.length-0.5)<=0.15&&off*scale<=Math.min(24,s.length*scale*0.15);});
  // Some CAD dimension lines are interrupted around their printed label.
  // Reconstruct only two near-collinear strokes bracketing that exact label;
  // outer witness marks remain mandatory below. Never infer a missing length.
  const ux=l.direction.x/dn,uy=l.direction.y/dn;
  const fragments=spans.flatMap(s=>{
   const coord=(p:Point)=>({along:(p.x-l.center.x)*ux+(p.y-l.center.y)*uy,normal:(p.x-l.center.x)*-uy+(p.y-l.center.y)*ux});
   const a=coord(s.p1),b=coord(s.p2),[start,end,p1,p2]=a.along<=b.along?[a,b,s.p1,s.p2]:[b,a,s.p2,s.p1];
   if(Math.abs(start.normal-end.normal)*scale>0.5||Math.abs(start.normal)*scale>16)return [];
   return [{s,start,end,p1,p2}];
  });
  const left=fragments.filter(x=>x.end.along*scale<=-1.5&&x.end.along*scale>=-50);
  const right=fragments.filter(x=>x.start.along*scale>=1.5&&x.start.along*scale<=50);
  if(pairChecks+left.length*right.length>500_000)return hold('extraction_budget_exceeded');
  pairs: for(const a of left)for(const b of right){pairChecks++;
   const gap=(b.start.along-a.end.along)*scale,mid=(b.start.along+a.end.along)*scale/2;
   if(a.s.id===b.s.id||gap>60||Math.abs(mid)>4||Math.abs(a.end.normal-b.start.normal)*scale>0.5)continue;
   const len=distance(a.p1,b.p2),extent=b.end.along-a.start.along;
   if(len*scale<40||gap>extent*scale*0.3||Math.abs((a.start.along+b.end.along)/2)>extent*0.15)continue;
   const ids=[a.s.id,b.s.id].sort();matches.push({id:`gap:${JSON.stringify(ids)}`,p1:a.p1,p2:b.p2,length:len,segmentIds:ids});
   if(matches.length>1)break pairs;
  }
  if(matches.length!==1){diagnostics.push(`${l.id}:${matches.length?'ambiguous_span':'no_span'}`);continue;}
  const s=matches[0];
  // A bare line next to text can be a wall or annotation. Require transverse
  // endpoint marks, and retain the association as a proposal even then.
  const witnesses=(p:Point)=>segments.filter(t=>{witnessChecks++;if(s.segmentIds.includes(t.id)||!inside(t.p1,view)||!inside(t.p2,view))return false;const len=distance(t.p1,t.p2);if(len*scale<2||len*scale>(assemblyWitnesses?160:32))return false;const tx=t.p2.x-t.p1.x,ty=t.p2.y-t.p1.y;const cross=Math.abs((s.p2.x-s.p1.x)*ty-(s.p2.y-s.p1.y)*tx)/(len*s.length);const u=((p.x-t.p1.x)*tx+(p.y-t.p1.y)*ty)/(len*len);const closest={x:t.p1.x+Math.max(0,Math.min(1,u))*tx,y:t.p1.y+Math.max(0,Math.min(1,u))*ty};return cross>=0.5&&distance(closest,p)*scale<=2&&(len*scale<=32||(assemblyWitnesses&&cross>=0.98&&Math.min(distance(p,t.p1),distance(p,t.p2))*scale<=12));});
  if(witnessChecks+2*segments.length>500_000)return hold('extraction_budget_exceeded');
  const byId=(a:PlanSegment,b:PlanSegment)=>a.id<b.id?-1:a.id>b.id?1:0;const first=witnesses(s.p1).sort(byId),second=witnesses(s.p2).sort(byId);// Only recover an unambiguous two-leg arrow: both legs start at the
  // same tip, point inward along the span, and bracket its axis. A duplicate
  // tick, extra arbitrary stroke, or competing symbol still holds.
  const grouped=(marks:PlanSegment[],tip:Point,other:Point)=>{
   if(marks.length===1)return marks;
   if(!assemblyWitnesses||marks.length!==2)return [];
   const ux=(other.x-tip.x)/s.length,uy=(other.y-tip.y)/s.length;
   const legs=marks.map(m=>{const [near,far]=distance(m.p1,tip)<=distance(m.p2,tip)?[m.p1,m.p2]:[m.p2,m.p1];const dx=far.x-tip.x,dy=far.y-tip.y;return {tip:distance(near,tip)*scale,along:(dx*ux+dy*uy)*scale,normal:(-dx*uy+dy*ux)*scale,length:distance(near,far)*scale};});
   const [u,v]=legs;
   return legs.every(l=>l.tip<=1&&l.along>=2&&l.length<=24&&Math.abs(l.normal)>=2)&&u.normal*v.normal<0&&Math.abs(u.along-v.along)<=2&&Math.abs(Math.abs(u.normal)-Math.abs(v.normal))<=2?marks:[];
  };
  const ga=grouped(first,s.p1,s.p2),gb=grouped(second,s.p2,s.p1);
  if(strictWitnesses&&(!ga.length||!gb.length||ga.some(a=>gb.some(b=>a.id===b.id)))){diagnostics.push(`${l.id}:${first.length&&second.length?'ambiguous_endpoint_marks':'missing_endpoint_marks'}`);continue;}
  const a=strictWitnesses?ga[0]:first.find(a=>second.length>1||second.length===1&&a.id!==second[0].id);const b=strictWitnesses?gb[0]:a&&second.find(b=>b.id!==a.id);if(!a||!b){diagnostics.push(`${l.id}:missing_endpoint_marks`);continue;}
  references.push({id:`${l.id.length}:${l.id}:${s.id}`,labelId:l.id,segmentId:s.id,label:l.text,sceneP1:applyAffine(mapped.transform,s.p1),sceneP2:applyAffine(mapped.transform,s.p2),confirmedDistance:parsed.distance,confirmedUnit:parsed.unit,sourceLabelCenter:{...l.center},endpointWitnessIds:[a.id,b.id],segmentIds:s.segmentIds,...(assemblyWitnesses?{assemblyWitnessIds:[...ga,...gb].map(m=>m.id)}:{})});
 }
 const counts=new Map<string,number>();for(const r of references)for(const id of r.segmentIds??[r.segmentId])counts.set(id,(counts.get(id)??0)+1);
 const unique=references.filter(r=>{if((r.segmentIds??[r.segmentId]).some(id=>counts.get(id)!>1)){diagnostics.push(`${r.labelId}:shared_span`);return false;}return true;});
 return {state:'candidate',identity:{...expected.identity},scene,references:unique.sort((a,b)=>a.id<b.id?-1:a.id>b.id?1:0),diagnostics:diagnostics.sort(),writeAuthorized:false};
}
