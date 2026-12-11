import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {initialState,type State} from '../../app/lib/intelligence/owner-pilot/core';
import {nativeWorkspaceContext,parseNativeWorkspaceContext,workspaceResult} from '../../app/lib/intelligence/owner-pilot/native-workspace';
import {
 buildReconciledUnpricedPlans,
 classifyLinkedWorkspaceState,
 commitUploadedPlanImage,
 deleteIntelligenceJobSafely,
 prepareDraftForPricedHandoff,
 resolveSelectedPlanSelection,
 retainWorkspaceDrawings,
 syncUnpricedMeasuredComponentsWithPorts,
 verifyQuoteDrawingRetention,
 type QuoteComponentEntrySnapshot,
 type QuoteComponentSnapshot,
 type QuoteFileRetentionPorts,
 type RetainedQuoteFileRow,
 type UnpricedSyncPorts,
} from '../../app/lib/intelligence/owner-pilot/native-workspace-helpers';
import type {ReviewTaskPacket} from '../../app/lib/intelligence/owner-pilot/review-tasks';
import type {CanonicalRoof} from '../../app/lib/intelligence/roofing/canonical-review';
import {storageNumber,sumStoredMeasurements} from '../../app/lib/smart-assistant/v2/storage-number';

const companyId='10000000-0000-4000-8000-000000000001';
const userId='20000000-0000-4000-8000-000000000001';
const jobId='30000000-0000-4000-8000-000000000001';
const quoteId='40000000-0000-4000-8000-000000000001';
const sourceHash='a'.repeat(64);
const imageHash='b'.repeat(64);
const inputFingerprint='c'.repeat(64);

function makeMemoryStorageHarness(options?:{
 failFinalise?:boolean;
 failMetadataInsert?:boolean;
 customBillingEnforceFinalise?:boolean;
}){
 const objects=new Map<string,{bytes:Buffer;mime:string}>();
 const finalisedPaths=new Set<string>();
 const quoteFiles:RetainedQuoteFileRow[]=[];
 let failFinalise=options?.failFinalise??false;
 let failMetadataInsert=options?.failMetadataInsert??false;
 const customBillingEnforceFinalise=options?.customBillingEnforceFinalise??true;
 let finaliseCalls=0;
 let thumbCalls=0;

 const ports:QuoteFileRetentionPorts={
  async uploadObject(storagePath,bytes,contentType){
   objects.set(storagePath,{bytes:Buffer.from(bytes),mime:contentType});
   return {error:null};
  },
  async finaliseUpload(input){
   finaliseCalls+=1;
   if(failFinalise)throw Error('Storage hold reservation failed (custom_setup QCP07)');
   const obj=objects.get(input.storagePath);
   if(!obj)throw Error('finaliseUpload: uploaded object not found in storage');
   finalisedPaths.add(input.storagePath);
   return {size:obj.bytes.length,mime:obj.mime};
  },
  async renderAndUploadThumbnail(storagePath){
   thumbCalls+=1;
   const thumbPath=storagePath.replace(/([^/]+)\.[^.]+$/,'thumbs/$1.jpg');
   objects.set(thumbPath,{bytes:Buffer.from('jpg-thumb'),mime:'image/jpeg'});
   return thumbPath;
  },
  async findQuoteFiles(qid,cid){
   return quoteFiles.filter(f=>f.quote_id===qid&&f.company_id===cid).map(f=>({...f}));
  },
  async insertQuoteFile(row){
   if(failMetadataInsert)return {error:'Metadata insert rejected by DB'};
   // Mirror real PostgreSQL qcp_guard_file_metadata trigger for custom_setup accounts!
   if(customBillingEnforceFinalise&&!finalisedPaths.has(row.storage_path)){
    return {error:'QCP07: storage reservation hold required before quote_files insert'};
   }
   const id=randomUUID();
   quoteFiles.push({
    id,
    quote_id:row.quote_id,
    company_id:row.company_id,
    file_type:row.file_type,
    file_name:row.file_name,
    file_size:row.file_size,
    mime_type:row.mime_type,
    storage_path:row.storage_path,
    thumb_path:row.thumb_path??null,
    description:row.description,
   });
   return {id};
  },
  async updateQuoteFile(id,cid,patch){
   const found=quoteFiles.find(f=>f.id===id&&f.company_id===cid);
   if(!found)return {error:'File row not found'};
   found.file_type=patch.file_type;
   if(patch.description!==undefined)found.description=patch.description;
   return {error:null};
  },
  async verifyStorageObject(storagePath){
   const obj=objects.get(storagePath);
   if(!obj)return {exists:false};
   return {exists:true,size:obj.bytes.length,mime:obj.mime};
  },
  async removeStorageObject(storagePath){
   objects.delete(storagePath);
   finalisedPaths.delete(storagePath);
  },
 };

 return {
  ports,
  objects,
  quoteFiles,
  finalisedPaths,
  setFailFinalise(v:boolean){failFinalise=v;},
  setFailMetadataInsert(v:boolean){failMetadataInsert=v;},
  getStats:()=>({finaliseCalls,thumbCalls}),
 };
}

function makeMemoryComponentStore(initialComponents:QuoteComponentSnapshot[]=[],initialEntries:QuoteComponentEntrySnapshot[]=[]){
 const components:QuoteComponentSnapshot[]=initialComponents.map(c=>({...c}));
 const entries:QuoteComponentEntrySnapshot[]=initialEntries.map(e=>({...e}));
 let failBatchCallNumber:number|null=null;
 let batchCallCount=0;

 const ports:UnpricedSyncPorts={
  async readComponents(qid){
   return components.filter(c=>c.quote_id===qid).map(c=>({...c}));
  },
  async readEntries(cid){
   return entries.filter(e=>e.quote_component_id===cid).sort((a,b)=>a.sort_order-b.sort_order).map(e=>({...e}));
  },
  async insertComponent(row){
   components.push({...row,measurement_import_line_id:null});
   return {error:null};
  },
  async insertEntriesBatch(rows){
   batchCallCount+=1;
   if(failBatchCallNumber!==null&&batchCallCount===failBatchCallNumber){
    return {error:'Simulated transient DB timeout on entry batch'};
   }
   for(const r of rows){
    entries.push({
     id:r.id,
     quote_component_id:r.quote_component_id,
     raw_value:r.raw_value,
     value_after_waste:r.value_after_waste,
     sort_order:r.sort_order,
     entry_inputs:r.entry_inputs,
    });
   }
   return {error:null};
  },
 };

 return {
  ports,
  components,
  entries,
  setFailBatchCallNumber(n:number|null){failBatchCallNumber=n;},
  resetBatchCallCount(){batchCallCount=0;},
 };
}

function makeRoofWithManyGutterEdges(edgeCount:number):CanonicalRoof{
 const edges=Array.from({length:edgeCount},(_,i)=>{
  // Non-terminating / 5-decimal lengths force 4-decimal rounding reconciliation.
  const len=1.23456+(i%7)*0.11111;
  return {
   id:`e-${i+1}`,
   kind:'eave-candidate' as const,
   projected:len,
   physical:len,
   faces:['f-1'],
  };
 });
 const totalGutter=edges.reduce((n,e)=>n+e.physical,0);
 return {
  source:'pdf',
  sourceHash,
  inputFingerprint,
  locator:'Page 14',
  unit:'m',
  faces:[
   {id:'f-1',projected:120,gross:130.5,net:130.5,pitch:22.5,sourceRefs:['Page 14: f-1']},
  ],
  edges,
  openings:[],
  quantities:[
   {id:'covering',label:'Roof covering',unit:'m2',basis:'gross-surface',value:130.5,features:['f-1'],note:'Measured roof surface'},
   {id:'gutter',label:'Spouting / gutter',unit:'m',basis:'physical-length',value:totalGutter,features:edges.map(e=>e.id),note:'Measured eaves'},
  ],
  checks:[],
  notes:[],
 } as unknown as CanonicalRoof;
}

// ============================================================================
// Scenario 1: Open Digital Takeoff first on a fully priced job, then complete
// the transfer — priced lines arrive once with intact rates, and legacy drafts
// with untouched placeholders recover cleanly without overwriting user edits.
// ============================================================================

test('Scenario 1: Takeoff-first leaves draft clean for priced completion, recovers untouched legacy placeholders, and protects user edits',async()=>{
 // 1a. Opening Digital Takeoff before transfer inserts zero components -> Finish Transfer stays enabled.
 const afterTakeoffOpen=classifyLinkedWorkspaceState([],new Set());
 assert.equal(afterTakeoffOpen.componentCount,0);
 assert.equal(afterTakeoffOpen.pricedTransferComplete,false);
 assert.equal(afterTakeoffOpen.userEditedComponentCount,0);

 // Prepare draft on an empty Takeoff-first quote succeeds immediately.
 const emptyStatus=await prepareDraftForPricedHandoff(quoteId,{
  readComponents:async()=>[],
  readEntriesForComponents:async()=>[],
  countRoofAreas:async()=>0,
  hasImportedLines:async()=>false,
  deleteUnpricedPlaceholderComponents:async()=>{throw Error('should not delete');},
 });
 assert.equal(emptyStatus,'ready');

 // Simulate priced lines arriving once with intact material & labour rates.
 const importLineId=randomUUID();
 const pricedComponentId=randomUUID();
 const pricedComponents:QuoteComponentSnapshot[]=[
  {
   id:pricedComponentId,
   quote_id:quoteId,
   component_library_id:randomUUID(),
   name:'Colorsteel 5 Rib .40',
   material_rate:38.5,
   labour_rate:24.0,
   final_quantity:130.5,
   is_customer_visible:true,
   measurement_import_line_id:importLineId,
   calc_audit:{sourceMeasurementVersion:1},
  },
 ];
 const afterPricedTransfer=classifyLinkedWorkspaceState(pricedComponents,new Set([pricedComponentId]));
 assert.equal(afterPricedTransfer.pricedTransferComplete,true);
 assert.equal(afterPricedTransfer.importedLineCount,1);
 assert.equal(afterPricedTransfer.componentCount,1);
 assert.equal(pricedComponents[0].material_rate,38.5);
 assert.equal(pricedComponents[0].labour_rate,24.0);

 // Re-running prepareDraftForPricedHandoff on an already-imported draft is an idempotent no-op.
 const replayStatus=await prepareDraftForPricedHandoff(quoteId,{
  readComponents:async()=>pricedComponents,
  readEntriesForComponents:async()=>[],
  countRoofAreas:async()=>0,
  hasImportedLines:async()=>true,
  deleteUnpricedPlaceholderComponents:async()=>{throw Error('must not delete imported components');},
 });
 assert.equal(replayStatus,'already-imported');

 // 1b. Legacy draft created by old Takeoff-first behavior (only untouched $0 placeholders).
 const legacyCompId=randomUUID();
 const legacyPlaceholder:QuoteComponentSnapshot={
  id:legacyCompId,
  quote_id:quoteId,
  component_library_id:null,
  name:'Roof covering (Needs pricing)',
  material_rate:0,
  labour_rate:0,
  final_quantity:130.5,
  is_customer_visible:false,
  measurement_import_line_id:null,
  calc_audit:{intelligenceUnpriced:true,requirement:'covering',expectedTotal:130.5},
 };
 const legacyEntry:QuoteComponentEntrySnapshot={
  id:randomUUID(),
  quote_component_id:legacyCompId,
  raw_value:130.5,
  value_after_waste:130.5,
  sort_order:0,
  entry_inputs:{intelligenceUnpriced:true,note:'f-1'},
 };
 const legacyClass=classifyLinkedWorkspaceState([legacyPlaceholder],new Set());
 assert.equal(legacyClass.pricedTransferComplete,false);
 assert.equal(legacyClass.unpricedPlaceholderCount,1);
 assert.equal(legacyClass.userEditedComponentCount,0);

 const deletedIds:string[]=[];
 const clearedStatus=await prepareDraftForPricedHandoff(quoteId,{
  readComponents:async()=>[legacyPlaceholder],
  readEntriesForComponents:async()=>[legacyEntry],
  countRoofAreas:async()=>0,
  hasImportedLines:async()=>false,
  deleteUnpricedPlaceholderComponents:async(_qid,ids)=>{deletedIds.push(...ids);return {error:null};},
 });
 assert.equal(clearedStatus,'cleared-legacy-placeholders');
 assert.deepEqual(deletedIds,[legacyCompId]);

 // 1c. Draft where the user edited a placeholder (gave it a rate or renamed it) must NEVER be overwritten!
 const userEditedPlaceholder:QuoteComponentSnapshot={
  ...legacyPlaceholder,
  material_rate:42.0,
 };
 const editedClass=classifyLinkedWorkspaceState([userEditedPlaceholder],new Set());
 assert.equal(editedClass.pricedTransferComplete,false);
 assert.equal(editedClass.userEditedComponentCount,1);
 await assert.rejects(
  ()=>prepareDraftForPricedHandoff(quoteId,{
   readComponents:async()=>[userEditedPlaceholder],
   readEntriesForComponents:async()=>[legacyEntry],
   countRoofAreas:async()=>0,
   hasImportedLines:async()=>false,
   deleteUnpricedPlaceholderComponents:async()=>{throw Error('must not delete user-edited component');},
  }),
  /already contains edited components/i,
 );

 // 1d. Draft where the user drew a roof area in Digital Takeoff must NEVER be overwritten!
 await assert.rejects(
  ()=>prepareDraftForPricedHandoff(quoteId,{
   readComponents:async()=>[],
   readEntriesForComponents:async()=>[],
   countRoofAreas:async()=>1,
   hasImportedLines:async()=>false,
   deleteUnpricedPlaceholderComponents:async()=>{throw Error('must not delete');},
  }),
  /Digital Takeoff roof areas/i,
 );
});

// ============================================================================
// Scenario 2: Simulate drawing-copy / finaliser failure -> visible & retryable,
// and linked job deletion cannot delete Intelligence storage when the retained
// copy on the quote is missing/unverified OR when DB unlink fails.
// ============================================================================

test('Scenario 2: Drawing copy failure uses finaliser, is retryable, and protects linked deletion from removing sole drawing',async()=>{
 const harness=makeMemoryStorageHarness({failFinalise:true,customBillingEnforceFinalise:true});
 const pdfBytes=Buffer.from('%PDF-1.7 test roof plan');
 const pngBytes=Buffer.from('fake-png-bytes-page-14');

 // Attempt 1: finaliseUpload fails (e.g. custom billing hold failure).
 const failed=await retainWorkspaceDrawings({
  companyId,userId,quoteId,
  planSelection:{sourceKind:'pdf',sourceHash,page:14},
  sourcePdf:{name:'lot7.pdf',bytes:pdfBytes,hash:sourceHash},
  planImage:{name:'lot7-page-14.png',bytes:pngBytes,hash:imageHash,page:14,width:2400,height:1695},
 },harness.ports);

 assert.equal(failed.status,'failed');
 assert.equal(failed.retryable,true);
 assert.match(failed.error??'',/QCP07|reservation|finalis/i);
 assert.equal(harness.quoteFiles.length,0);
 assert.ok(harness.getStats().finaliseCalls>=1);

 // Linked job deletion MUST be blocked while quote has no verified copy, and storage MUST NOT be touched!
 let storageRemoved=false;
 let unlinkCalled=false;
 await assert.rejects(
  ()=>deleteIntelligenceJobSafely(
   {jobId,companyId,userId,hasSourceDrawing:true},
   {
    findLinkedWorkspace:async()=>({quoteId}),
    verifyDrawingRetention:async qid=>verifyQuoteDrawingRetention({companyId,quoteId:qid,sourceKind:'pdf',sourceHash,selectedPage:14},harness.ports),
    unlinkWorkspace:async()=>{unlinkCalled=true;return {error:null};},
    deleteJobRow:async()=>({error:null}),
    removeIntelligenceStorage:async()=>{storageRemoved=true;},
   },
  ),
  /drawing copy in its linked Job Space is missing or unverified/i,
 );
 assert.equal(storageRemoved,false,'Intelligence storage must remain intact when linked quote lacks verified drawing');
 assert.equal(unlinkCalled,false,'Must not attempt unlink when drawing retention is unverified');

 // Also verify metadata insert failure cleans up orphan storage object.
 harness.setFailFinalise(false);
 harness.setFailMetadataInsert(true);
 const metaFailed=await retainWorkspaceDrawings({
  companyId,userId,quoteId,
  planSelection:{sourceKind:'pdf',sourceHash,page:14},
  sourcePdf:{name:'lot7.pdf',bytes:pdfBytes,hash:sourceHash},
 },harness.ports);
 assert.equal(metaFailed.status,'failed');
 assert.equal(metaFailed.retryable,true);
 assert.equal(harness.objects.size,0,'Orphan storage object should be cleaned up on metadata failure');

 // Attempt 2 (retry): finaliseUpload and metadata insert succeed -> verified!
 harness.setFailMetadataInsert(false);
 const retried=await retainWorkspaceDrawings({
  companyId,userId,quoteId,
  planSelection:{sourceKind:'pdf',sourceHash,page:14},
  sourcePdf:{name:'lot7.pdf',bytes:pdfBytes,hash:sourceHash},
  planImage:{name:'lot7-page-14.png',bytes:pngBytes,hash:imageHash,page:14,width:2400,height:1695},
 },harness.ports);
 assert.equal(retried.status,'verified');
 assert.equal(retried.retryable,false);
 assert.equal(retried.sourcePdf.status,'verified');
 assert.equal(retried.planImage.status,'verified');
 assert.equal(harness.quoteFiles.length,2);

 // Even when drawing copy IS verified, if DB unlink fails (e.g. missing DELETE grant on intelligence_native_workspaces),
 // deletion must fail cleanly BEFORE wiping Intelligence storage!
 storageRemoved=false;
 await assert.rejects(
  ()=>deleteIntelligenceJobSafely(
   {jobId,companyId,userId,hasSourceDrawing:true},
   {
    findLinkedWorkspace:async()=>({quoteId}),
    verifyDrawingRetention:async qid=>verifyQuoteDrawingRetention({companyId,quoteId:qid,sourceKind:'pdf',sourceHash,selectedPage:14},harness.ports),
    unlinkWorkspace:async()=>({error:'permission denied for table intelligence_native_workspaces'}),
    deleteJobRow:async()=>({error:null}),
    removeIntelligenceStorage:async()=>{storageRemoved=true;},
   },
  ),
  /workspace-unlink database migration/i,
 );
 assert.equal(storageRemoved,false,'Must never delete storage if DB unlink fails');

 // Once unlink + job delete succeed, storage cleanup runs.
 const deleted=await deleteIntelligenceJobSafely(
  {jobId,companyId,userId,hasSourceDrawing:true},
  {
   findLinkedWorkspace:async()=>({quoteId}),
   verifyDrawingRetention:async qid=>verifyQuoteDrawingRetention({companyId,quoteId:qid,sourceKind:'pdf',sourceHash,selectedPage:14},harness.ports),
   unlinkWorkspace:async()=>({error:null}),
   deleteJobRow:async()=>({error:null}),
   removeIntelligenceStorage:async()=>{storageRemoved=true;},
  },
 );
 assert.equal(deleted.deletedJobId,jobId);
 assert.equal(storageRemoved,true);
});

// ============================================================================
// Scenario 3: Open linked Takeoff — selected plan page renders as a verified
// PNG (file_type='plan') preserving page + coordinate basis while the original
// PDF remains available from the quote (file_type='supporting').
// ============================================================================

test('Scenario 3: Selected PDF page is retained as PNG for Takeoff canvas with preserved page/coordinate basis while original PDF stays on quote',async()=>{
 const state:State={
  ...initialState('Lot 7 Roof Plan','Supply and install roofing'),
  source:{name:'Lot7-BC-Plans.pdf',bytes:4_200_000,hash:sourceHash},
  pdfNativePage:14,
  pdfEvidence:{
   document:{
    sourceHash,
    page:14,
    width:2383.94,
    height:1683.78,
    paths:[],
    texts:[],
   } as unknown as NonNullable<State['pdfEvidence']>['document'],
  },
 };

 const selection=resolveSelectedPlanSelection(state);
 assert.ok(selection);
 assert.equal(selection.sourceKind,'pdf');
 assert.equal(selection.page,14);
 assert.deepEqual(selection.coordinateBasis,{
  origin:'bottom-left',
  units:'pdf-pt',
  width:2383.94,
  height:1683.78,
  rotation:0,
 });

 // Context preserves selected page & coordinate basis cleanly through parseNativeWorkspaceContext.
 const packet:ReviewTaskPacket={
  version:1,jobId,revision:3,actorId:userId,sourceFingerprint:inputFingerprint,fingerprint:'d'.repeat(64),
  commercialAuthorized:false,counts:{held:0,needsReview:0,resolved:0},tasks:[],
 };
 const ctx=nativeWorkspaceContext({id:jobId,revision:3,state},packet,[{id:'pdf',kind:'pdf',name:'Lot7-BC-Plans.pdf',status:'prepared'}],[],selection);
 assert.deepEqual(parseNativeWorkspaceContext(ctx).planSelection,selection);

 const harness=makeMemoryStorageHarness({customBillingEnforceFinalise:true});
 const pdfBytes=Buffer.from('%PDF-1.7 multi-page plan set');

 // Step 1: Server retains original PDF as 'supporting' and reports planImage needs browser render.
 const step1=await retainWorkspaceDrawings({
  companyId,userId,quoteId,
  planSelection:selection,
  sourcePdf:{name:'Lot7-BC-Plans.pdf',bytes:pdfBytes,hash:sourceHash},
  planImage:null,
 },harness.ports);

 assert.equal(step1.status,'needs-plan-image');
 assert.equal(step1.selectedPage,14);
 assert.equal(step1.sourcePdf.status,'verified');
 assert.equal(step1.planImage.status,'needs-render');
 // Original PDF is stored as 'supporting' (NOT 'plan'), so Takeoff will never feed a raw PDF to new Image().
 assert.equal(harness.quoteFiles.length,1);
 assert.equal(harness.quoteFiles[0].file_type,'supporting');
 assert.equal(harness.quoteFiles[0].mime_type,'application/pdf');
 assert.match(harness.quoteFiles[0].description??'',/selected page 14/);

 // Step 2: Client renders page 14 PNG (2400x1695), uploads via signed URL, and commits through finaliser.
 const renderedPngPath=`${companyId}/${quoteId}/rendered-page-14.png`;
 const renderedPngBytes=Buffer.from('PNG-page-14-rendered-canvas');
 await harness.ports.uploadObject(renderedPngPath,renderedPngBytes,'image/png');
 const committed=await commitUploadedPlanImage({
  companyId,userId,quoteId,
  storagePath:renderedPngPath,
  fileName:'Lot7-BC-Plans-page-14.png',
  bytes:renderedPngBytes,
  width:2400,
  height:1695,
  planSelection:{...selection,imageHash,coordinateBasis:{...selection.coordinateBasis!,renderWidth:2400,renderHeight:1695}},
 },harness.ports);

 assert.equal(committed.status,'verified');
 assert.equal(committed.width,2400);
 assert.equal(committed.height,1695);

 // Verify Takeoff's exact query: earliest file_type='plan' is the PNG, while original PDF stays available as 'supporting'.
 const planRows=harness.quoteFiles.filter(f=>f.file_type==='plan');
 const supportingRows=harness.quoteFiles.filter(f=>f.file_type==='supporting');
 assert.equal(planRows.length,1);
 assert.equal(planRows[0].mime_type,'image/png');
 assert.ok(planRows[0].thumb_path,'Plan PNG should get a Job Spaces thumbnail');
 assert.match(planRows[0].description??'',/page 14/);
 assert.match(planRows[0].description??'',/basis pdf-pt 2384x1684 \(bottom-left, rot 0\)/);
 assert.match(planRows[0].description??'',/canvas 2400x1695 px/);
 assert.equal(supportingRows.length,1);
 assert.equal(supportingRows[0].mime_type,'application/pdf');

 // Verify full retention check now passes as 'verified'.
 const verified=await verifyQuoteDrawingRetention({
  companyId,quoteId,sourceKind:'pdf',sourceHash,selectedPage:14,coordinateBasis:selection.coordinateBasis,
 },harness.ports);
 assert.equal(verified.status,'verified');
 assert.equal(verified.planImage.status,'verified');
 assert.equal(verified.sourcePdf.status,'verified');

 // Also verify legacy repair: a prior handoff that put the raw PDF into file_type='plan' is reclassified to 'supporting'.
 const legacyHarness=makeMemoryStorageHarness({customBillingEnforceFinalise:true});
 const legacyPdfPath=`${companyId}/${quoteId}/intelligence-plan-${sourceHash.slice(0,16)}.pdf`;
 await legacyHarness.ports.uploadObject(legacyPdfPath,pdfBytes,'application/pdf');
 await legacyHarness.ports.finaliseUpload({companyId,bucket:'QUOTE-DOCUMENTS',storagePath:legacyPdfPath});
 await legacyHarness.ports.insertQuoteFile({
  company_id:companyId,quote_id:quoteId,file_name:'Lot7-BC-Plans.pdf',file_size:pdfBytes.length,
  file_type:'plan',mime_type:'application/pdf',storage_path:legacyPdfPath,uploaded_by:userId,
  description:'Copied from QuoteCore+ Intelligence source drawing',
 });
 const repaired=await retainWorkspaceDrawings({
  companyId,userId,quoteId,
  planSelection:selection,
  sourcePdf:{name:'Lot7-BC-Plans.pdf',bytes:pdfBytes,hash:sourceHash},
  planImage:{name:'Lot7-BC-Plans-page-14.png',bytes:renderedPngBytes,hash:imageHash,page:14,width:2400,height:1695},
 },legacyHarness.ports);
 assert.equal(repaired.status,'verified');
 const repairedPlans=legacyHarness.quoteFiles.filter(f=>f.file_type==='plan');
 const repairedSupporting=legacyHarness.quoteFiles.filter(f=>f.file_type==='supporting');
 assert.equal(repairedPlans.length,1);
 assert.equal(repairedPlans[0].mime_type,'image/png');
 assert.equal(repairedSupporting.length,1);
 assert.equal(repairedSupporting[0].mime_type,'application/pdf');
 assert.equal(repairedSupporting[0].storage_path,legacyPdfPath);

 // Confirm workspaceResult carries drawingRetention & takeoffHref cleanly.
 const res=workspaceResult('owner-workspace',quoteId,ctx,false,undefined,0,verified);
 assert.equal(res.takeoffHref,`/owner-workspace/quotes/${quoteId}/takeoff`);
 assert.equal(res.drawingRetention?.status,'verified');
});

// ============================================================================
// Scenario 4: Simulate measurement-entry failure & retry + test >200 entries
// (260 entries) verifying persisted detail reconciles exactly to total, with
// zero duplicates and zero overwritten user edits.
// ============================================================================

test('Scenario 4: >200 unpriced entries (260) reconcile exactly to total and resume safely after batch failure without duplicates or overwriting user edits',async()=>{
 const roof=makeRoofWithManyGutterEdges(260);
 const state=initialState('Large Commercial Roof','Supply and install roofing and guttering');
 const exactGutterTotal=roof.edges.reduce((n,e)=>n+(e.physical??0),0);

 // Build reconciled plans (covering/underlay/fascia/labour are already priced; gutter is unpriced with 260 entries).
 const pricedReqs=new Set(['covering','underlay','fascia','labour','fixings']);
 const plans=buildReconciledUnpricedPlans(roof,state,pricedReqs);
 assert.equal(plans.length,1);
 assert.equal(plans[0].requirement,'gutter');
 assert.equal(plans[0].entries.length,260,'Must retain ALL 260 entries (no silent 200-entry truncation)');
 const planEntrySum=sumStoredMeasurements(plans[0].entries.map(e=>e.valueAfterWaste));
 assert.equal(planEntrySum,plans[0].finalQuantity,'Reconciled entry sum must equal finalQuantity exactly');
 assert.equal(plans[0].finalQuantity,storageNumber(exactGutterTotal),'finalQuantity must match 4-decimal exact total');

 // Simulate failure on batch #2 (entries 0..199 succeed, entries 200..259 fail).
 const store=makeMemoryComponentStore();
 store.setFailBatchCallNumber(2);

 const attempt1=await syncUnpricedMeasuredComponentsWithPorts({
  quoteId,
  job:{id:jobId,revision:2,state},
  roof,
  pricedRequirements:pricedReqs,
 },store.ports);

 assert.equal(attempt1.failed.length,1,'Partial entry failure must be reported, never swallowed');
 assert.equal(attempt1.verified,0,'Incomplete component must NOT be counted as verified');
 assert.equal(attempt1.added,0,'Incomplete component must NOT be counted as added');
 assert.equal(store.components.length,1);
 assert.equal(store.entries.length,200,'First batch landed; second batch failed');

 // Attempt 2 (retry): clear failure -> resumes ONLY the 60 missing entries!
 store.setFailBatchCallNumber(null);
 store.resetBatchCallCount();

 const attempt2=await syncUnpricedMeasuredComponentsWithPorts({
  quoteId,
  job:{id:jobId,revision:2,state},
  roof,
  pricedRequirements:pricedReqs,
 },store.ports);

 assert.equal(attempt2.failed.length,0);
 assert.equal(attempt2.verified,1);
 assert.equal(attempt2.added,1);
 assert.equal(store.components.length,1,'Retry must not duplicate the component row');
 assert.equal(store.entries.length,260,'Retry must complete all 260 entries');

 const sortOrders=new Set(store.entries.map(e=>e.sort_order));
 assert.equal(sortOrders.size,260,'Every sort_order 0..259 must appear exactly once (no duplicates)');
 const persistedSum=sumStoredMeasurements(store.entries.map(e=>storageNumber(Number(e.value_after_waste))));
 assert.equal(persistedSum,Number(store.components[0].final_quantity),'Persisted detail must sum exactly to transferred total');
 assert.equal(persistedSum,storageNumber(exactGutterTotal));

 // Attempt 3 (idempotent retry): adds 0 rows, duplicates 0 rows.
 const attempt3=await syncUnpricedMeasuredComponentsWithPorts({
  quoteId,
  job:{id:jobId,revision:2,state},
  roof,
  pricedRequirements:pricedReqs,
 },store.ports);
 assert.equal(attempt3.failed.length,0);
 assert.equal(attempt3.verified,1);
 assert.equal(attempt3.added,0);
 assert.equal(store.entries.length,260);

 // Attempt 4: User edits the component in Job Space (e.g. sets a rate & renames it).
 // A subsequent retry MUST skip it and NEVER overwrite the user's edit!
 store.components[0].name='Custom Quad Spouting';
 store.components[0].material_rate=18.5;
 const attempt4=await syncUnpricedMeasuredComponentsWithPorts({
  quoteId,
  job:{id:jobId,revision:2,state},
  roof,
  pricedRequirements:pricedReqs,
 },store.ports);
 assert.equal(attempt4.failed.length,0);
 assert.equal(attempt4.skippedUserEdited,1);
 assert.equal(store.components[0].name,'Custom Quad Spouting');
 assert.equal(store.components[0].material_rate,18.5);
});
