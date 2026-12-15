/** Never expose proxy HTML, raw parser exceptions or network details. */
export const processorUnavailable='Measurement processor unavailable. Your original and saved progress are retained. Retry processing when available.';

export type WorkerErrorCode=
 |'worker_auth'
 |'worker_unavailable'
 |'worker_timeout'
 |'worker_transport'
 |'worker_non_json'
 |'worker_result_too_large'
 |'worker_invalid_result'
 |'worker_rejected';

export class WorkerResponseError extends Error{
 constructor(public readonly code:WorkerErrorCode,message:string){
  super(message);
  this.name='WorkerResponseError';
 }
}

export function workerTransportError(error:unknown):Error{
 if(error instanceof WorkerResponseError)return error;
 if(error instanceof Error&&['TimeoutError','AbortError'].includes(error.name)){
  return new WorkerResponseError('worker_timeout',processorUnavailable);
 }
 if(error instanceof TypeError){
  return new WorkerResponseError('worker_transport',processorUnavailable);
 }
 return error instanceof Error?error:new WorkerResponseError('worker_unavailable',processorUnavailable);
}

export async function readWorkerResponse(res:Response):Promise<unknown>{
 if([401,403].includes(res.status)){
  await res.body?.cancel().catch(()=>{});
  throw new WorkerResponseError('worker_auth','Measurement processor authentication unavailable. Ask the installer to check the connection.');
 }
 if(res.status>=500||res.status===429){
  await res.body?.cancel().catch(()=>{});
  throw new WorkerResponseError('worker_unavailable',processorUnavailable);
 }
 if(!/^application\/json(?:\s*;|$)/i.test(res.headers.get('content-type')??'')){
  await res.body?.cancel().catch(()=>{});
  throw new WorkerResponseError('worker_non_json',res.ok?'Measurement processor returned an unsupported result. Original retained.':processorUnavailable);
 }
 const reader=res.body?.getReader();
 if(!reader)throw new WorkerResponseError('worker_invalid_result','Measurement processor returned no result. Original retained.');
 const chunks:Uint8Array[]=[];
 let size=0;
 try{
  while(true){
   const r=await reader.read();
   if(r.done)break;
   size+=r.value.length;
   if(size>2*1024*1024)throw new WorkerResponseError('worker_result_too_large','Model result exceeds pilot limit');
   chunks.push(r.value);
  }
 }finally{
  await reader.cancel().catch(()=>{});
 }
 let raw:unknown;
 try{
  raw=JSON.parse(Buffer.concat(chunks).toString('utf8'));
 }catch{
  throw new WorkerResponseError('worker_invalid_result','Measurement processor returned an invalid result. Original retained.');
 }
 if(!res.ok){
  throw new WorkerResponseError('worker_rejected','Model extraction held: the processor could not complete this file within the supported limits. Original retained.');
 }
 return raw;
}
