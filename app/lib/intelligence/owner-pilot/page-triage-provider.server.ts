import 'server-only';
import OpenAI from 'openai';
import sharp from 'sharp';
import {createHash} from 'node:crypto';
import {MAX_PDF} from './core';
import {agentProviderReady} from './agent-provider.server';
import {PDF_CONTACT_SHEET_BYTES,validatePageTriageContext,type PageTriageContext} from './pdf-page-selection';
import {pageTriageRequest,requestPageTriageWithClient,type PageTriageClient,type PageTriageRecord} from './page-triage-provider';

export type RetainedTriageSource={hash:string;bytes:number;pageCount?:number};

/** Hashes and image metadata bind a routing request to retained originals. The
 * sheet is still a browser-rendered observation, not verified scale evidence. */
export async function verifiedPageTriageImage(ctx:PageTriageContext,image:Uint8Array,original:Uint8Array,source:RetainedTriageSource){
 validatePageTriageContext(ctx);
 const hash=(value:Uint8Array)=>createHash('sha256').update(value).digest('hex');
 if(!source||source.hash!==ctx.sourceHash||source.bytes!==original.byteLength||original.byteLength<5||original.byteLength>MAX_PDF||hash(original)!==ctx.sourceHash||!Buffer.from(original.subarray(0,5)).equals(Buffer.from('%PDF-')))throw Error('Retained PDF bytes changed');
 if(source.pageCount!==undefined&&source.pageCount!==ctx.pageCount)throw Error('PDF contact sheet page count differs from the retained dossier');
 if(!image.byteLength||image.byteLength>PDF_CONTACT_SHEET_BYTES||hash(image)!==ctx.imageHash)throw Error('PDF contact sheet bytes changed');
 const meta=await sharp(image,{limitInputPixels:8000000}).metadata();
 if(meta.format!=='png'||meta.width!==ctx.width||meta.height!==ctx.height||(meta.pages??1)!==1)throw Error('PDF contact sheet frame changed or is unsupported');
 const dataUrl='data:image/png;base64,'+Buffer.from(image).toString('base64');
 pageTriageRequest(ctx,dataUrl);
 return dataUrl;
}

/** Exactly one request. Root orchestration reserves the job budget and prevents
 * repeating a retained triage attempt, including an inconclusive or failed one. */
export async function requestPageTriageCandidate(ctx:PageTriageContext,image:Uint8Array,original:Uint8Array,source:RetainedTriageSource,record:PageTriageRecord,client?:PageTriageClient){
 const dataUrl=await verifiedPageTriageImage(ctx,image,original,source);
 if(!client&&!agentProviderReady())throw Error('The dedicated Sol reasoning connection is not configured');
 const sdk=client?null:new OpenAI({apiKey:process.env.QC_INTELLIGENCE_OPENAI_API_KEY!,baseURL:'https://api.openai.com/v1',maxRetries:0,timeout:70000});
 return requestPageTriageWithClient(ctx,dataUrl,record,client??{create:request=>sdk!.responses.create(request)});
}
