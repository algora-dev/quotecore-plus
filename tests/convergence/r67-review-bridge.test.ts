import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {join} from 'node:path';
import {initialState,type State} from '../../app/lib/intelligence/owner-pilot/core';
import {parsePdfPaths} from '../../app/lib/intelligence/structured-geometry/pdf-evidence';
import {parseDossier} from '../../app/lib/intelligence/structured-geometry/roof-recognition';
import {ownerCalibration,provisionalCalibration,nextCalibration} from '../../app/lib/intelligence/owner-pilot/agent-calibration';
import {candidateGroups,type EstimatingAgent} from '../../app/lib/intelligence/owner-pilot/estimating-agent';
import {prepareAgentRoofReview,restoredAgentRoof,agentGeometryFingerprint,type AgentRoofReview} from '../../app/lib/intelligence/roofing/agent-review';
import {requirementReview} from '../../app/lib/intelligence/roofing/requirements';
import {scopeText} from '../../app/lib/intelligence/roofing/intake-scope';

const actor='22222222-2222-4222-8222-222222222222';
const at='2026-12-04T12:00:00.000Z';
const dir=process.env.QC_PLAN_REVIEW_FIXTURES!;
function hip():State{
 const raw=JSON.parse(readFileSync(join(dir,'hip-paths.json'),'utf8')),dr=JSON.parse(readFileSync(join(dir,'hip-dossier.json'),'utf8'));
 const document=parsePdfPaths(raw,raw.sourceHash,1),dossier=parseDossier(dr,raw.sourceHash),ids=candidateGroups(document)[0].ids;
 const a:EstimatingAgent={version:1,sourceHash:document.sourceHash,mode:'native',stage:'review',page:1,tried:[1],group:0,receipts:[],message:'Prepared',revision:4};
 return {...initialState('Synthetic hip',scopeText(['covering'],'')),source:{name:'hip.pdf',hash:document.sourceHash,bytes:1},pdfNativePage:1,pdfEvidence:{document,agentCalibration:ownerCalibration(document,{sourceHash:document.sourceHash,page:1,confirmed:true,method:'owner-scale',denominator:72/.0254/100},undefined,ids)},dossier,estimatingAgent:a};
}
type Reviewed=State&{agentRoofReview:AgentRoofReview};
const reviewed=(s=hip()):Reviewed=>({...s,agentRoofReview:prepareAgentRoofReview(s,actor,at)});
const copy=<T>(v:T):T=>JSON.parse(JSON.stringify(v));

test('explicit review restores the exact native hip candidate without promoting approval flags or altering source geometry',()=>{
 const state=hip(),original=JSON.stringify(state);assert.equal(restoredAgentRoof(state),null);
 const saved=reviewed(state),roof=restoredAgentRoof(saved,actor)!;
 assert.equal(JSON.stringify(state),original);assert.equal(saved.pdfEvidence!.selection,undefined);
 assert.equal(roof.quantityApproved,false);assert.equal(roof.absoluteAccuracyVerified,false);assert.equal(roof.commercialAuthorized,false);
 assert.equal(roof.source,'pdf');assert.equal(roof.inputFingerprint,agentGeometryFingerprint(saved));
 const covering=requirementReview(roof).find(r=>r.id==='covering')!;
 assert.ok(Math.abs(covering.quantity!.value!-60/Math.cos(Math.PI/6))<1e-6);
 assert.deepEqual(restoredAgentRoof(copy(saved),actor),roof);
});

test('provisional scale or incomplete preparation cannot create an owner-reviewed source',()=>{
 const s=hip(),p=s.pdfEvidence!.document;
 const provisional={...s,pdfEvidence:{...s.pdfEvidence!,agentCalibration:provisionalCalibration(p,'No dimension found.',undefined,candidateGroups(p)[0].ids)}};
 assert.throws(()=>prepareAgentRoofReview(provisional,actor,at),/calibration/);
 assert.throws(()=>prepareAgentRoofReview({...s,estimatingAgent:{...s.estimatingAgent!,stage:'geometry'}},actor,at),/finish/);
 assert.throws(()=>prepareAgentRoofReview({...s,estimatingAgent:{...s.estimatingAgent!,running:{id:'inflight',at}}},actor,at),/idle/);
 assert.throws(()=>prepareAgentRoofReview({...s,estimatingAgent:{...s.estimatingAgent!,group:null}},actor,at),/selected/);
});

test('source, selected view, calibration version, native evidence, correction, scope and policy changes cannot replay review',()=>{
 const base=reviewed();
 const mutations:((s:Reviewed)=>void)[]=[
  s=>{s.source!.hash='a'.repeat(64)},
  s=>{s.pdfNativePage=2},
  s=>{s.estimatingAgent!.group=1},
  s=>{s.pdfEvidence!.agentCalibration!.denominator*=2},
  s=>{s.pdfEvidence!.agentCalibration!.version=(s.pdfEvidence!.agentCalibration!.version??1)+1},
  s=>{s.pdfEvidence!.document.width+=1},
  s=>{s.pdfEvidence!.document.engine+='-changed'},
  s=>{s.pdfEvidence!.document.topology!.cells[0].ring[0][0]+=.01},
  s=>{s.dossier!.pages[0].hits=[]},
  s=>{s.scope+=' plus insulation'},
  s=>{s.policy={...s.policy,limitPercent:0}},
  s=>{s.waste=4},
 ];
 for(const mutate of mutations){const changed=copy(base);mutate(changed);assert.throws(()=>restoredAgentRoof(changed,actor));}
});

test('a scale change preserves the original receipt as history but requires new review and recalculates physical area',()=>{
 const old=reviewed(),s=copy(old),p=s.pdfEvidence!.document,ids=candidateGroups(p)[0].ids,c=s.pdfEvidence!.agentCalibration!;
 s.pdfEvidence!.agentCalibration=nextCalibration(p,{...c,denominator:c.denominator*2},c,ids);
 assert.throws(()=>restoredAgentRoof(s,actor));s.agentRoofReview=prepareAgentRoofReview(s,actor,at);
 const oldArea=restoredAgentRoof(old,actor)!.quantities.find(q=>q.basis==='gross-surface')!.value!;
 const newArea=restoredAgentRoof(s,actor)!.quantities.find(q=>q.basis==='gross-surface')!.value!;
 assert.ok(Math.abs(newArea/oldArea-4)<1e-8);assert.notEqual(old.agentRoofReview.geometryFingerprint,s.agentRoofReview.geometryFingerprint);
});

test('later server revisions and cost/scope acknowledgements do not invalidate unchanged geometry; actor and authority are checked',()=>{
 const s=reviewed(),fingerprint=agentGeometryFingerprint(s);s.estimatingAgent!.revision+=3;s.estimatingAgent!.message='Price checked';
 s.roofScopeHistory=[{requirement:'covering',applicability:'applicable',reason:'Confirmed scope',fingerprint,actor,at,jobRevision:7}];
 assert.equal(restoredAgentRoof(s,actor)!.inputFingerprint,fingerprint);
 assert.throws(()=>restoredAgentRoof(s,'other-actor'),/actor/);
 const forged=copy(s);(forged.agentRoofReview as unknown as Record<string,unknown>).quantityApproved=true;assert.throws(()=>restoredAgentRoof(forged,actor),/authority/);
});

test('missing pitch remains a quantity-specific hold after explicit review; acknowledgment never invents slope',()=>{
 const s=hip();s.dossier={...s.dossier!,pages:s.dossier!.pages.map(p=>({...p,hits:p.hits.filter(h=>h.kind!=='pitch')}))};
 const restored=restoredAgentRoof(reviewed(s),actor)!;
 assert.equal(restored.quantities.find(q=>q.basis==='gross-surface')!.value,null);
 assert.equal(requirementReview(restored).find(r=>r.id==='covering')!.quantity,null);
 assert.ok(restored.quantities.find(q=>q.basis==='projected-area')!.value!>0);
});
