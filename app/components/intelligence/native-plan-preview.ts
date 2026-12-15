import {useEffect,useRef,useState} from 'react';
import type {Plan} from '@/app/lib/intelligence/owner-pilot/core';
import type {PdfPaths} from '@/app/lib/intelligence/structured-geometry/pdf-evidence';
import {MAX_PDF} from '@/app/lib/intelligence/owner-pilot/core';

/** Exact retained image frame for review and point calibration. Never derives a
 * drawing scale from raster DPI, visual size or a model-read dimension. */
export async function readRetainedPlanImage(link:string,frame:{hash:string;width:number;height:number},signal:AbortSignal):Promise<Blob>{
 const response=await fetch(link,{cache:'no-store',signal});if(!response.ok)throw Error('Retained image unavailable');const data=await response.arrayBuffer();if(data.byteLength>12*1024*1024)throw Error('Image preview size limit');
 const hash=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',data)),b=>b.toString(16).padStart(2,'0')).join('');if(hash!==frame.hash||signal.aborted)throw Error('Retained image changed');
 const blob=new Blob([data],{type:'image/png'}),bitmap=await createImageBitmap(blob);
 try{if(bitmap.width!==frame.width||bitmap.height!==frame.height||signal.aborted)throw Error('Retained image frame differs from measured geometry');}finally{bitmap.close();}
 return blob;
}

type CacheEntry={
 key:string;
 blob?:Blob;
 url?:string;
 promise?:Promise<Blob>;
 refs:number;
 lastUsed:number;
 durationMs?:number;
};

const MAX_CACHE_ENTRIES=6;
const previewCache=new Map<string,CacheEntry>();

function previewCacheKey(p:PdfPaths,maxDimension:number){
 return `${p.sourceHash}:${p.page}:${p.width}:${p.height}:${p.footprintProposal?.sourceRotation??0}:${maxDimension}`;
}

function evictIdleEntries(){
 if(previewCache.size<=MAX_CACHE_ENTRIES)return;
 const idle=[...previewCache.values()].filter(e=>e.refs<=0&&!e.promise).sort((a,b)=>a.lastUsed-b.lastUsed);
 for(const entry of idle){
  if(previewCache.size<=MAX_CACHE_ENTRIES)break;
  if(entry.url)URL.revokeObjectURL(entry.url);
  previewCache.delete(entry.key);
 }
}

async function renderPdfPageUncached(link:string,p:PdfPaths,signal:AbortSignal,maxDimension=2400):Promise<Blob>{
 const response=await fetch(link,{cache:'no-store',signal});if(!response.ok)throw Error('Original drawing unavailable');const data=await response.arrayBuffer();if(data.byteLength>MAX_PDF)throw Error('Native preview size limit');
 const hash=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',data)),b=>b.toString(16).padStart(2,'0')).join('');if(hash!==p.sourceHash||signal.aborted)throw Error('Original drawing changed');
 const lib=await import('pdfjs-dist');if(signal.aborted)throw Error('Preview cancelled');const worker=new Worker(new URL('pdfjs-dist/build/pdf.worker.min.mjs',import.meta.url),{type:'module'});
 const prior=lib.GlobalWorkerOptions.workerPort;const task=(()=>{lib.GlobalWorkerOptions.workerPort=worker;try{return lib.getDocument({data});}finally{lib.GlobalWorkerOptions.workerPort=prior;}})();
 let disposed=false;const cancel=()=>{if(disposed)return;disposed=true;void task.destroy().catch(()=>{});worker.terminate();};signal.addEventListener('abort',cancel,{once:true});
 try{
  if(signal.aborted)throw Error('Preview cancelled');const doc=await task.promise,page=await doc.getPage(p.page),base=page.getViewport({scale:1});
  // A footprint receipt records the original rotation before normalising its
  // points to this displayed frame. Other PDF extractions still require 0°.
  if(page.rotate!==(p.footprintProposal?.sourceRotation??0)||Math.abs(base.width-p.width)>1e-5||Math.abs(base.height-p.height)>1e-5)throw Error('Original page frame differs from extracted geometry');
  const scale=Math.min(3,Math.min(3000,maxDimension)/Math.max(p.width,p.height));const viewport=page.getViewport({scale}),canvas=document.createElement('canvas');canvas.width=Math.ceil(viewport.width);canvas.height=Math.ceil(viewport.height);const ctx=canvas.getContext('2d');if(!ctx)throw Error('Preview canvas unavailable');ctx.fillStyle='white';ctx.fillRect(0,0,canvas.width,canvas.height);
  // The SVG uses the full source frame. Match its axes exactly despite integer canvas dimensions.
  await page.render({canvas,canvasContext:ctx,viewport,transform:[canvas.width/viewport.width,0,0,canvas.height/viewport.height,0,0]}).promise;
  if(signal.aborted)throw Error('Preview cancelled');
  // Preserve lossless PNG for crisp small dimension text readability.
  return await new Promise<Blob>((resolve,reject)=>canvas.toBlob(b=>b?resolve(b):reject(Error('Preview unavailable')),'image/png'));
 }finally{signal.removeEventListener('abort',cancel);cancel();}
}

/** Display only: original PDF, checked hash and exact page frame; no pixel measurements.
 * Deduplicates concurrent renders and caches the validated page Blob by sourceHash/page/frame. */
export async function renderNativePlanPreview(link:string,p:PdfPaths,signal:AbortSignal,maxDimension=2400):Promise<Blob>{
 const key=previewCacheKey(p,maxDimension);
 const existing=previewCache.get(key);
 if(existing?.blob){existing.lastUsed=Date.now();return existing.blob;}
 if(existing?.promise){
  existing.lastUsed=Date.now();
  return await existing.promise;
 }
 const started=typeof performance!=='undefined'?performance.now():Date.now();
 const entry:CacheEntry={key,refs:0,lastUsed:Date.now()};
 const promise=renderPdfPageUncached(link,p,signal,maxDimension).then(blob=>{
  entry.blob=blob;
  entry.promise=undefined;
  entry.durationMs=Math.round((typeof performance!=='undefined'?performance.now():Date.now())-started);
  entry.lastUsed=Date.now();
  evictIdleEntries();
  return blob;
 },error=>{
  if(previewCache.get(key)===entry&&!entry.blob)previewCache.delete(key);
  throw error;
 });
 entry.promise=promise;
 previewCache.set(key,entry);
 return await promise;
}

export type SharedPlanPreviewState={
 binding:string;
 url:string;
 busy:boolean;
 error:string;
 cached:boolean;
 durationMs?:number;
 retry:()=>void;
};

/** One job-scoped preview owner: prewarms after first paint, renders once per
 * (sourceHash, page, frame), shares one stable Object URL across Calibration and
 * Measurements, and never lets children revoke the shared URL. */
export function useSharedPlanPreview(
 document:PdfPaths|undefined,
 openSource:(()=>Promise<string>)|undefined,
 enabled=true,
 maxDimension=2400,
):SharedPlanPreviewState{
 const binding=document?previewCacheKey(document,maxDimension):'';
 const openRef=useRef(openSource);
 openRef.current=openSource;
 const [attempt,setAttempt]=useState(0);
 const [state,setState]=useState<{binding:string;url:string;busy:boolean;error:string;cached:boolean;durationMs?:number}>(()=>({
  binding:'',url:'',busy:false,error:'',cached:false,
 }));

 useEffect(()=>{
  if(!enabled||!document||!openRef.current){
   setState({binding,url:'',busy:false,error:'',cached:false});
   return;
  }
  const existing=previewCache.get(binding);
  if(existing?.blob){
   if(!existing.url)existing.url=URL.createObjectURL(existing.blob);
   existing.refs+=1;
   existing.lastUsed=Date.now();
   setState({binding,url:existing.url,busy:false,error:'',cached:true,durationMs:existing.durationMs});
   return()=>{existing.refs=Math.max(0,existing.refs-1);evictIdleEntries();};
  }
  let cancelled=false;
  let heldEntry:CacheEntry|undefined;
  const controller=new AbortController();
  const timeout=setTimeout(()=>{
   controller.abort();
   if(!cancelled)setState({binding,url:'',busy:false,error:'Original page preview timed out. Retry the retained drawing.',cached:false});
  },30000);
  setState({binding,url:'',busy:true,error:'',cached:false});
  // Yield one paint frame so initial workspace chrome mounts before starting PDF fetch/render.
  const startTimer=setTimeout(()=>{
   if(cancelled)return;
   void(async()=>{
    try{
     const link=await openRef.current!();
     if(cancelled||controller.signal.aborted)return;
     const blob=await renderNativePlanPreview(link,document,controller.signal,maxDimension);
     if(cancelled||controller.signal.aborted)return;
     const entry=previewCache.get(binding);
     if(entry){
      if(!entry.url)entry.url=URL.createObjectURL(blob);
      entry.refs+=1;
      entry.lastUsed=Date.now();
      heldEntry=entry;
      setState({binding,url:entry.url,busy:false,error:'',cached:false,durationMs:entry.durationMs});
     }else{
      const url=URL.createObjectURL(blob);
      const fresh:CacheEntry={key:binding,blob,url,refs:1,lastUsed:Date.now()};
      previewCache.set(binding,fresh);
      heldEntry=fresh;
      setState({binding,url,busy:false,error:'',cached:false});
     }
    }catch{
     if(!cancelled&&!controller.signal.aborted){
      setState({binding,url:'',busy:false,error:'Original drawing preview is unavailable. Measurements still use retained source coordinates.',cached:false});
     }
    }finally{clearTimeout(timeout);}
   })();
  },0);
  return()=>{
   cancelled=true;
   clearTimeout(startTimer);
   clearTimeout(timeout);
   controller.abort();
   if(heldEntry){heldEntry.refs=Math.max(0,heldEntry.refs-1);evictIdleEntries();}
  };
 },[binding,enabled,attempt,document,maxDimension]);

 const current=state.binding===binding?state:{binding,url:'',busy:false,error:'',cached:false};
 return {...current,retry:()=>{
  if(binding){
   const e=previewCache.get(binding);
   if(e&&!e.blob)previewCache.delete(binding);
  }
  setAttempt(n=>n+1);
 }};
}

export function useRetainedDrawingImage(open: () => Promise<string>, plan: Pick<Plan, 'hash' | 'page' | 'width' | 'height'>) {
  const openRef = useRef({open, plan});
  openRef.current = {open, plan};
  const [attempt, setAttempt] = useState(0);
  const [preview, setPreview] = useState<'loading' | 'failed' | {url: string}>('loading');
  useEffect(() => {
    const controller = new AbortController();
    let url = '';
    const timeout = setTimeout(() => {controller.abort(); setPreview('failed');}, 30000);
    void (async () => {
      try {
        const {open, plan} = openRef.current;
        const link = await open();
        if (controller.signal.aborted) return;
        const blob = await readRetainedPlanImage(link, plan, controller.signal);
        if (controller.signal.aborted) return;
        url = URL.createObjectURL(blob);
        setPreview({url});
      } catch {
        if (!controller.signal.aborted) setPreview('failed');
      } finally {
        clearTimeout(timeout);
      }
    })();
    return () => {
      controller.abort();
      clearTimeout(timeout);
      if (url) URL.revokeObjectURL(url);
    };
  }, [attempt, plan.hash, plan.page, plan.width, plan.height]);

  return {preview, retry: () => {setPreview('loading'); setAttempt(value => value + 1);}};
}
