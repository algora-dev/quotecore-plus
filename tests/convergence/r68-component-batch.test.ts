import test from 'node:test';
import assert from 'node:assert/strict';
import {COMPONENT_BATCH_LIMIT,componentBatchFunction,currentComponentBatchOptions,mergeComponentBatch,validateComponentBatch} from '../../app/lib/intelligence/owner-pilot/agent-component-batch';
import type {AgentComponentOption,AgentComponentSelection} from '../../app/lib/intelligence/owner-pilot/estimating-agent';
import {nextTools,type EstimatingAgent} from '../../app/lib/intelligence/owner-pilot/estimating-agent';
import {initialState} from '../../app/lib/intelligence/owner-pilot/core';

const options:AgentComponentOption[]=[
 {requirement:'covering',label:'Roof covering',items:[{id:'roof-a',name:'Roof A',revision:'a'.repeat(64)},{id:'roof-b',name:'Roof B',revision:'b'.repeat(64)}]},
 {requirement:'underlay',label:'Underlay',items:[{id:'underlay-a',name:'Underlay A',revision:'c'.repeat(64)}]},
 {requirement:'gutter',label:'Gutter',items:[{id:'gutter-a',name:'Gutter A',revision:'d'.repeat(64)}]}
];
const roof:AgentComponentSelection={requirement:'covering',libraryId:'roof-a',libraryRevision:'a'.repeat(64),reason:'Matches the source profile and current approved preference.'};
const underlay:AgentComponentSelection={requirement:'underlay',libraryId:'underlay-a',libraryRevision:'c'.repeat(64),reason:'Matches the specified underlay.'};

test('a batch is offered only for several unresolved requirements, preserving the smaller single-choice contract',()=>{
 const sourceHash='f'.repeat(64),s={...initialState('Synthetic tool routing','Roofing'),source:{name:'roof.pdf',bytes:100,hash:sourceHash}};
 const a:EstimatingAgent={version:1,sourceHash,mode:'agent',stage:'audit',page:1,tried:[],group:null,receipts:[],message:'Current products',revision:1,componentOptions:[options[0]]};
 assert.deepEqual(nextTools(s,a),['choose_component','finish_review']);
 assert.deepEqual(nextTools(s,{...a,componentOptions:options}),['choose_components','choose_component','finish_review']);
 assert.deepEqual(nextTools(s,{...a,componentOptions:[]}),['finish_review']);
});

test('one strict function can choose several current products without rates or quantities',()=>{
 const tool=componentBatchFunction(options)!;
 assert.equal(tool.name,'choose_components');assert.equal(tool.strict,true);assert.equal(tool.parameters.additionalProperties,false);
 assert.deepEqual(tool.parameters.required,['reason','selections']);assert.equal(tool.parameters.properties.selections.items.anyOf.length,3);
 assert.ok(tool.parameters.properties.selections.items.anyOf.every(v=>v.additionalProperties===false));
 assert.deepEqual(tool.parameters.properties.selections.items.anyOf[0].properties.libraryId.enum,['roof-a','roof-b']);
 const batch=validateComponentBatch(options,[],{reason:'Use current compatible products for the resolved requirements.',selections:[roof,underlay]});
 assert.deepEqual(batch.selections,[roof,underlay]);assert.equal(batch.selections.length,2);
 assert.equal(JSON.stringify(tool).includes('unitPrice'),false);
});

test('an unresolved requirement can be omitted without becoming excluded or zero priced',()=>{
 const batch=validateComponentBatch(options,[],{reason:'Only covering is supported by current evidence.',selections:[roof]});
 assert.deepEqual(batch.selections,[roof]);assert.equal('unresolved' in batch,false);assert.equal('approved' in batch,false);
 assert.deepEqual(options.map(o=>o.requirement),['covering','underlay','gutter']);
});

test('a stale or failed exact selection allows a current revision or different native product',()=>{
 const old={...roof,libraryRevision:'0'.repeat(64)},fresh=validateComponentBatch(options,[old],{reason:'Use the refreshed native product revision.',selections:[roof]});
 assert.deepEqual(mergeComponentBatch([old,underlay],fresh.selections),[underlay,roof]);
 const current=currentComponentBatchOptions(options,[roof]);
 assert.deepEqual(current[0].items.map(i=>i.id),['roof-b']);
 assert.throws(()=>validateComponentBatch(options,[roof],{reason:'Repeat the same selection.',selections:[roof]}),/eligible/);
});

test('one invalid item rejects the whole batch without mutating saved selections or options',()=>{
 const before=JSON.stringify(options),saved=[underlay],savedBefore=JSON.stringify(saved);
 for(const bad of [
  {...roof,libraryRevision:'x'.repeat(64)},
  {...roof,libraryId:'outside-company'},
  {...roof,requirement:'labour'},
  {...roof,unitPrice:0},
  {...roof,reason:' '}
 ])assert.throws(()=>validateComponentBatch(options,saved,{reason:'Current products.',selections:[bad]}));
 assert.throws(()=>validateComponentBatch(options,[],{reason:'Current products.',selections:[roof,{...underlay,libraryRevision:'stale'}]}));
 assert.equal(JSON.stringify(options),before);assert.equal(JSON.stringify(saved),savedBefore);
});

test('duplicate requirements and cross-requirement component duplication are rejected',()=>{
 assert.throws(()=>validateComponentBatch(options,[],{reason:'Duplicate requirement.',selections:[roof,roof]}),/distinct/);
 const ambiguous=[options[0],{...options[1],items:[{id:'roof-a',name:'Same library record',revision:'a'.repeat(64)}]}];
 const duplicate={...underlay,libraryId:'roof-a',libraryRevision:'a'.repeat(64)};
 assert.throws(()=>validateComponentBatch(ambiguous,[],{reason:'Duplicate product.',selections:[roof,duplicate]}),/duplicated/);
 assert.throws(()=>validateComponentBatch(ambiguous,[roof],{reason:'Duplicate retained product.',selections:[duplicate]}),/duplicated/);
});

test('empty, oversized and injected batches cannot create an approval or a no-op model loop',()=>{
 for(const raw of [null,[],{reason:'None',selections:[]},{reason:'Approve',selections:[roof],approved:true},{reason:'Many',selections:Array.from({length:COMPONENT_BATCH_LIMIT+1},()=>roof)}])assert.throws(()=>validateComponentBatch(options,[],raw));
 assert.equal(componentBatchFunction([],[]),null);
 assert.throws(()=>componentBatchFunction([options[0],options[0]]),/scope/);
});
