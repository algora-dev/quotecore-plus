import {test} from 'node:test';
import assert from 'node:assert/strict';
import {defaultDrainageRule,parseDrainageRule} from '../../app/lib/intelligence/owner-pilot/drainage-rule';
import {makeBusinessPreference,prepareBusinessMemory} from '../../app/lib/intelligence/owner-pilot/business-memory';
import {deriveDownpipeRuns,saveDownpipeDraft} from '../../app/lib/intelligence/structured-geometry/downpipe-review';
import {derivePerimeterFeatures} from '../../app/lib/intelligence/structured-geometry/roof-perimeter-features';
import type {RoofReviewEdge,RoofReviewFace,RoofReviewView} from '../../app/lib/intelligence/structured-geometry/roof-review-view';
import type {XY} from '../../app/lib/intelligence/structured-geometry/pdf-evidence';

function rectangle(id: string,x: number, kinds: string[], gross: number|null=25) {
  const ring: XY[] = [[x,0],[x+5,0],[x+5,5],[x,5]];
  const face: RoofReviewFace = {id,label:id,ring,labelPoint:ring[0],holes:[],groups:[],sourceRefs:[],
    pitch:gross===null?null:15,projected:25,gross,issues:[]};
  const edges: RoofReviewEdge[] = ring.map((a,index)=>({id:`${id}-${index}`,label:`E${index}`,a,
    b:ring[(index+1)%ring.length],kind:kinds[index],faces:[],sourceRefs:[],issues:[],
    projected:5,physical:null,observedPhysical:null}));
  return {face,edges};
}
function view(...rectangles: ReturnType<typeof rectangle>[]): RoofReviewView {
  return {sourceHash:'a'.repeat(64),page:3,sourceName:'Example',method:'image-scan',frame:'image',
    scaleStatus:'verified',provisional:false,commercialAuthorized:false,faces:rectangles.map(set=>set.face),edges:rectangles.flatMap(set=>set.edges),
    groups:[],issues:[],unresolvedLines:[],observations:[],original:{kind:'none'}};
}
const gable = ['gutter','barge','uncertain','uncertain'];
const continuous = Array<string>(4).fill('gutter');
const configured = {...defaultDrainageRule,continuousAreaM2:40,storeyHeightM:4.85};

test('separate 25 m² gable runs each receive a pending outlet under a 60 m² allowance',()=>{
  const roof = view(rectangle('F4',0,gable),rectangle('F5',7,gable));
  const runs = deriveDownpipeRuns(roof,derivePerimeterFeatures(roof),{...configured,continuousAreaM2:60},[]);
  assert.deepEqual(runs.map(run=>run.count),[1,1]);
  assert.deepEqual(runs.map(run=>run.faces[0]?.label),['F4','F5']);
  assert.ok(runs.every(run=>run.marker?.kind==='downpipe'&&run.marker.reviewCandidate&&run.dropM===4.85));
});

test('two gable ends on a single connected run do not add outlets or select a fall direction',()=>{
  const roof = view(rectangle('F1',0,['gutter','barge','uncertain','barge']));
  const [run] = deriveDownpipeRuns(roof,derivePerimeterFeatures(roof),configured,[]);
  assert.equal(run.count,1);
  assert.equal(run.marker,undefined);
});

test('continuous allowance is opt-in and requires current sloping area',()=>{
  const roof = view(rectangle('F1',0,continuous,82));
  const perimeter = derivePerimeterFeatures(roof);
  assert.equal(deriveDownpipeRuns(roof,perimeter,defaultDrainageRule,[])[0].count,null);
  const [run] = deriveDownpipeRuns(roof,perimeter,configured,[]);
  assert.deepEqual([run.projectedM2,run.slopingM2,run.count,run.marker],[25,82,3,undefined]);
  assert.equal(deriveDownpipeRuns({...roof,provisional:true},perimeter,configured,[])[0].count,null);
  const missing = view(rectangle('F1',0,continuous,null));
  assert.equal(deriveDownpipeRuns(missing,derivePerimeterFeatures(missing),configured,[])[0].count,null);
  assert.equal(deriveDownpipeRuns(roof,perimeter,configured,['DP marked on rear elevation'])[0].count,null);
});

test('native groups at separate levels do not join through the same plan vertex',()=>{
  const low=rectangle('lower',0,gable),high=rectangle('upper',5,gable);
  low.face.groups=['lower-level'];high.face.groups=['upper-level'];
  low.edges[0].faces=['lower'];high.edges[0].faces=['upper'];
  const roof={...view(low,high),method:'native-model' as const};
  assert.equal(deriveDownpipeRuns(roof,derivePerimeterFeatures(roof),configured,[]).length,2);
});

test('a face shared by two runs is held for catchment review while both draft counts remain',()=>{
  const roof=view(rectangle('F1',0,['gutter','barge','gutter','barge']));
  const runs=deriveDownpipeRuns(roof,derivePerimeterFeatures(roof),configured,[]);
  assert.deepEqual(runs.map(run=>[run.count,run.slopingM2]),[[1,null],[1,null]]);
});

test('draft edits enforce count and binding and never change the original suggestion',()=>{
  const roof=view(rectangle('F1',0,gable));
  const runs=deriveDownpipeRuns(roof,derivePerimeterFeatures(roof),configured,[]);
  const draft={runId:runs[0].id,binding:runs[0].binding,count:2,dropM:5};
  const saved=saveDownpipeDraft([],runs,draft);
  assert.deepEqual(saved,[draft]);
  assert.equal(runs[0].count,1);
  assert.throws(()=>saveDownpipeDraft(saved,runs,{...draft,count:0.5}),/whole outlet count/);
  const next=deriveDownpipeRuns({...roof,page:4},derivePerimeterFeatures(roof),configured,[]);
  assert.throws(()=>saveDownpipeDraft(saved,next,draft),/run changed/);
  assert.deepEqual(saveDownpipeDraft(saved,runs,{...draft,reset:true}),[]);
});

test('Teach Intelligence validates settings and resolves personal rules ahead of company defaults',()=>{
  assert.throws(()=>parseDrainageRule({...configured,continuousAreaM2:0}));
  assert.throws(()=>parseDrainageRule({...configured,jurisdiction:'NZD'}));
  assert.throws(()=>parseDrainageRule({...configured,approved:true}));
  const company='c0000000-0000-4000-8000-000000000001',user='10000000-0000-4000-8000-000000000002';
  const companyRule=makeBusinessPreference(company,user,'10000000-0000-4000-8000-000000000003',configured,'company',1);
  const personalRule=makeBusinessPreference(company,user,'10000000-0000-4000-8000-000000000004',{...configured,enabled:false},'user',2);
  const memory=prepareBusinessMemory([companyRule,personalRule].map(record=>({record,revokedAt:null})),{companyId:company,userId:user,nowMs:3});
  assert.deepEqual(memory.preferences.drainage,{rule:{...configured,enabled:false},origin:{id:personalRule.id,version:1,scope:'user'}});
});
