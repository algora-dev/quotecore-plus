/** Bounded visual routing over explicit retained PDF page identities. These
 * thumbnails never supply scale, measured geometry or approval. */
export const PDF_PAGE_TRIAGE_LIMIT=16;
export const PDF_CONTACT_SHEET_BYTES=1024*1024;
export type PageTriageContext={sourceHash:string;pageCount:number;pages:number[];imageHash:string;width:number;height:number};

export function validatePageTriageContext(ctx:PageTriageContext):void{
 if(!ctx||!/^[a-f0-9]{64}$/.test(ctx.sourceHash)||!/^[a-f0-9]{64}$/.test(ctx.imageHash))throw Error('Retained PDF and contact sheet identities are required');
 if(!Number.isSafeInteger(ctx.pageCount)||ctx.pageCount<1||ctx.pageCount>500||!Array.isArray(ctx.pages)||!ctx.pages.length||ctx.pages.length>PDF_PAGE_TRIAGE_LIMIT||new Set(ctx.pages).size!==ctx.pages.length||ctx.pages.some(p=>!Number.isSafeInteger(p)||p<1||p>ctx.pageCount))throw Error('Contact sheet must identify its exact bounded PDF pages');
 if(!Number.isSafeInteger(ctx.width)||!Number.isSafeInteger(ctx.height)||ctx.width<128||ctx.height<128||ctx.width>4096||ctx.height>4096||ctx.width*ctx.height>8000000)throw Error('Contact sheet frame is outside the supported range');
}

/** Native dossier/text hints take priority; remaining slots span the document.
 * Omitted pages stay explicit, including when the source exceeds this bound. */
export function selectContactSheetPages(pageCount:number,preferredPages:readonly number[]=[]):number[]{
 if(!Number.isSafeInteger(pageCount)||pageCount<1||pageCount>500||!Array.isArray(preferredPages)||preferredPages.some(p=>!Number.isSafeInteger(p)||p<1||p>pageCount))throw Error('Invalid PDF page selection');
 const limit=Math.min(pageCount,PDF_PAGE_TRIAGE_LIMIT),out:number[]=[];
 const add=(page:number)=>{if(out.length<limit&&!out.includes(page))out.push(page);};
 preferredPages.forEach(add);
 if(limit===1)add(1);
 else for(let n=0;n<limit;n++)add(1+Math.round(n*(pageCount-1)/(limit-1)));
 for(let page=1;out.length<limit&&page<=pageCount;page++)add(page);
 return out.sort((a,b)=>a-b);
}
