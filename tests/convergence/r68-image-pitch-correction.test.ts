/** Source-bound owner pitch remediation. No provider, worker, database or
 * commercial writes: every view consumes the same original scan + correction. */
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {initialState,type State,type Scan} from '../../app/lib/intelligence/owner-pilot/core';
import {prepareImagePitchCorrection,parseImagePitchCorrection,applyImagePitchCorrection} from '../../app/lib/intelligence/owner-pilot/image-corrections';
import {currentPageScan} from '../../app/lib/intelligence/owner-pilot/page-image-binding';
import {reviewSourceFingerprint,buildReviewTasks} from '../../app/lib/intelligence/owner-pilot/review-tasks';
import {agentCandidateRoof} from '../../app/lib/intelligence/roofing/agent-candidate';
import {prepareAgentRoofReview,restoredAgentRoof,agentGeometryFingerprint} from '../../app/lib/intelligence/roofing/agent-review';
import {prepareProposalCosts,type CostLibrary} from '../../app/lib/intelligence/roofing/native-cost-review';
import {scopeText} from '../../app/lib/intelligence/roofing/intake-scope';
import {buildRoofReview} from '../../app/lib/intelligence/structured-geometry/roof-review-view';
import {imageScanReview} from '../../app/lib/intelligence/structured-geometry/image-scan-review';
import {analyse} from '../../app/lib/intelligence/structured-geometry/core';

const company='11111111-1111-4111-8111-111111111111',actor='22222222-2222-4222-8222-222222222222',jobId='33333333-3333-4333-8333-333333333333',collection='44444444-4444-4444-8444-444444444444',product='55555555-5555-4555-8555-555555555555';
const sourceHash='a'.repeat(64),imageHash='b'.repeat(64),at='2026-12-04T12:00:00.000Z';
const clone=<T>(value:T):T=>JSON.parse(JSON.stringify(value));
const near=(a:number,b:number)=>assert.ok(Math.abs(a-b)<1e-7,`${a} != ${b}`);
function fixture():State{
 const scan:Scan&{sourcePage:number;imageWidth:number;imageHeight:number}={requestId:'source-pitch-fixture',model:'gpt-6.2-sol',at,sourceHash,imageHash,sourcePage:3,imageWidth:1000,imageHeight:800,ruleVersions:[],usage:{input:0,output:0},geometry:{faces:[
  {name:'North roof',points:[{x:100,y:100},{x:200,y:100},{x:200,y:140},{x:100,y:140}],pitch:null},
  {name:'South roof',points:[{x:100,y:140},{x:200,y:140},{x:200,y:180},{x:100,y:180}],pitch:null}
 ],edges:[{kind:'ridge',points:[{x:100,y:140},{x:200,y:140}]}],notes:['Openings and concealed roofs have not been established.'],dimension:{points:[{x:100,y:100},{x:200,y:100}],metres:10,label:'10 m'}}};
 return {...initialState('Owner pitch evidence',scopeText(['covering'],'')),source:{name:'retained.pdf',hash:sourceHash,bytes:100},plan:{hash:imageHash,page:3,width:1000,height:800,bytes:100,renderFrame:{sourceHash,page:3,width:2000,height:1600,rotation:0}},attempts:[{id:scan.requestId,started:at,state:'completed',scan}],calibration:{points:[{x:100,y:100},{x:200,y:100}],metres:10},scanCalibration:{sourceHash,imageHash,page:3,status:'owner-confirmed',version:1,reason:'Owner confirmed the 10 m source dimension.'},estimatingAgent:{version:1,sourceHash,mode:'agent',extraction:'image',stage:'review',page:3,tried:[3],group:null,receipts:[],message:'Review the current roof.',revision:4,reviewPreparedAt:at}};
}
function request(s:State,pitch=30){return {sourceHash:s.source!.hash,imageHash:s.plan!.hash,page:s.plan!.page,scanId:currentPageScan(s)!.requestId,confirmed:true,evidence:'Roof elevation note: both slopes are 30 degrees.',faces:[{faceId:'scan-face-1',pitch},{faceId:'scan-face-2',pitch}]};}
function corrected(s=fixture(),pitch=30):State{return {...s,imagePitchCorrection:prepareImagePitchCorrection(s,request(s,pitch),actor,at)};}
function library():CostLibrary{return {currency:'NZD',collection:{id:collection,company_id:company,name:'Default',is_bootstrap:true,currency:'NZD'},rows:[{id:product,company_id:company,collection_id:collection,name:'Roof covering',component_type:'main',measurement_type:'area',is_active:true,is_system:false,pricing_setup_practice:false,sold_by:'area',default_material_rate:12,default_labour_rate:8,default_waste_type:'none',default_waste_percent:0,default_waste_fixed:0,default_pitch_type:'rafter',pricing_strategy:'per_unit'}]};}

test('one explicit pitch correction supplies matching native area, price, 2D and 3D while retaining original model evidence',()=>{
 const original=fixture(),before=JSON.stringify(original),s=corrected(original),roof=agentCandidateRoof(s)!,view=buildRoofReview(s)!,scene=imageScanReview(s)!;
 const expected=80/Math.cos(Math.PI/6),projected=roof.quantities.find(q=>q.basis==='projected-area')!,surface=roof.quantities.find(q=>q.basis==='gross-surface')!;
 near(projected.value!,80);near(surface.value!,expected);assert.deepEqual(roof.faces.map(f=>f.pitch),[30,30]);
 near(view.faces.reduce((sum,f)=>sum+f.gross!,0),expected);assert.deepEqual(view.faces.map(f=>f.pitch),[30,30]);
 near(scene.projected,80);near(scene.gross!,expected);assert(scene.document);near(analyse(scene.document).faces.reduce((sum,f)=>sum+f.grossSurface,0),expected);
 const prepared=prepareProposalCosts(company,actor,{id:jobId,revision:4,state:s},library());assert(prepared.estimate);near(prepared.estimate.lines[0].physical.value!,expected);
 assert.equal(roof.quantityApproved,false);assert.equal(roof.commercialAuthorized,false);assert.equal(prepared.commercialAuthorized,false);
 assert.equal(JSON.stringify(original),before);assert.equal(currentPageScan(s)!.geometry.faces[0].pitch,null);assert.equal(currentPageScan(s)!.geometry.faces[1].pitch,null);
 assert.equal(s.imagePitchCorrection!.actor,actor);assert.equal(s.imagePitchCorrection!.version,1);assert.equal(s.imagePitchCorrection!.absoluteAccuracyVerified,false);
});

test('partial corrections retain missing pitch holds, and empty overrides restore source pitches with an auditable new version',()=>{
 const s=fixture(),partial=prepareImagePitchCorrection(s,{...request(s),faces:[{faceId:'scan-face-1',pitch:30}]},actor,at);
 const half={...s,imagePitchCorrection:partial},halfRoof=agentCandidateRoof(half)!;assert.equal(halfRoof.quantities.find(q=>q.basis==='gross-surface')!.value,null);
 const packet=buildReviewTasks({state:half,jobId,actorId:actor,revision:4});assert.equal(packet.tasks.find(t=>t.id==='geometry:pitch')!.status,'held');
 const full=corrected(half);assert.equal(full.imagePitchCorrection!.version,2);
 const clear=prepareImagePitchCorrection(full,{...request(full),evidence:'Restore the original unconfirmed image pitches.',faces:[]},actor,at);
 assert.equal(clear.version,3);assert.deepEqual(applyImagePitchCorrection(full.source!,full.plan!,currentPageScan(full)!,clear).geometry.faces.map(f=>f.pitch),[null,null]);
 assert.equal(currentPageScan(full)!.geometry.faces[0].pitch,null);
});

test('pitch evidence never confirms provisional calibration or authorizes a final draft',()=>{
 const s=corrected();s.scanCalibration={...s.scanCalibration!,status:'provisional'};
 assert(prepareProposalCosts(company,actor,{id:jobId,revision:4,state:s},library()).estimate);
 assert.throws(()=>prepareAgentRoofReview(s,actor,at),/confirmed current image calibration/);
 const packet=buildReviewTasks({state:s,jobId,actorId:actor,revision:4});assert.equal(packet.tasks.find(t=>t.id==='calibration:image')!.status,'held');
 assert.equal(packet.tasks.some(t=>t.id==='geometry:pitch'&&t.status==='held'),false);
});

test('pitch, evidence and correction versions invalidate both final review and job-specific business acknowledgments',()=>{
 const s=corrected(),reviewed={...s,agentRoofReview:prepareAgentRoofReview(s,actor,at)};
 assert.equal(restoredAgentRoof(reviewed,actor)!.source,'scan');
 const geometry=agentGeometryFingerprint(s),business=reviewSourceFingerprint(s);
 for(const update of [{...request(s,35),evidence:'Corrected roof pitch note.'},{...request(s),evidence:'Additional source elevation corroborates the same pitch.'}]){
  const next={...reviewed,imagePitchCorrection:prepareImagePitchCorrection(s,update,actor,'2026-12-04T12:01:00.000Z')};
  assert.notEqual(agentGeometryFingerprint(next),geometry);assert.notEqual(reviewSourceFingerprint(next),business);assert.throws(()=>restoredAgentRoof(next),/changed/);
 }
});

test('a pitch correction cannot replay against a different page, image, request, render frame or original geometry',()=>{
 const s=corrected(),original=currentPageScan(s)!;
 const mutations:((x:State)=>void)[]=[
  x=>{x.source!.hash='c'.repeat(64);},x=>{x.plan!.hash='d'.repeat(64);},x=>{x.plan!.page=4;},x=>{x.plan!.width=1200;},
  x=>{x.plan!.renderFrame!.rotation=90;},x=>{x.plan!.renderFrame!.width=3000;},x=>{x.attempts[0].scan!.requestId='replacement-request';},
  x=>{x.attempts[0].scan!.geometry.faces[0].points[1].x=210;},x=>{x.attempts[0].scan!.geometry.faces[0].pitch=20;}
 ];
 for(const change of mutations){const other=clone(s);change(other);assert.throws(()=>applyImagePitchCorrection(other.source!,other.plan!,other.attempts[0].scan!,other.imagePitchCorrection));}
 assert.deepEqual(applyImagePitchCorrection(s.source!,s.plan!,original,s.imagePitchCorrection).geometry.faces.map(f=>f.pitch),[30,30]);
});

test('pitch remediation rejects forged approvals, unknown faces, duplicate faces, absent evidence and out-of-range pitch',()=>{
 const s=fixture(),base=request(s);
 const invalid:unknown[]=[
  {...base,confirmed:false},{...base,actor:'forged-actor'},{...base,quantityApproved:true},{...base,sourceHash:'c'.repeat(64)},{...base,page:4},{...base,scanId:'foreign-request'},
  {...base,evidence:''},{...base,evidence:' '},{...base,evidence:'x'.repeat(1001)},
  ...[-1,75.0001,NaN,Infinity,'30'].map(pitch=>({...base,faces:[{faceId:'scan-face-1',pitch}]})),
  {...base,faces:[{faceId:'scan-face-3',pitch:30}]},{...base,faces:[{faceId:'scan-face-1',pitch:30},{faceId:'scan-face-1',pitch:25}]},
  {...base,faces:[{faceId:'scan-face-1',pitch:30,approved:true}]}
 ];
 for(const value of invalid)assert.throws(()=>prepareImagePitchCorrection(s,value,actor,at));
 const valid=prepareImagePitchCorrection(s,base,actor,at);assert.throws(()=>parseImagePitchCorrection({...valid,commercialAuthorized:true}));
 assert.throws(()=>prepareImagePitchCorrection({...s,attempts:[]},base,actor,at));
 assert.equal(prepareImagePitchCorrection(s,{...base,faces:[{faceId:'scan-face-1',pitch:0},{faceId:'scan-face-2',pitch:75}]},actor,at).faces.length,2);
});

test('a saved roof review adds scan-bound draft evidence without changing commercial or pitch state',async()=>{
 const {prepareSavedRoofReview,currentSavedRoofReview}=await import('../../app/lib/intelligence/owner-pilot/saved-roof-review');
 const s=fixture();
 const observation={view:'Elevation on A',kind:'elevation',a:{x:100,y:150},b:{x:200,y:100},printedDegrees:null,
  faceMatches:[{faceNumber:2,inferred:true,reason:'The section and joining roof junction support the assignment.'}]};
 const draft={sourceHash,imageHash,page:3,scanId:currentPageScan(s)!.requestId,pitches:[observation],checks:['Verify the two downpipe routes.']};
 const saved={...s,savedRoofReview:prepareSavedRoofReview(s,draft)};
 assert.equal(currentSavedRoofReview(saved)?.pitches[0].degrees,26.6);
 assert.equal(currentSavedRoofReview({...saved,plan:{...s.plan!,hash:'c'.repeat(64)}}),undefined);
 assert.throws(()=>prepareSavedRoofReview(s,{...draft,page:1}),/current saved roof scan/);
 assert.throws(()=>prepareSavedRoofReview(s,{...draft,pitches:[{...observation,faceMatches:[{...observation.faceMatches[0],faceNumber:3}]}]}),/matching roof face/);
 assert.equal(saved.imagePitchCorrection,undefined);
 assert.equal(agentCandidateRoof(saved)?.faces[1].pitch,null);
 assert.equal(agentCandidateRoof(saved)?.inputFingerprint,agentCandidateRoof(s)?.inputFingerprint);
});
