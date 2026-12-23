import {test} from 'node:test';
import assert from 'node:assert/strict';
import {measure,type Geometry,type Plan,type Scan,type Source} from '../../app/lib/intelligence/owner-pilot/core';
import {currentImageCandidate} from '../../app/lib/intelligence/owner-pilot/source-engine-adapters';
import {imageBinding,prepareJunctionSplit,type ImageJunctionDecision} from '../../app/lib/intelligence/owner-pilot/image-junction-decisions';
import {eaveLaneCandidates} from '../../app/lib/takeoff/offcuts/core/eaveLaneCandidates';
import {DEFAULT_PROFILE,DEFAULT_SETTINGS,type SolveRequest,type RoofFace} from '../../app/lib/takeoff/offcuts/core/types';

const source:Source={name:'Local plan',hash:'a'.repeat(64),bytes:10};
const plan:Plan={page:1,hash:'b'.repeat(64),bytes:20,width:900,height:600};
const p=(x:number,y:number)=>({x,y});
const geometry:Geometry={
 faces:[
  {name:'A',points:[p(5,5),p(205,5),p(205,200),p(5,200)],pitch:28},
  {name:'Independent',points:[p(300,5),p(500,5),p(500,200),p(300,200)],pitch:39},
 ],
 edges:[{kind:'barge',points:[p(5,5),p(205,5)]},{kind:'gutter',points:[p(300,5),p(500,5)]}],
 notes:[],dimension:null,
};
const scan:Scan={requestId:'scan',model:'saved',at:'2026-12-23T00:00:00Z',sourceHash:source.hash,imageHash:plan.hash,ruleVersions:[],geometry,usage:null};
const binding=imageBinding(source,plan,scan);
const base={...binding,faceId:'scan-face-1',edgeIds:['scan-edge-1','scan-edge-2'] as [string,string],actor:'owner',at:scan.at};
const calibration={points:[p(5,5),p(205,5)],metres:5};

test('accept or redraw a ridge with stable child IDs and pending inherited pitch',()=>{
 const before=JSON.stringify(geometry);
 for(const x of [100,125]){
  const data=prepareJunctionSplit(geometry,plan,base.faceId,p(x,5),p(x,200));
  const decision:ImageJunctionDecision={...base,...data,kind:'split-ridge'};
  const otherJunction={...base,edgeIds:['scan-edge-3','scan-edge-4'] as [string,string],kind:'dismiss' as const};
  const resolved=currentImageCandidate(source,plan,scan,undefined,[otherJunction,decision]);
  assert.equal(resolved.decisions.length,2);
  assert.deepEqual(resolved.faceIds,['scan-face-1a','scan-face-1b','scan-face-2']);
  assert.deepEqual(resolved.pendingFaceIds,['scan-face-1a','scan-face-1b']);
  assert.deepEqual(resolved.geometry.faces.map(f=>f.pitch),[28,28,39]);
  assert.deepEqual(resolved.geometry.faces[2],geometry.faces[1]);
  assert.equal(measure(resolved.pricingGeometry,calibration).surface,measure(geometry,calibration).surface);
  assert.equal(resolved.geometry.edges.at(-1)?.kind,'ridge');
 }
 assert.throws(()=>prepareJunctionSplit(geometry,plan,base.faceId,p(100,50),p(100,200)),/boundary/);
 assert.equal(JSON.stringify(geometry),before);
});

test('exclude one face from price and keep it visible; stale decisions cannot apply to another scan',()=>{
 const exclusion:ImageJunctionDecision={...base,kind:'exclude-face'};
 const resolved=currentImageCandidate(source,plan,scan,undefined,[exclusion]);
 assert.equal(resolved.geometry.faces.length,2);
 assert.deepEqual(resolved.excludedFaceIds,['scan-face-1']);
 assert.deepEqual(resolved.pricingFaceIds,['scan-face-2']);
 assert.deepEqual(resolved.pricingEdgeIds,['scan-edge-2']);
 assert.equal(currentImageCandidate(source,plan,{...scan,requestId:'new'},undefined,[exclusion]).excludedFaceIds.length,0);
 const dismissed=currentImageCandidate(source,plan,scan,undefined,[{...base,kind:'dismiss'}]);
 assert.deepEqual(dismissed.geometry,geometry);
 assert.deepEqual(dismissed.pricingFaceIds,['scan-face-1','scan-face-2']);
});

test('bounded registration considers opposing ridge faces and honours locked offsets',()=>{
 const edge={id:'common-ridge',kind:'ridge' as const,a:p(0,0),b:p(5000,0)};
 const valley={id:'valley',kind:'valley' as const,a:p(0,0),b:p(500,500)};
 const donor={id:'donor',flow:p(0,1),boundary:[edge,valley],laneOffsetMm:0} as RoofFace;
 const receiver={id:'receiver',flow:p(0,-1),boundary:[edge],laneOffsetMm:0} as RoofFace;
 const request={faces:[donor,receiver],profile:{...DEFAULT_PROFILE,coverMm:760},settings:DEFAULT_SETTINGS} as SolveRequest;
 assert.deepEqual(eaveLaneCandidates(request),[
  {donorId:'donor',receiverId:'receiver',offset:300},
  {donorId:'donor',receiverId:'receiver',offset:190},
 ]);
 assert.deepEqual(eaveLaneCandidates({...request,faces:[donor,{...receiver,laneOffsetLocked:true}]}),[]);
});
