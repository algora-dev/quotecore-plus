import {test} from 'node:test';
import assert from 'node:assert/strict';
import {calibrationFixture} from './r72-calibration-fixture';
import {initialState,type State} from '../../app/lib/intelligence/owner-pilot/core';
import {ensureJobSources,jobSourceSummaries,sourceStorageSegment,type JobSources} from '../../app/lib/intelligence/owner-pilot/job-sources';
import {buildReviewTasks} from '../../app/lib/intelligence/owner-pilot/review-tasks';
import {agentGeometryFingerprint} from '../../app/lib/intelligence/roofing/agent-review';
import {scopeText} from '../../app/lib/intelligence/roofing/intake-scope';

const id=(n:number)=>`b1000000-0000-4000-8000-${String(n).padStart(12,'0')}`,at='2026-12-05T12:00:00.000Z';
function legacy():State{
 const {state}=calibrationFixture();
 return {...state,scope:scopeText(['covering','underlay','insulation'],''),estimatingAgent:{version:1,sourceHash:state.source!.hash,mode:'native',stage:'review',page:1,tried:[1],group:null,receipts:[],message:'Retained native candidate.',revision:3,reviewPreparedAt:at}};
}

test('legacy source summaries restore actual review tasks without migrating state or changing native price fingerprints',()=>{
 const state=legacy(),before=JSON.stringify(state),fingerprint=agentGeometryFingerprint(state),sources=jobSourceSummaries(state);
 assert.equal(sources.length,1);assert.equal(sources[0].id,'legacy');assert.equal(sources[0].sourceHash,state.source!.hash);
 assert.equal(sources[0].kind,'pdf');assert.equal(sources[0].page,1);assert.equal(sources[0].status,'prepared');assert.equal(sources[0].isPrimary,true);
 const packet=buildReviewTasks({state,jobId:id(1),revision:3,actorId:id(2),sources});
 assert.equal(packet.tasks.some(t=>t.id==='source:missing'),false);
 assert.ok(packet.tasks.some(t=>t.id==='quantity:insulation'),'The retained drawing must surface its actual unresolved requested scope.');
 assert.equal(JSON.stringify(state),before);assert.equal(state.jobSources,undefined);assert.equal(agentGeometryFingerprint(state),fingerprint);
 assert.equal(sourceStorageSegment(state),'');
});

test('dual legacy source summaries preserve separate identities and existing reviewed-primary selection without mutating either workspace',()=>{
 const state=legacy(),modelHash='b'.repeat(64);
 state.structured={source:{name:'roof.dxf',hash:modelHash,bytes:12,format:'dxf'},note:'Retained source only'};
 state.roofCostReview={fingerprint:'c'.repeat(64),source:'model',sourceHash:modelHash,sourceFingerprint:'d'.repeat(64),jobRevision:2,collectionRevision:'e'.repeat(64),selections:[],actor:id(2),at};
 const before=JSON.stringify(state),sources=jobSourceSummaries(state);
 assert.deepEqual(sources.map(s=>[s.id,s.kind,s.sourceHash,s.isPrimary]),[['legacy','pdf',state.source!.hash,false],['legacy-model','dxf',modelHash,true]]);
 assert.equal(sources[0].status,'prepared');assert.equal(sources[1].faces,0);assert.equal(sources[1].priced,0);
 assert.equal(JSON.stringify(state),before);assert.equal(state.jobSources,undefined);assert.equal(state.source!.hash,'a'.repeat(64));assert.equal(state.structured.source.hash,modelHash);
});

test('existing source inventories retain their IDs, exclusions and active native work without creating a legacy duplicate',()=>{
 const projected=ensureJobSources(legacy()),source=projected.jobSources!.files[0];
 const files:JobSources['files']=[{...source,id:id(10),legacy:undefined},{...source,id:id(11),legacy:undefined,hash:'b'.repeat(64),name:'support.pdf',excluded:true,workspace:{...source.workspace,source:{name:'support.pdf',hash:'b'.repeat(64),bytes:1},pdfEvidence:undefined,estimatingAgent:undefined,dossier:undefined,pdfNativePage:undefined}}];
 const state:State={...projected,jobSources:{version:1,files,activeId:id(10),primaryId:id(10)}},before=JSON.stringify(state),sources=jobSourceSummaries(state);
 assert.deepEqual(sources.map(s=>s.id),[id(10),id(11)]);assert.equal(sources[0].status,'prepared');assert.equal(sources[0].isActive,true);assert.equal(sources[1].status,'excluded');assert.equal(sources[1].isPrimary,false);
 assert.equal(JSON.stringify(state),before);
});

test('an actually empty job still has no source summary and still asks for its drawings',()=>{
 const state=initialState('Empty','Roof covering'),sources=jobSourceSummaries(state);assert.deepEqual(sources,[]);assert.equal(state.jobSources,undefined);
 const review=buildReviewTasks({state,jobId:id(1),revision:1,actorId:id(2),sources});assert.ok(review.tasks.some(t=>t.id==='source:missing'));
});
