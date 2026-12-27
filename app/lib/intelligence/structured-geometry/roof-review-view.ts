/** Read-only, source-bound presentation of existing native geometry outputs.
 * This adapter never acquires, repairs, approves or prices a roof. */
import {measure,parseCalibration,type State} from '../owner-pilot/core';
import {currentPageScan} from '../owner-pilot/page-image-binding';
import {currentImageCandidate} from '../owner-pilot/source-engine-adapters';
import {candidateGroups,currentAgent} from '../owner-pilot/estimating-agent';
import {effectiveAgentCalibration} from '../owner-pilot/agent-calibration';
import {analyse,type GeometryDocument,type Vec} from './core';
import {pdfCandidates,proposalBoundaryProvenance,type PdfPaths,type XY} from './pdf-evidence';
import {pdfPlanar,pdfPlaneKey} from './roof-recognition';
import {planDefaults,planSuggestions,restorePlanReview,solveCommonEaves} from './roof-plan-review';
import {reconstruct} from './reconstruct';
import {roofProposalReview} from './roof-proposal-review';
import {faceLabelPoint,roofProposalPhysicalHeld} from './roof-proposal-consistency';
import {imageScanReview, type ImageDiagnostics, type ImagePreview} from './image-scan-review';
import {possibleRoofJunctions,type RoofJunction} from './roof-junctions';
import {imageFaceLabel,sameJunction,type ImageJunctionDecision} from '../owner-pilot/image-junction-decisions';

export type RoofReviewSelection={kind:'face'|'edge';id:string;sourceHash:string;page?:number;groupId?:string};
export type RoofReviewFace={id:string;label:string;ring:XY[];holes:XY[][];labelPoint:XY;sourceRefs:string[];projected:number|null;gross:number|null;pitch:number|null;groups:string[];issues:string[];excluded?:boolean;pendingPitch?:boolean};
export type RoofReviewEdge={id:string;label:string;a:XY;b:XY;faces:string[];kind:string;projected:number|null;physical:number|null;observedPhysical:number|null;joinGapMm?:number;sourceRefs:string[];issues:string[]};
export type RoofReviewGroup = {
  id:string; label:string; faceIds:string[]; document:GeometryDocument|null;
  datum:'source'|'evidenced'|'relative'|'unconfirmed'|'preview-assumed';
  reason:string; meshEdges:Record<string,string>;
  // The preview is display-only. Perimeter, drainage and stock planning read document.
  preview?: ImagePreview;
  diagnostics?: ImageDiagnostics;
};
export type RoofReviewView={
 sourceHash:string;page?:number;sourceName:string;method:'native-pdf'|'native-model'|'image-scan';
 frame:string;scaleStatus:string;provisional:boolean;faces:RoofReviewFace[];edges:RoofReviewEdge[];groups:RoofReviewGroup[];
 sheetFaces?:{id:string;ring:XY[];pitch:number;downhill:number}[];
 sheetEdges?:{id:string;a:XY;b:XY;kind:string}[];
 junctions?:RoofJunction[];
 junctionDecisions?:ImageJunctionDecision[];
 issues:string[];unresolvedLines:{a:XY;b:XY;label:string}[];observations:{page:number;excerpt:string}[];
 drawingNotes?:string[];
 boundaryProvenance?:NonNullable<ReturnType<typeof proposalBoundaryProvenance>>;
 precisionRecovery?:import('./roof-proposal-continuity').PrecisionRecoveryReceipt;
 original:{kind:'pdf';document:PdfPaths}|{kind:'image';hash:string;width:number;height:number;retainedPlan:boolean}|{kind:'none'};
 commercialAuthorized:false;
};
const unique=(xs:string[])=>[...new Set(xs)];
const asXY=(v:Vec):XY=>[v[0],v[1]];
const pointDistance=(a:XY,b:XY)=>Math.hypot(a[0]-b[0],a[1]-b[1]);

/** Maps existing native 3D edges back to the already noded plan. Inconsistent
 * elevations may produce two 3D edges; both keep the same source edge identity. */
export function sceneEdgeMap(document:GeometryDocument,edges:RoofReviewEdge[],toPlan:(v:Vec)=>XY):Record<string,string>{
 const contains=(edge:RoofReviewEdge,p:XY)=>{const dx=edge.b[0]-edge.a[0],dy=edge.b[1]-edge.a[1],length=Math.hypot(dx,dy);if(!length)return false;const t=((p[0]-edge.a[0])*dx+(p[1]-edge.a[1])*dy)/length;return Math.abs((p[0]-edge.a[0])*dy-(p[1]-edge.a[1])*dx)/length<=1e-4&&t>=-1e-4&&t<=length+1e-4;};
 return Object.fromEntries(analyse(document).edges.flatMap((e,i)=>{const a=toPlan(e.a),b=toPlan(e.b),matches=edges.filter(x=>e.faces.every(f=>x.faces.includes(f))&&contains(x,a)&&contains(x,b));return matches.length===1?[[`edge-${i+1}`,matches[0].id]]:[];}));
}
export function imageSceneEdgeMap(document:GeometryDocument,edges:RoofReviewEdge[],scale:number):Record<string,string>{
 const faceIds=document.faces.map(face=>face.id);
 const strokes=edges.filter(e=>e.id.startsWith('scan-edge-')).map(e=>({...e,faces:faceIds}));
 return sceneEdgeMap(document,strokes,([x,y])=>[x/scale,y/scale]);
}
function group(id:string,label:string,faceIds:string[],document:GeometryDocument|null,datum:RoofReviewGroup['datum'],reason:string,edges:RoofReviewEdge[],toPlan:(v:Vec)=>XY):RoofReviewGroup{
 return {id,label,faceIds,document,datum,reason,meshEdges:document?sceneEdgeMap(document,edges,toPlan):{}};
}
function base(s:State,sourceHash:string,method:RoofReviewView['method'],original:RoofReviewView['original'],page?:number):RoofReviewView{
 const observations=s.dossier?.sourceHash===sourceHash?s.dossier.pages.flatMap(p=>p.hits.filter(h=>/\b(lower|upper|porch|garage|verandah|canopy|roof|eave|ridge)\b/i.test(h.excerpt)&&p.page!==page).map(h=>({page:p.page,excerpt:h.excerpt}))).filter((v,i,a)=>a.findIndex(x=>x.page===v.page&&x.excerpt===v.excerpt)===i).slice(0,12):[];
 return {sourceHash,page,sourceName:method==='native-model'?s.structured!.source.name:s.source?.name??'Current drawing',method,frame:'',scaleStatus:'Not established',provisional:false,faces:[],edges:[],groups:[],issues:[],unresolvedLines:[],observations,original,commercialAuthorized:false};
}
function finalize(v:RoofReviewView):RoofReviewView{
 for(const f of v.faces)f.groups=v.groups.filter(g=>g.faceIds.includes(f.id)).map(g=>g.id);
 v.issues=unique(v.issues);return v;
}
function proposalView(s:State,p:PdfPaths):RoofReviewView{
 const evidence=s.pdfEvidence!,r=roofProposalReview(p,s.dossier,evidence.proposalCorrection,evidence.agentCalibration)!;
 const v=base(s,p.sourceHash,'native-pdf',{kind:'pdf',document:p},p.page);
 v.boundaryProvenance=proposalBoundaryProvenance(p)??undefined;v.precisionRecovery=evidence.precisionRecovery;
 const scale=evidence.agentCalibration?effectiveAgentCalibration(p,evidence.agentCalibration):r.calibrated?p.calibrationProposal!.denominator*.0254/72:null;
 v.frame='Original PDF points, bottom-left origin';v.provisional=r.calibrationStatus==='provisional';
 v.scaleStatus=scale===null?'Scale required':`${v.provisional?'Provisional working scale':r.calibrationStatus==='owner-confirmed'?'Owner-confirmed scale':'Corroborated scale'} 1:${(scale*72/.0254).toLocaleString(undefined,{maximumFractionDigits:3})}`;
 v.faces=r.consistency.faces.map(f=>{const m=r.faceMeasurements.find(x=>x.face===f.face);return {id:`proposal-${f.face+1}`,label:`F${f.face+1}`,ring:f.shape,holes:[],labelPoint:faceLabelPoint(f.shape),sourceRefs:r.proposal.outlineRefs,projected:m?.projected??null,gross:m?.surface??null,pitch:m?.pitch??null,groups:[],issues:unique([...(f.pitch===null?['Pitch missing']:[]),...(f.downhill===null?['Fall direction missing']:[]),...f.reviewEdges.flatMap(id=>r.consistency.edges.find(e=>e.id===id)?.issues??[])])};});
 if(scale!==null&&!r.consistency.scopeConflict&&!p.truncated){
  v.sheetFaces=v.faces.flatMap((face,index)=>{
   const fall=r.fall.find(item=>item.face===index);
   return fall?[{id:face.id,ring:face.ring.map(([x,y]):XY=>[x*scale,y*scale]),pitch:fall.pitch,downhill:fall.downhill}]:[];
  });
  v.sheetEdges=r.edges.map((edge,i)=>({id:r.consistency.edges[i].id,kind:r.consistency.edges[i].conflicts.length?'uncertain':edge.kind,
   a:[edge.a[0]*scale,edge.a[1]*scale],b:[edge.b[0]*scale,edge.b[1]*scale]}));
 }
 v.edges=r.edges.map((e,i)=>{const audit=r.consistency.edges[i],held=roofProposalPhysicalHeld(r.consistency,i);return {id:audit.id,label:audit.id,a:e.a,b:e.b,faces:e.faces.map(f=>`proposal-${f+1}`),kind:e.kind,projected:e.projected,physical:held?null:e.physical,observedPhysical:e.physical,...(audit.gap>1e-6?{joinGapMm:audit.gap*1000}:{}),sourceRefs:audit.sourceRefs,issues:[...audit.issues,...(r.consistency.scopeConflict?['Roof scope conflict; physical quantity held']:[])]};});
 const toPlan=(point:Vec):XY=>[point[0]/scale!,point[1]/scale!];
 if(r.placement&&scale!==null){
  v.groups=r.placement.groupResults.map((g,i)=>group(g.id,r.placement!.groups===1?'Supported roof planes':`Connected roof group ${i+1}`,g.faceIds,g.result.document,'relative',r.placement!.groups>1?'Local relative datum only. Its height relative to the other roof groups is unconfirmed.':'Relative heights from source fall arrows; no surveyed elevation.',v.edges,toPlan));
 }else if(r.model&&scale!==null)v.groups=[group('native-planes','Supported roof planes',r.model.document.faces.map(f=>f.id),r.model.document,'unconfirmed','Common-eave arrangement is a modelling hypothesis.',v.edges,toPlan)];
 const unplaced=v.faces.filter(f=>!v.groups.some(g=>g.document?.faces.some(x=>x.id===f.id)));
 if(unplaced.length)v.groups.push(group('unplaced','Faces needing pitch or height evidence',unplaced.map(f=>f.id),null,'unconfirmed','These source faces remain visible on the plan. No plane height or direction has been invented.',v.edges,toPlan));
 v.issues=[...r.consistency.globalIssues,...(p.truncated?['Source extraction is incomplete.']:[]),...(r.unrepresented.length?[`${r.unrepresented.length} source runs did not form a roof face; review possible missing scope.`]:[]),...(unplaced.length?[`${unplaced.length} faces have no supported 3D placement.`]:[])];
 if(v.boundaryProvenance)v.issues.push(v.boundaryProvenance.description);
 const gaps=r.consistency.edges.filter(e=>e.gap>1e-6);if(gaps.length)v.issues.push(`${gaps.length} shared edges have inconsistent elevations (maximum ${(Math.max(...gaps.map(e=>e.gap))*1000).toFixed(3)} mm). Their physical quantities remain held; projected source lengths remain visible.`);
 if(r.placement&&r.placement.groups>1)v.issues.push('Disconnected roof groups have no established common height. Inspect them separately in 3D and together on the source plan.');
 if(v.provisional)v.issues.push('Confirm the working scale before final estimate approval. Source connections and geometry are retained when scale changes.');
 v.unresolvedLines=[...r.unrepresented.map(l=>({a:l.a,b:l.b,label:'Source run did not form a candidate face'})),...r.proposal.lines.filter(l=>!l.preferred).map(l=>({a:l.a,b:l.b,label:'Other source stroke; roof scope unconfirmed'}))];
 // Other explicitly closed native groups remain evidence, never silently become
 // additional measured roof scope or invented lower planes.
 const extra=planSuggestions(p).filter(g=>g.basis==='shared-edge'&&g.ids.some(id=>!r.proposal.outlineRefs.includes(id)));
 if(extra.length)v.issues.push('Additional closed native linework exists. Review the original and reference pages for details, alternatives or additional roof scope.');
 return finalize(v);
}

/** Reuses native measurements and reconstruction while retaining every original
 * selected face, including faces not represented by the available 3D scene. */
function addNativeGroup(v:RoofReviewView,id:string,label:string,plan:GeometryDocument,lift:ReturnType<typeof reconstruct>|null,datum:RoofReviewGroup['datum'],reason:string,toPlan:(p:Vec)=>XY,metric=true){
 const original=analyse(plan),scene=lift?.document??(plan.basis==='planar-linework'?null:plan),measured=lift?.metrics??original;
 for(const f of plan.faces){if(v.faces.some(x=>x.id===f.id))continue;const m=original.faces.find(x=>x.id===f.id)!,m3=scene?measured.faces.find(x=>x.id===f.id):undefined,ring=f.outer.map(toPlan);v.faces.push({id:f.id,label:`F${v.faces.length+1}`,ring,holes:f.holes.map(h=>h.map(toPlan)),labelPoint:faceLabelPoint(ring),sourceRefs:f.sourceRefs,projected:metric?m.grossPlan:null,gross:metric&&m3?m3.grossSurface:null,pitch:m3?.pitch??null,groups:[],issues:[...(scene&&!m3?['Face not reconstructed']:[]),...(!scene?['Pitch and elevation evidence required for 3D placement']:[])]});}
 // Use planar edge identities so both sides of a held shared elevation keep
 // one visible selection and one projected measurement in the review table.
 const planEdges=original.edges;
 for(const e of planEdges){const a=toPlan(e.a),b=toPlan(e.b);if(v.edges.some(x=>x.faces.join('|')===e.faces.join('|')&&pointDistance(x.a,a)<1e-4&&pointDistance(x.b,b)<1e-4))continue;
  const matching=scene?measured.edges.filter(x=>x.faces.every(f=>e.faces.includes(f))&&((Math.hypot(x.a[0]-e.a[0],x.a[1]-e.a[1])<1e-6&&Math.hypot(x.b[0]-e.b[0],x.b[1]-e.b[1])<1e-6)||(Math.hypot(x.b[0]-e.a[0],x.b[1]-e.a[1])<1e-6&&Math.hypot(x.a[0]-e.b[0],x.a[1]-e.b[1])<1e-6))):[];
  const gap=lift?.gaps.find(g=>g.faces.every(f=>e.faces.includes(f))&&((Math.hypot(g.a[0]-e.a[0],g.a[1]-e.a[1])<1e-6&&Math.hypot(g.b[0]-e.b[0],g.b[1]-e.b[1])<1e-6)||(Math.hypot(g.b[0]-e.a[0],g.b[1]-e.a[1])<1e-6&&Math.hypot(g.a[0]-e.b[0],g.a[1]-e.b[1])<1e-6)));
  const known=matching.length===1&&matching[0].faces.length===e.faces.length,observed=known?matching[0].physical:null,physical=metric&&!gap&&known?observed:null;
  v.edges.push({id:`E${v.edges.length+1}`,label:`E${v.edges.length+1}`,a,b,faces:e.faces,kind:known?matching[0].kind:'uncertain',projected:metric?e.projected:null,physical,observedPhysical:observed,...(metric&&gap?{joinGapMm:gap.maxGap*1000}:{}),sourceRefs:unique(e.faces.flatMap(id=>plan.faces.find(f=>f.id===id)?.sourceRefs??[])),issues:[...(gap?[`Shared elevation mismatch ${(gap.maxGap*1000).toFixed(3)} mm; physical length held`]:[]),...(!known?['Physical edge classification not established']:[]),...(!metric?['This source group has no confirmed scale association']:[])]});
 }
 v.groups.push(group(id,label,plan.faces.map(f=>f.id),scene,datum,reason,v.edges,toPlan));
}
function exactPdfView(s:State,p:PdfPaths):RoofReviewView{
 const v=base(s,p.sourceHash,'native-pdf',{kind:'pdf',document:p},p.page),saved=s.pdfEvidence!,agent=currentAgent(s);
 v.frame='Original PDF points, bottom-left origin';
 if(saved.planReview&&s.dossier?.sourceHash===p.sourceHash){
  const review=restorePlanReview(p,s.dossier,saved.planReview),scale=review.input.denominator*.0254/72,toPlan=(q:Vec):XY=>[q[0]/scale,q[1]/scale];
  v.scaleStatus=`Reviewed drawing scale 1:${review.input.denominator}`;
  for(const g of review.groups)addNativeGroup(v,g.id,g.label,g.plan,g.result,'evidenced',`Saved common datum: ${review.input.datum}`,toPlan);
  if(review.groups.length>1&&review.groups.every(g=>g.result)){const document={...review.document,faces:review.groups.flatMap(g=>g.result!.document.faces)};v.groups.unshift(group('all-evidenced','All evidenced roof levels',v.faces.map(f=>f.id),document,'evidenced',`Saved common datum: ${review.input.datum}. Overlap and scope findings remain visible.`,v.edges,toPlan));}
  v.issues.push(...review.findings);
 }else{
  const ids=agent?.group!==null&&agent?.group!==undefined?candidateGroups(p)[agent.group]?.ids:undefined;
  const scale=saved.agentCalibration?effectiveAgentCalibration(p,saved.agentCalibration,ids):saved.selection?saved.selection.denominator*.0254/72:null;
  const selection=ids&&scale!==null?{ids,denominator:scale*72/.0254,reference:'Conditional selected agent region'}:saved.selection;
  v.provisional=saved.agentCalibration?.method==='provisional';v.scaleStatus=scale===null?'Scale required':`${v.provisional?'Provisional working scale':'Selected drawing scale'} 1:${(scale*72/.0254).toLocaleString(undefined,{maximumFractionDigits:3})}`;
  if(selection&&scale!==null){const plan=pdfPlanar(p,selection),layer=pdfPlaneKey(p,selection);let lift:ReturnType<typeof reconstruct>|null=null,datum:RoofReviewGroup['datum']='unconfirmed',reason='Pitch, fall direction and relative heights require evidence.';
   if(saved.reconstruction&&JSON.stringify(selection)===JSON.stringify(saved.selection)){lift=reconstruct(plan,layer,saved.reconstruction);datum='evidenced';reason='Saved face-specific pitch, direction and elevation evidence.';}
   else if(s.dossier?.sourceHash===p.sourceHash){const pitch=planDefaults(s.dossier,p.page).pitch;if(pitch!==null){const solved=solveCommonEaves(plan,layer,pitch,0,'Conditional common-eave candidate');if(solved.reconstruction){lift=reconstruct(plan,layer,solved.reconstruction);reason='Common relative eave is a modelling hypothesis; lower roof heights are unconfirmed.';}else reason=solved.reason??reason;}}
   addNativeGroup(v,'selected','Selected roof group',plan,lift,datum,reason,q=>[q[0]/scale,q[1]/scale]);if(!lift)v.issues.push(reason);
  }
 }
 // Keep every suggested exact region visible, but apply a scale only to the
 // explicit current region. Alternative view scales cannot leak across groups.
 const candidatePaths=pdfCandidates(p);
 for(const [i,g] of planSuggestions(p).filter(g=>g.basis==='shared-edge').entries()){
  const missing=g.ids.filter(id=>!v.faces.some(f=>f.id===id));if(!missing.length)continue;const faceIds:string[]=[];
  for(const id of missing){const f=candidatePaths.find(x=>x.id===id)!;faceIds.push(id);v.faces.push({id,label:`F${v.faces.length+1}`,ring:f.ring,holes:[],labelPoint:faceLabelPoint(f.ring),sourceRefs:f.sourceSegments??[`PDF page ${p.page}, operator ${f.operator}`],projected:null,gross:null,pitch:null,groups:[],issues:['Additional native region; roof scope, scale association and height need review']});}
  v.groups.push(group(`candidate-${i+1}`,`Additional ${g.sourceGroup} group ${i+1}`,faceIds,null,'unconfirmed','May be detail, alternative linework or additional roof scope. No relative height or quantity assumed.',v.edges,asXY));
 }
 if(v.groups.some(g=>!g.document))v.issues.push('Some source regions have no supported 3D placement. Review their scope and evidence on the original drawing.');
 if(p.topology?.unclosed)v.issues.push('Open source lines remain; check for missing roof boundaries.');
 if(p.topology?.held||p.truncated)v.issues.push('Native source coverage is incomplete.');
 if(p.topology?.unclosed||p.topology?.held||p.truncated)v.edges=v.edges.map(e=>({...e,physical:null,issues:unique([...e.issues,'Incomplete source scope; physical quantity held'])}));
 v.unresolvedLines=(p.topology?.lines??[]).map(l=>({a:l.a,b:l.b,label:`${l.style} source stroke; not automatically roof scope`}));
 return finalize(v);
}
function modelView(s:State):RoofReviewView{
 const current=s.structured!,doc=current.document!,v=base(s,doc.sourceHash,'native-model',{kind:'none'});
 v.frame=`Native local metres, Z up; source origin ${doc.origin.join(', ')}`;v.scaleStatus='Native model units (metres)';
 const lift=doc.basis==='planar-linework'&&current.reconstruction?reconstruct(doc,current.selectedLayer??'',current.reconstruction):null;
 addNativeGroup(v,'native-model','Native model surfaces',doc,lift,doc.basis==='planar-linework'?'evidenced':'source',doc.basis==='planar-linework'?'Only explicitly reconstructed planes have height.':'Native source elevations; roof completeness and semantics still need review.',asXY);
 v.issues.push(...analyse(lift?.document??doc).issues);return finalize(v);
}
function imageView(s: State, conditionalPreview: boolean): RoofReviewView | null {
 if(!s.source||!s.plan)return null;const scan=currentPageScan(s);if(!scan)return null;
 const candidate=currentImageCandidate(s.source,s.plan,scan,s.imagePitchCorrection,s.imageJunctionDecisions);
 const geometry=candidate.geometry,binding=s.scanCalibration;
 const currentCalibration=!binding||binding.sourceHash===s.source.hash&&binding.imageHash===s.plan.hash&&binding.page===s.plan.page;
 const m=s.calibration&&currentCalibration?measure(geometry,parseCalibration(s.calibration,s.plan)):null;
 const v=base(s,s.source.hash,'image-scan',{kind:'image',hash:s.plan.hash,width:s.plan.width,height:s.plan.height,retainedPlan:s.source.kind!=='image'},s.plan.page);
 v.frame='Retained image pixels; original orientation';v.provisional=!!m&&binding?.status==='provisional';v.scaleStatus=!m?'Image scale required':v.provisional?'Provisional image working scale':binding?.status==='verified'?'Source-correlated image calibration':'Owner-confirmed image calibration';
 v.junctionDecisions=candidate.decisions;
 v.faces=geometry.faces.map((f,i)=>{const ring=f.points.map(p=>[p.x,-p.y] as XY),id=candidate.faceIds[i];return {id,label:imageFaceLabel(id),ring,holes:[],labelPoint:faceLabelPoint(ring),sourceRefs:[`Current scan ${scan.requestId}: ${f.name}`],projected:m?.faces[i].plan??null,gross:m?.faces[i].surface??null,pitch:f.pitch,groups:[],issues:f.pitch===null?['Pitch missing']:[],excluded:candidate.excludedFaceIds.includes(id),pendingPitch:candidate.pendingFaceIds.includes(id)};});
 v.edges=geometry.edges.map((e,i)=>({id:`scan-edge-${i+1}`,label:`E${i+1}`,a:[e.points[0].x,-e.points[0].y],b:[e.points[1].x,-e.points[1].y],faces:[],kind:e.kind,projected:m?Math.hypot(e.points[0].x-e.points[1].x,e.points[0].y-e.points[1].y)*m.scale:null,physical:null,observedPhysical:null,sourceRefs:[`Current scan ${scan.requestId}: edge ${i+1}`],issues:['Image edge length is projected only; physical edge association is unconfirmed']}));
 const review = m ? imageScanReview(s,{conditionalPreview}) : null;
 if(review&&review.groupResults.length){
  const rings=new Map(review.plan.faces.map(face=>[face.id,face.outer.map(asXY)]));
  v.sheetFaces=review.groupResults.flatMap(group=>group.sheetDirections.map(({id,pitch,downhill})=>({id,pitch,downhill,ring:rings.get(id)!})));
  v.sheetEdges=candidate.pricingGeometry.edges.map(({kind,points:[a,b]},i)=>({id:candidate.pricingEdgeIds[i],kind,
   a:[a.x*m!.scale,-a.y*m!.scale],b:[b.x*m!.scale,-b.y*m!.scale]}));
  const toPlan=([x,y]:XY):XY=>[x/m!.scale,y/m!.scale];
  v.junctions=possibleRoofJunctions(v.sheetFaces,v.sheetEdges).filter(j=>!candidate.decisions.some(d=>sameJunction(d,j))).map(junction=>({
   ...junction,point:toPlan(junction.point),end:junction.end?toPlan(junction.end):undefined,
  }));
  for(const face of v.faces){
   if(v.junctions.some(j=>j.faceId===face.id&&j.holdReuse))face.issues.push('The single fall does not meet both valleys. Check for a missing ridge before using offcuts here.');
  }
 }
 // For image scans the native scene's own boundary edges are visual evidence.
 // They are not silently substituted for separately interpreted scan quantities.
 const supported=review?.groupResults.filter(g=>g.document)??[];
 for(const g of supported){const nativeEdges=analyse(g.document!).edges;for(const [i,e] of nativeEdges.entries()){const a:XY=[e.a[0]/m!.scale,e.a[1]/m!.scale],b:XY=[e.b[0]/m!.scale,e.b[1]/m!.scale],number=v.edges.filter(e=>e.id.startsWith('native-scan-edge-')).length+1;v.edges.push({id:`native-scan-edge-${g.id}-${i+1}`,label:`N${number}`,a,b,faces:e.faces,kind:e.kind,projected:e.projected,physical:null,observedPhysical:e.physical,sourceRefs:e.faces.flatMap(id=>v.faces.find(f=>f.id===id)?.sourceRefs??[]),issues:['Native candidate boundary from the common-eave hypothesis; not an approved scan quantity']});}}
 const reason='Common relative eave is a modelling hypothesis. Its height relative to other groups is unconfirmed; concealed roofs and lower levels are not inferred.';
 v.drawingNotes = geometry.notes;
 v.groups = review?.groupResults.length ? review.groupResults.map((g,i) => {
   const label = review.groupResults.length === 1 ? 'Current image roof candidate' : `Image roof group ${i+1}`;
   const toPlan = (q:Vec): XY => [q[0]/m!.scale,q[1]/m!.scale];
   const item = group(g.id,label,g.faceIds,g.document,g.datum,g.reason??reason,v.edges,toPlan);
   if (conditionalPreview) item.diagnostics = {supportedFaceIds:g.supportedFaceIds,failedJoins:g.failedJoins,toleranceMm:g.toleranceMm};
   if (g.preview) {
     item.preview = g.preview;
     // Only link a projected mesh segment to a unique original scan stroke.
     // This temporary incidence map never appends or modifies measured edges.
     item.meshEdges = imageSceneEdgeMap(g.preview.document,v.edges,m!.scale);
   }
   return item;
 }) : [group('image-candidate','Current image roof candidate',v.faces.map(f=>f.id),null,'unconfirmed',reason,v.edges,asXY)];
 v.issues=[...geometry.notes,...(review?.reason?[review.reason]:[]),...(review?.groupResults.flatMap(g=>g.reason?[g.reason]:[])??[]),...(!m?['Confirm a source dimension to establish image measurements.']:[]),...(v.provisional?['The current image scale is provisional. Confirm it before final estimate approval.']:[]),...(!currentCalibration?['Saved scale belongs to a different image or page; measurements are held.']:[]),'Image interpretation cannot establish unseen roof surfaces or their elevations.'];return finalize(v);
}
/** Selects only evidence bound to the active source. Stale extraction never
 * becomes a roof preview merely because it remains in a saved job. */
export function buildRoofReview(s: State, {conditionalPreview = true} = {}): RoofReviewView | null {
 const agent = currentAgent(s);
 if (agent && 'extraction' in agent && agent.extraction === 'image') return imageView(s,conditionalPreview);
 const p=s.pdfEvidence?.document;
 if(p&&p.sourceHash===s.source?.hash&&p.page===(s.pdfNativePage??s.plan?.page))return p.roofProposal?proposalView(s,p):exactPdfView(s,p);
 if(s.structured?.document&&s.structured.document.sourceHash===s.structured.source.hash&&s.structured.document.format===s.structured.source.format)return modelView(s);
 return imageView(s,conditionalPreview);
}
