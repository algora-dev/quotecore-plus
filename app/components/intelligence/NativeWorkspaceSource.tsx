import {createSupabaseServerClient} from '@/app/lib/supabase/server';
import type {SupabaseClient} from '@supabase/supabase-js';
import {parseNativeWorkspaceContext} from '@/app/lib/intelligence/owner-pilot/native-workspace';
import {QcLinkButton} from '../ui/v2/QcButton';
import {UnassignedMeasurements} from './UnassignedMeasurements';

/** The source findings stay beside the existing native editors. This is an
 * internal review aid; it never appears in the customer PDF or public link. */
type Props={quoteId:string;companyId:string;workspaceSlug:string};
export async function loadNativeWorkspaceSource({quoteId,companyId,workspaceSlug}:Props){
 const client=await createSupabaseServerClient() as unknown as SupabaseClient;
 const link=await client.from('intelligence_native_workspaces').select('job_id,context,profile:preference_snapshot->profile->>profileFamily,applied:preference_snapshot->linePriceRule->>profileFamily').eq('quote_id',quoteId).eq('company_id',companyId).maybeSingle();
 // Existing native quotes have no linkage; old databases keep their normal UI.
 if(link.error||!link.data)return null;
 let source;try{source=parseNativeWorkspaceContext(link.data.context);}catch{return null;}
 if(source.jobId!==link.data.job_id)return null;
 const count=(source.totalFindings??source.findings.length)+source.preferenceIssues.length,sourceCount=source.totalSources??source.sources.length;
 const sourceReview=<aside className="mx-auto mb-4 w-full rounded-xl border border-orange-200 bg-orange-50/60 p-4 text-sm text-slate-800" aria-label="Intelligence source and remaining work">
  <div className="flex flex-wrap items-center justify-between gap-3"><div><h2 className="font-semibold">{count?'Source review and remaining work':'Prepared from your Intelligence job'}</h2><p>{source.title} · {sourceCount} retained source file{sourceCount===1?'':'s'}. {count?`${count} finding${count===1?'':'s'} retained for you to review or resolve here.`:'The source review is available whenever you need it.'}</p></div><QcLinkButton href={`/${workspaceSlug}/intelligence?job=${source.jobId}`}>Open source and review</QcLinkButton></div>
  {count>0&&<details className="mt-3"><summary>Show remaining findings</summary><ul className="mt-2 list-disc space-y-2 pl-5">{source.findings.map(f=><li key={f.id}><strong>{f.title}</strong> — {f.found}{f.how.length>0&&<p>{f.how.join(' ')}</p>}</li>)}{source.preferenceIssues.map((issue,i)=><li key={`preference-${i}`}>{issue}</li>)}</ul></details>}
  {(source.totalFindings??0)>source.findings.length&&<p className="mt-2">Showing the first {source.findings.length} findings. Open the source review for the complete list and full instructions.</p>}
  <p className="mt-2 text-xs text-slate-600">This is the source review saved when you last continued from Intelligence. Your edits in this workspace remain under your control.</p>
  {link.data.profile&&<p className="mt-2 text-xs text-slate-600">
   {link.data.applied===link.data.profile&&<>Your personal preference for {String(link.data.profile).replace('-',' ')} roofs hid line prices at creation. </>}
   After saving the customer quote, open the source review and choose <strong>Review saved quote changes</strong> to compare line prices.
  </p>}
 </aside>;
 return {sourceReview,jobId:source.jobId,sources:source.sources};
}

/** Customer editing only gets a source viewer. The builder supplies the
 * library and the callback that updates its live components and totals. */
export async function NativeWorkspaceSource(props:Props){
 const source=await loadNativeWorkspaceSource(props);
 return source?<UnassignedMeasurements key={props.quoteId} quoteId={props.quoteId} {...source}/>:null;
}
