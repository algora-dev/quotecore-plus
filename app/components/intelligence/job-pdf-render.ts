/** Browser rendering through the existing bundled PDF.js worker. Page thumbnails
 * route work; full-resolution PNGs keep a distinct original PDF frame. Neither
 * path certifies a drawing scale. No document or worker is cached across calls. */
import type {PDFDocumentProxy} from 'pdfjs-dist';
import {boundedPdfScale} from '@/app/lib/takeoff/pdfPickerSession';
import {bestRoofPageHints,roofPageHint,type PdfPageHint} from '@/app/lib/takeoff/pdfPageHints';
import {MAX_PDF,MAX_PNG,type Plan} from '@/app/lib/intelligence/owner-pilot/core';
import {PDF_CONTACT_SHEET_BYTES,selectContactSheetPages} from '@/app/lib/intelligence/owner-pilot/pdf-page-selection';

export type JobPdfFrame=NonNullable<Plan['renderFrame']>;
export type JobPdfPage={blob:Blob;frame:JobPdfFrame;pageCount:number};
export type JobPdfContactSheet={blob:Blob;hash:string;width:number;height:number;pageCount:number;pages:number[];omittedPages:number;unreadablePages:number[]};
const cancelled=(signal:AbortSignal)=>{if(signal.aborted)throw Error('PDF preparation cancelled');};
const sha256=async(data:ArrayBuffer)=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',data)),b=>b.toString(16).padStart(2,'0')).join('');

async function withRetainedPdf<T>(link:string,sourceHash:string,signal:AbortSignal,run:(doc:PDFDocumentProxy)=>Promise<T>):Promise<T>{
 if(!/^[a-f0-9]{64}$/.test(sourceHash))throw Error('Retained PDF identity required');
 cancelled(signal);
 const response=await fetch(link,{cache:'no-store',signal});
 if(!response.ok)throw Error('Retained PDF is unavailable');
 const length=response.headers.get('content-length');if(length&&Number(length)>MAX_PDF)throw Error('Retained PDF exceeds the supported size');
 const data=await response.arrayBuffer();
 if(data.byteLength<5||data.byteLength>MAX_PDF||new TextDecoder().decode(new Uint8Array(data,0,5))!=='%PDF-')throw Error('Unsupported retained PDF');
 if(await sha256(data)!==sourceHash)throw Error('Retained PDF changed');
 cancelled(signal);
 const lib=await import('pdfjs-dist');cancelled(signal);
 const worker=new Worker(new URL('pdfjs-dist/build/pdf.worker.min.mjs',import.meta.url),{type:'module'});
 const prior=lib.GlobalWorkerOptions.workerPort;
 const task=(()=>{lib.GlobalWorkerOptions.workerPort=worker;try{return lib.getDocument({data});}finally{lib.GlobalWorkerOptions.workerPort=prior;}})();
 let disposed=false,passwordRequired=false;
 const dispose=()=>{if(disposed)return;disposed=true;void task.destroy().catch(()=>{});worker.terminate();};
 task.onPassword=()=>{passwordRequired=true;dispose();};
 signal.addEventListener('abort',dispose,{once:true});
 try{
  cancelled(signal);const doc=await task.promise;cancelled(signal);
  if(!Number.isSafeInteger(doc.numPages)||doc.numPages<1||doc.numPages>500)throw Error('Unsupported PDF page count');
  const value=await run(doc);cancelled(signal);return value;
 }catch(error){if(passwordRequired)throw Error('This PDF is password protected. Retain an unlocked copy to inspect its pages.');throw error;}
 finally{signal.removeEventListener('abort',dispose);dispose();}
}

function canvas2d(width:number,height:number){
 if(!Number.isSafeInteger(width)||!Number.isSafeInteger(height)||width<1||height<1||width*height>16000000)throw Error('PDF render frame is unsupported');
 const canvas=document.createElement('canvas');canvas.width=width;canvas.height=height;
 const ctx=canvas.getContext('2d');if(!ctx)throw Error('PDF rendering canvas is unavailable');
 ctx.fillStyle='#ffffff';ctx.fillRect(0,0,width,height);return {canvas,ctx};
}
async function png(canvas:HTMLCanvasElement,signal:AbortSignal){
 cancelled(signal);const blob=await new Promise<Blob>((resolve,reject)=>canvas.toBlob(value=>value?resolve(value):reject(Error('PDF PNG conversion failed')),'image/png'));cancelled(signal);return blob;
}

async function renderedPage(doc:PDFDocumentProxy,pageNumber:number,sourceHash:string,signal:AbortSignal,maxDimension:number,maxScale=4){
 cancelled(signal);
 if(!Number.isSafeInteger(pageNumber)||pageNumber<1||pageNumber>doc.numPages)throw Error('Select a current retained PDF page');
 const page=await doc.getPage(pageNumber);cancelled(signal);
 const base=page.getViewport({scale:1});
 if(!Number.isFinite(base.width)||!Number.isFinite(base.height)||base.width<1||base.height<1||base.width>20000||base.height>20000||![0,90,180,270].includes(page.rotate))throw Error('PDF page frame is unsupported');
 const scale=Math.min(boundedPdfScale(base.width,base.height,maxDimension,maxScale),maxDimension/Math.max(base.width,base.height));
 const viewport=page.getViewport({scale}),{canvas,ctx}=canvas2d(Math.ceil(viewport.width),Math.ceil(viewport.height));
 try{
  // Integer canvas dimensions still cover exactly the original viewport.
  await page.render({canvas,canvasContext:ctx,viewport,transform:[canvas.width/viewport.width,0,0,canvas.height/viewport.height,0,0]}).promise;
  cancelled(signal);
  return {canvas,frame:{sourceHash,page:pageNumber,width:base.width,height:base.height,rotation:page.rotate}};
 }catch(error){canvas.width=0;canvas.height=0;throw error;}
 finally{page.cleanup();}
}

/** Render a known page directly, without displaying the manual page picker. */
export async function renderJobPdfPage(link:string,sourceHash:string,page:number,signal:AbortSignal,maxDimension=3000):Promise<JobPdfPage>{
 if(!Number.isFinite(maxDimension)||maxDimension<200||maxDimension>3000)throw Error('Invalid PDF render dimension');
 return withRetainedPdf(link,sourceHash,signal,async doc=>{
  const result=await renderedPage(doc,page,sourceHash,signal,maxDimension);
  try{
   if(result.canvas.width<200||result.canvas.height<200)throw Error('PDF page is too narrow for the supported image frame');
   const blob=await png(result.canvas,signal);
   if(blob.size>MAX_PNG)throw Error('Rendered PDF page exceeds the supported PNG size');
   return {blob,frame:result.frame,pageCount:doc.numPages};
  }finally{result.canvas.width=0;result.canvas.height=0;}
 });
}

/** First inspect existing PDF text without a model request. Only the selected
 * bounded thumbnails are sent for visual routing; coverage remains explicit. */
export async function buildJobPdfContactSheet(link:string,sourceHash:string,signal:AbortSignal,preferredPages:readonly number[]=[]):Promise<JobPdfContactSheet>{
 return withRetainedPdf(link,sourceHash,signal,async doc=>{
  // Validate server-provided preferences before opening any requested page.
  selectContactSheetPages(doc.numPages,preferredPages);
  const hints:PdfPageHint[]=[];
  for(let page=1;page<=Math.min(doc.numPages,80);page++){
   cancelled(signal);
   try{const item=await doc.getPage(page),content=await item.getTextContent();cancelled(signal);const hint=roofPageHint(page,content.items);if(hint)hints.push(hint);item.cleanup();}
   catch(error){cancelled(signal);/* Text extraction is only a native routing hint. */}
  }
  const proposed=selectContactSheetPages(doc.numPages,[...preferredPages,...bestRoofPageHints(hints,16).map(h=>h.page)]),pages:number[]=[],unreadablePages:number[]=[],thumbnails:HTMLCanvasElement[]=[];
  try{
   for(const page of proposed){
    try{const thumbnail=await renderedPage(doc,page,sourceHash,signal,384,4);thumbnails.push(thumbnail.canvas);pages.push(page);}
    catch(error){cancelled(signal);unreadablePages.push(page);}
   }
   if(!pages.length)throw Error('No selected PDF page could be rendered for visual routing');
   const columns=Math.min(4,pages.length),rows=Math.ceil(pages.length/columns),labelHeight=32;
   // Keep every chosen page; reduce thumbnail resolution to meet the request
   // bound instead of silently dropping later pages. Labels remain 16px.
   for(const cell of [384,320,256,192,128]){
    const {canvas,ctx}=canvas2d(columns*cell,rows*(cell+labelHeight));
    try{
     ctx.font='bold 16px sans-serif';ctx.textAlign='center';ctx.textBaseline='middle';
     for(let i=0;i<pages.length;i++){
      const x=(i%columns)*cell,y=Math.floor(i/columns)*(cell+labelHeight),thumb=thumbnails[i],fit=Math.min((cell-8)/thumb.width,(cell-8)/thumb.height),width=thumb.width*fit,height=thumb.height*fit;
      ctx.fillStyle='#eef2f7';ctx.fillRect(x,y,cell,labelHeight);ctx.fillStyle='#0f172a';ctx.fillText(`PDF page ${pages[i]}`,x+cell/2,y+labelHeight/2);
      ctx.drawImage(thumb,x+(cell-width)/2,y+labelHeight+(cell-height)/2,width,height);
     }
     const blob=await png(canvas,signal);
     if(blob.size<=PDF_CONTACT_SHEET_BYTES)return {blob,hash:await sha256(await blob.arrayBuffer()),width:canvas.width,height:canvas.height,pageCount:doc.numPages,pages,omittedPages:doc.numPages-pages.length,unreadablePages};
    }finally{canvas.width=0;canvas.height=0;}
   }
   throw Error('PDF contact sheet could not fit the supported visual request size');
  }finally{for(const canvas of thumbnails){canvas.width=0;canvas.height=0;}}
 });
}
