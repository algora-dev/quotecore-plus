/** Actual bundled PDF.js worker oracle. Test-only copy exposes its existing
 * MessageHandler for transport; no parser code replaced or production worker edited.
 * Public SDK/browser render is a separate integration gate. */
import assert from 'node:assert/strict';
import {readFileSync,writeFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {createRequire} from 'node:module';
import {MessageChannel} from 'node:worker_threads';
import {pathToFileURL} from 'node:url';
import path from 'node:path';
const [compiled,fixtureDir,workerPath]=process.argv.slice(2);const require=createRequire(import.meta.url);
const {readPdfPageVectors,bindPdfCapture}=require(path.resolve(compiled,'pdfPlanVectors.js'));
const {extractPlanReferences}=require(path.resolve(compiled,'planEvidence.js'));
const {assessCalibrationRecovery}=require(path.resolve(compiled,'calibrationRecovery.js'));
const {encodeCalibrationMetadata}=require(path.resolve(compiled,'calibrationCodec.js'));
const {bindPdfBoundaryEvidence}=require(path.resolve(compiled,'pdfBoundaryEvidence.js'));
const {compareGeometryCoverage}=require(path.resolve(compiled,'geometryCompleteness.js'));
const {measureCurrentGeometry}=require(path.resolve(compiled,'headlessMeasurement.js'));
const version='6.3.289',source=readFileSync(workerPath,'utf8');assert.ok(source.includes(`pdfjsVersion = ${version}`));
const copy=path.resolve(fixtureDir,'worker-test.mjs');writeFileSync(copy,source+'\nexport {MessageHandler};\n');
// Node 22.16 lacks these newer JS built-ins; equivalent test-only shims.
Promise.try??=((fn,...args)=>new Promise(resolve=>resolve(fn(...args))));
Uint8Array.prototype.toHex??=function(){return Buffer.from(this).toString('hex')};
const {WorkerMessageHandler,MessageHandler}=await import(pathToFileURL(copy).href);
const {port1,port2}=new MessageChannel();WorkerMessageHandler.initializeFromPort(port2);
const main=new MessageHandler('main','worker',port1);main.on('ready',()=>{});main.on('test',()=>{});port1.start();port2.start();
const data=readFileSync(path.join(fixtureDir,'plans.pdf')),documentHash=createHash('sha256').update(data).digest('hex');
const name=await main.sendWithPromise('GetDocRequest',{docId:'fixture',apiVersion:version,data:new Uint8Array(data),evaluatorOptions:{ignoreErrors:false,isOffscreenCanvasSupported:false,isImageDecoderSupported:false,useSystemFonts:true,disableFontFace:true,useWasm:false}});
const h=new MessageHandler('fixture',name,port1);const ready=new Promise((resolve,reject)=>{h.on('GetDoc',resolve);h.on('DocException',reject)});
for(const a of ['DataLoaded','DocProgress','commonobj','obj','StartRenderPage'])h.on(a,()=>{});h.on('FetchBinaryData',()=>{throw Error('External binary fetch forbidden in fixture')});h.send('Ready',null);
const cases=JSON.parse(readFileSync(path.join(fixtureDir,'expected.json'),'utf8'));assert.equal((await ready).pdfInfo.numPages,cases.length);
const stream=async(action,index)=>{const reader=h.sendWithStream(action,{pageId:index,pageIndex:index,intent:2,cacheKey:`fixture-${index}`,includeMarkedContent:true,disableNormalization:false}).getReader();const result=[];for(;;){const {done,value}=await reader.read();if(done)return result;result.push(value);}};
let valid=0,extensions=0,held=0,maxDelta=0,maxAreaDelta=0,segmentChecks=0;const reasons={};const started=performance.now();
try{for(const f of cases){
 const pg=await h.sendWithPromise('GetPage',{pageIndex:f.index});assert.equal(pg.rotate,f.rotation);assert.equal(pg.userUnit,1);
 const [x0,y0,x1,y1]=pg.view,s=f.scale;const w=(x1-x0)*s,hg=(y1-y0)*s;
 // Independent viewport math from page metadata. Browser uses getViewport directly.
 const t={0:[s,0,0,-s,-x0*s,y1*s],90:[0,s,s,0,-y0*s,-x0*s],180:[-s,0,0,s,x1*s,-y0*s],270:[0,-s,-s,0,y1*s,x1*s]}[pg.rotate];
 const viewport={width:pg.rotate%180?hg:w,height:pg.rotate%180?w:hg,transform:t};assert.equal(Math.ceil(viewport.width),f.width);assert.equal(Math.ceil(viewport.height),f.height);
 const page={pageNumber:f.index+1,getOperatorList:async()=>{const chunks=await stream('GetOperatorList',f.index);assert.equal(chunks.at(-1).lastChunk,true);return {fnArray:chunks.flatMap(c=>c.fnArray),argsArray:chunks.flatMap(c=>c.argsArray)};},getTextContent:async()=>({items:(await stream('GetTextContent',f.index)).flatMap(c=>c.items)})};
 // Worker transport test is not a browser PNG capture. Use synthetic raster hash
 // only to exercise the pure binding contract, never claim actual raster parity.
 const vectors=await readPdfPageVectors(version,page,viewport);
 const rasterSha256='a'.repeat(64),expected={identity:{documentHash,pageIndex:f.index,pageId:`p${f.index}`,imageRevision:'fixture-only',viewId:'main'},sourceWidth:f.width,sourceHeight:f.height,view:{x:0,y:0,width:f.width,height:f.height}};
 const bound=bindPdfCapture({documentHash,rasterSha256,pageIndex:f.index,viewport,vectors},expected,rasterSha256);
 const extraction=bound.state==='bound'?extractPlanReferences(expected,bound.evidence):bound;
 const result=assessCalibrationRecovery(extraction,{maxLinearErrorPct:2,maxAreaErrorPct:4,endpointErrorPx:0.5,distanceErrorPct:0.1,workingUnit:'meters'});
 if(!['valid','extension'].includes(f.kind)){assert.equal(result.state,'held',JSON.stringify({f,vectors,result}));const expectedReason={conflict:'inconsistent_scale_intervals',missing_marks:'insufficient_references',ambiguous:'ambiguous_dimension_associations',clip:'unsupported_graphics_operator:29',fill:'unsupported_colour_or_visibility',hidden:'unsupported_text_visibility',dash:'unsupported_dashed_geometry',curve:'unsupported_curved_or_unknown_path',raster:'unsupported_graphics_operator:85',optional:'optional_content_visibility_unresolved',form:'unsupported_graphics_operator:74',annotation:'unsupported_graphics_operator:80'}[f.kind];assert.equal(result.reason,expectedReason);reasons[f.kind]=result.reason;held++;continue;}
 assert.equal(vectors.state,'extracted',JSON.stringify({f,vectors}));assert.equal(vectors.segments.length,f.lines.length);assert.equal(vectors.closedStrokes.length,f.kind==='extension'?2:1);
 const unmatched=vectors.segments.slice();const dist=(a,b)=>Math.hypot(a.x-b[0],a.y-b[1]);
 for(const [a,b] of f.lines){const errors=unmatched.map(s=>Math.min(Math.max(dist(s.p1,a),dist(s.p2,b)),Math.max(dist(s.p1,b),dist(s.p2,a))));const min=Math.min(...errors);assert.ok(min<0.001,JSON.stringify({f,min,segments:vectors.segments}));maxDelta=Math.max(maxDelta,min);unmatched.splice(errors.indexOf(min),1);segmentChecks++;}
 assert.equal(result.state,'candidate',JSON.stringify({f,result,extraction}));assert.ok(Math.abs(result.scale-f.expectedScale)<1e-7);
 const accepted=extraction.references.filter(r=>result.referenceIds.includes(r.id)).map(r=>({...r,source:'manual',candidateId:null,referenceId:null,candidateRevision:null,originalLabelText:r.label,valueCorrected:false}));
 const sceneScale=extraction.scene.sourceToScene[0];const m=measureCurrentGeometry({imageRevision:expected.identity.imageRevision,calibrationMetadata:encodeCalibrationMetadata({accepted,workingUnit:'meters',imageRevision:expected.identity.imageRevision}),type:'area',points:vectors.closedStrokes[0].segmentIds.map(id=>vectors.segments.find(s=>s.id===id).p1).map(({x,y})=>({x:x*sceneScale,y:y*sceneScale})),scene:{width:extraction.scene.sceneWidth,height:extraction.scene.sceneHeight}});
 assert.equal(m.state,'candidate');assert.ok(Math.abs(m.value-50)<0.0001);maxAreaDelta=Math.max(maxAreaDelta,Math.abs(m.value-50));
 if(f.kind==='extension'){
  // Fixture roles independently known from drawing construction, not inferred by the parser.
  const frame={quoteId:'fixture',viewId:'main',rasterSha256,calibrationRevision:'c',scanRevision:'s',geometryEvidenceRevision:'g',scene:extraction.scene};
  const selection=vectors.closedStrokes.map((r,i)=>({id:`roof${i}`,role:'roof',segmentIds:r.segmentIds}));
  const ref=bindPdfBoundaryEvidence(frame,expected,{documentHash,rasterSha256,pageIndex:f.index,viewport,vectors},selection);assert.equal(ref.state,'candidate');
  const scan=[{id:'main',kind:'outline',label:'main',issues:[],points:vectors.closedStrokes[0].segmentIds.map(id=>vectors.segments.find(s=>s.id===id).p1)}];
  const comparison=compareGeometryCoverage(frame,scan,ref.evidence);assert.equal(comparison.state,'compared');assert.equal(comparison.status,'discrepancies');
  const missingM2=comparison.metrics.missingPx2*(sceneScale*result.scale)**2;assert.ok(Math.abs(missingM2-10)<0.0001);extensions++;
 }else valid++;
 }
 console.log(JSON.stringify({valid,extensions,held,segmentChecks,maxDeltaPx:maxDelta,maxAreaDeltaM2:maxAreaDelta,elapsedMs:performance.now()-started,reasons},null,2));
}finally{await h.sendWithPromise('Terminate',null);port1.close();port2.close();}
