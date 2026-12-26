/** Source-neutral start and calibration projection over existing engines.
 * No network, permissions, rates or approval are inferred here. */
import {parseCalibration,type State,type Calibration,type Plan} from './core';
import {currentPageAttempt,currentPageScan} from './page-image-binding';
import {imageRoofReview,imageScaleEvidenceForState,independentRoofSpan,independentScaleKey} from './image-scale-evidence';
import {currentSourceHash,currentSourceKind,type ScanCalibration} from './job-sources';
import {currentAgent,autoCalibration,effectiveAgentCalibration,selectedAgentIds,type EstimatingAgent} from './estimating-agent';
import {suggestedScanPage} from '../structured-geometry/scan-routing';

/** An unsuccessful image fallback must not permanently pin a saved PDF to
 * that route. Keep successful scans and all existing native work intact. */
export function canRetryNativePdf(s:State){
 const prior=currentAgent(s);
 return currentSourceKind(s)==='pdf'&&!!s.source&&prior?.extraction==='image'&&
  (prior.stage==='image'||prior.stage==='review')&&!prior.running&&!s.pdfEvidence&&
  !s.attempts.some(attempt=>attempt.state==='running')&&!currentPageScan(s);
}

/** Re-enter the existing native engine only after its inventory is available.
 * A prior image reservation never authorizes another provider request. */
export function recoverNativePdf(s:State,revision:number,mode:'native'|'agent'='native'):EstimatingAgent{
 const prior=currentAgent(s),dossier=s.dossier;
 if(!prior||!canRetryNativePdf(s)||!dossier||dossier.sourceHash!==prior.sourceHash)throw Error('Choose the current unmeasured PDF before retrying.');
 const page=s.plan?.page??prior.page;
 const supported=!dossier.truncated&&(page===null||dossier.pages.some(p=>p.page===page&&!p.drawingIndex&&p.status!=='unreadable'));
 return {...prior,revision,mode:currentPageAttempt(s)?'native':mode,extraction:supported?'native':'image',
  stage:!supported?'review':page===null?'page':'extract',page,group:null,prepared:undefined,componentOptions:undefined,
  conversation:undefined,reviewPreparedAt:undefined,reviewRefresh:undefined,
  message:supported?'Reading the saved PDF with native measurement tools.':'The selected page is outside the supported drawing inventory. Check the saved PDF and choose the roof plan.'};
}

/** Dense linework can be inspected but cannot establish a roof or a view-local
 * scale. Retry its retained page directly instead of repeating PDF inventory. */
export function heldNativeRoofPage(s:State){
 const document=s.pdfEvidence?.document;
 return document&&currentSourceKind(s)==='pdf'&&document.sourceHash===currentSourceHash(s)&&
  document.topology?.held&&!document.roofProposal?.faces.length&&!document.topology.cells.length&&!s.pdfEvidence?.selection
  ?document.page:null;
}

export function canUseSavedRoofImageFallback(s:State){
 const agent=currentAgent(s),page=heldNativeRoofPage(s);
 return !!(page&&agent&&!agent.running&&['review','image','held','calibration'].includes(agent.stage)&&
  s.jobSources?.processing?.status!=='running'&&
  (!s.jobSources||s.jobSources.activeId===s.jobSources.primaryId)&&
  !s.attempts.some(attempt=>attempt.state==='running'||attempt.sourceHash===agent.sourceHash&&attempt.sourcePage===page)&&
  !currentPageScan(s));
}

export function beginAgent(s:State,revision:number,mode:'native'|'agent',page?:number):EstimatingAgent{
 const sourceHash=currentSourceHash(s),kind=currentSourceKind(s),prior=currentAgent(s);
 if(!sourceHash||!kind||kind==='reference')throw Error('Choose a retained drawing source');
 if(page!==undefined&&(!Number.isSafeInteger(page)||page<1||page>500||kind!=='pdf'||s.dossier&&!s.dossier.pages.some(p=>p.page===page&&!p.drawingIndex&&p.status!=='unreadable')))throw Error('Choose a current drawing page');
 const pdf=s.pdfEvidence?.document,reusable=pdf?.sourceHash===sourceHash&&!!pdf.topology&&!!pdf.coordinateFrame&&(page===undefined||page===pdf.page);
 const existingScan=currentPageScan(s);
 const image=kind==='image'||kind==='pdf'&&prior?.extraction==='image'&&page===undefined;
 const extraction=kind==='dxf'||kind==='ifc'?'cad':image?'image':'native';
 const stage=extraction==='cad'?'cad':image?(existingScan?'cost':kind==='image'?'scan':'image'):!s.dossier?'inspect':reusable?'assess':page===undefined?'page':'extract';
 return {version:1,sourceHash,mode,extraction,stage,page:image?s.plan?.page??prior?.page??(kind==='image'?1:null):reusable?pdf!.page:page??null,tried:reusable?[pdf!.page]:prior?.tried??[],group:reusable?prior?.group??null:null,receipts:prior?.receipts??[],investigation:prior?.investigation?{...prior.investigation,pending:undefined}:undefined,triage:prior?.triage,issues:prior?.issues,conversation:prior?.conversation,componentSelections:prior?.componentSelections,componentSelectionMemoryRevision:prior?.componentSelectionMemoryRevision??(!prior?.prepared?.reconfirmComponentRequirements?.length?prior?.prepared?.businessMemoryRevision:undefined)??undefined,layer:s.structured?.selectedLayer??null,message:'Inspecting the retained source with existing native tools.',revision};
}

/** Only a native PDF coordinate frame can carry a physical 1:N convention.
 * Arbitrary raster pixels never acquire an assumed DPI or a verified scale. */
export function suggestedImageCalibration(s:State):{calibration:Calibration|null;binding?:ScanCalibration}{
 if(!s.source||!s.plan)return {calibration:null};
 const plan=s.plan,current=s.scanCalibration;
 if(s.calibration&&current?.sourceHash===s.source.hash&&current.imageHash===plan.hash&&current.page===plan.page)return {calibration:parseCalibration(s.calibration,plan),binding:current};
 const document=s.pdfEvidence?.document;
 if(document?.sourceHash===s.source.hash&&document.page===plan.page&&document.footprintProposal?.scaleRestriction)return {calibration:null};
 const bind=(calibration:Calibration,status:ScanCalibration['status'],reason:string)=>({calibration:parseCalibration(calibration,plan),binding:{sourceHash:s.source!.hash,imageHash:plan.hash,page:plan.page,status,version:(current?.version??0)+1,reason}});
 const viewEvidence=imageScaleEvidenceForState(s);
 if(viewEvidence?.origin==='view-observations'){
  if(!viewEvidence.calibration)return {calibration:null};
  if(s.autoApplyVerifiedScale&&viewEvidence.status==='verified'){
   const review=imageRoofReview(s);
   if(review.canConfirmDetectedScale&&!review.scaleIssue&&!review.coverageIssue)
    return bind(viewEvidence.calibration,'verified','Verified scale bar and ratio for the selected roof view. Review or correct the evidence at any time.');
  }
  return bind(viewEvidence.calibration,'provisional','The roof view was measured with its highlighted scale evidence. Confirm the evidence before using the estimate.');
 }
 const p=s.pdfEvidence?.document,a=currentAgent(s);
 // A page-level calibration made without usable roof geometry can refer to
 // a floor plan or detail on the same sheet. Let view-local evidence lead.
 if(!heldNativeRoofPage(s)&&s.source.kind!=='image'&&p?.sourceHash===s.source.hash&&p.page===plan.page&&p.coordinateFrame&&plan.renderFrame?.sourceHash===p.sourceHash&&plan.renderFrame.page===p.page&&plan.renderFrame.width===p.width&&plan.renderFrame.height===p.height&&plan.renderFrame.rotation===0&&Math.abs(plan.width/plan.height-p.width/p.height)<.003){
  const cal=s.pdfEvidence?.agentCalibration??autoCalibration(p,s.dossier,a?selectedAgentIds(s,a):undefined)??undefined;
  const effective=effectiveAgentCalibration(p,cal,a?selectedAgentIds(s,a):undefined),factor=effective??100*.0254/72;
  const span=Math.min(p.width*.5,10000/factor),pixels=span/p.width*plan.width;
  if(pixels>=10)return bind({points:[{x:0,y:0},{x:pixels,y:0}],metres:span*factor},effective!==null&&cal&&cal.method!=='provisional'&&cal.status!=='provisional'?(cal.status==='owner-confirmed'||cal.method.startsWith('owner')?'owner-confirmed':'verified'):'provisional',effective!==null&&cal?'Projected from the current native PDF calibration in the exact retained page frame.':'Provisional PDF 1:100 working scale. Confirm once against a known dimension.');
 }
 const dimension=s.source.kind==='image'
  ?currentPageScan(s)?.geometry.dimension
  :viewEvidence?.origin==='scan-dimension'?viewEvidence.calibration:null;
 if(dimension)return bind(dimension,'provisional','Image interpretation found this labelled dimension. Confirm its endpoints and actual length before using the estimate.');
 return {calibration:null};
}

export function confirmImageCalibration(s:State,raw:unknown){
 if(!s.source||!s.plan||!raw||typeof raw!=='object'||Array.isArray(raw))throw Error('Current retained plan image required');
 const r=raw as Record<string,unknown>;
 if(r.confirmed!==true||r.sourceHash!==s.source.hash||r.imageHash!==s.plan.hash||r.page!==s.plan.page)throw Error('Confirm the current image and calibration endpoints');
 const calibration=parseCalibration(r,s.plan),scanCalibration:ScanCalibration={sourceHash:s.source.hash,imageHash:s.plan.hash,page:s.plan.page,status:'owner-confirmed',version:(s.scanCalibration?.version??0)+1,reason:'Owner confirmed a known real-world span on the retained original image.'};
 const doc=s.pdfEvidence?.document;
 if(doc?.sourceHash===s.source.hash&&doc.page===s.plan.page&&doc.footprintProposal?.scaleRestriction){
  const scan=currentPageScan(s),evidence=typeof r.independentEvidence==='string'?r.independentEvidence.trim():'';
  if(!scan||r.scanId!==scan.requestId||!evidence||evidence.length>500||
     !independentRoofSpan(s,calibration.points,imageRoofReview(s).scaleBar))
   throw Error('Select two points on the current roof view and identify the independent dimension source.');
  scanCalibration.independent={scanId:scan.requestId,evidence,span:independentScaleKey(calibration)};
 }
 return {calibration,scanCalibration};
}

/** Apply the native PDF bar to the current image as an explicit working scale. */
export function usePrintedImageScale(s:State){
 const {source,plan}=s,scan=currentPageScan(s);
 const review=imageRoofReview(s),bar=review.scaleBar;
 if(!source||!plan||!scan||!review.scaleRestriction||!review.scaleIssue||!bar)
  throw Error('A restricted drawing with a current printed scale bar is required.');
 const calibration=parseCalibration({points:[bar.a,bar.b],metres:bar.metres},plan);
 const scanCalibration:ScanCalibration={sourceHash:source.hash,imageHash:plan.hash,page:plan.page,status:'provisional',
  version:(s.scanCalibration?.version??0)+1,
  reason:`Owner chose the printed 1:${bar.denominator} scale for provisional measurements.`,
  printedOverride:{scanId:scan.requestId,span:independentScaleKey(calibration)}};
 return {calibration,scanCalibration};
}

export function imagePage(s:State){
 const a=currentAgent(s);return a?.page??s.pdfEvidence?.document.page??(s.dossier?suggestedScanPage(s.dossier):null)??(s.dossier?.pageCount===1?1:null);
}

export function parseRenderFrame(raw:unknown,sourceHash:string,page:number):Plan['renderFrame']{
 if(raw===undefined)return undefined;
 if(!raw||typeof raw!=='object'||Array.isArray(raw))throw Error('Invalid rendered page frame');
 const r=raw as Record<string,unknown>;
 if(r.sourceHash!==sourceHash||r.page!==page||typeof r.width!=='number'||typeof r.height!=='number'||!Number.isFinite(r.width)||!Number.isFinite(r.height)||r.width<1||r.height<1||r.width>20000||r.height>20000||![0,90,180,270].includes(r.rotation as number))throw Error('Invalid rendered page frame');
 return {sourceHash,page,width:r.width,height:r.height,rotation:r.rotation as number};
}
