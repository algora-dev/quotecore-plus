/** R6.5B3.5. Read-only PDF evidence -> dimension constraints. The expected
 * registry is supplied by a trusted, authorized loader after human/independent
 * review of view scope, topology and semantic station registration. This is
 * deterministic association, not proof that a drawing or registration is true. */
import {bindPdfCapture,type PdfCapture,type PdfViewport} from './pdfPlanVectors';
import {extractPlanReferences,type Box,type PlanSource,type ReferenceProposal} from './planEvidence';
import {normaliseUnitWord,parseDistanceSuggestion} from './calibrationCandidates';
import {reconstructDimensionGeometry,type Binding,type Dimension,type ReconstructionInput,type Result,type Citation} from './dimensionGeometry';
import type {DistanceUnit,Point} from './calibrationTypes';
type Axis='x'|'y';
export type Registration={localAxis:Axis;physicalAxis:Axis;stations:{id:string;pixel:number}[]};
export type Zone={id:string;box:Box;registration:Registration[];labels:{id:string;raw:string}[]};
export type SourceRegistration={sourceId:string;sourceRevision:string;source:PlanSource;rasterSha256:string;viewport:PdfViewport;zones:Zone[];unitNoteLabelId?:string; nonDimensionLabels?:{id:string;raw:string;reason:string;reviewRef:string}[]};
export type AssociationBinding={geometry:Binding;topology:Omit<ReconstructionInput,'dimensions'>;registrations:SourceRegistration[]};
export type AssociationInput={captures:{sourceId:string;capture:PdfCapture}[]};
export type AssociationRow={sourceId:string;zoneId:string;labelId:string;raw:string;center:Point;status:'associated'|'held'|'conflicting';reason?:string;dimension?:Dimension;endpoints?:[Point,Point];segmentIds?:readonly string[];witnessIds?:readonly [string,string];assemblyWitnessIds?:readonly string[]};
export type AssociationSource={sourceId:string;sourceRevision:string;documentHash:string;pageIndex:number;viewId:string;pageId:string;imageRevision:string;rasterSha256:string;sourceWidth:number;sourceHeight:number};
export type AssociationResult={planId:string;sources:AssociationSource[];state:'held'|'reconstructed';revision:string;rows:AssociationRow[];findings:{code:string;sourceId?:string;zoneId?:string;labelId?:string}[];geometry:Result|null;dispositions?:{sourceId:string;id:string;raw:string;reason:string;reviewRef:string}[];writeAuthorized:false;quantityApproved:false};
const id=(s:unknown):s is string=>typeof s==='string'&&/^[A-Za-z0-9][A-Za-z0-9_.:-]{0,63}$/.test(s)&&!['constructor','prototype'].includes(s);
const axes:Axis[]=['x','y'];
const finite=(x:unknown):x is number=>typeof x==='number'&&Number.isFinite(x);
const inside=(p:Point,b:Box)=>p.x>=b.x&&p.x<=b.x+b.width&&p.y>=b.y&&p.y<=b.y+b.height;
const boxValid=(b:Box,w:number,h:number)=>b&&[b.x,b.y,b.width,b.height].every(finite)&&b.x>=0&&b.y>=0&&b.width>0&&b.height>0&&b.x+b.width<=w&&b.y+b.height<=h;
const sameViewport=(a:PdfViewport,b:PdfViewport)=>a&&b&&a.width===b.width&&a.height===b.height&&a.transform?.length===6&&b.transform?.length===6&&a.transform.every((n,i)=>finite(n)&&n===b.transform[i]);
const noteUnit=(s:string):DistanceUnit|null=>{const m=s.trim().match(/^(?:all\s+)?dimensions\s+(?:are\s+)?in\s+(mm|cm|m|millimetres|millimeters|centimetres|centimeters|metres|meters|feet|inches|ft|in)(?:\s+unless\s+(?:otherwise\s+)?(?:noted|stated|specified))?\.?$/i);return m?normaliseUnitWord(m[1]):null;};
const cite=(sourceId:string,labelId:string,raw:string):Citation=>({sourceId,locator:`pdf-label:${labelId}`,raw});
export function associatePhysicalDimensions(expected:AssociationBinding,input:AssociationInput):AssociationResult{
 const out:AssociationResult={planId:expected?.geometry?.planId??'',sources:[],state:'held',revision:expected?.geometry?.revision??'',rows:[],findings:[],geometry:null,writeAuthorized:false,quantityApproved:false};
 const issue=(code:string,sourceId?:string,zoneId?:string,labelId?:string)=>out.findings.push({code,sourceId,zoneId,labelId});
 try{
 const g=expected.geometry,template=expected.topology,regs=expected.registrations;
 if(!g||!template||!Array.isArray(regs)||!Array.isArray(input.captures)||regs.length<1||regs.length>16||input.captures.length!==regs.length||new Set(regs.map(r=>r.sourceId)).size!==regs.length||new Set(input.captures.map(c=>c.sourceId)).size!==regs.length||!regs.some(r=>r.sourceId===g.planId)||Object.prototype.hasOwnProperty.call(template,'dimensions')){issue('invalid_association_scope');return out;}
 // Every registered drawing view must have a dimension review; a spec may be
 // supplied as typed topology evidence. Pitch-only drawing views need a future
 // explicit no-dimension disposition rather than silent exclusion.
 if(g.sources.some(s=>s.kind!=='specification'&&!regs.some(r=>r.sourceId===s.id))){issue('missing_registered_drawing_review');return out;}
 // No dimension constraints from unreviewed sources and no silent revision selection.
 if(g.revision!==template.revision||g.planId!==template.planId||g.rasterSha256!==template.rasterSha256||g.sourceWidth!==template.sourceWidth||g.sourceHeight!==template.sourceHeight||JSON.stringify(g.sources)!==JSON.stringify(template.sources)){issue('stale_geometry_binding');return out;}
 const dimensions:Dimension[]=[];let zoneCount=0;
 for(const reg of regs){
  const sid=reg.sourceId,src=g.sources.find(s=>s.id===sid),p=reg.source,c=input.captures.find(c=>c.sourceId===sid)?.capture;
  if(!id(sid)||!src||!p||!c||src.documentHash!==p.identity.documentHash||src.pageIndex!==p.identity.pageIndex||src.viewId!==p.identity.viewId||src.revision!==reg.sourceRevision||!sameViewport(reg.viewport,c.viewport)||!boxValid(p.view,p.sourceWidth,p.sourceHeight)||!Array.isArray(reg.zones)||!reg.zones.length||reg.zones.length>16||new Set(reg.zones.map(z=>z.id)).size!==reg.zones.length||(sid===g.planId&&(reg.rasterSha256!==g.rasterSha256||p.sourceWidth!==g.sourceWidth||p.sourceHeight!==g.sourceHeight))){issue('source_registration_mismatch',sid);continue;}
  zoneCount+=reg.zones.length;if(zoneCount>32){issue('association_budget_exceeded');return out;}
  const bound=bindPdfCapture(c,p,reg.rasterSha256);if(bound.state==='held'){issue(bound.reason,sid);continue;}
  out.sources.push({sourceId:sid,sourceRevision:reg.sourceRevision,documentHash:src.documentHash,pageIndex:src.pageIndex,viewId:src.viewId,pageId:p.identity.pageId,imageRevision:p.identity.imageRevision,rasterSha256:reg.rasterSha256,sourceWidth:p.sourceWidth,sourceHeight:p.sourceHeight});
  const ev=bound.evidence;const labels=ev.labels;
  if(!labels.every(l=>l&&id(l.id)&&typeof l.text==='string'&&l.text.length<=128&&l.center&&finite(l.center.x)&&finite(l.center.y))||new Set(labels.map(l=>l.id)).size!==labels.length){issue('invalid_label_registry',sid);continue;}
  // A note is applicable only when explicitly selected from this exact view.
  // Contradictory recognized notes anywhere in the reviewed view hold the source.
  const notes=labels.filter(l=>inside(l.center,p.view)&&noteUnit(l.text));
  const unitLabel=notes.find(l=>l.id===reg.unitNoteLabelId),unit=unitLabel?noteUnit(unitLabel.text):null;
  if((reg.unitNoteLabelId&&!unitLabel)||new Set(notes.map(l=>noteUnit(l.text))).size>1){issue('unit_note_conflict_or_missing',sid);continue;}
  // Explicit non-dimension dispositions are trusted loader input, not AI output.
  const dispositions=reg.nonDimensionLabels??[];
  if(!Array.isArray(dispositions)||dispositions.length>500||new Set(dispositions.map(d=>d.id)).size!==dispositions.length||dispositions.some(d=>!id(d.id)||!id(d.reviewRef)||typeof d.reason!=='string'||!d.reason.trim()||d.reason.length>256||!labels.some(l=>l.id===d.id&&l.text===d.raw&&inside(l.center,p.view))||notes.some(n=>n.id===d.id)||!!parseDistanceSuggestion(d.raw,null)||reg.zones.some(z=>z.labels.some(l=>l.id===d.id)))){issue('invalid_non_dimension_disposition',sid);continue;}
  // A bare number with native dimension-like geometry cannot be dismissed
  // even by a reviewed non-dimension disposition without separate resolution.
  const numericExcluded=labels.filter(l=>dispositions.some(d=>d.id===l.id)&&!!parseDistanceSuggestion(l.text,unit??'mm'));
  if(numericExcluded.length){
   const check=extractPlanReferences(p,{...ev,labels:numericExcluded},new Map(numericExcluded.map(l=>[l.id,unit??'mm'])),true,true);
   if(check.state==='held'||check.references.length||check.diagnostics.some(d=>!d.endsWith(':no_span'))){issue('non_dimension_disposition_requires_investigation',sid);continue;}
  }
  const excluded=new Set(dispositions.map(d=>d.id));
  (out.dispositions??=[]).push(...dispositions.map(d=>({...d,sourceId:sid})));
  const consumedLabels=new Set<string>(),consumedSegments=new Set<string>();
  const localMappings=new Map<Axis,{physicalAxis:Axis;stations:Map<string,number>}>();
  for(const z of reg.zones){
   if(!id(z.id)||!boxValid(z.box,p.sourceWidth,p.sourceHeight)||!inside({x:z.box.x,y:z.box.y},p.view)||!inside({x:z.box.x+z.box.width,y:z.box.y+z.box.height},p.view)||!Array.isArray(z.labels)||!z.labels.length||z.labels.length>500||!z.labels.every(l=>id(l.id)&&typeof l.raw==='string'&&l.raw.length<=128)||new Set(z.labels.map(l=>l.id)).size!==z.labels.length||!Array.isArray(z.registration)||z.registration.length<1||z.registration.length>2||new Set(z.registration.map(r=>r.localAxis)).size!==z.registration.length||new Set(z.registration.map(r=>r.physicalAxis)).size!==z.registration.length){issue('invalid_dimension_zone',sid,z.id);continue;}
   const validRegistration=z.registration.every(r=>axes.includes(r.localAxis)&&axes.includes(r.physicalAxis)&&Array.isArray(r.stations)&&r.stations.length>=2&&r.stations.length<=64&&new Set(r.stations.map(s=>s.id)).size===r.stations.length&&new Set(r.stations.map(s=>s.pixel)).size===r.stations.length&&r.stations.every(s=>id(s.id)&&finite(s.pixel)&&s.pixel>=0&&s.pixel<=(r.localAxis==='x'?p.sourceWidth:p.sourceHeight)&&template.stations[r.physicalAxis].some(t=>t.id===s.id&&(sid!==g.planId||r.localAxis===r.physicalAxis&&t.pixel===s.pixel))));
   if(!validRegistration||z.registration.some(r=>{
    const sorted=[...r.stations].sort((a,b)=>a.pixel-b.pixel).map(s=>template.stations[r.physicalAxis].find(t=>t.id===s.id)!.pixel);
    return !sorted.every((p,i)=>i===0||p>sorted[i-1])&&!sorted.every((p,i)=>i===0||p<sorted[i-1]);
   })){issue('invalid_station_registration',sid,z.id);continue;}
   // Registration is a property of the whole named view, not a separate
   // coordinate system per dimension region. Do not merge separate drawings
   // under one view ID; even individually monotonic zones can disagree.
   let registrationConflict=false;
   for(const r of z.registration){
    const previous=localMappings.get(r.localAxis);
    if(previous&&(previous.physicalAxis!==r.physicalAxis||r.stations.some(s=>previous.stations.has(s.id)&&Math.abs(previous.stations.get(s.id)!-s.pixel)>1e-7))||[...localMappings].some(([axis,m])=>axis!==r.localAxis&&m.physicalAxis===r.physicalAxis)){registrationConflict=true;break;}
    const merged=new Map(previous?.stations??[]);for(const s of r.stations)merged.set(s.id,s.pixel);
    const sorted=[...merged].sort((a,b)=>a[1]-b[1]);
    const canonical=sorted.map(([id])=>template.stations[r.physicalAxis].find(t=>t.id===id)!.pixel);
    if(sorted.some((s,i)=>i>0&&s[1]<=sorted[i-1][1])||(!canonical.every((v,i)=>i===0||v>canonical[i-1])&&!canonical.every((v,i)=>i===0||v<canonical[i-1]))){registrationConflict=true;break;}
    localMappings.set(r.localAxis,{physicalAxis:r.physicalAxis,stations:merged});
   }
   if(registrationConflict){issue('inconsistent_view_station_registration',sid,z.id);continue;}
   const selected=labels.filter(l=>inside(l.center,z.box)&&!excluded.has(l.id));if(!selected.length){issue('empty_dimension_zone',sid,z.id);continue;}
   if(selected.length!==z.labels.length||selected.some(l=>!z.labels.some(e=>e.id===l.id&&e.raw===l.text))){issue('dimension_label_inventory_mismatch',sid,z.id);continue;}
   if(selected.some(l=>consumedLabels.has(l.id))){issue('overlapping_label_zones',sid,z.id);continue;}selected.forEach(l=>consumedLabels.add(l.id));
   const units=new Map<string,DistanceUnit>();
   for(const l of selected)if(!parseDistanceSuggestion(l.text,null)&&unit&&parseDistanceSuggestion(l.text,unit))units.set(l.id,unit);
   // Existing native span and endpoint-mark recognition; full segment set is
   // validated but only geometry entirely inside the dimension zone is eligible.
   const zoneSource={...p,view:z.box};const extraction=extractPlanReferences(zoneSource,{...ev,view:z.box,labels:selected},units,true,true);
   if(extraction.state==='held'){issue(extraction.reason,sid,z.id);continue;}
   const scale=extraction.scene.sourceToScene[0];
   const point=(p:Point)=>({x:p.x/scale,y:p.y/scale});
   const match=(r:ReferenceProposal):{reg:Registration;from:string;to:string;ends:[Point,Point]}|null=>{
    const ends:[Point,Point]=[point(r.sceneP1),point(r.sceneP2)];const [a,b]=ends,dx=b.x-a.x,dy=b.y-a.y;
    // Endpoint projection is not a physical scale. Tolerance is fixed at two
    // native scene pixels; no nearest-neighbour choice when multiple fit.
    const axis:Axis=Math.abs(dx)>=Math.abs(dy)?'x':'y';if(Math.abs(axis==='x'?dy:dx)*scale>0.5)return null;
    const reg=z.registration.find(r=>r.localAxis===axis);if(!reg)return null;
    const aMatches=reg.stations.filter(s=>Math.abs(s.pixel-a[axis])*scale<=2),bMatches=reg.stations.filter(s=>Math.abs(s.pixel-b[axis])*scale<=2);
    return aMatches.length===1&&bMatches.length===1&&aMatches[0].id!==bMatches[0].id?{reg,from:aMatches[0].id,to:bMatches[0].id,ends}:null;
   };
   for(const l of selected){
    const row:AssociationRow={sourceId:sid,zoneId:z.id,labelId:l.id,raw:l.text,center:l.center,status:'held'};out.rows.push(row);
    const fail=(reason:string)=>{row.reason=reason;issue(reason,sid,z.id,l.id);};
    const refs=extraction.references.filter(r=>r.labelId===l.id);if(refs.length!==1){fail(extraction.diagnostics.find(d=>d.startsWith(l.id+':'))?.slice(l.id.length+1)??'unreadable_or_missing_dimension');continue;}
    const ref=refs[0];row.endpoints=[point(ref.sceneP1),point(ref.sceneP2)];row.segmentIds=ref.segmentIds;row.witnessIds=ref.endpointWitnessIds;row.assemblyWitnessIds=ref.assemblyWitnessIds;
    if(!ref.segmentIds?.length||!ref.endpointWitnessIds||ref.segmentIds.some(s=>consumedSegments.has(s))){fail('shared_or_missing_span_evidence');continue;}
    const m=match(ref);if(!m){fail('ambiguous_or_unregistered_station');continue;}
    const d:Dimension={id:`d${dimensions.length}`,axis:m.reg.physicalAxis,from:m.from,to:m.to,text:l.text,cite:cite(sid,l.id,l.text)};
    if(units.has(l.id)&&unitLabel&&unit){d.unitNote=unit;d.unitEvidence=cite(sid,unitLabel.id,unitLabel.text);}
    ref.segmentIds.forEach(s=>consumedSegments.add(s));dimensions.push(d);row.dimension=d;row.status='associated';
   }
  }
  // Review the residual label inventory even outside dimension zones. This
  // conservative pilot holds parseable numeric labels, not just confirmed
  // dimensions. A trusted explicit classification ledger is needed to release
  // benign sheet/grid numbers without silently losing possible dimensions.
  for(const l of labels.filter(l=>inside(l.center,p.view)&&!consumedLabels.has(l.id)&&!excluded.has(l.id))){
   if(parseDistanceSuggestion(l.text,null)||parseDistanceSuggestion(l.text,unit??'mm')){
    out.rows.push({sourceId:sid,zoneId:'unreviewed',labelId:l.id,raw:l.text,center:l.center,status:'held',reason:'unreviewed_numeric_label'});
    issue('unreviewed_numeric_label',sid,undefined,l.id);
   }
  }
 }
 if(out.findings.length||!dimensions.length)return out;
 const result=reconstructDimensionGeometry(g,{...template,dimensions});out.geometry=result;
 if(result.state==='held'){
  // The violated equation is not necessarily the erroneous dimension. Mark
  // the entire affected axis rather than blame or discard one observation.
  for(const axis of axes)if(result.findings.some(f=>f.code===`dimension_${axis}_conflict`))for(const row of out.rows)if(row.dimension?.axis===axis){row.status='conflicting';row.reason='axis_conflict_in_chain';}
  issue('physical_constraint_conflict_or_incomplete');return out;
 }
 out.state='reconstructed';return out;
 }catch{issue('invalid_association_input');return out;}
}
