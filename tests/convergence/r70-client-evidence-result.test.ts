import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {join} from 'node:path';
import {initialState,type State} from '../../app/lib/intelligence/owner-pilot/core';
import {ownerClientResult} from '../../app/lib/intelligence/owner-pilot/client-result';
import {sourceWorkspace,type JobSource} from '../../app/lib/intelligence/owner-pilot/job-sources';
import {parsePdfPaths} from '../../app/lib/intelligence/structured-geometry/pdf-evidence';
import {AGENT_EVIDENCE_VERSION} from '../../app/lib/intelligence/owner-pilot/agent-investigation';

test('public jobs retain useful inspection receipts while native caches and inactive sheet previews stay server-side',()=>{
 const raw=JSON.parse(readFileSync(join(process.env.QC_PLAN_REVIEW_FIXTURES!,'hip-paths.json'),'utf8'));
 const document=parsePdfPaths(raw,raw.sourceHash,1),hash=document.sourceHash;
 const state:State={...initialState('Projection test','Roofing'),source:{hash,name:'source.pdf',bytes:100},pdfEvidence:{document},estimatingAgent:{version:1,sourceHash:hash,mode:'agent',stage:'review',page:1,tried:[1],group:null,receipts:[],revision:2,message:'Review ready',investigation:{version:1,runtimeVersion:AGENT_EVIDENCE_VERSION,sourceHash:hash,pages:[{page:2,key:'source-bound-cache',document:{...document,page:2,engine:'server-only-native-cache'}}],receipts:[{key:'inspection',tool:'inspect_supporting_page',sourceHash:hash,page:2,status:'complete',cache:'worker',nativeRequests:1,durationMs:120,result:{version:AGENT_EVIDENCE_VERSION,sourceHash:hash,kind:'inspect_supporting_page',data:{large:'server-only-tool-evidence '+ 'x'.repeat(100_000)},limitations:[]}}]}}};
 state.agentMaterialPlan={version:1,adapterVersion:'qc.agent-material.v1',sourceHash:hash,inputFingerprint:'a'.repeat(64),componentId:'11111111-1111-4111-8111-111111111111',componentRevision:'b'.repeat(64),settingsFingerprint:'c'.repeat(64),status:'prepared',durationMs:10,provisional:false,groups:[{id:'roof',label:'Current roof',faceIds:['face'],svg:'<svg><!-- current-sheet-preview '+ 's'.repeat(200_000)+' --></svg>',newSheets:1,reusedPositions:0,nativeQuantityFingerprint:'d'.repeat(64),nativeEngineVersion:'existing-native-engine'}],commercialAuthorized:false,orderReady:false};
 const file=(id:string,source:State):JobSource=>({id,name:source.source!.name,kind:'pdf',bytes:100,hash:source.source!.hash,status:'ready',workspace:sourceWorkspace(source)});
 const other:State={...state,agentMaterialPlan:{...state.agentMaterialPlan,groups:state.agentMaterialPlan.groups.map(g=>({...g,svg:'<svg><!-- inactive-sheet-preview '+ 't'.repeat(1_000_000)+' --></svg>'}))}};
 state.jobSources={version:1,activeId:'11111111-1111-4111-8111-111111111111',primaryId:'11111111-1111-4111-8111-111111111111',files:[file('11111111-1111-4111-8111-111111111111',state),file('22222222-2222-4222-8222-222222222222',other)]};
 const before=JSON.stringify(state),result=ownerClientResult({job:{id:'job',state},jobs:[{id:'job',state}]}),encoded=JSON.stringify(result);
 assert.equal(encoded.includes('server-only-native-cache'),false);assert.equal(encoded.includes('server-only-tool-evidence'),false);assert.equal(encoded.includes('inactive-sheet-preview'),false);
 assert.equal(encoded.split('current-sheet-preview').length-1,1);
 assert.deepEqual(result.job.state.pdfEvidence,state.pdfEvidence);assert.deepEqual(result.job.state.estimatingAgent!.investigation!.pages,[]);
 assert.equal(result.job.state.estimatingAgent!.investigation!.receipts[0].durationMs,120);assert.equal(result.job.state.estimatingAgent!.investigation!.receipts[0].sourceHash,hash);
 for(const f of result.job.state.jobSources!.files){assert.equal(f.workspace.agentMaterialPlan,undefined);assert.deepEqual(f.workspace.estimatingAgent!.investigation!.pages,[]);assert.equal(f.workspace.estimatingAgent!.investigation!.receipts[0].result,undefined);}
 assert.equal(result.jobs[0].state.estimatingAgent,undefined);assert.equal(result.jobs[0].state.agentMaterialPlan,undefined);
 assert.ok(encoded.length<250_000,`Only the current native sheet preview and small progress receipts belong in this response (${encoded.length} chars)`);
 assert.equal(JSON.stringify(state),before);
});
