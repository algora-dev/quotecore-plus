'use client';
import {useEffect,useRef,useState} from 'react';
import {useRouter} from 'next/navigation';
import {QcButton} from '../ui/v2/QcButton';
import type {CostPreview} from '@/app/lib/intelligence/roofing/native-cost-review';
import type {NativeWorkspaceResult} from '@/app/lib/intelligence/owner-pilot/native-workspace';
import type {NativeDraftAction,NativeDraftFields} from '@/app/lib/intelligence/owner-pilot/native-draft-command';

type CompletionResponse={agentReviewPreview?:CostPreview;preview?:CostPreview;nativeWorkspace?:NativeWorkspaceResult};
/** Native workspace creation and reviewed import are one explicit action.
 * Inspection panels are optional; unresolved work can always continue manually. */
export function AgentNativeDraft({workspaceSlug,busy,run,command,preview:providedPreview,reviewed=false}:{workspaceSlug:string;busy:boolean;run:(label:string,work:()=>Promise<void>)=>unknown;command:(action:NativeDraftAction,fields?:NativeDraftFields)=>Promise<CompletionResponse>;preview?:CostPreview;reviewed?:boolean}){
 const router=useRouter(),[preview,setPreview]=useState<CostPreview|undefined>(providedPreview),[notice,setNotice]=useState('');
 const attempted=useRef(false);
 useEffect(()=>{if(providedPreview)setPreview(providedPreview);},[providedPreview]);
 const load=async()=>{const result=await command(reviewed?'roof-cost-read-reviewed':'roof-cost-agent-preview');const current=result.agentReviewPreview??result.preview;if(!current)throw Error('Current quote preparation is unavailable. You can still continue in the editable workspace.');setPreview(current);setNotice('');};
 useEffect(()=>{if(providedPreview||preview||busy||attempted.current)return;run('Preparing the current quotation summary…',async()=>{attempted.current=true;try{await load();}catch(error){setNotice(error instanceof Error?error.message:'The quote needs review. You can continue in the editable workspace.');}});},[providedPreview,preview,busy,run]);
 const open=(result:CompletionResponse)=>{const w=result.nativeWorkspace;if(!w||!/^([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$/i.test(w.quoteId)||![`/${workspaceSlug}/quotes/${w.quoteId}`,`/${workspaceSlug}/quotes/${w.quoteId}/customer-edit`].includes(w.href))throw Error('Native workspace was not verified. Refresh this saved job before retrying.');router.push(w.href);};
 return <section className="qc-owner-card" aria-label="Create quotation"><h2>Continue to your quotation</h2>
  <p>Use the prepared items in the existing quote builder, or open the editable workspace to finish missing information yourself. Source drawings and outstanding findings stay linked to this job.</p>
  {notice&&<p role="status">{notice}</p>}
  {preview&&<><p>{preview.lines.length} prepared items · {preview.unresolved.length} remaining requirements. These are the current native quantities and direct costs; your quotation settings are applied in the native editor.</p>
   <details><summary>Prepared items</summary><ul>{preview.lines.map(line=><li key={line.requirement}>{line.name}: {line.nativeQuantity} {line.quantityUnit} · materials {preview.currency} {line.materialCost.toFixed(2)} · labour {preview.currency} {line.labourCost.toFixed(2)}</li>)}</ul></details>
   {preview.quotePreference?.pricing&&<p>Remembered pricing: {preview.quotePreference.pricing.basis==='gross-margin'?'gross margin on selling price':'markup on cost'} · materials {preview.quotePreference.pricing.materialPercent??'native default'}% · labour {preview.quotePreference.pricing.labourPercent??'native default'}%.</p>}
  </>}
  <div className="qc-owner-actions">
   <QcButton variant="primary" disabled={busy||!preview} onClick={()=>run('Creating your native quotation…',async()=>{if(!preview)throw Error('Prepare the current summary first.');open(await command('roof-cost-complete',{fingerprint:preview.fingerprint,approved:true}));})}>Confirm and create quotation</QcButton>
   <QcButton disabled={busy} onClick={()=>run('Opening the editable workspace…',async()=>open(await command('native-workspace-open')))}>Continue in editable workspace</QcButton>
   {!preview&&<QcButton disabled={busy} onClick={()=>run('Refreshing the prepared quotation…',load)}>Refresh quotation summary</QcButton>}
  </div>
  <p>Creating the draft does not send it. Use the standard quotation editor to adjust customer details, presentation and prices, then choose when to send.</p>
 </section>;
}
