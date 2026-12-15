/** Never expose proxy HTML, raw parser exceptions or network details. */
export const processorUnavailable='Measurement processor unavailable. Your original and saved progress are retained. Retry processing when available.';
export const workerFailureCategories=[
 'worker_auth','worker_rate_limit','worker_bad_gateway','worker_unavailable','worker_rejected',
 'worker_parser_held','worker_invalid_result','worker_result_too_large','worker_network','worker_timeout',
] as const;
export class WorkerResponseError extends Error{
 constructor(public readonly category:typeof workerFailureCategories[number],message=processorUnavailable){
  super(message);
  this.name='WorkerResponseError';
 }
}
export function workerTransportError(error:unknown){
 if(error instanceof Error&&['TimeoutError','AbortError'].includes(error.name))return new WorkerResponseError('worker_timeout');
 if(error instanceof TypeError)return new WorkerResponseError('worker_network');
 return error;
}
export async function readWorkerResponse(res:Response):Promise<unknown>{
 const json=/^application\/json(?:\s*;|$)/i.test(res.headers.get('content-type')??'');
 if(!res.ok||!json){
  await res.body?.cancel().catch(()=>{});
  if(res.status===401||res.status===403)throw new WorkerResponseError('worker_auth','Measurement processor authentication unavailable. Ask the installer to check the connection.');
  if(res.status===429)throw new WorkerResponseError('worker_rate_limit');
  if(res.status===502)throw new WorkerResponseError('worker_bad_gateway');
  if(res.status>=500)throw new WorkerResponseError('worker_unavailable');
  if(res.status===422&&json)throw new WorkerResponseError('worker_parser_held','Model extraction held: the processor could not complete this file within the supported limits. Original retained.');
  if(!res.ok)throw new WorkerResponseError('worker_rejected');
  throw new WorkerResponseError('worker_invalid_result','Measurement processor returned an unsupported result. Original retained.');
 }
 const reader=res.body?.getReader();if(!reader)throw new WorkerResponseError('worker_invalid_result','Measurement processor returned no result. Original retained.');
 const chunks:Uint8Array[]=[];
 let size=0;
 try{
  while(true){
   const r=await reader.read();if(r.done)break;
   size+=r.value.length;
   if(size>2*1024*1024)throw new WorkerResponseError('worker_result_too_large','Model result exceeds pilot limit');
   chunks.push(r.value);
  }
 }finally{await reader.cancel().catch(()=>{});}
 try{return JSON.parse(Buffer.concat(chunks).toString('utf8'));}
 catch{throw new WorkerResponseError('worker_invalid_result','Measurement processor returned an invalid result. Original retained.');}
}
