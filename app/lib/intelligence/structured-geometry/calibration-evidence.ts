/** Read-only calibration proof. Reuses the native assessment and retained
 * source strokes; neither display rounding nor text highlights affect scale. */
import type {State} from '../owner-pilot/core';
import {calibrationAssessment,effectiveAgentCalibration,ownerCalibration,pdfSourceFrame} from '../owner-pilot/agent-calibration';
import type {CalibrationScaleMark,PdfPaths,XY} from './pdf-evidence';
import type {RoofViewport} from './roof-review-display';

export type CalibrationProofSpan={
 id:string;ref:string;label:string;source:'native'|'owner';a:XY;b:XY;tickRefs:string[];
 printedMetres:number;measuredMetres:number|null;differenceMm:number|null;differencePercent:number|null;
 toleranceMm:number;agrees:boolean|null;used:boolean;
};
export type CalibrationProof={
 validSource:boolean;page:number;sourceHash:string;denominator:number|null;candidateDenominator:number|null;
 status:'verified'|'owner-confirmed'|'provisional'|'unconfirmed'|'invalid';title:string;reason:string;
 spans:CalibrationProofSpan[];scaleMarks:(CalibrationScaleMark&{used:boolean})[];warnings:string[];
};
const finitePoint=(p:PdfPaths,v:XY)=>Array.isArray(v)&&v.length===2&&v.every(Number.isFinite)&&v[0]>=0&&v[0]<=p.width&&v[1]>=0&&v[1]<=p.height;
const equalPoint=(a:XY,b:XY)=>a[0]===b[0]&&a[1]===b[1];
const sameRefs=(a:string[],b:string[])=>a.length===b.length&&new Set(a).size===a.length&&a.every(x=>b.includes(x));
const sameScale=(a:number,b:number)=>Math.abs(a-b)<=Math.max(1e-9,Math.abs(b)*1e-10);

/** Bottom-left PDF points become top-left SVG points exactly once. */
export function calibrationSvgPoint(p:PdfPaths,point:XY):XY{
 pdfSourceFrame(p);if(!finitePoint(p,point))throw Error('Calibration point is outside the current source page');
 return [point[0],p.height-point[1]];
}

export function calibrationProofBounds(p:PdfPaths,span:Pick<CalibrationProofSpan,'a'|'b'>):RoofViewport{
 const a=calibrationSvgPoint(p,span.a),b=calibrationSvgPoint(p,span.b),length=Math.hypot(b[0]-a[0],b[1]-a[1]),pad=Math.max(14,length*.35);
 return {x:Math.min(a[0],b[0])-pad,y:Math.min(a[1],b[1])-pad,width:Math.abs(b[0]-a[0])+2*pad,height:Math.abs(b[1]-a[1])+2*pad};
}

export function calibrationMarkBounds(p:PdfPaths,mark:CalibrationScaleMark):RoofViewport{
 const [x0,y0,x1,y1]=mark.bounds,a=calibrationSvgPoint(p,[x0,y0]),b=calibrationSvgPoint(p,[x1,y1]),pad=Math.max(12,(y1-y0)*2);
 return {x:a[0]-pad,y:b[1]-pad,width:b[0]-a[0]+2*pad,height:a[1]-b[1]+2*pad};
}

export function buildCalibrationEvidence(p:PdfPaths,state:State,ids?:string[]):CalibrationProof{
 const base:CalibrationProof={validSource:false,page:p.page,sourceHash:p.sourceHash,denominator:null,candidateDenominator:null,status:'invalid',title:'Current scale evidence is unavailable',reason:'Open the original drawing for the current source and page.',spans:[],scaleMarks:[],warnings:[]};
 try{pdfSourceFrame(p);}catch{return {...base,reason:'The drawing does not have the supported PDF coordinate frame. No evidence has been placed on it.'};}
 const saved=state.pdfEvidence?.document,currentPage=state.pdfNativePage??state.plan?.page??saved?.page;
 if(state.source?.kind==='image'||state.source?.hash!==p.sourceHash||saved?.sourceHash!==p.sourceHash||saved.page!==p.page||currentPage!==p.page)return {...base,reason:'These observations belong to a different source or page. Reopen the current drawing to review its scale.'};
 try{if(pdfSourceFrame(saved)!==pdfSourceFrame(p))return {...base,reason:'The saved page frame changed. Existing evidence cannot be overlaid on this drawing.'};}catch{return base;}
 const accepted=state.pdfEvidence?.agentCalibration,assessment=calibrationAssessment(p,state.dossier,ids),factor=effectiveAgentCalibration(p,accepted,ids);
 const native=p.calibrationObservations?.dimensions??p.calibrationProposal?.dimensions??[],lines=new Map(p.topology?.lines.map(l=>[l.ref,l])??[]);
 const valid=native.filter(d=>{const line=lines.get(d.ref);return !!line&&line.style==='solid'&&finitePoint(p,d.a)&&finitePoint(p,d.b)&&equalPoint(line.a,d.a)&&equalPoint(line.b,d.b)&&Number.isFinite(d.metres)&&d.metres>0&&d.tickRefs.length===2&&new Set(d.tickRefs).size===2&&d.tickRefs.every(ref=>lines.get(ref)?.style==='solid');});
 const evidenceIntact=valid.length===native.length&&new Set(valid.map(d=>d.ref)).size===valid.length;
 const verified=!!accepted&&accepted.status!=='provisional'&&factor!==null&&(accepted.method==='corroborated'||accepted.method==='derived')&&!!assessment.calibration&&assessment.calibration.method===accepted.method&&sameScale(accepted.denominator,assessment.calibration.denominator)&&sameRefs(accepted.refs,assessment.calibration.refs)&&evidenceIntact;
 let status:CalibrationProof['status']='unconfirmed',title='Scale needs confirmation',reason=assessment.reason;
 const warnings:string[]=[];
 if(!evidenceIntact)warnings.push('Some saved dimension observations no longer match the retained native strokes. They are omitted from this proof.');
 if(accepted&&factor===null){status='invalid';title='Saved scale needs a current source check';reason='The saved calibration is not bound to this source, page, frame or roof region.';}
 else if(accepted&&(accepted.method==='provisional'||accepted.status==='provisional')){status='provisional';title='Working scale — confirm before final quantities';reason=accepted.reason??'This working scale allows preparation to continue. It has not been established by the source evidence.';}
 else if(verified){status='verified';title='Scale checked against source dimensions';reason=assessment.reason;}
 else if(accepted&&['owner-scale','owner-points'].includes(accepted.method)){status='owner-confirmed';title='Scale confirmed by you';reason=accepted.method==='owner-points'?'The applied scale comes from the two endpoints and actual distance you supplied. Other printed dimensions below are comparisons.':'The applied scale comes from your saved confirmation. Observed dimensions below are comparisons, not the reason this scale was accepted.';}
 else if(accepted){title='Saved scale needs evidence review';reason=assessment.calibration?'The current source observations do not match the references stored with this calibration.':assessment.reason;warnings.push('The saved automatic scale cannot be reproduced from the current independent evidence. No dimension is labelled as accepted proof.');}
 const denominator=factor===null?null:accepted!.denominator;
 const span=(d:{ref:string;label:string;a:XY;b:XY;metres:number;tickRefs:string[]},source:'native'|'owner',used:boolean):CalibrationProofSpan=>{
  const measuredMetres=factor===null?null:Math.hypot(d.b[0]-d.a[0],d.b[1]-d.a[1])*factor,differenceMm=measuredMetres===null?null:(measuredMetres-d.metres)*1000,toleranceMm=Math.max(.001,d.metres*.005)*1000;
  return {id:`${source}:${d.ref}`,ref:d.ref,label:d.label,source,a:[...d.a],b:[...d.b],tickRefs:[...d.tickRefs],printedMetres:d.metres,measuredMetres,differenceMm,differencePercent:differenceMm===null?null:differenceMm/(d.metres*10),toleranceMm,agrees:differenceMm===null?null:Math.abs(differenceMm)<=toleranceMm,used};
 };
 const spans=valid.map(d=>span(d,'native',verified&&accepted!.refs.includes(d.ref)));
 if(accepted?.method==='owner-points'&&factor!==null){
  try{
   const checked=ownerCalibration(p,{sourceHash:p.sourceHash,page:p.page,confirmed:true,method:'owner-points',points:accepted.points,metres:accepted.metres},undefined,ids);
   if(!sameScale(checked.denominator,accepted.denominator))throw Error('Recorded endpoints do not reproduce the applied scale');
   spans.unshift(span({ref:'owner-points',label:'Your known dimension',a:checked.points![0],b:checked.points![1],metres:checked.metres!,tickRefs:[]},'owner',status==='owner-confirmed'));
  }catch{status='invalid';title='Your saved endpoints need review';reason='The recorded endpoints and actual distance do not reproduce the applied scale. Confirm or correct them before relying on it.';}
 }
 const scaleMarks=(p.calibrationObservations?.scaleMarks??[]).filter(mark=>mark.basis==='pdf-text-font-metrics'&&Number.isFinite(mark.denominator)&&mark.bounds.length===4&&finitePoint(p,[mark.bounds[0],mark.bounds[1]])&&finitePoint(p,[mark.bounds[2],mark.bounds[3]])&&mark.bounds[2]>mark.bounds[0]&&mark.bounds[3]>mark.bounds[1]).map(mark=>({...mark,used:verified&&accepted!.method==='corroborated'&&sameScale(mark.denominator,accepted!.denominator)}));
 if(p.calibrationObservations?.notToScale)warnings.push('This page contains a not-to-scale warning. Confirm the relevant drawing region.');
 if((p.calibrationObservations?.scales.length??0)>1)warnings.push('More than one printed scale appears on this page. A scale label alone does not select a drawing region.');
 if(!scaleMarks.length)warnings.push('A precise printed-scale location was not retained for this saved extraction. No location has been guessed.');
 return {...base,validSource:true,denominator,candidateDenominator:assessment.candidate,status,title,reason,spans,scaleMarks,warnings};
}
