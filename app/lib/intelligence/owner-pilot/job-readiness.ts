/** A display projection of the current native findings. It never clears a
 * hold, records a visit as approval, or authorizes native quote writes. */
import type {ReviewTask,ReviewTaskPacket} from './review-tasks';

export type JobReadinessInput={
 revision:number;packet:ReviewTaskPacket|null;agentCurrent:boolean;agentStage?:string;
 processing?:'running'|'paused'|'review';hasCandidate:boolean;hasPrice:boolean;
 scaleReady:boolean;provisional:boolean;primaryActive:boolean;reviewed?:boolean;
};
export type JobReadiness={
 status:'preparing'|'needs-input'|'review-suggested'|'ready';title:string;description:string;
 required:ReviewTask[];suggested:ReviewTask[];scopeChecks?:ReviewTask[];recorded:ReviewTask[];
 current:boolean;canPrepareEstimate:boolean;partialDraft:boolean;pricingNotice:boolean;missingPreparation:string[];
};
/** The routine estimate confirmation is the next action, not a warning that
 * every otherwise complete job has an unresolved problem. Other estimate
 * findings (for example stale pricing) remain in the actionable list. */
export function isRoutineEstimateReview(task:ReviewTask):boolean{
 return task.id==='estimate:review'&&task.kind==='estimate'&&task.priority==='review'&&task.status==='needs-review';
}
/** True technical blockers that prevent transferring verified measurements into
 * Job Space (missing source, unconfirmed/provisional scale, missing geometry or
 * pitch, incomplete roof coverage or stale estimate). Unrelated scope and
 * component holds may still allow verified measurements to transfer. */
export function isHardTransferBlocker(task:ReviewTask):boolean{
 if(task.status!=='held'||task.priority!=='blocker')return false;
 return task.kind==='source'||task.kind==='calibration'||task.id==='geometry:unavailable'||task.id==='geometry:group'||task.id==='geometry:pitch'||task.id==='geometry:coverage'||task.id==='estimate:stale';
}
export function blocksEstimateApproval(task:ReviewTask):boolean{
 return isHardTransferBlocker(task)||task.status!=='resolved'&&task.explicitScope===true&&task.id.startsWith('quantity:');
}
export function isDeferredScopeCheck(task:ReviewTask):boolean{
 return task.status!=='resolved'&&task.id.startsWith('quantity:')&&!task.explicitScope;
}
export function buildJobReadiness(input:JobReadinessInput):JobReadiness{
 const packet=input.packet?.revision===input.revision?input.packet:null;
 const current=!!packet&&input.agentCurrent;
 const tasks=packet?.tasks??[];
 const scopeChecks=tasks.filter(isDeferredScopeCheck);
 const remaining=tasks.filter(t=>!scopeChecks.includes(t));
 const measurementsReady=current&&input.primaryActive&&input.hasCandidate&&input.scaleReady&&!input.provisional;
 const needsAction=(t:ReviewTask)=>blocksEstimateApproval(t)
  ||t.status==='held'&&t.priority==='blocker'&&!(measurementsReady&&input.agentStage==='review'&&t.kind==='component');
 const required=remaining.filter(needsAction);
 const suggested=remaining.filter(t=>t.status!=='resolved'&&!isRoutineEstimateReview(t)&&!needsAction(t));
 const recorded=tasks.filter(t=>t.status==='resolved');
 const missingPreparation:string[]=[];
 if(!current)missingPreparation.push('Current preparation and review findings are not available yet.');
 if(!input.primaryActive)missingPreparation.push('Return to the measurement source to prepare its estimate.');
 if(!input.hasCandidate&&!required.some(t=>t.kind==='geometry'||t.kind==='source'))missingPreparation.push('A measurable roof has not been prepared yet.');
 const missingGeometry=!input.hasCandidate&&required.some(t=>t.id==='geometry:unavailable');
 if(!missingGeometry&&(!input.scaleReady||input.provisional)&&!required.some(t=>t.kind==='calibration'))missingPreparation.push('Confirm the drawing scale or source units before importing measured quantities.');
 if(input.agentCurrent&&input.agentStage!=='review'&&!required.length)missingPreparation.push('Preparation has not reached its final estimate review.');
 const reviewReady=measurementsReady&&input.agentStage==='review'&&!required.length;
 const canPrepareEstimate=reviewReady&&input.hasPrice;
 const partialDraft=measurementsReady&&(required.length>0||scopeChecks.some(task=>task.status==='held'));
 const pricingPending=reviewReady&&!input.hasPrice;
 const pricingNotice=pricingPending&&!suggested.some(task=>task.kind==='component');
 const common={required,suggested,scopeChecks,recorded,current,canPrepareEstimate,partialDraft,pricingNotice,missingPreparation};
 if(input.processing==='running')return {...common,status:'preparing',title:'Preparing this job',description:'The engines are working through the retained drawings. Findings and editable work stay available as preparation progresses.'};
 if(!reviewReady)return {...common,status:'needs-input',title:required.length?'Some information needs attention':input.processing==='paused'?'Preparation is paused':'Preparation needs to continue',description:'You can address the items below or open the job workspace and finish the estimate there. Missing information remains recorded.'};
 if(pricingPending)return {...common,status:'review-suggested',title:'Measurements ready · pricing pending',description:'Open your editable draft to work with the measurements. Review products and prices when you are ready to prepare an estimate.'};
 if(suggested.length||scopeChecks.length)return {...common,status:'review-suggested',title:'Prepared · a few checks are suggested',description:'The current measurements and pricing are ready for estimate confirmation. Review the relevant findings when useful; you do not need to visit every view.'};
 return {...common,status:'ready',title:input.reviewed?'Review saved · ready for quotation':'Ready to prepare your quotation',description:'No outstanding native information holds were found in the current preparation. You can inspect any view or continue directly to the estimate and native quote builder.'};
}
