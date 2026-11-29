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
const {recoverMeasurement,recoveryEvidenceKey}=require(path.resolve(compiled,'measurementRecovery.js'));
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
const cases=JSON.parse(readFileSync(path.join(fixtureDir,'expected.json'),'utf8'));assert.equal((await ready).pdfInfo.numPages,cases.length*2);
const stream=async(action,index)=>{const reader=h.sendWithStream(action,{pageId:index,pageIndex:index,intent:2,cacheKey:`fixture-${index}`,includeMarkedContent:true,disableNormalization:false}).getReader();const result=[];for(;;){const {done,value}=await reader.read();if(done)return result;result.push(value);}};
const p=(x,y)=>({x,y});const close=(a,b,tol=1e-7)=>assert.ok(Number.isFinite(a)&&Math.abs(a-b)<tol,`${a} vs ${b}`);
let valid=0,held=0,quantityChecks=0,endpointChecks=0,maxQuantityError=0,maxEndpointError=0;const reasons={},examples=[];
try{for(const f of cases){
 const captures=[],registrations=[],sources=[];const sh=(ch)=>ch.repeat(64);
 for(const v of f.views){
  const pg=await h.sendWithPromise('GetPage',{pageIndex:v.index});assert.equal(pg.rotate,v.rotation);
  const [x0,y0,x1,y1]=pg.view,s=v.scale,w=(x1-x0)*s,hg=(y1-y0)*s;
  const t={0:[s,0,0,-s,-x0*s,y1*s],90:[0,s,s,0,-y0*s,-x0*s],180:[-s,0,0,s,x1*s,-y0*s],270:[0,-s,-s,0,y1*s,x1*s]}[pg.rotate];
  const viewport={width:pg.rotate%180?hg:w,height:pg.rotate%180?w:hg,transform:t};assert.equal(Math.ceil(viewport.width),v.width);assert.equal(Math.ceil(viewport.height),v.height);
  const page={pageNumber:v.index+1,getOperatorList:async()=>{const chunks=await stream('GetOperatorList',v.index);assert.equal(chunks.at(-1).lastChunk,true);return {fnArray:chunks.flatMap(c=>c.fnArray),argsArray:chunks.flatMap(c=>c.argsArray)};},getTextContent:async()=>({items:(await stream('GetTextContent',v.index)).flatMap(c=>c.items)})};
  const vectors=await readPdfPageVectors(version,page,viewport);assert.equal(vectors.state,'extracted',JSON.stringify({f,v,vectors}));
  const rasterSha256=sh(v.sourceId==='plan'?'a':'b'); // fixture identity, not rendered-raster proof
  const source={identity:{documentHash,pageIndex:v.index,pageId:`p${v.index}`,imageRevision:'fixture-raster',viewId:v.sourceId},sourceWidth:v.width,sourceHeight:v.height,view:{x:0,y:0,width:v.width,height:v.height}};
  // Independent fixture manifest contains raw text and known dimension positions.
  // Resolve parser-specific IDs only; missing labels deliberately receive an
  // expected sentinel ID so the inventory gate detects the omission.
  const zones=v.zones.map(z=>({...z,labels:v.dims.filter(d=>d.zone===z.id).flatMap((d,i)=>{
   const cx=(d.a[0]+d.b[0])/2,cy=(d.a[1]+d.b[1])/2;
   const spaced=d.parts?.join(" ");const raws=spaced&&vectors.labels.some(l=>l.text===spaced&&Math.hypot(l.center.x-cx,l.center.y-cy)<40)?[spaced]:d.parts??[d.raw];return raws.map((raw,j)=>{const matches=vectors.labels.filter(l=>l.text===raw&&Math.hypot(l.center.x-cx,l.center.y-cy)<40);assert.equal(matches.length,1,JSON.stringify({d,raw,labels:vectors.labels}));return {id:matches[0].id,raw};});
  })}));
  const unitNoteLabelId=vectors.labels.find(l=>l.text==='All dimensions in mm')?.id;
  if(v.sourceId==='plan')assert.ok(unitNoteLabelId);
  registrations.push({sourceId:v.sourceId,sourceRevision:'design-r1',source,rasterSha256,viewport,zones,unitNoteLabelId});
  captures.push({sourceId:v.sourceId,capture:{documentHash,rasterSha256,pageIndex:v.index,viewport,vectors}});
  sources.push({id:v.sourceId,documentHash,pageIndex:v.index,viewId:v.sourceId,revision:'design-r1',kind:v.sourceId});
 }
 const plan=f.views[0],geometry={revision:'fixture-r1',sources,planId:'plan',rasterSha256:sh('a'),sourceWidth:plan.width,sourceHeight:plan.height};
 const cite=(sourceId,raw)=>({sourceId,raw,locator:'fixture-reviewed-role'}),pc=raw=>cite('plan',raw),sc=raw=>cite('section',raw);
 const topology={...geometry,stations:plan.stations,footprints:[{id:'roof',points:[p('a','a'),p('c','a'),p('c','c'),p('a','c')],cite:pc('footprint')}],faces:[{id:'north',points:[p('a','a'),p('c','a'),p('c','b'),p('a','b')],cite:pc('north'),pitchDeg:f.expected.pitch1,pitchEvidence:sc('fixture pitch'),directionEvidence:pc('fall north'),downhill:{from:p('a','b'),to:p('a','a')}},{id:'south',points:[p('a','b'),p('c','b'),p('c','c'),p('a','c')],cite:pc('south'),pitchDeg:f.expected.pitch2,pitchEvidence:sc('fixture pitch'),directionEvidence:pc('fall south'),downhill:{from:p('a','b'),to:p('a','c')}}],heights:[{id:'eave',faceId:'north',at:p('a','a'),metres:3,cite:sc('fixture eave 3m')},{id:'eave2',faceId:'south',at:p('a','c'),metres:3,cite:sc('fixture eave 3m')}],openings:[],scope:{facesComplete:true,openingsComplete:true,cite:pc('fixture scope')},scaleSpreadLimitPct:2};
 const binding={geometry,topology,registrations},input={captures};
 const census={revision:geometry.revision,documents:[{hash:documentHash,pageCount:cases.length*2}],pages:Array.from({length:cases.length*2},(_,pageIndex)=>({hash:documentHash,pageIndex,disposition:sources.some(s=>s.pageIndex===pageIndex)?'drawing':'excluded',sourceIds:sources.filter(s=>s.pageIndex===pageIndex).map(s=>s.id),reviewRef:'independent-fixture-manifest'}))};
 const first=recoverMeasurement(binding,input,census);assert.equal(first.state,'held');assert.equal(first.options.length,1,JSON.stringify({f,first}));const o=first.options[0];assert.equal(o.joined,f.views[0].dims[0].raw);assert.ok(o.fragments.length===1||o.fragments.length===2);
 const rv={optionId:o.id,reviewRef:'fixture-reviewed-fragments',revision:o.revision,documentHash:o.documentHash,rasterSha256:o.rasterSha256,fragmentIds:o.fragments.map(x=>x.id),joined:o.joined,evidenceKey:recoveryEvidenceKey(o)};
 const result=recoverMeasurement(binding,input,census,[rv]);
 if(f.kind!=='valid'){assert.equal(result.state,'held',JSON.stringify(result));assert.equal(result.totals,null);held++;continue;}
 assert.equal(result.state,'candidate',JSON.stringify(result));assert.equal(result.quantityApproved,false);assert.equal(result.writeAuthorized,false);
 const pairs=[[result.totals.planM2,f.expected.plan],[result.totals.grossM2,f.expected.gross],[result.totals.netM2,f.expected.gross],[result.totals.edgeM.ridge,f.expected.ridge],[result.totals.edgeM.perimeter,f.expected.perimeter],[result.totals.openingCount,0]];
 for(const [a,b] of pairs){close(a,b);quantityChecks++;maxQuantityError=Math.max(maxQuantityError,Math.abs(a-b));}
 const missing={...census,pages:census.pages.slice(1)};assert.equal(recoverMeasurement(binding,input,missing,[rv]).totals,null);

 valid++;
}
if(process.argv[5])writeFileSync(process.argv[5],JSON.stringify(examples,null,2));
console.log(JSON.stringify({actualPdfPages:cases.length*2,valid,held,quantityChecks,maxQuantityError,missingCensusHeld:valid,fragmentChecks:cases.length},null,2));
}finally{await h.sendWithPromise('Terminate',null);port1.close();port2.close();}
