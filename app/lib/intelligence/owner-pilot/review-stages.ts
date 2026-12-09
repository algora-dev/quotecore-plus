/** Display-only review navigation. A view change never records a review,
 * changes an estimate, or alters the server packet's approval bindings. */
import type {ReviewTask,ReviewTaskPacket} from './review-tasks';

export const REVIEW_STAGES=[
 {id:'overview',label:'Overview',description:'See the job status, suggested checks and next action. Open any review view when useful.'},
 {id:'calibration',label:'Calibration',description:'Check the source drawing, scale and roof region.'},
 {id:'plan',label:'Roof plan',description:'Check the traced faces and original measured lengths against the plan.'},
 {id:'model',label:'3D roof',description:'Rotate the same measured roof and inspect its faces and joins.'},
 {id:'materials',label:'Materials',description:'Review products, sheet placement, purchased stock and allowances.'},
 {id:'quote',label:'Quotation',description:'Confirm the current estimate and open its customer document in the existing quote builder.'},
] as const;
export type ReviewStage=typeof REVIEW_STAGES[number]['id'];
export function reviewStageForAction(action:string):ReviewStage|null{
 if(['calibrate','choose_page','choose_group','choose_layer','choose_source','inspect_source'].includes(action))return 'calibration';
 if(['inspect_plan','edit_geometry'].includes(action))return 'plan';
 if(action==='inspect_3d')return 'model';
 if(['choose_component','reprice','edit_scope','review_memory'].includes(action))return 'materials';
 if(action==='review_estimate')return 'quote';
 return null;
}
export function reviewStageForTask(task:ReviewTask):ReviewStage{
 if(task.kind==='source'||task.kind==='calibration')return 'calibration';
 if(task.kind==='geometry')return task.actions[0]?.kind==='inspect_3d'?'model':'plan';
 if(task.kind==='estimate')return 'quote';
 return 'materials';
}
export function reviewPacketForStage(packet:ReviewTaskPacket|null,stage:ReviewStage):ReviewTaskPacket|null{
 if(!packet)return null;
 const tasks=stage==='overview'?packet.tasks:packet.tasks.filter(task=>reviewStageForTask(task)===stage);
 // Preserve the complete packet fingerprint. The server checks this exact
 // binding and task identity when an owner acts from a filtered view.
 return {...packet,tasks,counts:{held:tasks.filter(t=>t.status==='held').length,needsReview:tasks.filter(t=>t.status==='needs-review').length,resolved:tasks.filter(t=>t.status==='resolved').length}};
}
