import {signedArea,validateRing} from '../../takeoff/offcuts/core/math';
import {area,fromRing,intersect} from '../../takeoff/offcuts/core/regions';
import type {XY} from './pdf-evidence';

type FootprintBoundary={ring:XY[];refs:string[];hatchRefs?:string[];sharedBoundaryRefs?:string[]};
export type PdfFootprintProposal={
 schemaVersion:1;
 reviewRequired:true;
 commercialAuthorized:false;
 sourceRotation:0|90|180|270;
 scaleBar:{a:XY;b:XY;metres:number;denominator:number;refs:string[]};
 scaleRestriction:string|null;
 pitchEvidence:{page:number;degrees:number;label:string}[];
 existingLabel:XY;
 proposedLabel:XY;
 full:FootprintBoundary;
 addition:FootprintBoundary;
};

function record(value:unknown):Record<string,unknown>{
 if(!value||typeof value!=='object'||Array.isArray(value))throw Error('Invalid PDF footprint evidence');
 return value as Record<string,unknown>;
}

function number(value:unknown,min:number,max:number):number{
 if(typeof value!=='number'||!Number.isFinite(value)||value<min||value>max)throw Error('Invalid PDF footprint number');
 return value;
}

function text(value:unknown,limit:number):string{
 if(typeof value!=='string'||!value.trim()||value.length>limit||/[\u0000-\u001f]/.test(value))throw Error('Invalid PDF footprint text');
 return value;
}

const asPoints=(ring:XY[])=>ring.map(([x,y])=>({x,y}));
const ringArea=(ring:XY[])=>Math.abs(signedArea(asPoints(ring)));
const span=(a:XY,b:XY)=>Math.hypot(a[0]-b[0],a[1]-b[1]);

export function parsePdfFootprintProposal(raw:unknown,width:number,height:number,sourceReferences:ReadonlySet<string>):PdfFootprintProposal{
 const value=record(raw);
 const rotation=value.sourceRotation;
 if(value.schemaVersion!==1||value.reviewRequired!==true||value.commercialAuthorized!==false||
   (rotation!==0&&rotation!==90&&rotation!==180&&rotation!==270))throw Error('Invalid PDF footprint authority or coordinate frame');
 const point=(input:unknown):XY=>{
  if(!Array.isArray(input)||input.length!==2)throw Error('Invalid PDF footprint point');
  return [number(input[0],0,width),number(input[1],0,height)];
 };
 const refs=(input:unknown,min:number,max:number):string[]=>{
  if(!Array.isArray(input)||input.length<min||input.length>max)throw Error('Invalid PDF footprint source references');
  const result=input.map(ref=>text(ref,100));
  if(new Set(result).size!==result.length||result.some(ref=>!sourceReferences.has(ref)))throw Error('Unbound PDF footprint source reference');
  return result;
 };
 const boundary=(input:unknown):FootprintBoundary=>{
  const row=record(input);
  if(!Array.isArray(row.ring)||row.ring.length<3||row.ring.length>100)throw Error('Invalid PDF footprint ring');
  const ring=row.ring.map(point),sourceRefs=refs(row.refs,3,100);
  if(validateRing(asPoints(ring))||ringArea(ring)<10)throw Error('Invalid PDF footprint polygon');
  const hatchRefs=row.hatchRefs===undefined?undefined:refs(row.hatchRefs,1,512);
  const sharedBoundaryRefs=row.sharedBoundaryRefs===undefined?undefined:refs(row.sharedBoundaryRefs,1,100);
  if(sharedBoundaryRefs?.some(ref=>!sourceRefs.includes(ref)))throw Error('Shared boundary is outside the retained outline evidence');
  return {ring,refs:sourceRefs,...(hatchRefs?{hatchRefs}:{}),...(sharedBoundaryRefs?{sharedBoundaryRefs}:{})};
 };
 const full=boundary(value.full),addition=boundary(value.addition);
 const additionArea=ringArea(addition.ring),overlap=area(intersect(fromRing(asPoints(full.ring)),fromRing(asPoints(addition.ring))));
 if(Math.abs(additionArea-overlap)>Math.max(0.05,additionArea*1e-7)||additionArea>=ringArea(full.ring))throw Error('The addition must lie inside the proposed footprint');
 const bar=record(value.scaleBar),a=point(bar.a),b=point(bar.b);
 const metres=number(bar.metres,.1,10000),denominator=number(bar.denominator,1,100000);
 const calibrated=span(a,b)*denominator*.0254/72;
 if(!Number.isInteger(denominator)||Math.abs(calibrated-metres)>Math.max(.005,metres*.015))throw Error('PDF footprint scale bar disagrees with its printed scale');
 const pitches=value.pitchEvidence??[];
 if(!Array.isArray(pitches)||pitches.length>16)throw Error('Invalid PDF footprint pitch evidence');
 const pitchEvidence=pitches.map(item=>{
  const row=record(item),page=number(row.page,1,500);
  if(!Number.isInteger(page))throw Error('Invalid roof pitch page');
  return {page,degrees:number(row.degrees,0,75),label:text(row.label,100)};
 });
 if(new Set(pitchEvidence.map(item=>`${item.page}:${item.degrees}`)).size!==pitchEvidence.length)throw Error('Duplicate PDF footprint pitch evidence');
 return {
  schemaVersion:1,reviewRequired:true,commercialAuthorized:false,sourceRotation:rotation,
  full,addition,scaleBar:{a,b,metres,denominator,refs:refs(bar.refs,1,64)},
  scaleRestriction:value.scaleRestriction===null?null:text(value.scaleRestriction,240),
  existingLabel:point(value.existingLabel),proposedLabel:point(value.proposedLabel),pitchEvidence,
 };
}

export function pdfFootprintQuantities(proposal:PdfFootprintProposal){
 const {metres,a,b}=proposal.scaleBar;
 const metresPerPoint=metres/span(a,b);
 const fullAreaM2=ringArea(proposal.full.ring)*metresPerPoint**2;
 const additionAreaM2=ringArea(proposal.addition.ring)*metresPerPoint**2;
 return {fullAreaM2,additionAreaM2,retainedAreaM2:fullAreaM2-additionAreaM2};
}
