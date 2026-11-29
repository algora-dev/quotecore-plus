/** R6.5B3.6.2: isolated physical-material experiment. No host quote adapter,
 * persistence, pricing, or approval. A metric scene is not a drawing calibration.
 * The native optimiser's confirmed flags below are simulation-local preconditions. */
import {reconstructDimensionGeometry,type Binding,type ReconstructionInput,type Result} from './dimensionGeometry';
import {confirmReviewedFace} from './offcuts/core/directions';
import {canonicalFingerprint} from './offcuts/core/math';
import {validateInputs} from './offcuts/core/material';
import {optimise} from './offcuts/core/solver';
import {validateDraft} from './offcuts/core/editing';
import {rootSheetLedger} from './offcuts/core/purchaseLedger';
import {quantitySummary} from './offcuts/core/quantities';
import {area} from './offcuts/core/regions';
import type {Draft,EdgeKind,Point,Profile,RoofEdge,RoofFace,SolveRequest,SolveSettings} from './offcuts/core/types';

export type MaterialScenario={id:string;geometryBasis:'conditional-gross-no-openings';profile:Profile;settings:SolveSettings;assumptions:string};
export type ReviewQuantities=Omit<ReturnType<typeof quantitySummary>,'netRoofAreaM2'|'sections'>&{grossCoveredSurfaceM2:number};
export type MaterialReview={state:'held'|'conditional-material-candidate';reasons:string[];geometry:Result;scenarioId:string;geometryFingerprint:string|null;requestFingerprint:string|null;quantities:ReviewQuantities|null;stockSchedule:ReturnType<typeof rootSheetLedger>['stockSchedule']|null;faceCoverage:{faceId:string;grossM2:number;coverM2:number}[];search:{completedTrials:number;elapsedMs:number;budgetReached:boolean;provenOptimal:false}|null;warnings:string[];engineVersion:string|null;orderReady:false;quantityApproved:false;writeAuthorized:false};
const mm=(p:Point):Point=>({x:p.x*1000,y:p.y*1000});
/** Re-run native reconstruction, never trust a saved totals object. Restrict to
 * single-level planar, non-opening stock hypotheses. Known holes are unsupported;
 * unverified openings are NOT declared absent, and net area remains unknown. */
export function prepareDimensionMaterialScenario(binding:Binding,input:ReconstructionInput,scenario:MaterialScenario):{geometry:Result;request:SolveRequest|null;reasons:string[];geometryFingerprint:string|null;requestFingerprint:string|null}{
 const geometry=reconstructDimensionGeometry(binding,input);
 const hold=(...reasons:string[])=>({geometry,request:null,reasons,geometryFingerprint:null,requestFingerprint:null});
 if(geometry.state!=='roof_candidate'||!geometry.totals||geometry.totals.grossM2===null)return hold('roof_geometry_not_established');
 if(!scenario||scenario.geometryBasis!=='conditional-gross-no-openings'||typeof scenario.id!=='string'||!scenario.id.trim()||typeof scenario.assumptions!=='string'||!scenario.assumptions.trim()||!scenario.profile||!scenario.settings)return hold('explicit_scenario_required');
 if(geometry.openings.length||input.openings.length)return hold('opening_geometry_not_supported_by_bridge');
 if(geometry.edges.some(e=>e.kind==='unclassified'||e.kind==='coplanar'))return hold('unresolved_or_coplanar_boundary');
 if(geometry.footprints.length!==1)return hold('multiple_outlines_not_supported_by_bridge');
 if(scenario.profile.rulesConfirmed!==false)return hold('simulation_cannot_assert_product_approval');
 const facesById=new Map(geometry.faces.map(f=>[f.id,f]));
 const edges:RoofEdge[]=[];
 for(const e of geometry.edges){
  let kind:EdgeKind;
  if(e.kind==='perimeter'){
   const f=facesById.get(e.faces[0]);if(!f||e.faces.length!==1)return hold('invalid_perimeter_owner');
   const dx=e.b.x-e.a.x,dy=e.b.y-e.a.y,len=Math.hypot(dx,dy);
   if(len<=1e-7)return hold('degenerate_boundary');
   const alignment=Math.abs(dx*f.downhill.x+dy*f.downhill.y)/len;
   // Eave is level and across flow; barge is parallel to slope. Avoid claiming
   // arbitrary sloping boundaries are barges, or flat-roof edges are eaves.
   if(f.pitchDeg<=0)return hold('flat_roof_boundary_semantics_unsupported');
   if(alignment<1e-6&&Math.abs(e.a.z-e.b.z)<1e-6)kind='spouting';
   else if(Math.abs(alignment-1)<1e-6)kind='barge';
   else return hold('oblique_perimeter_semantics_unsupported');
  }else if(e.kind==='ridge'||e.kind==='hip'||e.kind==='valley')kind=e.kind;
  else return hold('unsupported_edge_kind');
  edges.push({id:e.id,a:mm(e.a),b:mm(e.b),kind});
 }
 const outlines=geometry.footprints.map(f=>({id:f.id,name:f.id,polygon:f.points.map(mm)}));
 const faces:RoofFace[]=geometry.faces.map(f=>confirmReviewedFace({id:f.id,name:f.id,polygon:f.points.map(mm),boundary:edges.filter(e=>geometry.edges.find(g=>g.id===e.id)!.faces.includes(f.id)),flow:{...f.downhill},pitchDeg:f.pitchDeg,lap:1,lapLocked:false,laneOffsetMm:0,confirmed:false,provenance:'manual',flowSource:'manual'}));
 const geometryFingerprint=canonicalFingerprint([binding,input,geometry]);
 const roof={schemaVersion:1 as const,quoteId:'simulation-only',pageId:geometry.planViewId??'simulation',areaScopeId:null,imageRevision:geometry.rasterSha256,sceneWidth:Math.max(...outlines.flatMap(o=>o.polygon.map(p=>p.x)))+1,sceneHeight:Math.max(...outlines.flatMap(o=>o.polygon.map(p=>p.y)))+1,mmPerSceneUnit:1,calibrationConfirmed:true,outlines,edges,sourceRevision:geometryFingerprint,draftingTolerance:'tight' as const};
 const request={roof,faces,profile:{...scenario.profile},settings:{...scenario.settings}};
 const issues=validateInputs(roof,faces,request.profile,request.settings);
 if(issues.some(i=>i.severity==='error'))return hold(...issues.filter(i=>i.severity==='error').map(i=>i.code+': '+i.message));
 return {geometry,request,reasons:[],geometryFingerprint,requestFingerprint:canonicalFingerprint([geometryFingerprint,scenario,request])};
}
export function reviewDimensionMaterials(binding:Binding,input:ReconstructionInput,scenario:MaterialScenario):MaterialReview{
 const prepared=prepareDimensionMaterialScenario(binding,input,scenario);
 const result:MaterialReview={state:'held',reasons:prepared.reasons,geometry:prepared.geometry,scenarioId:scenario?.id??'',geometryFingerprint:prepared.geometryFingerprint,requestFingerprint:prepared.requestFingerprint,quantities:null,stockSchedule:null,faceCoverage:[],search:null,warnings:[],engineVersion:null,orderReady:false,quantityApproved:false,writeAuthorized:false};
 if(!prepared.request)return result;
 const request=prepared.request;
 try{
  const solution=optimise(request);
  if(!solution||solution.status==='invalid'||solution.issues.some(i=>i.severity==='error')){result.reasons.push('native_solver_held',...(solution?.issues.filter(i=>i.severity==='error').map(i=>i.code+': '+i.message)??[]));return result;}
  const draft:Draft={schemaVersion:1,...request,solution};
  const checks=validateDraft(draft);const ledger=rootSheetLedger(solution);
  if(checks.some(i=>i.severity==='error')||!ledger.valid){result.reasons.push('native_draft_or_ledger_invalid',...checks.filter(i=>i.severity==='error').map(i=>i.code+': '+i.message));return result;}
  const q=quantitySummary(solution);
  // Native 'netRoofAreaM2' means cover-cell sum here, NOT penetration-net geometry.
  const gross=prepared.geometry.totals!.grossM2!;
  if(!Number.isFinite(q.netRoofAreaM2)||Math.abs(q.netRoofAreaM2-gross)>1e-6||!Number.isFinite(q.purchasedLinealM)||q.purchasedLinealM<=0||Math.abs(q.suppliedCoverAreaM2-q.purchasedLinealM*request.profile.coverMm/1000)>1e-6||q.suppliedCoverAreaM2+1e-6<gross){result.reasons.push('material_coverage_does_not_reconcile');return result;}
  const faceCoverage=prepared.geometry.faces.map(f=>({faceId:f.id,grossM2:f.grossM2,coverM2:solution.demands.filter(d=>d.faceId===f.id).reduce((n,d)=>n+area(d.cover)/1e6,0)}));
  if(faceCoverage.some(f=>!Number.isFinite(f.coverM2)||Math.abs(f.coverM2-f.grossM2)>1e-6)||Math.abs(ledger.totals.purchasedLinealM-q.purchasedLinealM)>1e-6||Math.abs(ledger.totals.suppliedCoverAreaM2-q.suppliedCoverAreaM2)>1e-6||ledger.totals.newSheets!==q.newSheetCount){result.reasons.push('per_face_or_root_ledger_mismatch');return result;}
  const {netRoofAreaM2,sections,...quantities}=q;
  result.state='conditional-material-candidate';result.quantities={...quantities,grossCoveredSurfaceM2:netRoofAreaM2};result.stockSchedule=ledger.stockSchedule;result.faceCoverage=faceCoverage;result.search={completedTrials:solution.search.completedTrials,elapsedMs:solution.search.elapsedMs,budgetReached:solution.search.budgetReached,provenOptimal:false};result.engineVersion=solution.engineVersion??null;
  result.warnings=['Research-only gross covering scenario; penetration-net area is not established by this material calculation.','Native confirmed flags are simulation-local, not drawing or product approval.','Assumed product, lap, cut rules, search settings and lane registration; not a purchasing schedule.',scenario.assumptions,...solution.issues.filter(i=>i.severity==='warning').map(i=>i.code+': '+i.message)];
  return result;
 }catch(error){result.reasons.push('native_material_exception: '+String(error));return result;}
}
