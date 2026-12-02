'use server';
import { replacementCommand } from '@/app/lib/quotes/component-replacement.server';
import { ReplacementHeld } from '@/app/lib/quotes/component-replacement';
import { revalidatePath } from 'next/cache';
export async function previewComponentReplacement(quoteId:string,componentId:string,targetId:string){
 try {const result=await replacementCommand(quoteId,componentId,targetId);if(result.kind!=='preview')return {kind:'held' as const,message:'Replacement preview unavailable'};return result;} catch(e){return {kind:'held' as const,message:e instanceof ReplacementHeld?e.message:'Could not verify eligibility. Check access, the saved draft and library.'};}
}
export async function confirmComponentReplacement(quoteId:string,componentId:string,targetId:string,fingerprint:string,zeroRateApproved:boolean){
 if(typeof fingerprint!=='string'||!/^[a-f0-9]{64}$/.test(fingerprint)||typeof zeroRateApproved!=='boolean')throw Error('Review the exact replacement first.');
 const result=await replacementCommand(quoteId,componentId,targetId,{fingerprint,zeroRateApproved});if(result.kind!=='committed')throw Error('Replacement not confirmed');
 // Existing builder receives verified rows directly; all other native views
 // re-read the quote when opened, including the takeoff session revision.
 revalidatePath('/[workspaceSlug]/quotes/[id]','layout');return result;
}
