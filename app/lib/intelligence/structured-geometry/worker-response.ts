/** Never expose proxy HTML, raw parser exceptions or network details. */
export const processorUnavailable='Measurement processor unavailable. Your original and saved progress are retained. Retry processing when available.';
export async function readWorkerResponse(res:Response):Promise<unknown>{
 if([401,403].includes(res.status)){await res.body?.cancel().catch(()=>{});throw Error('Measurement processor authentication unavailable. Ask the installer to check the connection.');}
 if(res.status>=500||res.status===429){await res.body?.cancel().catch(()=>{});throw Error(processorUnavailable);}
 if(!/^application\/json(?:\s*;|$)/i.test(res.headers.get('content-type')??'')){await res.body?.cancel().catch(()=>{});throw Error(res.ok?'Measurement processor returned an unsupported result. Original retained.':processorUnavailable);}
 const reader=res.body?.getReader();if(!reader)throw Error('Measurement processor returned no result. Original retained.');
 const chunks:Uint8Array[]=[];let size=0;try{while(true){const r=await reader.read();if(r.done)break;size+=r.value.length;if(size>2*1024*1024)throw Error('Model result exceeds pilot limit');chunks.push(r.value);}}finally{await reader.cancel().catch(()=>{});}
 let raw:unknown;try{raw=JSON.parse(Buffer.concat(chunks).toString('utf8'));}catch{throw Error('Measurement processor returned an invalid result. Original retained.');}
 if(!res.ok)throw Error('Model extraction held: the processor could not complete this file within the supported limits. Original retained.');return raw;
}
