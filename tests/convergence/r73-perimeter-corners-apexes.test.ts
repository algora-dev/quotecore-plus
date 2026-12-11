import {test} from 'node:test';
import assert from 'node:assert/strict';
import {derivePerimeterFeatures} from '../../app/lib/intelligence/structured-geometry/roof-perimeter-features';
import {extractRoofSpecialFeatures} from '../../app/lib/intelligence/structured-geometry/roof-special-features';
import {initialState} from '../../app/lib/intelligence/owner-pilot/core';
import type {RoofReviewView} from '../../app/lib/intelligence/structured-geometry/roof-review-view';
import type {GeometryDocument} from '../../app/lib/intelligence/structured-geometry/core';

function makeView(partial:Partial<RoofReviewView>):RoofReviewView{
 return {
  sourceHash:'a'.repeat(64),
  sourceName:'synthetic.pdf',
  method:'native-pdf',
  frame:'metres',
  scaleStatus:'Corroborated scale 1:100',
  provisional:false,
  faces:[],
  edges:[],
  groups:[],
  issues:[],
  unresolvedLines:[],
  observations:[],
  original:{kind:'none'},
  commercialAuthorized:false,
  ...partial,
 };
}

test('rectangular hip roof: 4 external corners, 0 internal corners, 0 gable apexes',()=>{
 const view=makeView({
  edges:[
   {id:'e1',label:'E1',a:[0,0],b:[10,0],faces:['f1'],kind:'eave-candidate',projected:10,physical:10,observedPhysical:10,sourceRefs:[],issues:[]},
   {id:'e2',label:'E2',a:[10,0],b:[10,6],faces:['f2'],kind:'eave-candidate',projected:6,physical:6,observedPhysical:6,sourceRefs:[],issues:[]},
   {id:'e3',label:'E3',a:[10,6],b:[0,6],faces:['f3'],kind:'eave-candidate',projected:10,physical:10,observedPhysical:10,sourceRefs:[],issues:[]},
   {id:'e4',label:'E4',a:[0,6],b:[0,0],faces:['f4'],kind:'eave-candidate',projected:6,physical:6,observedPhysical:6,sourceRefs:[],issues:[]},
   // Internal ridge & hips (shared by 2 faces -> must never be counted as perimeter corners)
   {id:'r1',label:'R1',a:[3,3],b:[7,3],faces:['f1','f3'],kind:'ridge',projected:4,physical:4,observedPhysical:4,sourceRefs:[],issues:[]},
   {id:'h1',label:'H1',a:[0,0],b:[3,3],faces:['f1','f4'],kind:'hip',projected:4.24,physical:4.6,observedPhysical:4.6,sourceRefs:[],issues:[]},
  ],
 });
 const out=derivePerimeterFeatures(view);
 assert.equal(out.externalCorners.length,4);
 assert.equal(out.internalCorners.length,0);
 assert.equal(out.gableApexes.length,0);
 assert.equal(out.fasciaLengthM,32);
 assert.equal(out.spoutingLengthM,32);
 assert(out.externalCorners.every(c=>c.systems.includes('fascia')&&c.systems.includes('spouting')));
});

test('L-shaped footprint: 5 external corners, 1 internal re-entrant corner, winding-independent',()=>{
 const cw:[number,number][]=[[0,0],[10,0],[10,4],[4,4],[4,8],[0,8]];
 const ccw=[...cw].reverse();
 for(const loop of [cw,ccw]){
  const edges=loop.map((pt,i)=>{
   const next=loop[(i+1)%loop.length];
   const len=Math.hypot(next[0]-pt[0],next[1]-pt[1]);
   return {id:`e${i+1}`,label:`E${i+1}`,a:pt,b:next,faces:[`f${i+1}`],kind:'eave-candidate',projected:len,physical:len,observedPhysical:len,sourceRefs:[],issues:[]};
  });
  const out=derivePerimeterFeatures(makeView({edges}));
  assert.equal(out.externalCorners.length,5);
  assert.equal(out.internalCorners.length,1);
  assert.equal(out.gableApexes.length,0);
  // Internal corner must be at [4,4]
  assert.ok(Math.hypot(out.internalCorners[0].point[0]-4,out.internalCorners[0].point[1]-4)<1e-3);
 }
});

test('simple 2-ended gable roof: 2 genuine gable apexes, 4 external eave-barge corners, no gutter on rakes',()=>{
 const doc:GeometryDocument={
  schemaVersion:1,format:'pdf',basis:'inferred-planes',sourceHash:'a'.repeat(64),engine:'test',units:'m',origin:[0,0,0],
  faces:[
   {id:'f1',sourceRefs:[],outer:[[0,0,0],[10,0,0],[10,3,1.5],[0,3,1.5]],holes:[]},
   {id:'f2',sourceRefs:[],outer:[[0,6,0],[10,6,0],[10,3,1.5],[0,3,1.5]],holes:[]},
  ],
  inventory:{},layers:{},issues:[],
 };
 const view=makeView({
  faces:[
   {id:'f1',label:'F1',ring:[[0,0],[10,0],[10,3],[0,3]],holes:[],labelPoint:[5,1.5],sourceRefs:[],projected:30,gross:33.54,pitch:26.57,groups:['g1'],issues:[]},
   {id:'f2',label:'F2',ring:[[0,6],[10,6],[10,3],[0,3]],holes:[],labelPoint:[5,4.5],sourceRefs:[],projected:30,gross:33.54,pitch:26.57,groups:['g1'],issues:[]},
  ],
  edges:[
   {id:'e1',label:'E1',a:[0,0],b:[10,0],faces:['f1'],kind:'eave-candidate',projected:10,physical:10,observedPhysical:10,sourceRefs:[],issues:[]},
   {id:'e2',label:'E2',a:[10,6],b:[0,6],faces:['f2'],kind:'eave-candidate',projected:10,physical:10,observedPhysical:10,sourceRefs:[],issues:[]},
   {id:'rk1',label:'RK1',a:[10,0],b:[10,3],faces:['f1'],kind:'rake-candidate',projected:3,physical:3.354,observedPhysical:3.354,sourceRefs:[],issues:[]},
   {id:'rk2',label:'RK2',a:[10,3],b:[10,6],faces:['f2'],kind:'rake-candidate',projected:3,physical:3.354,observedPhysical:3.354,sourceRefs:[],issues:[]},
   {id:'rk3',label:'RK3',a:[0,6],b:[0,3],faces:['f2'],kind:'rake-candidate',projected:3,physical:3.354,observedPhysical:3.354,sourceRefs:[],issues:[]},
   {id:'rk4',label:'RK4',a:[0,3],b:[0,0],faces:['f1'],kind:'rake-candidate',projected:3,physical:3.354,observedPhysical:3.354,sourceRefs:[],issues:[]},
   {id:'rd1',label:'RD1',a:[0,3],b:[10,3],faces:['f1','f2'],kind:'ridge',projected:10,physical:10,observedPhysical:10,sourceRefs:[],issues:[]},
  ],
  groups:[{id:'g1',label:'Main',faceIds:['f1','f2'],document:doc,datum:'evidenced',reason:'',meshEdges:{}}],
 });
 const out=derivePerimeterFeatures(view);
 assert.equal(out.gableApexes.length,2);
 assert(out.gableApexes.every(a=>a.corroboratedByRidge===true&&a.reviewCandidate===false));
 assert.equal(out.externalCorners.length,4);
 assert.equal(out.internalCorners.length,0);
 assert.equal(out.spoutingLengthM,20);
 assert.equal(out.spoutingEdgeIds.length,2);
 assert.equal(out.bargeEdgeIds.length,4);
 assert(Math.abs((out.bargeLengthM??0)-13.416)<1e-3);
 // Fascia includes eaves + rakes/barges; spouting equals fascia minus barges.
 assert.equal(out.fasciaEdgeIds.length,6);
 assert(Math.abs((out.fasciaLengthM??0)-33.416)<1e-3);
 assert(Math.abs((out.fasciaLengthM!-out.bargeLengthM!)-out.spoutingLengthM!)<1e-3);
 // 3D coordinates are derived for 3D viewer markers on corners and gable apexes.
 assert(out.gableApexes.every(a=>Array.isArray(a.point3d)&&a.point3d.length===3&&Math.abs(a.point3d[2]-1.5)<1e-3));
 assert(out.externalCorners.every(c=>Array.isArray(c.point3d)&&c.point3d.length===3));
});

test('mono-pitch roof with split collinear rake produces 0 false gable apexes and 4 corners',()=>{
 const doc:GeometryDocument={
  schemaVersion:1,format:'pdf',basis:'inferred-planes',sourceHash:'a'.repeat(64),engine:'test',units:'m',origin:[0,0,0],
  faces:[
   {id:'f1',sourceRefs:[],outer:[[0,0,0],[10,0,0],[10,3,0.75],[10,6,1.5],[0,6,1.5]],holes:[]},
  ],
  inventory:{},layers:{},issues:[],
 };
 const view=makeView({
  faces:[
   {id:'f1',label:'F1',ring:[[0,0],[10,0],[10,3],[10,6],[0,6]],holes:[],labelPoint:[5,3],sourceRefs:[],projected:60,gross:62,pitch:14,groups:['g1'],issues:[]},
  ],
  edges:[
   {id:'e1',label:'E1',a:[0,0],b:[10,0],faces:['f1'],kind:'eave-candidate',projected:10,physical:10,observedPhysical:10,sourceRefs:[],issues:[]},
   // Split collinear rake ascending continuously (NOT a gable apex!)
   {id:'rk1',label:'RK1',a:[10,0],b:[10,3],faces:['f1'],kind:'rake-candidate',projected:3,physical:3.1,observedPhysical:3.1,sourceRefs:[],issues:[]},
   {id:'rk2',label:'RK2',a:[10,3],b:[10,6],faces:['f1'],kind:'rake-candidate',projected:3,physical:3.1,observedPhysical:3.1,sourceRefs:[],issues:[]},
   {id:'he1',label:'HE1',a:[10,6],b:[0,6],faces:['f1'],kind:'high-edge-candidate',projected:10,physical:10,observedPhysical:10,sourceRefs:[],issues:[]},
   {id:'rk3',label:'RK3',a:[0,6],b:[0,0],faces:['f1'],kind:'rake-candidate',projected:6,physical:6.2,observedPhysical:6.2,sourceRefs:[],issues:[]},
  ],
  groups:[{id:'g1',label:'Mono',faceIds:['f1'],document:doc,datum:'evidenced',reason:'',meshEdges:{}}],
 });
 const out=derivePerimeterFeatures(view);
 assert.equal(out.gableApexes.length,0);
 assert.equal(out.externalCorners.length,4);
 assert.equal(out.internalCorners.length,0);
});

test('scale changes alter lineal lengths without changing topology-derived corner counts',()=>{
 const makeScaled=(factor:number)=>makeView({
  edges:[
   {id:'e1',label:'E1',a:[0,0],b:[10*factor,0],faces:['f1'],kind:'eave-candidate',projected:10*factor,physical:10*factor,observedPhysical:10*factor,sourceRefs:[],issues:[]},
   {id:'e2',label:'E2',a:[10*factor,0],b:[10*factor,6*factor],faces:['f2'],kind:'eave-candidate',projected:6*factor,physical:6*factor,observedPhysical:6*factor,sourceRefs:[],issues:[]},
   {id:'e3',label:'E3',a:[10*factor,6*factor],b:[0,6*factor],faces:['f3'],kind:'eave-candidate',projected:10*factor,physical:10*factor,observedPhysical:10*factor,sourceRefs:[],issues:[]},
   {id:'e4',label:'E4',a:[0,6*factor],b:[0,0],faces:['f4'],kind:'eave-candidate',projected:6*factor,physical:6*factor,observedPhysical:6*factor,sourceRefs:[],issues:[]},
  ],
 });
 const a=derivePerimeterFeatures(makeScaled(1));
 const b=derivePerimeterFeatures(makeScaled(2.5));
 assert.equal(a.externalCorners.length,b.externalCorners.length);
 assert.equal(a.internalCorners.length,b.internalCorners.length);
 assert.equal(b.fasciaLengthM,a.fasciaLengthM!*2.5);
});

test('extractRoofSpecialFeatures parses downpipe diameter, catchment limit, min downpipes, and special features',()=>{
 const hash='a'.repeat(64);
 const view=makeView({
  sourceHash:hash,
  faces:[
   {id:'f1',label:'F1',ring:[[0,0],[10,0],[10,10],[0,10]],holes:[],labelPoint:[5,5],sourceRefs:[],projected:100,gross:110,pitch:25,groups:['g1'],issues:[]},
   {id:'f2',label:'F2',ring:[[10,0],[18,0],[18,10],[10,10]],holes:[],labelPoint:[14,5],sourceRefs:[],projected:80,gross:88,pitch:25,groups:['g1'],issues:[]},
  ],
  edges:[
   {id:'e1',label:'E1',a:[0,0],b:[10,0],faces:['f1'],kind:'eave-candidate',projected:10,physical:10,observedPhysical:10,sourceRefs:[],issues:[]},
   {id:'e2',label:'E2',a:[10,0],b:[18,0],faces:['f2'],kind:'eave-candidate',projected:8,physical:8,observedPhysical:8,sourceRefs:[],issues:[]},
  ],
 });
 const state={
  ...initialState('Test Roof','Roofing'),
  dossier:{
   schemaVersion:1 as const,
   sourceHash:hash,
   pageCount:14,
   truncated:false,
   engine:'test',
   pages:[
    {page:1,drawingIndex:true,status:'text' as const,roles:['components' as const],hits:[{kind:'components' as const,line:1,excerpt:'Dormer detail in index',degrees:[]}]},
    {page:14,status:'text' as const,roles:['roof-plan' as const],hits:[
     {kind:'components' as const,line:1,excerpt:'Selected 80mm Dia. Colorsteel Downpipes with 85m² max catchment area for roof pitch',degrees:[]},
     {kind:'components' as const,line:2,excerpt:'Provide 2x Velux skylight flashings and chimney saddle apron',degrees:[]},
     {kind:'components' as const,line:3,excerpt:'Front gablet / dutch gable over entry porch',degrees:[]},
    ]},
   ],
  },
 };
 const perim=derivePerimeterFeatures(view);
 const out=extractRoofSpecialFeatures(state,view,perim);
 assert.equal(out.drainage.downpipeDiameterMm,80);
 assert.equal(out.drainage.maxCatchmentPerDownpipeM2,85);
 assert.equal(out.drainage.roofPlanAreaM2,180);
 assert.equal(out.drainage.minRequiredDownpipes,3);
 assert.equal(out.drainage.spoutingRuns.length,2);
 // Drawing index hits are excluded; real page 14 features are captured
 assert.equal(out.features.some(f=>f.category==='dormer'),false);
 assert.equal(out.features.some(f=>f.category==='skylight'),true);
 assert.equal(out.features.some(f=>f.category==='chimney'),true);
 assert.equal(out.features.some(f=>f.category==='dutch-gable'),true);
});
