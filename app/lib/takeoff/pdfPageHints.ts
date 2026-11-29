/** Native PDF text triage. Recommendations only: every page remains selectable;
 * no model dispatch, automatic exclusion, measured geometry or approval. */
export type PdfPageHint={page:number;score:number;reason:string};
export function roofPageHint(page:number,raw:readonly unknown[]):PdfPageHint|null{
 if(!Number.isSafeInteger(page)||page<1||!Array.isArray(raw))return null;
 const parts:string[]=[];let size=0;
 for(const item of raw){const str=typeof item==='string'?item:item&&typeof item==='object'&&'str'in item&&typeof item.str==='string'?item.str:'';if(!str)continue;size+=str.length;if(size>100_000)break;parts.push(str);}
 const text=parts.join(' ').replace(/\s+/g,' ').toLowerCase();
 const plan=/\b(?:roof(?:ing)?\s+(?:plan|layout)|roof\s+(?:drainage|catchment)\s+plan)\b/.test(text);
 const details=/\broof\s+details?\b/.test(text),index=/\b(?:drawing\s+(?:index|schedule|list)|sheet\s+(?:index|list)|contents)\b/.test(text);
 const drainage=/\b(?:catchment|downpipe|down pipe|spouting|gutter|stormwater)\b/.test(text);
 const geometry=/\b(?:ridge|valley|hip|barge|roof\s+pitch|roof\s+outline|roof\s+framing)\b/.test(text);
 const spec=/\b(?:roofing|roof\s+pitch|roof\s+framing|roof\s+details?)\b/.test(text);
 const score=(plan?12:0)+(drainage?3:0)+(geometry?3:0)+(spec?1:0)-(index?9:0)-(details&&!plan?2:0);
 if(score<4)return null;
 return {page,score,reason:plan&&!index?'Roof plan text found':drainage&&geometry?'Roof geometry and drainage text found':'Roof-related text found'};
}
export function bestRoofPageHints(hints:readonly PdfPageHint[],limit=5){return [...hints].sort((a,b)=>b.score-a.score||a.page-b.page).slice(0,limit);}
