/** Bounded vector-first intake. This module never renders, calls an LLM, or approves geometry. */
import type {Dossier} from './roof-recognition';
import {pdfCandidates,type PdfPaths,type PdfContentKind} from './pdf-evidence';
import {planSuggestions} from './roof-plan-review';
export type ScanRouting={contentKind?:PdfContentKind;schemaVersion:1;sourceHash:string;page:number|null;status:'choose-page'|'native-review'|'image-review'|'native-unavailable';reason:'multiple-or-unknown-pages'|'vector-candidates'|'limited-vector-candidates'|'no-supported-roof-cells'|'worker-or-format-limit'};
export function suggestedScanPage(d:Dossier):number|null{
 // Never select a page solely because it contains more lines than other pages.
 // A single page is a candidate even if its title is absent; the roofer still checks its scope.
 if(d.truncated)return null;
 if(d.pageCount===1&&d.pages[0]?.status!=='unreadable')return 1;
 const readable=d.pages.filter(p=>!p.drawingIndex&&(p.status==='text'||p.status==='partial')&&!p.roles.includes('reference'));
 const titled=readable.filter(p=>p.hits.some(h=>h.kind==='roof-plan'&&/^roof(?: (?:covering|framing|drainage))? plan$/i.test(h.excerpt.trim())));
 if(titled.length)return titled.length===1?titled[0].page:null;
 const likely=readable.filter(p=>p.status==='text'&&p.roles.includes('roof-plan'));
 return likely.length===1?likely[0].page:null;
}
export function routingReceipt(hash:string,page:number|null,status:ScanRouting['status'],reason:ScanRouting['reason']):ScanRouting{
 if(!/^[a-f0-9]{64}$/.test(hash)||page!==null&&(!Number.isInteger(page)||page<1||page>60))throw Error('Invalid drawing route identity');
 return {schemaVersion:1,sourceHash:hash,page,status,reason};
}
export function routeExtractedPage(p:PdfPaths):ScanRouting{
 // Annotation rectangles may be valid polygons; this is a proposal, not roof recognition.
 const usable=!!p.roofProposal||pdfCandidates(p).length>0&&planSuggestions(p).length>0;
 if(!usable)return {...routingReceipt(p.sourceHash,p.page,'image-review','no-supported-roof-cells'),...(p.contentKind?{contentKind:p.contentKind}:{})};
 const limited=p.truncated||p.topology?.held||p.topology?.unclosed||Object.values(p.omitted).some(v=>v>0);
 return {...routingReceipt(p.sourceHash,p.page,'native-review',limited||p.roofProposal?'limited-vector-candidates':'vector-candidates'),...(p.contentKind?{contentKind:p.contentKind}:{})};
}
