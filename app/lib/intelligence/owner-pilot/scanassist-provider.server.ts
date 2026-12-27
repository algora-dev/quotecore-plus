import 'server-only';
import OpenAI from 'openai';
import {createHash} from 'node:crypto';
import {agentProviderReady} from './agent-provider.server';
import {MAX_PNG, type Plan, type Scan} from './core';
import {parsePitchEvidenceResponse,parseScanAssistResponse,pitchEvidenceRequest,scanAssistRequest,type ScanAssistClient,type ScanAssistContext,type ScanAssistRecord} from './scanassist-provider-core';

const hash=(bytes:Uint8Array)=>createHash('sha256').update(bytes).digest('hex');

function verifiedPng(plan:Plan,image:Uint8Array,checkFrame=false){
 if(!image.byteLength||image.byteLength>MAX_PNG||image.byteLength!==plan.bytes||hash(image)!==plan.hash)throw Error('Retained ScanAssist source bytes changed');
 if(![137,80,78,71,13,10,26,10].every((b,i)=>image[i]===b))throw Error('Retained ScanAssist image must be PNG');
 const png=Buffer.from(image.buffer,image.byteOffset,image.byteLength);
 // Page registration decoded this PNG. Verify the same IHDR pixel frame
 // on read before using it to associate marks with another plan's faces.
 if(checkFrame&&(png.length<24||png.toString('ascii',12,16)!=='IHDR'||png.readUInt32BE(16)!==plan.width||png.readUInt32BE(20)!==plan.height))
  throw Error('Retained pitch page image frame changed');
 return 'data:image/png;base64,'+png.toString('base64');
}

export function verifiedImages(ctx:ScanAssistContext,image:Uint8Array,original:Uint8Array,support:readonly Uint8Array[],checkPrimaryFrame=false){
 if(!original.byteLength||original.byteLength!==ctx.source.bytes||hash(original)!==ctx.source.hash)throw Error('Retained ScanAssist source bytes changed');
 const plans=ctx.pitchPlans??[];
 if(support.length!==plans.length)throw Error('Missing retained pitch page image');
 return [verifiedPng(ctx.plan,image,checkPrimaryFrame),plans.map((plan,i)=>verifiedPng(plan,support[i],true))] as const;
}

export function verifiedScanAssistImage(ctx:ScanAssistContext,image:Uint8Array,original:Uint8Array){
 const [dataUrl]=verifiedImages(ctx,image,original,[]);
 scanAssistRequest(ctx,dataUrl);
 return dataUrl;
}

function provider(){
 if(!agentProviderReady())throw Error('The dedicated Sol reasoning connection is not configured');
 return new OpenAI({apiKey:process.env.QC_INTELLIGENCE_OPENAI_API_KEY!,baseURL:'https://api.openai.com/v1',maxRetries:0,timeout:90000});
}
export {provider as scanAssistProvider};

/** Validate all retained source frames before the caller reserves a single
 * request. Dispatch only after its atomic claim and access recheck. */
export function prepareScanAssistCandidate(ctx:ScanAssistContext,image:Uint8Array,original:Uint8Array,support:readonly Uint8Array[]=[]){
 const request=scanAssistRequest(ctx,...verifiedImages(ctx,image,original,support));
 return async(record:ScanAssistRecord,client?:ScanAssistClient)=>{
  const response=client?await client.create(request):await provider().responses.create(request);
  return parseScanAssistResponse(ctx,response,record);
 };
}

export async function requestScanAssistCandidate(ctx:ScanAssistContext,image:Uint8Array,original:Uint8Array,record:ScanAssistRecord,client?:ScanAssistClient,support:readonly Uint8Array[]=[]){
 return prepareScanAssistCandidate(ctx,image,original,support)(record,client);
}

export function preparePitchEvidenceRequest(ctx:ScanAssistContext,scan:Scan,image:Uint8Array,original:Uint8Array,support:readonly Uint8Array[]){
 const request=pitchEvidenceRequest(ctx,scan,...verifiedImages(ctx,image,original,support));
 return async(previousRequestIds:string[],client?:{create:(request:ReturnType<typeof pitchEvidenceRequest>)=>Promise<unknown>})=>{
  const response=client?await client.create(request):await provider().responses.create(request);
  return parsePitchEvidenceResponse(ctx,scan,response,previousRequestIds);
 };
}
