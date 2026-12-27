import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {test} from 'node:test';
import {initialState,type State,type Scan} from '../../app/lib/intelligence/owner-pilot/core';
import {imageBinding,prepareJunctionSplit} from '../../app/lib/intelligence/owner-pilot/image-junction-decisions';
import {prepareImagePitchCorrection} from '../../app/lib/intelligence/owner-pilot/image-corrections';
import {currentPageScan} from '../../app/lib/intelligence/owner-pilot/page-image-binding';
import {buildTakeoffCanvas} from '../../app/lib/intelligence/owner-pilot/takeoff-canvas';
import {compareTakeoffReceipt,takeoffReceipt,takeoffRevisionStatus} from '../../app/lib/intelligence/owner-pilot/takeoff-revisions';

function fixture():State{
  const source={name:'Roof.pdf',hash:'a'.repeat(64),bytes:1};
  const plan={page:3,width:900,height:600,hash:'b'.repeat(64),bytes:1};
  const points=[{x:5,y:5},{x:205,y:5},{x:205,y:200},{x:5,y:200}];
  const other=points.map(p=>({...p,x:p.x+300}));
  const scan:Scan={requestId:'scan',model:'offline',at:'2026-12-20T00:00:00Z',sourceHash:source.hash,imageHash:plan.hash,
    usage:null,ruleVersions:[],geometry:{notes:[],dimension:null,
      faces:[{name:'A',pitch:28,points},{name:'B',pitch:39,points:other}],
      edges:[{kind:'barge',points:points.slice(0,2)},{kind:'gutter',points:other.slice(0,2)}]}};
  return {...initialState('Roof','Review'),source,plan,calibration:{points:points.slice(0,2),metres:5},
    scanCalibration:{...imageBinding(source,plan,scan),status:'owner-confirmed',version:1,reason:'Known distance'},
    attempts:[{state:'completed',id:scan.requestId,started:scan.at,sourcePage:plan.page,scan}]};
}

function projection(state:State,jobRevision=7){
  const {page,width,height,hash:imageHash}=state.plan!,sourceHash=state.source!.hash;
  const frame={page,width,height,imageHash,sourceHash,jobRevision};
  const canvas=buildTakeoffCanvas(state,{...frame,hash:imageHash})!;
  return {canvas,frame,receipt:takeoffReceipt(state,frame,canvas)};
}

function confirm(state:State,first:string,second:string,pitches=[22,35]){
  const scan=currentPageScan(state)!;
  const prior=state.imagePitchCorrection?.faces.filter(face=>![first,second].includes(face.faceId))??[];
  return {...state,imagePitchCorrection:prepareImagePitchCorrection(state,{
    ...imageBinding(state.source!,state.plan!,scan),confirmed:true,evidence:'Offline elevation',
    faces:[...prior,{faceId:first,pitch:pitches[0]},{faceId:second,pitch:pitches[1]}],
  },'owner',scan.at)};
}

function compareSplit(state:State,first:string,second:string){
  const original=projection(state);
  const next=confirm(state,first,second);
  const revised=projection(next,8);
  const ids=(p:typeof original)=>p.canvas.marks.filter(m=>m.type==='area').map(m=>m.entry.source_geometry_id);
  assert.deepEqual(ids(revised),ids(original));
  assert.notEqual(revised.receipt.geometryFingerprint,original.receipt.geometryFingerprint);
  const saved={...original.receipt,sourceEdited:true,componentHandoff:1};
  const before=JSON.stringify(saved);
  assert.equal(compareTakeoffReceipt(saved,revised.receipt,original.canvas.calibration),'geometry');
  assert.equal(takeoffRevisionStatus(next,8,saved,[{id:'manual',scale:0.8}]),'geometry');
  assert.equal(takeoffRevisionStatus(next,10,revised.receipt,revised.canvas.calibration),'current');
  assert.equal(JSON.stringify(saved),before);
}

test('same-image split, pitch confirmation, redrawn ridge and exclusions require comparison',()=>{
  const state=fixture(),scan=currentPageScan(state)!;
  const base={...imageBinding(state.source!,state.plan!,scan),faceId:'scan-face-1',
    edgeIds:['scan-edge-1','scan-edge-2'] as [string,string],actor:'owner',at:scan.at};
  const split=(x:number):State=>({...state,imageJunctionDecisions:[{...base,kind:'split-ridge',
    ...prepareJunctionSplit(scan.geometry,state.plan!,base.faceId,{x,y:5},{x,y:200})}]});
  const start=split(100),saved=projection(start);
  compareSplit(start,'scan-face-1a','scan-face-1b');
  assert.equal(takeoffRevisionStatus(confirm(start,'scan-face-1a','scan-face-1b',[28,28]),8,
    saved.receipt,saved.canvas.calibration),'geometry');
  assert.equal(takeoffRevisionStatus(split(125),8,saved.receipt,saved.canvas.calibration),'geometry');
  const original=projection(state);
  const excluded:State={...state,imageJunctionDecisions:[{...base,kind:'exclude-face'}]};
  assert.equal(takeoffRevisionStatus(excluded,8,original.receipt,original.canvas.calibration),'geometry');
  assert.equal(takeoffRevisionStatus({...excluded,imageJunctionDecisions:[{...base,kind:'exclude-face',scanId:'old'}]},
    8,original.receipt,original.canvas.calibration),'current');
});

test('same source, quote-only revisions, saved edits, stale callers and older receipts retain the correct status',()=>{
  const state=fixture(),{canvas,receipt,frame}=projection(state);
  const refs=canvas.calibration;
  const status=(saved:unknown,scale:unknown=refs)=>takeoffRevisionStatus(state,8,saved,scale);
  assert.equal(status(receipt),'current');
  assert.equal(status({...receipt,jobRevision:9}),'newer');
  assert.equal(status({...receipt,sourceEdited:true}),'edited');
  assert.equal(status(receipt,[{...refs[0],id:'manual'}]),'edited');
  assert.equal(status(receipt,[{...refs[0],scale:refs[0].scale/0.3048,unit:'feet'}]),'current');
  assert.equal(status({...receipt,imageHash:'c'.repeat(64)}),'source');
  assert.equal(status({...receipt,sourceHash:'c'.repeat(64)}),'source');
  assert.equal(status({...receipt,page:4}),'source');
  assert.equal(status({...receipt,width:1e9}),'check');
  assert.equal(status(null),'check');
  assert.equal(status(frame),'legacy');
  assert.equal(takeoffRevisionStatus({...state,waste:12,reviewNote:'Quote updated'},10,receipt,refs),'current');
  assert.equal(takeoffReceipt(state,frame,{...canvas,marks:[...canvas.marks].reverse()}).geometryFingerprint,receipt.geometryFingerprint);
  const outlets=(total:number)=>takeoffReceipt(state,frame,{...canvas,outlets:{total,pendingRuns:2}});
  assert.equal(compareTakeoffReceipt(outlets(2),outlets(4),refs),'geometry');
  assert.deepEqual(outlets(4).outlets,{total:4,pendingRuns:2});
  state.scanCalibration!.version++;
  assert.equal(status(receipt),'calibration');
  state.scanCalibration!.version--;
  state.calibration!.metres=8;
  assert.equal(status(receipt),'calibration');
  assert.equal(status(frame),'calibration');
});

const replay=process.env.QC_INTELLIGENCE_HYBRID_REPLAY;
test('Test 333 pending and confirmed child pitches cannot share a current Takeoff receipt',{skip:!replay},()=>{
  const rows=JSON.parse(readFileSync(replay!,'utf8')) as {state:State}[];
  compareSplit(rows.find(row=>row.state.title==='Test 333')!.state,'scan-face-3a','scan-face-3b');
});
