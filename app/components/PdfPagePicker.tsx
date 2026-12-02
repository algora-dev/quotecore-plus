'use client';
import { QcHostedDialog, QcHostedButton } from '@/app/components/ui/v2/QcHostedDialog';

/**
 * PdfPagePicker - client-side PDF page selection via pdfjs-dist.
 *
 * Usage: const { convertIfNeeded } = usePdfPagePicker();
 * In any file input onChange: const f = await convertIfNeeded(rawFile);
 * - Non-PDF files pass through unchanged (same File object).
 * - PDF files open a modal with lazy-rendered page thumbnails; the user
 *   picks a page, we render it at high resolution to a PNG File.
 * - Cancel/escape resolves to null (caller aborts the upload).
 *
 * Zero backend involvement: rendering happens in the user's browser.
 * The worker is served from /public/pdf.worker.min.mjs.
 */

import React, { useCallback, useEffect, useRef, useState } from 'react';
import type { PDFDocumentProxy } from 'pdfjs-dist';
import {roofPageHint,bestRoofPageHints,type PdfPageHint} from '@/app/lib/takeoff/pdfPageHints';
import { PdfPickerSession, boundedPdfScale } from '@/app/lib/takeoff/pdfPickerSession';
import { captureSelectedPdfSource, type PdfSourceCapture } from '@/app/lib/takeoff/pdfPlanCapture';

const THUMB_WIDTH = 150;
const MAX_RENDER_WIDTH = 3000;
const MAX_RENDER_SCALE = 4;

let pdfjsPromise: Promise<typeof import('pdfjs-dist')> | null = null;
async function getPdfjs() {
  // Cache the library, never the document worker: destroying a loading task
  // destroys its PDFWorker. A later selection needs a fresh worker.
  if (!pdfjsPromise) pdfjsPromise = import('pdfjs-dist').catch(error=>{pdfjsPromise=null;throw error;});
  return pdfjsPromise;
}

type PdfPagePickerState =
  | { kind: 'idle' }
  | { kind: 'loading' }
  | { kind: 'picking'; doc: PDFDocumentProxy; fileName: string }
  | { kind: 'error'; message: string };

/** Render one PDF page to a PNG blob at high resolution. */
async function renderPageToBlob(doc: PDFDocumentProxy, pageNumber: number, capture = false) {
  const page = await doc.getPage(pageNumber);
  const base = page.getViewport({ scale: 1 });
  const scale = boundedPdfScale(base.width,base.height,MAX_RENDER_WIDTH,MAX_RENDER_SCALE);
  const viewport = page.getViewport({ scale });
  const canvas = document.createElement('canvas');
  canvas.width = Math.ceil(viewport.width);
  canvas.height = Math.ceil(viewport.height);
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas not supported');
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  // Capture mode uses the same annotation policy for the raster and operator list.
  await page.render({ canvas, canvasContext: ctx, viewport, ...(capture ? { annotationMode: 1 as const } : {}) }).promise;
  const blob = await new Promise<Blob>((resolve, reject) => {
    canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error('PNG conversion failed'))), 'image/png');
  });
  return { blob, page, viewport };
}

function isPdf(file: File): boolean {
  return file.type === 'application/pdf' || /\.pdf$/i.test(file.name);
}

function PageThumb({
  doc,
  pageNumber,
  selected,
  onClick,
}: {
  doc: PDFDocumentProxy;
  pageNumber: number;
  selected: boolean;
  onClick: () => void;
}) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [visible, setVisible] = useState(false);
  const [rendered, setRendered] = useState(false);
  const [failed, setFailed] = useState(false);
  const wrapRef = useRef<HTMLButtonElement | null>(null);

  useEffect(() => {
    const el = wrapRef.current;
    if (!el || typeof IntersectionObserver === 'undefined') {
      setVisible(true);
      return;
    }
    const io = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) {
          setVisible(true);
          io.disconnect();
        }
      },
      { rootMargin: '300px' }
    );
    io.observe(el);
    return () => io.disconnect();
  }, []);

  useEffect(() => {
    if (!visible || rendered || failed) return;
    let cancelled = false;
    (async () => {
      try {
        const page = await doc.getPage(pageNumber);
        if (cancelled) return;
        const base = page.getViewport({ scale: 1 });
        const scale = boundedPdfScale(base.width,base.height,THUMB_WIDTH,1,100_000);
        const viewport = page.getViewport({ scale });
        const canvas = canvasRef.current;
        if (!canvas) return;
        canvas.width = Math.ceil(viewport.width);
        canvas.height = Math.ceil(viewport.height);
        const ctx = canvas.getContext('2d');
        if (!ctx) throw new Error('no ctx');
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(0, 0, canvas.width, canvas.height);
        await page.render({ canvas, canvasContext: ctx, viewport }).promise;
        if (!cancelled) setRendered(true);
      } catch {
        if (!cancelled) setFailed(true);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [visible, rendered, failed, doc, pageNumber]);

  return (
    <QcHostedButton aria-pressed={selected} aria-label={`Page ${pageNumber}`} data-qc-choice="thumbnail" variant="ghost"
      ref={wrapRef}
      type="button"
      onClick={onClick}
      className={`flex flex-col items-center gap-1 rounded-xl border-2 p-2 transition-all ${
        selected
          ? 'border-[#FF6B35] bg-orange-50 shadow-[0_0_8px_rgba(255,107,53,0.15)]'
          : 'border-slate-200 bg-white hover:border-orange-200 hover:bg-orange-50/40'
      }`}
    >
      <div className="flex items-center justify-center bg-white border border-slate-200 rounded-md overflow-hidden" style={{ width: THUMB_WIDTH, height: Math.round(THUMB_WIDTH * 1.414) }}>
        {failed ? (
          <span className="text-xs text-slate-400">Preview unavailable</span>
        ) : (
          <canvas ref={canvasRef} className={rendered ? '' : 'opacity-0'} style={{ maxWidth: '100%', maxHeight: '100%' }} />
        )}
      </div>
      <span className={`text-xs font-medium ${selected ? 'text-[#BD4A1A]' : 'text-slate-500'}`}>Page {pageNumber}</span>
    </QcHostedButton>
  );
}

export function usePdfPagePicker(options?: { onPdfSource?: (capture: PdfSourceCapture) => void; onPdfSourceUnavailable?: () => void; suggestRoofPages?:boolean; onSelectedPage?: (page:number)=>void }) {
  const [state, setState] = useState<PdfPagePickerState>({ kind: 'idle' });
  const [selectedPage, setSelectedPage] = useState<number | null>(null);
  const [converting, setConverting] = useState(false);
  const convertingRef=useRef(false);
  const [hints,setHints]=useState<{checked:number;total:number;failed:number;pages:PdfPageHint[]}|null>(null);
  const sessionRef = useRef<PdfPickerSession<File> | null>(null);
  const docRef = useRef<PDFDocumentProxy | null>(null);
  const originalRef = useRef<File | null>(null);
  const sourceCallbacks = useRef(options);
  sourceCallbacks.current = options;

  const finish = useCallback((file: File | null) => {
    const session=sessionRef.current;
    sessionRef.current=null;
    docRef.current=null;
    originalRef.current=null;
    session?.finish(file);
    convertingRef.current=false;setSelectedPage(null);setConverting(false);setHints(null);setState({kind:'idle'});
  }, []);
  useEffect(()=>()=>{const session=sessionRef.current;sessionRef.current=null;docRef.current=null;originalRef.current=null;session?.finish(null);},[]);

  const convertIfNeeded = useCallback(async (file: File): Promise<File | null> => {
    if (!isPdf(file)) return file;
    // Resolve the old caller before starting a new operation. Every awaited
    // completion checks its own identity, so a canceled read cannot reopen UI.
    finish(null);
    const session=new PdfPickerSession<File>();sessionRef.current=session;
    originalRef.current=file;setState({kind:'loading'});
    const current=()=>session.current&&sessionRef.current===session;
    const timeout=setTimeout(()=>{if(current()){finish(null);setState({kind:'error',message:'Opening this PDF timed out. Retry or choose a smaller PDF.'});}},120_000);
    session.addDisposer(()=>clearTimeout(timeout));
    void (async()=>{
      try {
        const lib=await getPdfjs();const data=await file.arrayBuffer();if(!current())return;
        // Keep the existing bundled-worker mechanism. Scope workerPort only
        // to the synchronous getDocument call; never reuse a terminated port.
        const worker=new Worker(new URL('pdfjs-dist/build/pdf.worker.min.mjs',import.meta.url),{type:'module'});
        session.addDisposer(()=>worker.terminate());
        const prior=lib.GlobalWorkerOptions.workerPort;
        const task=(()=>{lib.GlobalWorkerOptions.workerPort=worker;try{return lib.getDocument({data});}finally{lib.GlobalWorkerOptions.workerPort=prior;}})();
        session.addDisposer(()=>{void task.destroy().catch(()=>undefined);});
        const doc=await task.promise;if(!current())return;
        clearTimeout(timeout);
        if(!Number.isSafeInteger(doc.numPages)||doc.numPages<1||doc.numPages>500)throw Error('Unsupported PDF page count');
        docRef.current=doc;setSelectedPage(doc.numPages===1?1:null);setState({kind:'picking',doc,fileName:file.name});
        if(sourceCallbacks.current?.suggestRoofPages){
          const total=Math.min(doc.numPages,80);let failed=0;const pages:PdfPageHint[]=[];
          setHints({checked:0,total,failed,pages:[]});
          // Sequential text reads avoid spawning 37 competing render jobs.
          for(let page=1;page<=total&&current()&&!convertingRef.current;page++){
            try{const pdfPage=await doc.getPage(page);if(!current())break;const content=await pdfPage.getTextContent();if(!current())break;const hint=roofPageHint(page,content.items);if(hint)pages.push(hint);}catch{failed++;}
            if(current())setHints({checked:page,total,failed,pages:bestRoofPageHints(pages)});
          }
        }
      } catch(err) {
        if(!current())return;clearTimeout(timeout);
        const message=err instanceof Error&&/password/i.test(err.message)?'This PDF is password protected. Open an unlocked copy and try again.':'Could not read this PDF. Check the file and try again.';
        setState({kind:'error',message});
      }
    })();
    return session.result;
  }, [finish]);

  const confirmPage = useCallback(async () => {
    const doc = docRef.current, session=sessionRef.current;
    if (!doc || !session?.current || selectedPage === null || convertingRef.current) return;
    convertingRef.current=true;setConverting(true);
    try {
      const original = originalRef.current;
      const callbacks = sourceCallbacks.current;
      const capture = !!original && !!callbacks?.onPdfSource;
      const { blob, page, viewport } = await renderPageToBlob(doc, selectedPage, capture);
      const pngFile = new File([blob], 'plan-page.png', { type: 'image/png' });
      if (capture && original) {
        try {
          const lib = await getPdfjs();
          const evidence = await captureSelectedPdfSource(lib.version, page, viewport, original, pngFile);
          if (sessionRef.current===session && session.current && docRef.current === doc) callbacks?.onPdfSource?.(evidence);
        } catch {
          // Extraction failure must not prevent a normal manual takeoff.
          try { if(sessionRef.current===session&&session.current)callbacks?.onPdfSourceUnavailable?.(); } catch { /* optional observer */ }
        }
      }
      if (sessionRef.current===session && session.current && docRef.current === doc) {callbacks?.onSelectedPage?.(selectedPage);finish(pngFile);}
    } catch {
      if(sessionRef.current!==session||!session.current)return;
      convertingRef.current=false;setConverting(false);
      setState({ kind: 'error', message: 'Could not convert the selected page. Try another page or an unlocked PDF.' });
    }
  }, [selectedPage, finish]);

  const modal = (() => {
    if (state.kind === 'idle') return null;

    return (
      <QcHostedDialog label="Choose a PDF plan page" size="md" onRequestClose={()=>finish(null)} className="fixed inset-0 backdrop-blur-sm bg-black/40 flex items-center justify-center z-50">
        <div className="bg-white rounded-2xl shadow-2xl w-full max-w-lg border border-slate-200 mx-4 max-h-[90vh] flex flex-col">
          {state.kind === 'loading' && (
            <>
              <div className="px-6 pt-5 pb-4 border-b border-slate-100">
                <h2 className="text-lg font-semibold text-slate-900">Reading PDF…</h2>
              </div>
              <div className="px-6 py-8 text-center">
                <p className="text-sm text-slate-500">Loading pages, this takes a moment.</p><QcHostedButton type="button" variant="secondary" onClick={()=>finish(null)}>Cancel</QcHostedButton>
              </div>
            </>
          )}

          {state.kind === 'error' && (
            <>
              <div className="px-6 pt-5 pb-4 border-b border-slate-100">
                <h2 className="text-lg font-semibold text-slate-900">PDF could not be opened</h2>
              </div>
              <div className="px-6 py-5">
                <p className="text-sm text-slate-600">{state.message}</p>
              </div>
              <div className="px-6 pb-5 flex justify-end">
                <QcHostedButton variant="secondary"
                  type="button"
                  onClick={() => finish(null)}
                >
                  OK
                </QcHostedButton>
              </div>
            </>
          )}

          {state.kind === 'picking' && (
            <>
              <div className="flex items-center justify-between px-6 pt-5 pb-4 border-b border-slate-100">
                <div>
                  <h2 className="text-lg font-semibold text-slate-900">Choose a plan page</h2>
                  <p className="text-xs text-slate-500 mt-0.5 truncate max-w-xs">{state.fileName} · {state.doc.numPages} {state.doc.numPages === 1 ? 'page' : 'pages'}</p>
                </div>
                <QcHostedButton variant="ghost"
                  type="button"
                  onClick={() => finish(null)}
                  className="p-2 min-w-[44px] min-h-[44px] flex items-center justify-center text-slate-400 hover:text-slate-600"
                  aria-label="Close"
                >
                  <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
                  </svg>
                </QcHostedButton>
              </div>

              <div className="px-6 py-5 overflow-y-auto flex-1">
                <div className="rounded-xl border border-slate-200 bg-orange-50/40 px-4 py-3 mb-4">
                  <p className="text-xs text-slate-600">
                    <span className="font-medium text-slate-700">Tip:</span> for the best results, screenshot just the plan area with the scale or known measurements visible, then upload that image. Otherwise continue with your selected PDF page - you can calibrate the canvas afterwards.
                  </p>
                </div>
                {hints&&<div className="mb-4 space-y-2 rounded-lg border p-3 text-sm" aria-label="Suggested roof plan pages">
                  <p className="font-semibold">Suggested roof plan pages</p><p className="text-xs text-slate-600">{hints.checked} of {hints.total} pages checked using original PDF text. {hints.failed>0?`${hints.failed} text reads unavailable. `:''}{state.doc.numPages>hints.total?'Remaining pages not screened. ':''}Suggestions only; inspect the drawing and choose the correct page.</p>
                  <div className="flex flex-wrap gap-2">{hints.pages.map(h=><QcHostedButton key={h.page} variant="secondary" type="button" onClick={()=>setSelectedPage(h.page)} aria-pressed={selectedPage===h.page} aria-label={`Suggest page ${h.page}`}>Page {h.page} · {h.reason}</QcHostedButton>)}</div>
                  {hints.checked===hints.total&&!hints.pages.length&&<p>No strong text cues found. All pages are still available below.</p>}
                </div>}
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
                  {Array.from({ length: state.doc.numPages }, (_, i) => (
                    <PageThumb
                      key={i + 1}
                      doc={state.doc}
                      pageNumber={i + 1}
                      selected={selectedPage === i + 1}
                      onClick={() => setSelectedPage(i + 1)}
                    />
                  ))}
                </div>
              </div>

              <div className="px-6 pb-5 pt-3 border-t border-slate-100 flex gap-3 justify-end">
                <QcHostedButton variant="ghost"
                  type="button"
                  onClick={() => finish(null)}
                >
                  Cancel
                </QcHostedButton>
                <QcHostedButton variant="secondary"
                  type="button"
                  onClick={confirmPage}
                  disabled={selectedPage === null || converting}
                >
                  {converting ? 'Converting…' : 'Use this page'}
                </QcHostedButton>
              </div>
            </>
          )}
        </div>
      </QcHostedDialog>
    );
  })();

  return { convertIfNeeded, modal };
}
