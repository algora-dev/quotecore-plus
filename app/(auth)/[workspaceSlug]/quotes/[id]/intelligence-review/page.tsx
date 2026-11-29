import {notFound} from 'next/navigation';
import Link from 'next/link';
import {UnifiedQuantityReview} from '@/app/components/intelligence/UnifiedQuantityReview';
import {PilotJobIntake} from '@/app/components/intelligence/PilotJobIntake';
import {getNativePilotIntake,requestNativeQuantityReview,mintNativePilotFile,finalizeNativePilotFile,openNativePilotOriginal} from '@/app/lib/smart-assistant/library-workflow/native-review-pilot.server';
import type {NativeReviewRequest} from '@/app/lib/intelligence/quantities/native-mount';
import {pilotReviewMessage,type IntakeView} from '@/app/lib/intelligence/quantities/pilot-intake';
type NativeResult=Awaited<ReturnType<typeof requestNativeQuantityReview>>;
export const dynamic='force-dynamic';
export const runtime='nodejs';
/** Authorized empty-job entry, private intake and read-only reviewed evidence.
 * Missing evidence is a normal state; unauthorized access remains a 404. */
export default async function NativeIntelligenceReviewPage({params}:{params:Promise<{workspaceSlug:string;id:string}>}){
 const {workspaceSlug,id}=await params;
 let intake:IntakeView;
 try{intake=await getNativePilotIntake(workspaceSlug,id);}catch{notFound();}
 let initial:NativeResult|null=null;
 if(!intake.problem&&intake.originals.length){try{initial=await requestNativeQuantityReview(workspaceSlug,id,{});}catch{try{intake=await getNativePilotIntake(workspaceSlug,id);}catch{notFound();}}}
 async function request(choices:NativeReviewRequest):Promise<NativeResult>{
  'use server';
  try{return await requestNativeQuantityReview(workspaceSlug,id,choices);}catch{throw new Error('Review unavailable. Reopen the job review with current access and evidence.');}
 }
 async function mint(kind:'original'|'plan',name:string,size:number){'use server';return mintNativePilotFile(workspaceSlug,id,kind,name,size);}
 async function finalize(kind:'original'|'plan',name:string,path:string,size:number,sha256:string){'use server';return finalizeNativePilotFile(workspaceSlug,id,kind,name,path,size,sha256);}
 async function openOriginal(fileId:string){'use server';return openNativePilotOriginal(workspaceSlug,id,fileId);}
 const jobHref=`/${workspaceSlug}/quotes/${id}`;
 return <main className="mx-auto max-w-6xl space-y-4 p-4 sm:p-6" data-qc-ui="v2"><Link className="text-sm underline" href={`${jobHref}/summary`}>Back to job summary</Link><header><p className="text-xs font-semibold uppercase tracking-wide text-slate-600">Isolated test job · review only</p><h1 className="text-2xl font-semibold">QuoteCore+ Intelligence</h1><p className="text-sm text-slate-600">Upload drawings, prepare the native plan, then review the measured evidence and material options. No commercial approval or pricing is performed here.</p></header><PilotJobIntake key={`${workspaceSlug}:${id}`} initial={intake} reviewReady={!!initial} mint={mint} finalize={finalize} openOriginal={openOriginal}>{initial?<><p className="text-sm text-slate-600">Original job attachment bytes verified against the reviewed evidence. Saved takeoff equivalence, independent acquisition and absolute accuracy are separate checks.</p><UnifiedQuantityReview key={`${workspaceSlug}:${id}:${initial.view.context}`} initial={initial} request={request}/></>:<section className="rounded-xl border border-slate-200 p-4" aria-label="Measurement review status"><h2 className="font-semibold">Review measurements</h2><p className="text-sm text-slate-600">{intake.problem?'Resolve the document inventory hold before measuring.':intake.originals.length?pilotReviewMessage():'Upload the original drawing to begin. No measurements are available yet.'}</p></section>}</PilotJobIntake></main>;
}
