/** Only read/extraction-like operations may be safely rebased. Never silently
 * rebase a user calibration, correction, AI reservation or commercial write. */
import type {State} from '@/app/lib/intelligence/owner-pilot/core';
export type RevisionRow={id:string;revision:number;state:State};
export function revisionFor<T extends RevisionRow>(rendered:T,latest:T|null,action:string):T{
 if(!latest||latest.id!==rendered.id)throw Error('Job changed. Open the current job.');
 if(latest.revision===rendered.revision)return latest;
 const sameSource=rendered.state.source?.hash===latest.state.source?.hash;
 if(sameSource&&action==='pdf-dossier')return latest;
 if(sameSource&&action==='pdf-paths'&&rendered.state.plan?.hash===latest.state.plan?.hash&&rendered.state.plan?.page===latest.state.plan?.page&&!latest.state.pdfEvidence&&!latest.state.pdfNativePage)return latest;
 if(sameSource&&action==='agent-inspect')return latest;
 throw Error('Job changed. Review the refreshed saved job before continuing.');
}
export function retryableRevision(action:string){return ['pdf-dossier','pdf-paths','agent-inspect'].includes(action);}
