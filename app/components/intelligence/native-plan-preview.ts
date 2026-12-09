import type {PdfPaths} from '@/app/lib/intelligence/structured-geometry/pdf-evidence';
/** Exact retained image frame for review and point calibration. Never derives a
 * drawing scale from raster DPI, visual size or a model-read dimension. */
export async function readRetainedPlanImage(link:string,frame:{hash:string;width:number;height:number},signal:AbortSignal):Promise<Blob>{
 const response=await fetch(link,{cache:'no-store',signal});if(!response.ok)throw Error('Retained image unavailable');const data=await response.arrayBuffer();if(data.byteLength>12*1024*1024)throw Error('Image preview size limit');
 const hash=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',data)),b=>b.toString(16).padStart(2,'0')).join('');if(hash!==frame.hash||signal.aborted)throw Error('Retained image changed');
 const blob=new Blob([data],{type:'image/png'}),bitmap=await createImageBitmap(blob);
 try{if(bitmap.width!==frame.width||bitmap.height!==frame.height||signal.aborted)throw Error('Retained image frame differs from measured geometry');}finally{bitmap.close();}
 return blob;
}
/** Display only: original PDF, checked hash and exact page frame; no pixel measurements. */
export async function renderNativePlanPreview(link:string,p:PdfPaths,signal:AbortSignal,maxDimension=2400):Promise<Blob>{
 const response=await fetch(link,{cache:'no-store',signal});if(!response.ok)throw Error('Original drawing unavailable');const data=await response.arrayBuffer();if(data.byteLength>20*1024*1024)throw Error('Native preview size limit');
 const hash=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',data)),b=>b.toString(16).padStart(2,'0')).join('');if(hash!==p.sourceHash||signal.aborted)throw Error('Original drawing changed');
 const lib=await import('pdfjs-dist');if(signal.aborted)throw Error('Preview cancelled');const worker=new Worker(new URL('pdfjs-dist/build/pdf.worker.min.mjs',import.meta.url),{type:'module'});
 const prior=lib.GlobalWorkerOptions.workerPort;const task=(()=>{lib.GlobalWorkerOptions.workerPort=worker;try{return lib.getDocument({data});}finally{lib.GlobalWorkerOptions.workerPort=prior;}})();
 let disposed=false;const cancel=()=>{if(disposed)return;disposed=true;void task.destroy().catch(()=>{});worker.terminate();};signal.addEventListener('abort',cancel,{once:true});
 try{
  if(signal.aborted)throw Error('Preview cancelled');const doc=await task.promise,page=await doc.getPage(p.page),base=page.getViewport({scale:1});
  if(page.rotate!==0||Math.abs(base.width-p.width)>1e-5||Math.abs(base.height-p.height)>1e-5)throw Error('Original page frame differs from extracted geometry');
  const scale=Math.min(3,Math.min(3000,maxDimension)/Math.max(p.width,p.height));const viewport=page.getViewport({scale}),canvas=document.createElement('canvas');canvas.width=Math.ceil(viewport.width);canvas.height=Math.ceil(viewport.height);const ctx=canvas.getContext('2d');if(!ctx)throw Error('Preview canvas unavailable');ctx.fillStyle='white';ctx.fillRect(0,0,canvas.width,canvas.height);
  // The SVG uses the full source frame. Match its axes exactly despite integer canvas dimensions.
  await page.render({canvas,canvasContext:ctx,viewport,transform:[canvas.width/viewport.width,0,0,canvas.height/viewport.height,0,0]}).promise;
  if(signal.aborted)throw Error('Preview cancelled');return await new Promise<Blob>((resolve,reject)=>canvas.toBlob(b=>b?resolve(b):reject(Error('Preview unavailable')),'image/png'));
 }finally{signal.removeEventListener('abort',cancel);cancel();}
}
