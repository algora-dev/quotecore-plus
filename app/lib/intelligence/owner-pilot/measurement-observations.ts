import type {State} from './core';
import type {CanonicalRoof} from '../roofing/canonical-review';
import {requirementEdgeKinds,type RequirementRow} from '../roofing/requirements';
import {buildRoofReview} from '../structured-geometry/roof-review-view';
import {derivePerimeterFeatures} from '../structured-geometry/roof-perimeter-features';
import {deriveDownpipeRuns,drawingOutletNotes} from '../structured-geometry/downpipe-review';
import {storageNumber,sumStoredMeasurements} from '../../smart-assistant/v2/storage-number';

export type MeasurementReviewStatus='confirmed'|'projected-only'|'pending'|'held';
type Unit='m'|'m2'|'each';
type Group={id:string;label:string;value:number;featureIds:string[]};
export type HeldMeasurementItem={key:string;label:string;unit:Unit;reason:string;value?:0};
export const supplementalMeasurementKeys=[
 'plan:roof-area',
 'perimeter:external-corners','perimeter:internal-corners','perimeter:gable-apexes',
 'downpipe:outlets','downpipe:vertical-pipe','downpipe:fittings',
] as const;
export type MeasurementObservation={key:string;label:string;unit:Unit;basis:string;value:number;groups:Group[];
 scope:RequirementRow['applicability'];reviewStatus:MeasurementReviewStatus};

function normalized(groups:Group[],value:number):Group[]{
 const result=groups.map(group=>({...group,value:storageNumber(group.value)})).filter(group=>group.value>0);
 if(!result.length)return [];
 // Keep the estimate rounded once at the source total, then allocate its
 // rounding residual to the largest underlying measurement.
 const largest=result.reduce((max,group,i)=>group.value>result[max].value?i:max,0);
 result[largest].value=storageNumber(result[largest].value+value-sumStoredMeasurements(result.map(group=>group.value)));
 return result.every(group=>group.value>0)?result:[];
}

export function measurementObservations(state:State,roof:CanonicalRoof,reviews:RequirementRow[],projectedOnly=false){
 const rows:MeasurementObservation[]=[],held:HeldMeasurementItem[]=[];
 const add=(key:string,label:string,unit:Unit,basis:string,status:MeasurementReviewStatus,groups:Group[],scope:RequirementRow['applicability']='unknown')=>{
  const value=storageNumber(groups.reduce((sum,group)=>sum+group.value,0));
  const stored=normalized(groups,value);
  if(value>0&&value<=1e8&&stored.length)rows.push({key,label,unit,basis,value,groups:stored,scope,reviewStatus:status});
 };

 if(projectedOnly){
  add('plan:roof-area','Roof area on plan','m2','projected-area','held',roof.faces.map((face,index)=>({
   id:face.id,label:`Face ${index+1}`,value:face.projected,featureIds:[face.id],
  })));
 }

 for(const review of reviews){
  const kinds=requirementEdgeKinds(review.id);
  // An explicit restore goes through unknown scope before the native priced
  // path can take over. Keep a physical reference available during that review.
  if(!kinds||review.quantity&&review.decision?.applicability!=='unknown')continue;
  const observed=review.observedQuantity;
  if(!observed?.value||observed.unit!=='m')continue;
  const projected=observed.basis==='projected-length';
  const groups=roof.edges.flatMap(edge=>{
   if(!observed.features.includes(edge.id))return [];
   const value=projected?edge.projected:edge.physical;
   return value!==null&&value>0?[{id:edge.id,label:edge.id,value,featureIds:[edge.id]}]:[];
  });
  const fullPhysical=!projected&&!kinds.some(kind=>roof.edgeGroupHeld?.includes(kind))
   &&roof.edges.every(edge=>!kinds.includes(edge.kind)||observed.features.includes(edge.id));
  const basis=projected?'projected-length':fullPhysical?'physical-length':'partial-physical-length';
  const reviewStatus=projectedOnly?'held':projected?'projected-only':fullPhysical?'confirmed':'pending';
  add(review.id,review.label,'m',basis,reviewStatus,groups,review.applicability);
 }

 let view:ReturnType<typeof buildRoofReview>;
 try{view=buildRoofReview(state,{conditionalPreview:false});}catch{return {rows,held};}
 if(!view||view.sourceHash!==roof.sourceHash||view.provisional)return {rows,held};
 const perimeter=derivePerimeterFeatures(view);
 for(const [key,label,points] of [
  ['perimeter:external-corners','External corners',perimeter.externalCorners],
  ['perimeter:internal-corners','Internal corners',perimeter.internalCorners],
  ['perimeter:gable-apexes','Gable apexes',perimeter.gableApexes],
 ] as const){
  if(!points.length){
   if(view.edges.length)held.push({key,label,unit:'each',reason:'No qualifying marker on the retained plan. Check the perimeter before estimating a quantity.'});
   continue;
  }
  add(key,label,'each','perimeter-marker-count','pending',points.map(point=>({id:point.id,label:point.label,value:1,featureIds:point.incidentEdgeIds})));
 }

 const rule=state.drainageRule?.rule;
 if(!rule?.enabled)return {rows,held};
 const runs=deriveDownpipeRuns(view,perimeter,rule,drawingOutletNotes(state,view).map(note=>note.excerpt));
 const outletScope=reviews.some(row=>row.id==='outlets'&&row.applicability==='excluded')?'excluded':'unknown';
 const counts:Group[]=[],drops:Group[]=[];
 let missingCounts=0,missingDrops=0;
 for(const [index,run] of runs.entries()){
  const saved=state.downpipeDrafts?.find(draft=>draft.runId===run.id&&draft.binding===run.binding);
  const count=saved?saved.count:run.count,drop=saved?saved.dropM:run.dropM;
  const featureIds=run.edges.map(edge=>edge.id);
  if(count===null){missingCounts++;continue;}
  if(count===0)continue;
  counts.push({id:run.id,label:`Gutter run ${index+1}`,value:count,featureIds});
  if(drop===null){missingDrops++;continue;}
  drops.push({id:run.id,label:`Gutter run ${index+1}`,value:count*drop,featureIds});
 }
 add('downpipe:outlets','Downpipe outlets','each',missingCounts?'partial-gutter-run-outlet-count':'gutter-run-outlet-count','pending',counts,outletScope);
 add('downpipe:vertical-pipe','Vertical downpipe','m',missingDrops||missingCounts?'partial-vertical-drop-length':'vertical-drop-length','pending',drops,outletScope);
 if(runs.length){
  if(!counts.length)held.push({key:'downpipe:outlets',label:'Downpipe outlets',unit:'each',
   reason:missingCounts?'Confirm the outstanding gutter runs.':'The saved gutter review has zero suggested outlets.',...(missingCounts?{}:{value:0})});
  if(!drops.length&&(counts.length||missingCounts))held.push({key:'downpipe:vertical-pipe',label:'Vertical downpipe',unit:'m',reason:'Confirm the outlet count and vertical drops.'});
  if(counts.length||missingCounts)held.push({key:'downpipe:fittings',label:'Downpipe fittings',unit:'each',reason:'Review elbows, offsets and connections before adding a fitting count.'});
 }
 return {rows,held};
}
