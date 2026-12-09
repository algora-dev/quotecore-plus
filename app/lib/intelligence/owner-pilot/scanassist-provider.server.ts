import 'server-only';
import OpenAI from 'openai';
import {createHash} from 'node:crypto';
import {agentProviderReady} from './agent-provider.server';
import {MAX_PNG} from './core';
import {requestScanAssistWithClient,scanAssistRequest,type ScanAssistClient,type ScanAssistContext,type ScanAssistRecord} from './scanassist-provider-core';

/** Verify both retained sources before a reservation or network request. The
 * original parameter is the PDF for PDF recovery, or the retained PNG for images. */
export function verifiedScanAssistImage(ctx:ScanAssistContext,image:Uint8Array,original:Uint8Array){
 const hash=(bytes:Uint8Array)=>createHash('sha256').update(bytes).digest('hex');
 if(!image.byteLength||image.byteLength>MAX_PNG||image.byteLength!==ctx.plan.bytes||!original.byteLength||original.byteLength!==ctx.source.bytes||hash(image)!==ctx.plan.hash||hash(original)!==ctx.source.hash)throw Error('Retained ScanAssist source bytes changed');
 if(![137,80,78,71,13,10,26,10].every((b,i)=>image[i]===b))throw Error('Retained ScanAssist image must be PNG');
 const dataUrl='data:image/png;base64,'+Buffer.from(image).toString('base64');
 scanAssistRequest(ctx,dataUrl);
 return dataUrl;
}

/** Root orchestration owns consent, atomic reservation, budget and CAS. Exactly
 * one Responses request, no SDK retry and no automatic model substitution. */
export async function requestScanAssistCandidate(ctx:ScanAssistContext,image:Uint8Array,original:Uint8Array,record:ScanAssistRecord,client?:ScanAssistClient){
 const dataUrl=verifiedScanAssistImage(ctx,image,original);
 if(!client&&!agentProviderReady())throw Error('The dedicated Sol reasoning connection is not configured');
 const sdk=client?null:new OpenAI({apiKey:process.env.QC_INTELLIGENCE_OPENAI_API_KEY!,baseURL:'https://api.openai.com/v1',maxRetries:0,timeout:90000});
 return requestScanAssistWithClient(ctx,dataUrl,record,client??{create:request=>sdk!.responses.create(request)});
}
