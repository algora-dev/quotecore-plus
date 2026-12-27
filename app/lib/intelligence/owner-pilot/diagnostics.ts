/** Isolated support telemetry. No request/response bodies, user IDs, file names,
 * document contents, commercial values, URLs, credentials or raw exceptions. */
import {randomUUID} from 'node:crypto';
import {ownerPilotEnabled} from './access';
import {workerFailureCategories} from '../structured-geometry/worker-response';
const operations=new Set(`file-mint file-register file-open file-select file-primary file-exclude job-start job-next job-pause job-resume job-scope review-action agent-triage agent-plan-mint agent-plan-register agent-image-page agent-saved-roof-fallback agent-image-calibrate agent-image-pitches agent-select-layer agent-model-planes business-preferences business-preference-save roof-cost-agent-preview roof-cost-agent-confirm roof-cost-complete native-workspace-open agent-select-group agent-select-component agent-resume agent-status agent-inspect agent-inspect-page agent-correct agent-start agent-next agent-calibrate agent-reprice agent-scope-decision agent-recover native-component-replace pdf-proposal-correction scan-route image-mint image-register data-export quote-data-export pdf-plan-review pdf-reconstruct-dossier pdf-3d-page list rules company-defaults historical-defaults-preview historical-defaults-approve company-defaults-preview company-defaults-approve teach revoke create get libraries open recover roof-cost-handoff-options roof-cost-handoff roof-cost-handoff-confirm roof-cost-read-reviewed roof-cost-revoke roof-cost-method-revoke roof-cost-options roof-cost-prepare roof-cost-prepare-proposal roof-cost-method-preview roof-cost-method-approve roof-cost-preview roof-cost-confirm roof-requirements roof-scope-decision roof-scope-batch mint register model-mint model-register model-extract pdf-dossier pdf-reconstruct pdf-geometry-material pdf-native-offcuts pdf-native-review model-revision-compare pdf-paths pdf-path-selection model-reconstruct model-review model-offcuts model-quantities scan offcuts settings calibrate review bip-get bip-start bip-native-activation-history bip-activate-native-component bip-check-native-activation bip-stage-native-draft bip-approve-native-configuration bip-load-native-configuration bip-review-native-draft bip-prepare-native-draft bip-change bip-evidence bip-revoke-native-preparation bip-reserve bip-request-deletion bip-delete-original bip-recover bip-mint bip-price-match bip-analyse bip-open bip-register interview-read interview-change interview-preview-defaults interview-approve-defaults private-knowledge native-import-confirm native-import-stage native-import-selection native-import-delete client-upload client-source-open page-open invalid`.split(' '));
operations.add('native-quote-edit-review');
operations.add('native-quote-edit-approve');
operations.add('agent-image-scale-evidence');
operations.add('agent-image-pitch-evidence');
operations.add('agent-image-junction');
operations.add('agent-save-roof-review');
operations.add('agent-image-scale-confirm');
operations.add('agent-image-scale-override');
operations.add('agent-image-junction-evidence');
operations.add('agent-material-preview');
operations.add('agent-material-settings');
operations.add('agent-pdf-footprint');
operations.add('agent-retry-native');
operations.add('native-workspace-seed-takeoff');
const failureCategories=new Set<string>([
 ...workerFailureCategories,
 'footprint_unresolved',
 'scan_incomplete','scan_provider_failure','scan_refusal','scan_invalid_geometry','scan_invalid_response','junction_invalid','junction_model_mismatch',
 'scan_duplicate_receipt','scan_model_mismatch','scan_unexpected_action','scan_invalid_provenance',
 'triage_incomplete','triage_provider_failure','triage_refusal','triage_invalid_choice','triage_invalid_response',
 'triage_duplicate_receipt','triage_model_mismatch','triage_unexpected_action','triage_invalid_provenance',
]);
const stages=new Set(['request','auth','validate','execute','stage','confirm','readback','worker','complete']);
const knownCodes=new Set(['42501','23505','23503','23514','23502','40001','40P01','55P03','57014','22023','22003','42P01','42703','42883','P0001','PGRST202','PGRST205','forbidden','phase_off','access_changed','permissions_changed','invalid','too_large','migration_required','conflict','pending_creation','unavailable','origin','unauthenticated']);
export function diagnosticsEnabled(company:string,host:string,env:Record<string,string|undefined>=process.env){return env.QC_INTELLIGENCE_DIAGNOSTICS==='true'&&company===env.QC_INTELLIGENCE_DIAGNOSTICS_COMPANY&&ownerPilotEnabled(company,host,env);}
export function errorCategory(error:unknown):string{
 const code=error&&typeof error==='object'&&'code' in error?String(error.code):'';
 if(knownCodes.has(code))return code;
 const category=error instanceof Error&&'category' in error?error.category:null;
 if(typeof category==='string'&&failureCategories.has(category))return category;
 // Classification only: never emit free-form exception text.
 const msg=error instanceof Error?error.message:'';
 if(/migration|database.*configured|schema|function.*not found/i.test(msg))return 'configuration';
 if(/\b(?:changed|stale|revision|conflict|already|duplicate)\b/i.test(msg))return 'conflict';
 if(/permission|access|authoriz|not enabled/i.test(msg))return 'access';
 if(/worker|extract|geometry|storage|upload|file unavailable/i.test(msg))return 'source_processing';
 if(/verify|readback|confirm|receipt/i.test(msg))return 'verification';
 return 'operation_failed';
}
export function supportTrace(company:string,host:string,operation:unknown,env:Record<string,string|undefined>=process.env,emit:(line:string)=>void=line=>console.info(line)){
 const enabled=diagnosticsEnabled(company,host,env),id=randomUUID(),started=Date.now(),op=typeof operation==='string'&&operations.has(operation)?operation:'invalid';
 function log(stage:string,outcome:'start'|'ok'|'error',error?:unknown){if(!enabled)return;try{emit(JSON.stringify({event:'qc.intelligence.support.v1',ref:id,operation:op,stage:stages.has(stage)?stage:'execute',outcome,elapsed_ms:Math.max(0,Date.now()-started),at:new Date().toISOString(),...(outcome==='error'?{category:errorCategory(error)}:{})}));}catch{/* Diagnostics must not alter application outcomes. */}}
 return {ref:enabled?id:null,log,headers:():Record<string,string>=>enabled?{'X-QC-Support-Ref':id}:{},message:(message:string)=>enabled?`${message} (Support: ${id})`:message};
}
