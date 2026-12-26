/** A visual reading describes the rendered page. Its hashes and original PDF
 * frame come from retained assets, never from the model or its text labels. */
import {choice,ensure,finite,hash,id,integer,list,record,text,unique} from '../contracts/validation';
import type {Calibration,Plan,Point,Scan,Source,State} from './core';
import {currentPageScan} from './page-image-binding';
import {currentImageCandidate} from './source-engine-adapters';
import {originalPitchFaceIndex,suggestedRoofPitches} from './drawing-pitch-evidence';
import {imageFaceLabel} from './image-junction-decisions';
import {currentRoofPitchReadings} from './saved-roof-review';
import {calibrationReadyForHandoff} from './agent-calibration';
import {parseProposalCorrection,applyProposalCorrection} from '../structured-geometry/roof-proposal-correction';
import type {PdfPaths,XY} from '../structured-geometry/pdf-evidence';
import type {PdfFootprintProposal} from '../structured-geometry/pdf-footprint';
import {signedArea,validateRing} from '../../takeoff/offcuts/core/math';
import {area,fromRing,intersect,unionAll} from '../../takeoff/offcuts/core/regions';

const viewKinds=['roof','floor','elevation','other'] as const;
const spanKinds=['scale-bar','dimension'] as const;
const maxViews=8,maxSpans=8;
type Bounds={x:number;y:number;width:number;height:number};
type Binding={sourceHash:string;imageHash:string;page:number;width:number;height:number};
type Observation={kind:typeof spanKinds[number];label:string;a:Point;b:Point;metres:number;denominator?:number|null};
type View={id:string;label:string;kind:typeof viewKinds[number];bounds:Bounds;denominator:number|null;notToScale:boolean;spans:Observation[]};
export type ImageScaleObservations=Binding&{views:View[]};
type Status='provisional'|'verified'|'conflict'|'unconfirmed';
export type ImageScaleSpan=Observation&{
 pixels:number;observedDenominator:number|null;expectedPixels:number|null;
 agrees:boolean|null;graphicMatched:boolean;graphicRef?:string;
};
export type ImageScaleView=Omit<View,'spans'>&{
 spans:ImageScaleSpan[];metresPerPixel:number|null;status:Status;reason:string;
};
export type ImageScaleEvidence=Binding&{
 scanId:string;sourceFrame:string;origin:'scan-dimension'|'view-observations';
 views:ImageScaleView[];selectedViewId:string|null;status:Status;reason:string;calibration:Calibration|null;
};
type PdfFrame=NonNullable<Plan['renderFrame']>;
const validated=Symbol('checked image scale graphics');
export type ImageScaleValidation={
 [validated]:true;observations:string;sourceFrame:string;matches:Set<string>;
};

const numberField={type:'number'};
const pointSchema={type:'object',additionalProperties:false,required:['x','y'],properties:{x:numberField,y:numberField}};
/** Suitable for embedding in a strict structured response without external refs. */
export const imageScaleObservationSchema={
 type:'object',additionalProperties:false,required:['views'],properties:{
  views:{type:'array',maxItems:maxViews,items:{
   type:'object',additionalProperties:false,required:['id','label','kind','bounds','denominator','notToScale','spans'],
   properties:{
    id:{type:'string',description:'Unique short identifier using letters, digits and hyphens.'},
    label:{type:'string'},kind:{type:'string',enum:[...viewKinds]},
    bounds:{type:'object',additionalProperties:false,required:['x','y','width','height'],
     properties:{x:numberField,y:numberField,width:numberField,height:numberField}},
    denominator:{type:['number','null']},notToScale:{type:'boolean'},
    spans:{type:'array',maxItems:maxSpans,items:{
     type:'object',additionalProperties:false,required:['kind','label','a','b','metres','denominator'],
     properties:{kind:{type:'string',enum:[...spanKinds]},label:{type:'string'},a:pointSchema,b:pointSchema,metres:numberField,
      denominator:{type:['number','null'],description:'Ratio printed beside this scale bar, or null if absent. Do not copy the drawing title ratio.'}}
    }}
   }
  }}
 }
};

const distance=(a:Point,b:Point)=>Math.hypot(b.x-a.x,b.y-a.y);
const sameSpan=(a:Observation,b:Observation)=>
 distance(a.a,b.a)<=2&&distance(a.b,b.b)<=2||distance(a.a,b.b)<=2&&distance(a.b,b.a)<=2;
/** Bind the saved pixel match to the exact checked locations. A moved bar
 * of identical length would otherwise still pass the denominator test. */
function graphicRef(view:View,span:Observation){
 const {x,y,width,height}=view.bounds;
 return JSON.stringify([view.id,view.kind,view.denominator,x,y,width,height,span.kind,span.label,
  span.a.x,span.a.y,span.b.x,span.b.y,span.metres,span.denominator]);
}
const inside=(b:Bounds,p:Point)=>p.x>=b.x&&p.y>=b.y&&p.x<=b.x+b.width&&p.y<=b.y+b.height;
const overlaps=(a:Bounds,b:Bounds)=>a.x<b.x+b.width&&b.x<a.x+a.width&&a.y<b.y+b.height&&b.y<a.y+a.height;
const frameKey=(p:Plan)=>{
 const f=p.renderFrame;
 return JSON.stringify([p.page,p.hash,p.width,p.height,f?[f.sourceHash,f.page,f.width,f.height,f.rotation]:null]);
};
function binding(source:Source,plan:Plan):Binding{
 const sourceHash=hash(source.hash,'scale source'),imageHash=hash(plan.hash,'scale image');
 const page=integer(plan.page,'scale page',1,500),width=integer(plan.width,'scale width',200),height=integer(plan.height,'scale height',200);
 ensure(width*height<=16_000_000&&(source.kind!=='image'||sourceHash===imageHash),'retained scale image');
 return {sourceHash,imageHash,page,width,height};
}
const sameBinding=(a:Binding,b:Binding)=>a.sourceHash===b.sourceHash&&a.imageHash===b.imageHash&&a.page===b.page&&a.width===b.width&&a.height===b.height;
function spanReading(raw:unknown,bounds:Bounds):Observation{
 const v=record(raw,'scale span',['kind','label','a','b','metres','denominator']);
 const point=(value:unknown)=>{
  const p=record(value,'scale endpoint',['x','y']);
  return {x:finite(p.x,'scale x',bounds.x,bounds.x+bounds.width),y:finite(p.y,'scale y',bounds.y,bounds.y+bounds.height)};
 };
 const a=point(v.a),b=point(v.b);
 ensure(distance(a,b)>=10,'distinct scale endpoints');
 return {kind:choice(v.kind,'scale span kind',spanKinds),label:text(v.label,'span label',120).trim(),a,b,
  metres:finite(v.metres,'scale metres',.001,10000),denominator:v.denominator==null?null:finite(v.denominator,'scale bar ratio',1,100000)};
}
export function bindImageScaleObservations(source:Source,plan:Plan,raw:unknown):ImageScaleObservations{
 const bound=binding(source,plan),r=record(raw,'scale observations',['views']);
 const views=list(r.views,'scale views',(value):View=>{
  const v=record(value,'scale view',['id','label','kind','bounds','denominator','notToScale','spans']);
  const b=record(v.bounds,'scale region',['x','y','width','height']);
  const x=finite(b.x,'region x',0,plan.width),y=finite(b.y,'region y',0,plan.height);
  const bounds={x,y,width:finite(b.width,'region width',10,plan.width-x),height:finite(b.height,'region height',10,plan.height-y)};
  const spans=list(v.spans,'view spans',s=>spanReading(s,{x:0,y:0,width:plan.width,height:plan.height}),maxSpans);
  ensure(typeof v.notToScale==='boolean','view scale warning');
  return {id:id(v.id,'scale view id'),label:text(v.label,'scale view label',120).trim(),kind:choice(v.kind,'drawing kind',viewKinds),
   bounds,denominator:v.denominator===null?null:finite(v.denominator,'printed denominator',1,100000),notToScale:v.notToScale,spans};
 },maxViews);
 unique(views,v=>v.id,'unique scale view');
 return {...bound,views};
}

/** Full-page projection with one pixel of allowance for canvas rounding.
 * Unsupported frames can still carry a provisional dimension in image pixels. */
function physicalFrame(source:Source,plan:Plan){
 const f=plan.renderFrame;
 if(source.kind==='image'||!f||f.sourceHash!==source.hash||f.page!==plan.page||![0,90,180,270].includes(f.rotation)||
    !Number.isFinite(f.width)||!Number.isFinite(f.height)||f.width<1||f.height<1||f.width>20000||f.height>20000||
    Math.abs(plan.width*f.height-plan.height*f.width)>Math.max(f.width,f.height))return null;
 return f;
}

/** Check a conventional two-row checkerboard bar. A line, border, leader or
 * hatch cannot qualify on length alone. Unsupported bar designs stay pending.
 * Digits are still visual readings. This check only detects nearby label ink. */
function checkerboard(pixels:Uint8Array,plan:Plan,span:Observation){
 const vertical=Math.abs(span.a.y-span.b.y)>Math.abs(span.a.x-span.b.x);
 const [a,b]=vertical?[{x:span.a.y,y:span.a.x},{x:span.b.y,y:span.b.x}]:[span.a,span.b];
 const [width,height]=vertical?[plan.height,plan.width]:[plan.width,plan.height];
 const x0=Math.round(Math.min(a.x,b.x)),x1=Math.round(Math.max(a.x,b.x));
 const length=x1-x0,cy=Math.round((a.y+b.y)/2);
 if(length<50||length>4096||Math.abs(a.y-b.y)>2||x0<4||x1+4>=width)return false;
 const pixel=vertical?(x:number,y:number)=>pixels[x*plan.width+y]:(x:number,y:number)=>pixels[y*plan.width+x];
 const labelInk=(x:number,y:number,direction:number)=>{
  const r=Math.min(12,Math.max(3,Math.round(length*.02)));
  let gap=false,ink=0,rows=0;
  for(let j=1;j<=Math.min(40,Math.max(10,length*.08));j++){
   const row=y+j*direction;
   if(row<0||row>=height)break;
   let dark=0;
   for(let i=Math.max(0,x-r);i<=Math.min(width-1,x+r);i++)if(pixel(i,row)<200)dark++;
   if(!dark)gap=true;
   else if(gap){ink+=dark;rows++;}
   if(ink>=4&&rows>=2)return true;
  }
  return false;
 };
 const range=Math.min(8,Math.max(2,Math.ceil(length*.018)));
 for(let offset=-4;offset<=4;offset++)for(let gap=1;gap<=range;gap++){
  const top=cy+offset-gap,bottom=cy+offset+gap;
  if(top<0||bottom>=height)continue;
  if([x0-4,x1+4].some(x=>pixel(x,top)<200||pixel(x,bottom)<200))continue;
  let previous=0,changes=0,matched=0,first=-1,last=-1;
  for(let x=x0;x<=x1;x++){
   const upper=pixel(x,top),lower=pixel(x,bottom);
   const sign=upper<135&&lower>210?1:lower<135&&upper>210?-1:0;
   if(sign===0)continue;
   if(first<0)first=x;
   if(previous&&previous!==sign)changes++;
   previous=sign;last=x;matched++;
  }
  if(matched<length*.8||first>x0+4||last<x1-4||changes<2||changes>32)continue;
  if(labelInk(x0,top,-1)&&labelInk(x1,top,-1)||labelInk(x0,bottom,1)&&labelInk(x1,bottom,1))return true;
 }
 return false;
}

/** The server supplies a hash-checked grayscale render and an independently
 * checked PDF page frame. The in-process result cannot be supplied via JSON. */
export function validateImageScaleGraphics(source:Source,plan:Plan,observations:ImageScaleObservations,pixels:Uint8Array,pdfFrame:PdfFrame):ImageScaleValidation|null{
 const f=physicalFrame(source,plan);
 if(!f||!pdfFrame||f.sourceHash!==pdfFrame.sourceHash||f.page!==pdfFrame.page||f.width!==pdfFrame.width||
    f.height!==pdfFrame.height||f.rotation!==pdfFrame.rotation||!(pixels instanceof Uint8Array)||pixels.length!==plan.width*plan.height||
    !sameBinding(binding(source,plan),observations))return null;
 const checked=bindImageScaleObservations(source,plan,{views:observations.views});
 const matches=new Set<string>();
 checked.views.forEach(view=>view.spans.forEach(span=>{
  if(!view.notToScale&&span.kind==='scale-bar'&&checkerboard(pixels,plan,span))matches.add(graphicRef(view,span));
 }));
 return {[validated]:true,observations:JSON.stringify(checked),sourceFrame:frameKey(plan),matches};
}

function measureSpan(span:Observation,view:View,plan:Plan,frame:PdfFrame|null,graphicMatched:boolean):ImageScaleSpan{
 const {a,b,metres}=span,pixels=distance(a,b);
 const paperMetres=frame?Math.hypot((b.x-a.x)*frame.width/plan.width,(b.y-a.y)*frame.height/plan.height)*.0254/72:null;
 const observedDenominator=paperMetres===null?null:metres/paperMetres;
 const expectedPixels=observedDenominator===null||view.denominator===null?null:pixels*observedDenominator/view.denominator;
 // Allow for the location of both raster endpoints and half a percent on
 // longer marks. The ratio alone is never a reason to accept a calibration.
 const agrees=expectedPixels===null?null:Math.abs(pixels-expectedPixels)<=Math.max(2,expectedPixels*.005);
 return {...span,pixels,observedDenominator,expectedPixels,agrees,graphicMatched,
  ...(graphicMatched?{graphicRef:graphicRef(view,span)}:{})};
}
function assessView(view:View,views:View[],plan:Plan,frame:PdfFrame|null,matches?:Set<string>):ImageScaleView{
 const spans=view.spans.map(s=>measureSpan(s,view,plan,frame,!!matches?.has(graphicRef(view,s))));
 const hold=(status:Status,reason:string)=>({...view,spans,status,reason,metresPerPixel:null});
 if(view.notToScale)return hold('conflict','This view is marked as not to scale.');
 if(!spans.length)return hold('unconfirmed','No labelled span was located in this view.');
 for(const span of spans){
  if(span.denominator&&view.denominator&&span.denominator!==view.denominator)
   return hold('conflict','The ratio beside the scale bar differs from the drawing title.');
  if(views.some(v=>v!==view&&v.spans.some(other=>sameSpan(span,other)&&
   (other.metres!==span.metres||v.denominator!==view.denominator))))
   return hold('conflict','The same mark was read at different lengths or scales in two views.');
  if(inside(view.bounds,span.a)&&inside(view.bounds,span.b))continue;
  // A bar in a separate key can serve a drawing only when both labels
  // explicitly state the same ratio. Never borrow a neighbouring dimension.
  if(span.kind!=='scale-bar'||!span.denominator||span.denominator!==view.denominator)
   return hold('unconfirmed','The external span needs a scale bar ratio matching this drawing title.');
  const {a,b}=span;
  const crosses=views.some(v=>v!==view&&Math.max(a.x,b.x)>=v.bounds.x&&Math.min(a.x,b.x)<=v.bounds.x+v.bounds.width&&
   Math.max(a.y,b.y)>=v.bounds.y&&Math.min(a.y,b.y)<=v.bounds.y+v.bounds.height);
  if(crosses)return hold('conflict','The external scale bar falls in another drawing view.');
 }
 if(spans.some(s=>s.agrees===false))return hold('conflict','A span disagrees with the printed ratio in the original page frame.');
 // Compare only measurements within this view. In particular, a floor
 // dimension may corroborate its own scale bar but never the roof scale.
 const best=preferredSpan(spans),metresPerPixel=best.metres/best.pixels;
 if(spans.some(s=>Math.abs(s.pixels-s.metres/metresPerPixel)>Math.max(2,s.pixels*.01)))
  return hold('conflict','Labelled spans in this view imply different scales.');
 if(best.graphicMatched&&best.agrees===true){
  const reason='The '+best.metres+' m scale bar spans '+best.pixels.toFixed(1)+' px. The original PDF at 1:'+view.denominator+
   ' predicts '+best.expectedPixels!.toFixed(1)+' px. The checkerboard matches the retained image. The label is a visual reading.';
  return {...view,spans,status:'verified',reason,metresPerPixel};
 }
 const reason=best.expectedPixels!==null
  ? 'The span measures '+best.pixels.toFixed(1)+' px and 1:'+view.denominator+' predicts '+best.expectedPixels.toFixed(1)+' px. Confirm the reading before using this scale.'
  : 'The labelled span suggests a working scale. Confirm the distance and endpoints before using it.';
 return {...view,spans,status:'provisional',reason,metresPerPixel};
}
function preferredSpan(spans:ImageScaleSpan[]){
 const rank=(s:ImageScaleSpan)=>s.graphicMatched?2:s.kind==='scale-bar'?1:0;
 return spans.reduce((best,s)=>rank(s)>rank(best)||rank(s)===rank(best)&&s.pixels>best.pixels?s:best);
}
function scanPoints(scan:Scan,plan:Plan){
 const {faces,edges}=scan.geometry;
 ensure(faces.length>0&&faces.length<=24&&edges.length<=160,'bounded roof objects');
 const points=[...faces,...edges].flatMap(item=>{
  ensure(item.points.length>=2&&item.points.length<=80,'bounded roof vertices');
  return item.points;
 });
 ensure(points.every(p=>Number.isFinite(p.x)&&Number.isFinite(p.y)&&inside({x:0,y:0,width:plan.width,height:plan.height},p)),'roof vertices on page');
 return points;
}
function scanDimension(scan:Scan,plan:Plan):Observation|null{
 const d=scan.geometry.dimension;
 if(!d)return null;
 ensure(d.points.length===2,'two dimension endpoints');
 return spanReading({kind:'dimension',label:d.label,a:d.points[0],b:d.points[1],metres:d.metres},{x:0,y:0,width:plan.width,height:plan.height});
}
/** Older results have a single unscoped dimension. Only propose one local
 * to the actual trace. A distant mark needs explicit drawing boundaries. */
function legacyRoof(plan:Plan,points:Point[],dimension:Observation):View{
 const xs=points.map(p=>p.x),ys=points.map(p=>p.y);
 const left=Math.min(...xs),right=Math.max(...xs),top=Math.min(...ys),bottom=Math.max(...ys);
 const pad=Math.max(right-left,bottom-top)*.15;
 const x=Math.max(0,left-pad),y=Math.max(0,top-pad);
 const bounds={x,y,width:Math.min(plan.width,right+pad)-x,height:Math.min(plan.height,bottom+pad)-y};
 const local=inside(bounds,dimension.a)&&inside(bounds,dimension.b);
 return {id:'traced-roof',label:'Traced roof',kind:'roof',bounds,denominator:null,notToScale:false,spans:local?[dimension]:[]};
}

function scanIdentity(source:Source,plan:Plan,scan:Scan){
 const identity=binding(source,plan);
 const s=scan as Scan&{sourcePage?:number;imageWidth?:number;imageHeight?:number};
 ensure(s.sourceHash===source.hash&&s.imageHash===plan.hash&&(s.sourcePage===undefined||s.sourcePage===plan.page)&&
  (s.imageWidth===undefined||s.imageWidth===plan.width)&&(s.imageHeight===undefined||s.imageHeight===plan.height),'current scan on rendered page');
 return {...identity,scanId:text(scan.requestId,'scan id',200),sourceFrame:frameKey(plan)};
}

export function buildImageScaleEvidence(source:Source,plan:Plan,scan:Scan,observations?:ImageScaleObservations|null,validation?:ImageScaleValidation|null):ImageScaleEvidence|null{
 try{
  const identity=scanIdentity(source,plan,scan),points=scanPoints(scan,plan),dimension=scanDimension(scan,plan);
  if(!observations&&!dimension)return null;
  if(observations&&!sameBinding(identity,observations))return null;
  const checked=observations?bindImageScaleObservations(source,plan,{views:observations.views}):null;
  const readings=checked?.views??[legacyRoof(plan,points,dimension!)];
  const frame=physicalFrame(source,plan);
  const matches=frame&&checked&&validation?.[validated]&&validation.sourceFrame===identity.sourceFrame&&
   validation.observations===JSON.stringify(checked)?validation.matches:undefined;
  const views=readings.map(view=>assessView(view,readings,plan,frame,matches));
  const origin=observations?'view-observations' as const:'scan-dimension' as const;
  const base={...identity,views,origin,calibration:null,selectedViewId:null};
  const contained=views.filter(v=>points.every(p=>inside(v.bounds,p)));
  if(contained.length>1)return {...base,status:'conflict',reason:'More than one view contains the traced geometry. Check the drawing boundaries.'};
  const roof=contained[0];
  if(!roof||roof.kind!=='roof')return {...base,status:'unconfirmed',reason:'A single roof view must contain all traced roof faces and edges.'};
  if(views.some(v=>v!==roof&&overlaps(v.bounds,roof.bounds)))
   return {...base,status:'conflict',reason:'The roof view overlaps another drawing. Separate the views before using a scale.'};
  const selected={...base,selectedViewId:roof.id,status:roof.status,reason:roof.reason};
  if(!roof.metresPerPixel)return selected;
  if(dimension&&(inside(roof.bounds,dimension.a)&&inside(roof.bounds,dimension.b)||roof.spans.some(s=>sameSpan(dimension,s)))){
   const span=measureSpan(dimension,roof,plan,frame,false);
   if(span.agrees===false||Math.abs(span.pixels-span.metres/roof.metresPerPixel)>Math.max(2,span.pixels*.01)){
    return {...selected,status:'conflict',reason:'The original scan dimension disagrees with this roof view. Check the two readings.'};
   }
  }
  const span=preferredSpan(roof.spans);
  return {...selected,calibration:{points:[{...span.a},{...span.b}],metres:span.metres}};
 }catch{return null;}
}

type RoofReview={
 coverageIssue:string|null;scaleIssue:string|null;pitchIssue:string|null;
 footprintCoverage:number|null;scaleRestriction:string|null;
 pitchEvidence:PdfFootprintProposal['pitchEvidence'];
};
export type ImageRoofReview=RoofReview&{
 pitchProgress?:{total:number;pending:string[]};
 printedScaleInUse?:boolean;
 canConfirmDetectedScale:boolean;
 scaleBar:{a:Point;b:Point;metres:number;denominator:number}|null;
};

/** Only the retained page's independent PDF evidence can provide a comparison
 * outline. View boxes include labels and margins and may be drawn by the same
 * reader as the faces. A legacy scan's padded box is entirely synthetic. */
export function currentRoofFootprint(s:State,page:number|undefined){
 const d=s.pdfEvidence?.document;
 if(!d?.footprintProposal||!s.source||s.source.kind==='image'||d.sourceHash!==s.source.hash||d.page!==page)return null;
 return {sourceHash:d.sourceHash,page:d.page,width:d.width,height:d.height,proposal:d.footprintProposal};
}
/** A sub-span of the printed bar is still the same source of evidence. */
export function usesPrintedBar(points: Point[], bar?: {a: Point; b: Point} | null) {
  if (!bar || points.length !== 2) return false;
  const {a, b} = bar;
  const dx = b.x - a.x, dy = b.y - a.y, length = Math.hypot(dx, dy);
  const tolerance = Math.max(3, length * 0.04);
  const along=points.map(p=>((p.x-a.x)*dx+(p.y-a.y)*dy)/(length*length));
  const near=points.map(p=>Math.abs((p.x-a.x)*dy-(p.y-a.y)*dx)/length<=tolerance);
  return along.some((t,i)=>near[i]&&t>=-tolerance/length&&t<=1+tolerance/length)||
    near.every(Boolean)&&Math.min(...along)<=1&&Math.max(...along)>=0;
}

export function independentScaleKey(calibration:Calibration){
 return JSON.stringify([calibration.metres,...calibration.points.flatMap(({x,y})=>[x,y])]);
}

/** The two points must be associated with the same roof, including the margin
 * where its dimension lines may sit. Other views on the sheet are separate. */
export function independentRoofSpan(s:State,points:Point[],bar:ImageRoofReview['scaleBar']){
 const plan=s.plan,bound=currentRoofFootprint(s,plan?.page);
 if(!plan||!bar||!bound||points.length!==2||usesPrintedBar(points,bar))return false;
 const ring=bound.proposal.full.ring.map(([x,y])=>({x:x*plan.width/bound.width,y:(bound.height-y)*plan.height/bound.height}));
 return nearRoofOutline(points,ring);
}

function nearRoofOutline(points:Point[],ring:Point[]){
 const left=Math.min(...ring.map(p=>p.x)),right=Math.max(...ring.map(p=>p.x));
 const top=Math.min(...ring.map(p=>p.y)),bottom=Math.max(...ring.map(p=>p.y));
 const margin=Math.max(right-left,bottom-top)*.15;
 return points.every(p=>p.x>=left-margin&&p.x<=right+margin&&p.y>=top-margin&&p.y<=bottom+margin);
}

export function nativeIndependentRoofSpan(document:PdfPaths,points?:XY[]){
 const proposal=document.footprintProposal;
 if(!proposal||!points||points.length!==2)return false;
 const point=([x,y]:XY)=>({x,y});
 const endpoints=points.map(point),bar={a:point(proposal.scaleBar.a),b:point(proposal.scaleBar.b)};
 return !usesPrintedBar(endpoints,bar)&&nearRoofOutline(endpoints,proposal.full.ring.map(point));
}

function hasConfirmedFacePitches(s:State,plan:Plan,scan:Scan){
 if(!s.source||!s.imagePitchCorrection||!Array.isArray(s.imagePitchCorrection.faces)||
    typeof s.imagePitchCorrection.evidence!=='string'||
    !s.imagePitchCorrection.evidence.trim())return false;
 try{
  const candidate=currentImageCandidate(s.source,plan,scan,s.imagePitchCorrection,s.imageJunctionDecisions);
  const confirmed=new Set(s.imagePitchCorrection.faces.map(face=>face.faceId));
  return candidate.pendingFaceIds.length===0&&candidate.pricingFaceIds.every(id=>confirmed.has(id));
 }catch{return false;}
}

function sourceReview(proposal?:PdfFootprintProposal):RoofReview{
 const scaleRestriction=proposal?.scaleRestriction??null,pitchEvidence=proposal?.pitchEvidence??[];
 const conflicts=new Set(pitchEvidence.map(p=>p.degrees)).size>1;
 const readings=pitchEvidence.map(p=>'page '+p.page+' ('+p.degrees+'°)').join(', ');
 return {coverageIssue:null,footprintCoverage:null,scaleRestriction,pitchEvidence,
  scaleIssue:scaleRestriction?'The drawing restricts scaling. '+scaleRestriction+' The printed scale bar is for comparison only.':null,
  pitchIssue:conflicts?'Roof pitch notes differ across the drawing set, '+readings+'. Check which pitch applies to each roof face.':null};
}

/** Compare the union, in the original PDF frame. A matching total or matching
 * extents cannot compensate for missing areas, overhangs or misplaced faces.
 * Allow at most one pixel around the outline, capped at 1% of the footprint.
 * A match clears only this discrepancy check and never verifies a quantity. */
function compareFootprint(proposal:PdfFootprintProposal,rings:Point[][],pixel:number){
 const ring=proposal.full.ring.map(([x,y])=>({x,y}));
 ensure(rings.length>0&&!validateRing(ring)&&rings.every(points=>!validateRing(points)),'valid footprint comparison');
 const footprint=fromRing(ring),traced=unionAll(rings.map(points=>fromRing(points)));
 const total=area(footprint),tracedArea=area(traced),common=area(intersect(footprint,traced));
 ensure(Number.isFinite(common)&&Number.isFinite(total)&&total>0&&Number.isFinite(tracedArea)&&tracedArea>0,'positive footprint comparison');
 const perimeter=ring.reduce((n,p,i)=>n+distance(p,ring[(i+1)%ring.length]),0);
 const tolerance=Math.max(total*1e-8,Math.min(total*.01,perimeter*pixel));
 const footprintCoverage=Math.max(0,Math.min(1,common/total));
 const coverageIssue=total-common>tolerance
  ?'The traced faces cover '+(footprintCoverage*100).toFixed(1)+'% of the proposed PDF footprint. The uncovered roof is missing from the displayed measurements.'
  :tracedArea-common>tolerance?'The traced faces extend beyond the proposed PDF footprint. Check the selected roof before using a total.':null;
 return {footprintCoverage,coverageIssue};
}

/** Extremely sparse faces can span an entire drawing while covering almost
 * none of the intervening roof. Use their own convex hull so rotating a long
 * complete shed cannot turn it into a false gap. This fallback can only warn. */
function sparseTrace(scan:Scan){
 const {faces}=scan.geometry;
 const points=faces.flatMap(f=>f.points).sort((a,b)=>a.x-b.x||a.y-b.y);
 const chain=(ordered:Point[])=>{
  const result:Point[]=[];
  for(const p of ordered){
   while(result.length>=2){
    const b=result[result.length-1],a=result[result.length-2];
    if((b.x-a.x)*(p.y-a.y)>(b.y-a.y)*(p.x-a.x))break;
    result.pop();
   }
   result.push(p);
  }
  return result.slice(0,-1);
 };
 const hull=[...chain(points),...chain(points.reverse())];
 const traced=faces.reduce((sum,f)=>sum+Math.abs(signedArea(f.points)),0);
 return traced<Math.abs(signedArea(hull))*.1;
}

function scanCoverageIssue(scan:Scan,evidence:ImageScaleEvidence|null,review:RoofReview){
 if(scan.roofCoverage==='partial'||scan.geometry.notes.some(note=>/traced only .{0,90}(?:new|extension)|existing roof areas .{0,90}not included/i.test(note)))
  return 'The scan covers only part of the roof. The displayed quantities apply to the highlighted faces.';
 if(review.coverageIssue)return review.coverageIssue;
 if(scan.roofCoverage==='uncertain')return 'The scan could not establish whether the entire roof was traced.';
 if(review.footprintCoverage!==null)return null;
 if(sparseTrace(scan))return 'The traced faces leave most of the space between them uncovered. Check for missing roof areas.';
 // Older scans lack a scope field. An explicitly new-only set in a Proposed
 // view can omit the retained roof. Whitespace alone is never evidence.
 const roof=evidence?.views.find(v=>v.kind==='roof'&&v.id===evidence.selectedViewId);
 if(!scan.roofCoverage&&roof&&/\bproposed\b/i.test(roof.label)&&
    scan.geometry.faces.every(f=>/\b(?:new|extension|addition)\b/i.test(f.name)))
  return 'Only new roof faces are identified in the proposed view. Check for uncovered retained areas before using a total.';
 return null;
}

export function imageRoofReview(s:State):ImageRoofReview{
 const plan=s.plan,scan=currentPageScan(s),evidence=imageScaleEvidenceForState(s);
 const bound=currentRoofFootprint(s,plan?.page);
 const review:ImageRoofReview={...sourceReview(bound?.proposal),canConfirmDetectedScale:false,scaleBar:null};
 if(bound&&plan){
  try{
   const {proposal,width,height}=bound,frame=plan.renderFrame;
   // The worker already normalizes rotated sheets to the displayed page.
   // Flipping Y once converts bottom-left PDF points to top-left pixels.
   ensure(frame&&frame.sourceHash===bound.sourceHash&&frame.page===bound.page&&frame.width===width&&frame.height===height&&
    frame.rotation===proposal.sourceRotation&&Math.abs(plan.width*height-plan.height*width)<=Math.max(width,height),'current full-page PDF frame');
   const sx=width/plan.width,sy=height/plan.height;
   const toImage=([x,y]:XY):Point=>({x:x/sx,y:(height-y)/sy});
   const {a,b,metres,denominator}=proposal.scaleBar;
   review.scaleBar={a:toImage(a),b:toImage(b),metres,denominator};
   if(scan){
    scanIdentity(s.source!,plan,scan);
    scanPoints(scan,plan);
    const rings=scan.geometry.faces.map(face=>face.points.map(p=>({x:p.x*sx,y:height-p.y*sy})));
    Object.assign(review,compareFootprint(proposal,rings,Math.max(sx,sy)));
   }
  }catch{
   review.scaleBar=null;
   review.coverageIssue='The proposed PDF outline could not be matched to this image. Check the original page and render frame.';
  }
 }
 if(scan&&plan){
  review.coverageIssue=scanCoverageIssue(scan,evidence,review);
  const calibration=s.scanCalibration,confirmation=calibration?.independent;
  if(review.scaleIssue&&calibration?.status==='owner-confirmed'&&calibration.sourceHash===bound?.sourceHash&&
     calibration.imageHash===plan.hash&&calibration.page===plan.page&&confirmation?.scanId===scan.requestId&&typeof confirmation.evidence==='string'&&confirmation.evidence.trim()&&
     s.calibration&&confirmation.span===independentScaleKey(s.calibration)&&independentRoofSpan(s,s.calibration.points,review.scaleBar))
   review.scaleIssue=null;
  const override=calibration?.printedOverride,bar=review.scaleBar;
  if(review.scaleIssue&&bar&&calibration?.status==='provisional'&&calibration.sourceHash===bound?.sourceHash&&
     calibration.imageHash===plan.hash&&calibration.page===plan.page&&override?.scanId===scan.requestId&&s.calibration&&
     override.span===independentScaleKey(s.calibration)&&override.span===independentScaleKey({points:[bar.a,bar.b],metres:bar.metres})){
   review.printedScaleInUse=true;
   review.scaleIssue=`Printed 1:${bar.denominator} scale is in use for provisional measurements. ${review.scaleRestriction} Verify a real dimension before final approval.`;
  }
  try {
   const candidate=currentImageCandidate(s.source!,plan,scan,s.imagePitchCorrection,s.imageJunctionDecisions);
   const pending=new Set(candidate.pendingFaceIds);
   const unresolved=candidate.pricingFaceIds.filter(id=>pending.has(id)||
    candidate.geometry.faces[candidate.faceIds.indexOf(id)].pitch===null);
   review.pitchProgress={total:candidate.pricingFaceIds.length,pending:unresolved.map(imageFaceLabel)};
   const readings=currentRoofPitchReadings(s);
   const suggestions=suggestedRoofPitches(readings,scan.geometry.faces.length);
   const conflicts=unresolved.filter(id=>suggestions[originalPitchFaceIndex(id)]?.conflicts);
   if(conflicts.length)review.pitchIssue='Linked pitch readings disagree for '+conflicts.map(imageFaceLabel).join(', ')+'. Compare the marked roof plan and supporting elevations.';
   else if(review.pitchIssue&&hasConfirmedFacePitches(s,plan,scan))review.pitchIssue=null;
  } catch {
   // An invalid retained correction must not clear the drawing's pitch check.
  }
 }
 review.canConfirmDetectedScale=!!(evidence?.origin==='view-observations'&&evidence.calibration&&
  (evidence.status==='verified'||evidence.status==='provisional')&&!review.scaleRestriction&&(!bound||review.scaleBar));
 return review;
}

/** A direct native selection must cover the same footprint as an image
 * trace. A conditional outline alone is never a new measurement source. */
export function nativeRoofReview(s:State,selectionIds?:readonly string[]):RoofReview{
 const bound=currentRoofFootprint(s,s.pdfNativePage??s.plan?.page),review=sourceReview(bound?.proposal);
 if(!bound)return review;
 const d:PdfPaths=s.pdfEvidence!.document;
 try{
  const paths=[...d.paths,...(d.topology?.cells??[])];
  const correction=d.roofProposal&&s.pdfEvidence?.proposalCorrection
   ?parseProposalCorrection(d,s.pdfEvidence.proposalCorrection):undefined;
  const selected=d.roofProposal?(correction?applyProposalCorrection(d,correction).proposal.faces:d.roofProposal.faces)
   :selectionIds?.map(id=>paths.find(p=>p.id===id)!.ring);
  if(selected?.length){
   Object.assign(review,compareFootprint(bound.proposal,selected.map(r=>r.map(([x,y])=>({x,y}))),0));
   const calibration=s.pdfEvidence?.agentCalibration;
   if(review.scaleIssue&&calibration?.method==='owner-points'&&calibration.independentEvidence?.trim()&&
      calibrationReadyForHandoff(d,calibration,selectionIds?[...selectionIds]:undefined)&&nativeIndependentRoofSpan(d,calibration.points))
    review.scaleIssue=null;
   if(review.pitchIssue&&correction&&d.roofProposal&&correction.directions.length===d.roofProposal.faces.length)review.pitchIssue=null;
  }
 }catch{
  review.coverageIssue='The selected PDF faces could not be compared with the proposed roof outline.';
 }
 return review;
}
export function roofTransferIssue(s:State,source:string,selectionIds?:readonly string[]):string|null{
 const review=source==='scan'?imageRoofReview(s):source==='pdf'?nativeRoofReview(s,selectionIds):null;
 return review?.coverageIssue??review?.scaleIssue??review?.pitchIssue??null;
}
export function imageRoofCoverageIssue(s:State):string|null{
 return imageRoofReview(s).coverageIssue;
}

/** Stored proofs are created by the server after validating the original
 * render. Never carry the selected view across pages, scans or frame changes. */
export function imageScaleEvidenceForState(s:State):ImageScaleEvidence|null{
 const scan=currentPageScan(s);
 if(!scan||!s.source||!s.plan)return null;
 const proof=scan.scaleEvidence;
 if(!proof)return buildImageScaleEvidence(s.source,s.plan,scan);
 try{
  const identity=scanIdentity(s.source,s.plan,scan);
  if(!sameBinding(identity,proof)||proof.scanId!==scan.requestId||proof.sourceFrame!==identity.sourceFrame)return null;
  if(proof.origin==='scan-dimension')return buildImageScaleEvidence(s.source,s.plan,scan);
  if(proof.origin!=='view-observations'||!Array.isArray(proof.views)||proof.views.length>maxViews)return null;
  const checked=bindImageScaleObservations(s.source,s.plan,{views:proof.views.map(v=>{
   ensure(Array.isArray(v.spans)&&v.spans.length<=maxSpans,'bounded saved scale spans');
   const {id,label,kind,bounds,denominator,notToScale}=v;
   return {id,label,kind,bounds,denominator,notToScale,spans:v.spans.map(({kind,label,a,b,metres,denominator})=>({kind,label,a,b,metres,denominator}))};
  })});
  // Recheck the frame, containment, calibration, ratios and contradictions.
  // Only the pixel matches come from the saved server result.
  const matches=new Set<string>();
  proof.views.forEach(v=>v.spans.forEach(span=>{
   if(span.kind==='scale-bar'&&span.graphicMatched===true&&typeof span.graphicRef==='string')matches.add(span.graphicRef);
  }));
  return buildImageScaleEvidence(s.source,s.plan,scan,checked,{[validated]:true,observations:JSON.stringify(checked),sourceFrame:proof.sourceFrame,matches});
 }catch{return null;}
}
