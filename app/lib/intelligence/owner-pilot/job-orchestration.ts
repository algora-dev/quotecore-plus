/** One persisted, resumable job. The browser advances bounded operations;
 * this is not a background queue or a second geometry engine. */
import type {State} from './core';
import {currentAgent} from './estimating-agent';
import {currentPageScan} from './page-image-binding';
import {beginAgent,canRetryNativePdf,recoverNativePdf} from './agent-intake';
import {activeJobSource,captureActiveSource,clearSourceWorkspace,ensureJobSources,markSourceContext,recommendedJobSource,selectJobSource,sourceHasRunningOperation} from './job-sources';

export function startJobPreparation(s:State,revision:number,mode:'native'|'agent',consent:boolean,now:string):State{
 if(sourceHasRunningOperation(s))throw Error('Recover the running operation before resuming preparation');
 let next=ensureJobSources(s);const set=next.jobSources!;
 if(!set.files.some(f=>f.status==='ready'&&!f.excluded))throw Error('Upload at least one supported source first');
 if(set.files.some(f=>f.status==='uploading'&&!f.excluded))throw Error('Finish or remove pending uploads first');
 // Already prepared source workspaces are reused. A changed job scope is
 // detected by selectJobSource and recalculated by the same native calculator.
 const files=set.files.map(f=>({...f,processed:false,error:undefined,workspace:f.workspace.estimatingAgent&&f.kind!=='reference'?{...f.workspace,estimatingAgent:beginAgent({...clearSourceWorkspace(s),...f.workspace,jobSources:{...set,activeId:f.id}},revision,mode)}:f.workspace}));
 // Root fields are the active native-engine projection. Update that projection
 // before selectJobSource captures it, so a restart cannot restore the old mode.
 const active=files.find(f=>f.id===set.activeId);if(active)next={...next,...active.workspace};
 next={...next,jobSources:{...set,files,processing:{status:'running',mode,consent:mode==='agent'&&consent,startedAt:now,phase:'inventory',inspectedIds:[],message:'Inspecting all source files before making measurement or product choices.'}}};
 const first=files.find(f=>!f.excluded&&f.status==='ready')!;
 return selectJobSource(next,first.id,revision);
}

export function finishJobInventory(s:State,revision:number,issue?:string):State{
 // A restart rebuilds its agents before inventory. Re-evaluate a failed PDF
 // fallback now that the worker has returned the retained document's pages.
 if(!issue&&s.dossier&&canRetryNativePdf(s)){
  s={...s,estimatingAgent:recoverNativePdf(s,revision,s.jobSources?.processing?.mode)};
 }
 let next=captureActiveSource(s);const set=next.jobSources!,active=activeJobSource(next),processing=set.processing;
 if(!active||!processing)throw Error('Current source inventory is unavailable');
 const inspectedIds=[...new Set([...(processing.inspectedIds??[]),active.id])];
 next={...next,jobSources:{...set,files:set.files.map(f=>f.id===active.id&&issue?{...f,error:issue}:f),processing:{...processing,inspectedIds}}};
 const pending=set.files.find(f=>f.status==='ready'&&!f.excluded&&!inspectedIds.includes(f.id));
 const first=pending??set.files.find(f=>f.status==='ready'&&!f.excluded)!;
 next=selectJobSource(next,first.id,revision);
 return {...next,jobSources:{...next.jobSources!,processing:{...processing,inspectedIds,phase:pending?'inventory':'prepare',message:pending?'Inspecting the remaining source files.':'Source inventory complete. Preparing measurements with relevant drawing evidence available.'}}};
}

export function finishJobSource(s:State,revision:number,issue?:string):State{
 let next=markSourceContext(s);const set=next.jobSources!,active=activeJobSource(next);
 if(!active||!set.processing)throw Error('Current processing source is missing');
 next={...next,jobSources:{...set,files:set.files.map(f=>f.id===active.id?{...f,processed:true,...(issue?{error:issue}:{} )}:f)}};
 next=captureActiveSource(next);
 const pending=next.jobSources!.files.find(f=>f.status==='ready'&&!f.excluded&&!f.processed);
 if(pending){next=selectJobSource(next,pending.id,revision);return {...next,jobSources:{...next.jobSources!,processing:{...set.processing,message:'Continuing with the next attached source.'}}};}
 const explicit=next.jobSources!.primarySelection==='owner'&&next.jobSources!.files.find(f=>f.id===next.jobSources!.primaryId&&f.status==='ready'&&!f.excluded&&f.kind!=='reference');
 const best=recommendedJobSource(next),primary=explicit?explicit.id:best?.id??next.jobSources!.primaryId??active.id;
 next=selectJobSource(next,primary,revision);
 const savedAgent=currentAgent(next);
 const message=savedAgent?.stage==='image'||savedAgent?.stage==='held'||savedAgent?.extraction==='image'&&!currentPageScan(next)
  ?'Preparation stopped before the roof could be measured. Review the recovery options for the saved drawing.'
  :'Review the retained drawing, available measurements and outstanding checks.';
 return {...next,jobSources:{...next.jobSources!,primaryId:primary,primarySelection:explicit?'owner':'recommended',primaryReason:explicit?'Owner selected this retained source for measurements. Other files remain available for comparison.':best?.reason??'Review the supported work from this retained source.',processing:{...set.processing,status:'review',message}}};
}

export function jobStep(s:State):'start'|'step'|'finish'|'reference'|'paused'{
 const file=activeJobSource(s),processing=s.jobSources?.processing;
 if(!processing||processing.status!=='running')return 'paused';
 if(!file||file.status!=='ready'||file.excluded)throw Error('Current processing file is unavailable');
 if(file.kind==='reference')return 'reference';
 const agent=currentAgent(s);if(!agent)return 'start';
 if(['review','held','calibration'].includes(agent.stage))return 'finish';
 if(agent.stage==='image'&&(!processing.consent||processing.mode!=='agent'))return 'finish';
 return 'step';
}
