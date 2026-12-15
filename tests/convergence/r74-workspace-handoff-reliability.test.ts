import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash,randomUUID} from 'node:crypto';
import {initialState,type State} from '../../app/lib/intelligence/owner-pilot/core';
import {nativeWorkspaceContext,parseNativeWorkspaceContext,workspaceResult} from '../../app/lib/intelligence/owner-pilot/native-workspace';
import {
 buildReconciledUnpricedPlans,
 classifyLinkedWorkspaceState,
 deleteIntelligenceJobSafely,
 existingVerifiedPlan,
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
const fileHash=(value:Buffer)=>createHash('sha256').update(value).digest('hex');
const pdfBytes=Buffer.from('%PDF-1.7 test roof plan');
const pngBytes=Buffer.from('fake-png-bytes-page-14');
const sourceHash=fileHash(pdfBytes);
const imageHash=fileHash(pngBytes);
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
   if(objects.has(storagePath))return {error:'Object already exists'};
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
   return {exists:true,size:obj.bytes.length,mime:obj.mime,hash:fileHash(obj.bytes)};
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
   if(components.some(c=>c.id===row.id))return {error:'Duplicate component key'};
   components.push({...row,measurement_import_line_id:null});
   return {error:null};
  },
  async insertEntriesBatch(rows){
   batchCallCount+=1;
   if(failBatchCallNumber!==null&&batchCallCount===failBatchCallNumber){
    return {error:'Simulated transient DB timeout on entry batch'};
   }
   if(rows.some(row=>entries.some(e=>e.id===row.id)))return {error:'Duplicate entry key'};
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
// Scenario 1. A receipt must match every imported component. Existing native
// edits and legacy placeholders always require manual review.
test('Takeoff-first, partial imports and legacy placeholders preserve manual work',()=>{
 const empty=classifyLinkedWorkspaceState([],new Set(),0);
 assert.equal(empty.pricedTransferComplete,false);
 const priced:QuoteComponentSnapshot={
  id:randomUUID(),quote_id:quoteId,component_library_id:randomUUID(),name:'Roof covering',
  material_rate:38.5,labour_rate:24,final_quantity:130.5,is_customer_visible:true,
  measurement_import_line_id:randomUUID(),calc_audit:{sourceMeasurementVersion:1},
 };
 const ids=new Set([priced.id]);
 assert.equal(classifyLinkedWorkspaceState([priced],ids,1).pricedTransferComplete,true);
 assert.equal(classifyLinkedWorkspaceState([priced],ids,2).pricedTransferComplete,false);
 assert.equal(classifyLinkedWorkspaceState([priced],new Set(),1).pricedTransferComplete,false);
 const edited={...priced,id:randomUUID(),measurement_import_line_id:null,component_library_id:null,
  name:'Edited quantity (Needs pricing)',final_quantity:87,material_rate:0,labour_rate:0,
  is_customer_visible:false,calc_audit:{intelligenceUnpriced:true,requirement:'covering'}};
 assert.equal(classifyLinkedWorkspaceState([edited],new Set(),0).userEditedComponentCount,1);
 assert.equal(edited.final_quantity,87);
});

// ============================================================================
// Scenario 2: Simulate drawing-copy / finaliser failure -> visible & retryable,
// and linked job deletion cannot delete Intelligence storage when the retained
// copy on the quote is missing/unverified OR when DB unlink fails.
// ============================================================================

test('Scenario 2: Drawing copy failure uses finaliser, is retryable, and protects linked deletion from removing sole drawing',async()=>{
 const harness=makeMemoryStorageHarness({failFinalise:true,customBillingEnforceFinalise:true});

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

 const deletion={jobId,companyId,userId,revision:2};
 let storageRemoved=false;
 const ports={
  findLinkedWorkspace:async()=>({quoteId}),
  deleteJobRow:async()=>{throw Error('linked job must remain intact');},
  removeIntelligenceStorage:async()=>{storageRemoved=true;},
 };
 await assert.rejects(()=>deleteIntelligenceJobSafely(deletion,ports),/Archive/);
 assert.equal(storageRemoved,false);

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

 // Linked jobs are always retained until atomic unlink is approved.
 await assert.rejects(()=>deleteIntelligenceJobSafely(deletion,ports),/Archive/);
 await assert.rejects(()=>deleteIntelligenceJobSafely(deletion,{...ports,findLinkedWorkspace:async()=>({quoteId:null})}),/Archive/);
 const unlinked={...ports,findLinkedWorkspace:async()=>null,deleteJobRow:async()=>({deleted:false})};
 await assert.rejects(()=>deleteIntelligenceJobSafely(deletion,unlinked),/changed/);
 assert.equal(storageRemoved,false);
 const deleted=await deleteIntelligenceJobSafely(deletion,{...unlinked,deleteJobRow:async()=>({deleted:true})});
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

 // The verified browser rendering is retained through the same server path.
 const renderedPngBytes=pngBytes;
 const committed=await retainWorkspaceDrawings({
  companyId,userId,quoteId,planSelection:{...selection,imageHash},
  planImage:{name:'roof-page-14.png',bytes:renderedPngBytes,hash:imageHash,page:14,width:2400,height:1695},
 },harness.ports);
 assert.equal(committed.status,'verified');
 assert.equal(committed.planImage.width,2400);
 assert.equal(committed.planImage.height,1695);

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
 assert.equal(attempt4.failed.length,1);
 assert.equal(attempt4.skippedUserEdited,1);
 assert.equal(store.components[0].name,'Custom Quad Spouting');
 assert.equal(store.components[0].material_rate,18.5);
});

test('Unrelated drawings and earlier pages cannot satisfy a retention check',async()=>{
 const h=makeMemoryStorageHarness();
 const identity={companyId,quoteId,sourceKind:'pdf' as const,sourceHash,selectedPage:14};
 const manualPath=`${companyId}/${quoteId}/manual-plan.pdf`;
 h.objects.set(manualPath,{mime:'application/pdf',bytes:pdfBytes});
 h.quoteFiles.push({
  id:randomUUID(),quote_id:quoteId,company_id:companyId,file_type:'plan',
  file_name:'manual-plan.pdf',file_size:pdfBytes.length,mime_type:'application/pdf',storage_path:manualPath,
 });
 const manual=await verifyQuoteDrawingRetention(identity,h.ports);
 assert.equal(manual.sourcePdf.status,'failed');
 const first=await retainWorkspaceDrawings({
  companyId,userId,quoteId,planSelection:{sourceKind:'pdf',sourceHash,page:1},
  sourcePdf:{name:'roof.pdf',bytes:pdfBytes,hash:sourceHash},
  planImage:{name:'page1.png',bytes:pngBytes,hash:imageHash,page:1},
 },h.ports);
 assert.equal(first.status,'verified');
 assert.equal(h.quoteFiles[0].file_type,'plan');
 assert.equal(h.quoteFiles[0].description,undefined);
 const next=await verifyQuoteDrawingRetention(identity,h.ports);
 assert.equal(next.status,'needs-plan-image');
 assert.equal(next.planImage.fileId,undefined);
 const different=await verifyQuoteDrawingRetention({...identity,sourceHash:'d'.repeat(64)},h.ports);
 assert.equal(different.sourcePdf.status,'failed');
 const object=h.objects.get(first.sourcePdf.storagePath!)!;
 object.bytes=Buffer.alloc(object.bytes.length);
 assert.equal((await verifyQuoteDrawingRetention({...identity,selectedPage:1},h.ports)).sourcePdf.status,'failed');
});

test('Upload preflight skips the source PDF unless the selected image was already retained',async()=>{
 const h=makeMemoryStorageHarness();
 const identity={companyId,quoteId,sourceKind:'pdf' as const,sourceHash,selectedPage:14};
 const planSelection={sourceKind:'pdf' as const,sourceHash,page:14};
 const original=await retainWorkspaceDrawings({
  companyId,userId,quoteId,planSelection,sourcePdf:{name:'roof.pdf',bytes:pdfBytes,hash:sourceHash},
 },h.ports);
 const downloads:string[]=[];
 const ports={...h.ports,verifyStorageObject:async (path:string)=>{
  downloads.push(path);
  return h.ports.verifyStorageObject(path);
 }};
 assert.equal(await existingVerifiedPlan(identity,ports),undefined);
 assert.deepEqual(downloads,[]);
 const rendered=await retainWorkspaceDrawings({
  companyId,userId,quoteId,planSelection,planImage:{name:'p14.png',bytes:pngBytes,hash:imageHash,page:14},
 },h.ports);
 const retained=await existingVerifiedPlan(identity,ports);
 assert.equal(retained?.status,'verified');
 assert.equal(retained?.planImage.fileId,rendered.planImage.fileId);
 assert.deepEqual(downloads,[rendered.planImage.storagePath,original.sourcePdf.storagePath]);
});

test('Concurrent retries converge on one component and one entry per physical measurement',async()=>{
 const store=makeMemoryComponentStore();
 const job={id:jobId,revision:2,state:initialState('Gutter','Gutter')};
 const input={quoteId,job,roof:makeRoofWithManyGutterEdges(2),pricedRequirements:new Set(['covering','underlay','fascia','labour','fixings'])};
 const results=await Promise.all([1,2].map(()=>syncUnpricedMeasuredComponentsWithPorts(input,store.ports)));
 assert.deepEqual(results.map(result=>result.verified),[1,1]);
 assert.equal(store.components.length,1);
 assert.equal(store.entries.length,2);
 assert.equal(new Set(store.entries.map(e=>e.id)).size,2);
});

test('A manually removed entry is never silently reinserted by a retry',async()=>{
 const store=makeMemoryComponentStore();
 const job={id:jobId,revision:2,state:initialState('Gutter','Gutter')};
 const input={quoteId,job,roof:makeRoofWithManyGutterEdges(201),pricedRequirements:new Set(['covering','underlay','fascia','labour','fixings'])};
 assert.equal((await syncUnpricedMeasuredComponentsWithPorts(input,store.ports)).verified,1);
 store.entries.splice(4,1);
 const saved=store.entries.map(entry=>entry.id);
 for(const verifyOnly of [true,false]){
  const result=await syncUnpricedMeasuredComponentsWithPorts(input,store.ports,verifyOnly);
  assert.equal(result.verified,0);
  assert.equal(result.skippedUserEdited,1);
  assert.deepEqual(store.entries.map(entry=>entry.id),saved);
 }
});

test('A changed source, revision or parent total cannot complete an earlier partial snapshot',async()=>{
 const store=makeMemoryComponentStore();
 const job={id:jobId,revision:2,state:initialState('Gutter','Gutter')};
 const input={quoteId,job,roof:makeRoofWithManyGutterEdges(260),pricedRequirements:new Set(['covering','underlay','fascia','labour','fixings'])};
 store.setFailBatchCallNumber(2);
 assert.equal((await syncUnpricedMeasuredComponentsWithPorts(input,store.ports)).failed.length,1);
 store.setFailBatchCallNumber(null);
 const pending=await syncUnpricedMeasuredComponentsWithPorts(input,store.ports,true);
 assert.equal(pending.failed.length,1);
 assert.equal(store.entries.length,200);
 const revised=await syncUnpricedMeasuredComponentsWithPorts({...input,job:{...job,revision:3}},store.ports);
 assert.equal(revised.verified,0);
 const changed=await syncUnpricedMeasuredComponentsWithPorts({...input,roof:{...input.roof,inputFingerprint:'d'.repeat(64)}},store.ports);
 assert.equal(changed.failed.length,1);
 assert.equal(store.entries.length,200);
 store.components[0].final_quantity=87;
 const tampered=await syncUnpricedMeasuredComponentsWithPorts(input,store.ports);
 assert.equal(tampered.failed.length,1);
 assert.equal(store.components[0].final_quantity,87);
 assert.equal(store.entries.length,200);
});
