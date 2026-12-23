import {test} from 'node:test';
import assert from 'node:assert/strict';
import {possibleRoofJunctions} from '../../app/lib/intelligence/structured-geometry/roof-junctions';

type Point = [number,number];
const upper:Point=[0,4.2], lower:Point=[0,-4.2], apex:Point=[2.5,0];
const faces=[
  {id:'upper',ring:[upper,[2.5,4.2],apex] as Point[],pitch:39,downhill:180},
  {id:'lower',ring:[apex,[2.5,-4.2],lower] as Point[],pitch:39,downhill:180},
  {id:'junction',ring:[upper,apex,lower],pitch:28,downhill:180},
];
const edges=[
  {id:'ve1',a:upper,b:apex,kind:'valley'},
  {id:'ve2',a:lower,b:apex,kind:'valley'},
  {id:'existing',a:apex,b:[2.5,4.2] as Point,kind:'ridge'},
  {id:'wall',a:upper,b:lower,kind:'unknown'},
];

test('incompatible single roof plane crossing two valleys suggests a ridge and holds offcut reuse for that face',()=>{
  assert.deepEqual(possibleRoofJunctions(faces,edges),[{
    faceId:'junction',point:apex,end:[0,0],kind:'valley',edgeIds:['ve1','ve2'],holdReuse:true,
  }]);
});

test('known ridge, compatible fall, or missing join evidence do not create a replacement ridge',()=>{
  assert.deepEqual(possibleRoofJunctions(faces,[...edges,{id:'shown',a:apex,b:[0,0],kind:'ridge'}]),[]);
  assert.deepEqual(possibleRoofJunctions(faces.map(f=>({...f,pitch:39})),edges),[]);
  assert.deepEqual(possibleRoofJunctions(faces,edges.filter(e=>e.id!=='ve1')),[]);
});

test('a known gutter stops line speculation and a multi-hip apex can close without a ridge',()=>{
  const gutter=possibleRoofJunctions(faces,edges.map(e=>e.id==='wall'?{...e,kind:'gutter'}:e));
  assert.equal(gutter.length,1);
  assert.equal(gutter[0].end,undefined);
  const hips=edges.filter(e=>e.id!=='existing').map(e=>e.kind==='valley'?{...e,kind:'hip'}:e);
  assert.ok(possibleRoofJunctions(faces,hips).some(j=>j.kind==='hip'&&!j.holdReuse));
  assert.deepEqual(possibleRoofJunctions(faces,[...hips,{id:'third-hip',a:apex,b:[4,2],kind:'hip'}]),[]);
});
