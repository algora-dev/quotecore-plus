/** Bounded, read-only investigation of retained job evidence. Supporting pages
 * never replace the measurement page, alter calibration or grant approval. */
import type {State} from './core';
import type {AgentChoice,EstimatingAgent} from './estimating-agent';
import {currentSourceHash,currentSourceKind,captureActiveSource,JOB_EVIDENCE_BYTES} from './job-sources';
import {parsePdfPaths,type PdfPaths,type XY} from '../structured-geometry/pdf-evidence';
import type {Dossier} from '../structured-geometry/roof-recognition';
import {canonicalFingerprint} from '../../takeoff/offcuts/core/math';

export const AGENT_EVIDENCE_VERSION='qc022-native-investigation-v1';
export const MAX_INVESTIGATIONS=6;
const MAX_CACHE_PAGES=2,MAX_CACHE_BYTES=1_500_000;
export const investigationTools=['search_drawing_notes','inspect_supporting_page','inspect_native_region'] as const;
export type InvestigationTool=typeof investigationTools[number];
export type EvidenceRegion={x:number;y:number;width:number;height:number};
type ResumeStage='page'|'assess'|'audit';
export type InvestigationRequest={tool:InvestigationTool;page:number|null;query?:string;region?:EvidenceRegion;reason:string;sourceHash:string;resumeStage:ResumeStage};
export type EvidenceResult={sourceHash:string;version:typeof AGENT_EVIDENCE_VERSION;kind:InvestigationTool;data:Record<string,unknown>;limitations:string[]};
export type InvestigationReceipt={key:string;tool:InvestigationTool;sourceHash:string;page:number|null;status:'complete'|'failed';durationMs:number;cache:'dossier'|'current-page'|'retained-page'|'worker'|'none';nativeRequests:number;result?:EvidenceResult;message?:string;failure?:'worker-unavailable'|'invalid-evidence'|'result-limit'|'evidence-space'};
export type AgentInvestigation={version:1;runtimeVersion:typeof AGENT_EVIDENCE_VERSION;sourceHash:string;pending?:InvestigationRequest;pages:{page:number;key:string;document:PdfPaths}[];receipts:InvestigationReceipt[]};
export type InvestigationPorts={extractPage:(page:number)=>Promise<PdfPaths>;now?:()=>number};
class InspectionFailure extends Error {constructor(readonly category:NonNullable<InvestigationReceipt['failure']>,message:string){super(message);}}

export const isInvestigationTool=(tool:unknown):tool is InvestigationTool=>investigationTools.includes(tool as InvestigationTool);
function currentDossier(s:State){return s.dossier?.sourceHash===currentSourceHash(s)?s.dossier:undefined;}
function currentStore(s:State,a:EstimatingAgent):AgentInvestigation{
 const old=a.investigation;
 if(old?.version===1&&old.runtimeVersion===AGENT_EVIDENCE_VERSION&&old.sourceHash===a.sourceHash&&a.sourceHash===currentSourceHash(s)&&Array.isArray(old.pages)&&old.pages.length<=MAX_CACHE_PAGES&&Array.isArray(old.receipts)&&old.receipts.length<=MAX_INVESTIGATIONS)return old;
 return {version:1,runtimeVersion:AGENT_EVIDENCE_VERSION,sourceHash:a.sourceHash,pages:[],receipts:[]};
}
const pageKey=(p:PdfPaths)=>canonicalFingerprint([AGENT_EVIDENCE_VERSION,p.sourceHash,p.page,p.schemaVersion,p.engine]);
export function supportingEvidencePages(s:State,a:EstimatingAgent){
 return (currentDossier(s)?.pages??[]).filter(p=>p.page!==a.page&&!p.drawingIndex&&p.status!=='unreadable'&&p.roles.some(r=>r!=='roof-plan'&&r!=='revision')).map(p=>p.page);
}
function retainedDocument(s:State,a:EstimatingAgent,page:number):{document:PdfPaths;cache:'current-page'|'retained-page'}|null{
 const candidates=[...(s.pdfEvidence?[{document:s.pdfEvidence.document,cache:'current-page' as const}]:[]),
  ...(s.pdfEvidenceHistory??[]).map(p=>({document:p.document,cache:'retained-page' as const})),
  ...currentStore(s,a).pages.map(p=>({document:p.document,cache:'retained-page' as const}))];
 for(const item of candidates){
  if(item.document.sourceHash!==a.sourceHash||item.document.page!==page)continue;
  // Re-parse retained evidence with the current native contract. An old or
  // incomplete cache cannot bypass updated geometry validation.
  try{return {document:parsePdfPaths(item.document,a.sourceHash,page),cache:item.cache};}catch{/* Try another valid retained copy. */}
 }
 return null;
}
export function inspectableEvidencePages(s:State,a:EstimatingAgent){
 return [...new Set([s.pdfEvidence?.document.page,...(s.pdfEvidenceHistory??[]).map(e=>e.document.page),...currentStore(s,a).pages.map(p=>p.page)].filter((p):p is number=>typeof p==='number'))].filter(page=>!!retainedDocument(s,a,page)).sort((x,y)=>x-y);
}
export function availableInvestigationTools(s:State,a:EstimatingAgent):InvestigationTool[]{
 if(currentSourceHash(s)!==a.sourceHash||currentSourceKind(s)!=='pdf'||!currentDossier(s)||!['page','assess','audit'].includes(a.stage)||currentStore(s,a).receipts.length>=MAX_INVESTIGATIONS)return [];
 const supporting=supportingEvidencePages(s,a);
 // A simple single-page/unique native decision does not acquire extra model
 // requests merely because investigation tools exist. Current-page regions
 // remain useful on an ambiguous single-page drawing without supporting views.
 const notes=!!supporting.length||!!s.jobSources?.files.some(f=>f.status==='ready'&&!f.excluded&&f.hash!==a.sourceHash&&f.workspace.dossier);
 return [...(notes?['search_drawing_notes' as const]:[]),...(supporting.length?['inspect_supporting_page' as const]:[]),...(inspectableEvidencePages(s,a).length?['inspect_native_region' as const]:[])];
}
function dossiers(s:State):Dossier[]{
 const source=currentDossier(s),others=(s.jobSources?.files??[]).filter(f=>f.status==='ready'&&!f.excluded&&f.hash!==source?.sourceHash&&f.workspace.dossier?.sourceHash===f.hash).map(f=>f.workspace.dossier!);
 return [...(source?[source]:[]),...others].slice(0,12);
}
const queryText=(v:unknown)=>{
 if(typeof v!=='string'||!v.trim()||v.length>160||/[\u0000-\u001f]/.test(v))throw Error('Use a short drawing-evidence search');
 return v.trim().normalize('NFKC');
};
export function validateInvestigationChoice(s:State,a:EstimatingAgent,raw:Record<string,unknown>):Pick<AgentChoice,'query'|'region'>{
 const tool=raw.tool;if(!isInvestigationTool(tool))throw Error('Unknown evidence inspection');
 if(!availableInvestigationTools(s,a).includes(tool))throw Error('Evidence inspection is not available for this source');
 const extra:Pick<AgentChoice,'query'|'region'>={};
 if(tool==='search_drawing_notes'){
  if(raw.page!==null||raw.region!==undefined)throw Error('Note search does not select or change a page');extra.query=queryText(raw.query);
 }else{
  if(!Number.isSafeInteger(raw.page)||raw.query!==undefined)throw Error('Choose an exact retained source page');
  if(tool==='inspect_supporting_page'){
   if(!supportingEvidencePages(s,a).includes(raw.page as number)||raw.region!==undefined)throw Error('Choose an available supporting drawing page');
  }else{
   const retained=retainedDocument(s,a,raw.page as number);if(!retained)throw Error('Read native evidence for this page before inspecting its region');
   if(!raw.region||typeof raw.region!=='object'||Array.isArray(raw.region))throw Error('Select a native PDF region');
   const r=raw.region as Record<string,unknown>,p=retained.document;
   if(Object.keys(r).some(k=>!['x','y','width','height'].includes(k))||!['x','y','width','height'].every(k=>typeof r[k]==='number'&&Number.isFinite(r[k])))throw Error('Invalid native PDF region');
   const region=r as EvidenceRegion;
   if(region.x<0||region.y<0||region.width<=0||region.height<=0||region.x+region.width>p.width+1e-7||region.y+region.height>p.height+1e-7)throw Error('Native region is outside the retained page');
   extra.region={x:region.x,y:region.y,width:region.width,height:region.height};
  }
 }
 const request={tool,page:raw.page as number|null,...extra};
 if(currentStore(s,a).receipts.some(r=>r.key===requestKey(s,a,request)))throw Error('This evidence inspection already has a retained result; use it instead of repeating the request');
 return extra;
}
type RequestKeyInput={tool:InvestigationTool;page:number|null;query?:string;region?:EvidenceRegion};
function requestKey(s:State,a:EstimatingAgent,r:RequestKeyInput){
 return canonicalFingerprint([AGENT_EVIDENCE_VERSION,a.sourceHash,r.tool,r.page,r.query?.toLocaleLowerCase()??null,r.region??null,
  dossiers(s).map(d=>[d.sourceHash,d.engine,d.pages])]);
}
export function queueInvestigation(a:EstimatingAgent,c:AgentChoice):AgentInvestigation{
 if(!isInvestigationTool(c.tool)||!['page','assess','audit'].includes(a.stage))throw Error('Investigation must retain an existing decision stage');
 const old:AgentInvestigation=a.investigation?.sourceHash===a.sourceHash&&a.investigation.runtimeVersion===AGENT_EVIDENCE_VERSION?a.investigation:{version:1,runtimeVersion:AGENT_EVIDENCE_VERSION,sourceHash:a.sourceHash,pages:[],receipts:[]};
 return {...old,pending:{tool:c.tool,page:c.page,...(c.query?{query:c.query}:{}),...(c.region?{region:c.region}:{}),reason:c.reason,sourceHash:a.sourceHash,resumeStage:a.stage as ResumeStage}};
}
export function searchDrawingNotes(s:State,a:EstimatingAgent,query:string):EvidenceResult{
 const words=queryText(query).toLocaleLowerCase().split(/[^\p{L}\p{N}]+/u).filter(Boolean).slice(0,16);
 if(!words.length)throw Error('Search for a drawing word or number');
 const sources=dossiers(s),hits=sources.flatMap(d=>d.pages.flatMap(p=>p.hits.map(h=>({sourceHash:d.sourceHash,page:p.page,kind:h.kind,line:h.line,excerpt:h.excerpt,degrees:h.degrees,score:words.filter(w=>`${h.kind} ${h.excerpt}`.toLocaleLowerCase().includes(w)).length}))))
  .filter(h=>h.score>0).sort((x,y)=>y.score-x.score||Number(y.sourceHash===a.sourceHash)-Number(x.sourceHash===a.sourceHash)||x.page-y.page||x.line-y.line);
 const selected=hits.slice(0,24).map(({score,...hit})=>({...hit,matchedTerms:score}));
 return {version:AGENT_EVIDENCE_VERSION,sourceHash:a.sourceHash,kind:'search_drawing_notes',data:{query,hits:selected,matchingHits:hits.length,omittedHits:Math.max(0,hits.length-selected.length),sources: sources.map(d=>({sourceHash:d.sourceHash,pageCount:d.pageCount,indexedPages:d.pages.length,truncated:d.truncated}))},limitations:['Search covers retained literal evidence hits, not every word in the PDF. No matching hit does not establish absent scope.',...(sources.some(d=>d.truncated||d.pages.some(p=>p.status!=='text'))?['Some source pages have incomplete or no literal text evidence.']:[])]};
}
function notePage(s:State,page:number){const p=currentDossier(s)?.pages.find(p=>p.page===page);return p?{roles:p.roles,status:p.status,hits:p.hits.map(h=>({sourceHash:currentSourceHash(s),page,kind:h.kind,line:h.line,excerpt:h.excerpt,degrees:h.degrees}))}:null;}
export function inspectNativeRegion(document:PdfPaths,region:EvidenceRegion):EvidenceResult{
 const inside=(p:XY)=>p[0]>=region.x&&p[0]<=region.x+region.width&&p[1]>=region.y&&p[1]<=region.y+region.height;
 // Bounding-box intersection also retains crossing source lines whose endpoints
 // both lie outside the crop. This is evidence selection, not a geometry edit.
 const intersects=(points:XY[])=>Math.max(...points.map(p=>p[0]))>=region.x&&Math.min(...points.map(p=>p[0]))<=region.x+region.width&&Math.max(...points.map(p=>p[1]))>=region.y&&Math.min(...points.map(p=>p[1]))<=region.y+region.height;
 const lines=(document.topology?.lines??[]).filter(l=>intersects([l.a,l.b]));
 const paths=document.paths.filter(p=>intersects(p.ring));
 const dimensions=(document.calibrationObservations?.dimensions??document.calibrationProposal?.dimensions??[]).filter(d=>intersects([d.a,d.b]));
 return {version:AGENT_EVIDENCE_VERSION,sourceHash:document.sourceHash,kind:'inspect_native_region',data:{page:document.page,coordinateFrame:document.coordinateFrame??null,region,
  lines:lines.slice(0,64).map(l=>({...l,endpointInside:[inside(l.a),inside(l.b)]})),omittedLines:Math.max(0,lines.length-64),
  paths:paths.slice(0,12).map(p=>({id:p.id,paint:p.paint,rgb:p.rgb,appearanceUnresolved:p.appearanceUnresolved,areaPoints2:p.areaPoints2,vertexCount:p.ring.length,ring:p.ring.length<=24?p.ring:undefined})),omittedPaths:Math.max(0,paths.length-12),
  dimensions:dimensions.slice(0,24),omittedDimensions:Math.max(0,dimensions.length-24),fallEvidence:(document.roofProposal?.fallEvidence??[]).filter(f=>inside(f.labelPoint)).slice(0,12)},
  limitations:['Coordinates remain PDF points in the original page frame. No new calibration or quantity is inferred.', 'Region selection uses source bounding boxes; it may include a nearby polygon whose bounds intersect the region.',...(document.truncated||document.topology?.held?['Native source inventory is partial or held; review the reported omissions.']:[])]};
}
function pageResult(s:State,p:PdfPaths):EvidenceResult{
 return {version:AGENT_EVIDENCE_VERSION,sourceHash:p.sourceHash,kind:'inspect_supporting_page',data:{page:p.page,width:p.width,height:p.height,coordinateFrame:p.coordinateFrame??null,contentKind:p.contentKind??'unknown',engine:p.engine,notes:notePage(s,p.page),native:{paths:p.paths.length,sourceLines:p.topology?.segmentCount??0,faces:p.roofProposal?.faces.length??0,held:p.topology?.held??null,unclosed:p.topology?.unclosed??null,issues:p.topology?.issues.slice(0,12)??[],omitted:p.omitted,truncated:p.truncated},printedScaleCandidates:p.calibrationObservations?.scales??[],dimensionCandidates:(p.calibrationObservations?.dimensions??p.calibrationProposal?.dimensions??[]).map(d=>({label:d.label,metres:d.metres,a:d.a,b:d.b,ref:d.ref}))},limitations:['Supporting evidence only: the active measurement page, its geometry and scale are unchanged.','A scale or dimension on a supporting page does not calibrate the active roof view.']};
}
export async function executeAgentInvestigation(s:State,a:EstimatingAgent,ports:InvestigationPorts):Promise<EstimatingAgent>{
 const store=currentStore(s,a),request=store.pending;
 if(a.stage!=='investigate'||!request||request.sourceHash!==a.sourceHash||a.sourceHash!==currentSourceHash(s))throw Error('Current source-bound evidence investigation is unavailable');
 const resumable={...a,stage:request.resumeStage};
 validateInvestigationChoice(s,resumable,{...request,tool:request.tool,page:request.page});
 const key=requestKey(s,a,request),now=ports.now??(()=>performance.now()),start=now();
 let pages=store.pages,cache:InvestigationReceipt['cache']='none',nativeRequests=0,result:EvidenceResult|undefined,message:string|undefined,failure:InvestigationReceipt['failure'];
 try{
  if(request.tool==='search_drawing_notes'){result=searchDrawingNotes(s,a,request.query!);cache='dossier';}
  else{
   let retained=retainedDocument(s,a,request.page!);
   if(!retained){
    if(request.tool!=='inspect_supporting_page')throw Error('Native region evidence is not retained');
    nativeRequests=1;
    let raw:PdfPaths;
    try{raw=await ports.extractPage(request.page!);}catch{throw new InspectionFailure('worker-unavailable','The native worker could not read this supporting page. Continue with the retained drawing notes, or review this page after the connection is available.');}
    let document:PdfPaths;
    try{document=parsePdfPaths(raw,a.sourceHash,request.page!);}catch{throw new InspectionFailure('invalid-evidence','The supporting result did not match the current source, page or native contract. The active roof is retained; review this source page instead.');}
    retained={document,cache:'retained-page'};cache='worker';
    if(JSON.stringify(document).length<=MAX_CACHE_BYTES){
     pages=[...pages.filter(p=>p.page!==document.page),{page:document.page,key:pageKey(document),document}].slice(-MAX_CACHE_PAGES);
     while(JSON.stringify(pages).length>MAX_CACHE_BYTES)pages=pages.slice(1);
    }
   }else cache=retained.cache;
   result=request.tool==='inspect_supporting_page'?pageResult(s,retained.document):inspectNativeRegion(retained.document,request.region!);
   if(JSON.stringify(result).length>28000)throw new InspectionFailure('result-limit','This evidence selection exceeds the bounded response. Inspect a smaller native region or search for a specific drawing note.');
  }
 }catch(error){
  result=undefined;
  failure=error instanceof InspectionFailure?error.category:'invalid-evidence';
  message=error instanceof InspectionFailure?error.message:'Supporting evidence could not be read within the native limits. The measured roof is retained; use the remaining evidence or review this source.';
 }
 const durationMs=Math.max(0,Math.round(now()-start)),receipt:InvestigationReceipt={key,tool:request.tool,sourceHash:a.sourceHash,page:request.page,status:result?'complete':'failed',durationMs,cache,nativeRequests,...(result?{result}:{}),...(message?{message}:{}),...(failure?{failure}:{})};
 const next:EstimatingAgent={...a,stage:request.resumeStage,investigation:{...store,pending:undefined,pages,receipts:[...store.receipts,receipt]},message:result?'Supporting evidence retained. Continuing the current measurement or component decision.':message!,issues:[...(a.issues??[]).filter(i=>i.code!=='evidence-inspection'),...(!result?[{code:'evidence-inspection',message:message!}]:[])]};
 return fitInvestigation(s,next);
}
/** Account for the active workspace's retained copy as well as all other files.
 * Evict only supplementary cache/results, never the owner's primary evidence. */
function fitInvestigation(s:State,a:EstimatingAgent):EstimatingAgent{
 const fits=()=>{try{return JSON.stringify(captureActiveSource({...s,estimatingAgent:a})).length<=JOB_EVIDENCE_BYTES;}catch{return false;}};
 const store=a.investigation!;
 while(store.pages.length&&!fits())store.pages=store.pages.slice(1);
 for(let i=0;i<store.receipts.length-1&&!fits();i++)if(store.receipts[i].result)store.receipts[i]={...store.receipts[i],result:undefined,message:'Detailed supporting result compacted to retain the job within its evidence limit.'};
 if(!fits()){
  const last=store.receipts[store.receipts.length-1];
  store.receipts[store.receipts.length-1]={...last,status:'failed',result:undefined,failure:'evidence-space',message:'Supporting result exceeded the retained job evidence limit. The primary measurements and source history remain available.'};
  a.message='Primary measurements retained. This supporting inspection exceeded the remaining evidence space.';
 }
 return a;
}
export function investigationResult(s:State,a:EstimatingAgent,c:AgentChoice){
 if(!isInvestigationTool(c.tool))return null;
 const key=requestKey(s,a,{...c,tool:c.tool});
 return currentStore(s,a).receipts.find(r=>r.key===key)??null;
}
export function investigationOverview(s:State,a:EstimatingAgent){
 const store=currentStore(s,a);
 const latestResults:Record<string,unknown>[]=[];let retainedCharacters=0;
 for(const r of [...store.receipts].reverse().slice(0,3)){
  const full={tool:r.tool,page:r.page,status:r.status,cache:r.cache,result:r.result??null,message:r.message??null};
  const size=JSON.stringify(full).length;
  const value=retainedCharacters+size<=20000?full:{tool:r.tool,page:r.page,status:r.status,cache:r.cache,resultOmitted:true,message:'Detailed result is retained in the executed tool response; use its source references.'};
  latestResults.unshift(value);retainedCharacters+=JSON.stringify(value).length;
 }
 return {version:AGENT_EVIDENCE_VERSION,supportingPages:supportingEvidencePages(s,a).map(page=>{const p=currentDossier(s)!.pages.find(p=>p.page===page)!;return {page,roles:p.roles,status:p.status};}),
  inspectablePages:inspectableEvidencePages(s,a).map(page=>{const p=retainedDocument(s,a,page)!.document;return {page,width:p.width,height:p.height,frame:p.coordinateFrame??null};}),
  latestResults,
  nativeRequests:store.receipts.reduce((n,r)=>n+r.nativeRequests,0),completedInvestigations:store.receipts.length,remainingInvestigations:MAX_INVESTIGATIONS-store.receipts.length};
}
