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

test('standard hip roof with central ridge, valid 3D valley plane, and 4-hip pyramid produce no false positives',()=>{
  const hipFaces=[
    {id:'south',ring:[[0,0],[10,0],[7,3],[3,3]] as Point[],pitch:30,downhill:270},
    {id:'north',ring:[[10,6],[0,6],[3,3],[7,3]] as Point[],pitch:30,downhill:90},
    {id:'west',ring:[[0,6],[0,0],[3,3]] as Point[],pitch:30,downhill:180},
    {id:'east',ring:[[10,0],[10,6],[7,3]] as Point[],pitch:30,downhill:0},
  ];
  const hipEdges=[
    {id:'r1',a:[3,3] as Point,b:[7,3] as Point,kind:'ridge'},
    {id:'h1',a:[0,0] as Point,b:[3,3] as Point,kind:'hip'},
    {id:'h2',a:[0,6] as Point,b:[3,3] as Point,kind:'hip'},
    {id:'h3',a:[10,0] as Point,b:[7,3] as Point,kind:'hip'},
    {id:'h4',a:[10,6] as Point,b:[7,3] as Point,kind:'hip'},
    {id:'g1',a:[0,0] as Point,b:[10,0] as Point,kind:'gutter'},
    {id:'g2',a:[10,0] as Point,b:[10,6] as Point,kind:'gutter'},
    {id:'g3',a:[10,6] as Point,b:[0,6] as Point,kind:'gutter'},
    {id:'g4',a:[0,6] as Point,b:[0,0] as Point,kind:'unknown'},
  ];
  assert.deepEqual(possibleRoofJunctions(hipFaces,hipEdges),[]);

  // Valid 3D single plane meeting two valleys, even with 2° pitch noise on a 6 m span.
  const validValleyFaces=[
    {id:'north',ring:[[0,6],[6,6],[6,0]] as Point[],pitch:30,downhill:270},
    {id:'south',ring:[[6,0],[6,-6],[0,-6]] as Point[],pitch:30,downhill:90},
    {id:'mid',ring:[[0,6],[6,0],[0,-6]] as Point[],pitch:28,downhill:0},
  ];
  const validValleyEdges=[
    {id:'v1',a:[0,6] as Point,b:[6,0] as Point,kind:'valley'},
    {id:'v2',a:[0,-6] as Point,b:[6,0] as Point,kind:'valley'},
    {id:'wall',a:[0,6] as Point,b:[0,-6] as Point,kind:'unknown'},
  ];
  assert.deepEqual(possibleRoofJunctions(validValleyFaces,validValleyEdges),[]);

  // Four-hip pyramid closing at a point.
  const pyramidFaces=[
    {id:'s',ring:[[0,0],[6,0],[3,3]] as Point[],pitch:30,downhill:270},
    {id:'e',ring:[[6,0],[6,6],[3,3]] as Point[],pitch:30,downhill:0},
    {id:'n',ring:[[6,6],[0,6],[3,3]] as Point[],pitch:30,downhill:90},
    {id:'w',ring:[[0,6],[0,0],[3,3]] as Point[],pitch:30,downhill:180},
  ];
  const pyramidEdges=[
    {id:'h1',a:[0,0] as Point,b:[3,3] as Point,kind:'hip'},
    {id:'h2',a:[6,0] as Point,b:[3,3] as Point,kind:'hip'},
    {id:'h3',a:[6,6] as Point,b:[3,3] as Point,kind:'hip'},
    {id:'h4',a:[0,6] as Point,b:[3,3] as Point,kind:'hip'},
  ];
  assert.deepEqual(possibleRoofJunctions(pyramidFaces,pyramidEdges),[]);
});
