import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {calibrationFixture} from './r72-calibration-fixture';
import {parsePdfPaths,type PdfPaths,type PdfEvidence} from '../../app/lib/intelligence/structured-geometry/pdf-evidence';
import {parseDossier} from '../../app/lib/intelligence/structured-geometry/roof-recognition';
import {roofProposalReview} from '../../app/lib/intelligence/structured-geometry/roof-proposal-review';
import {preparePdfPrecision,samePdfGeometryForPrecisionRefresh} from '../../app/lib/intelligence/structured-geometry/roof-proposal-continuity';
import {autoCalibration} from '../../app/lib/intelligence/owner-pilot/agent-calibration';
import {nativePrecisionRefreshRequest,recordNativePrecisionRefresh,parseNativePrecisionRefresh} from '../../app/lib/intelligence/owner-pilot/agent-native-refresh';

const parse=(p:PdfPaths)=>parsePdfPaths(p,p.sourceHash,p.page);
function upgrade(){
 const raw=calibrationFixture().p,old=structuredClone(raw);
 delete old.calibrationObservations!.scaleMarks;
 for(const line of raw.topology!.lines)line.precision={basis:'pdf-stroke-width',declaredWidth:.3,transform:[1,0,0,1,0,0],widthPoints:.3};
 return {before:parse(old),after:parse(raw)};
}

test('saved native extraction accepts new validated scale text locations with stroke metadata without mutating either input',()=>{
 const {before,after}=upgrade(),snapshots=JSON.stringify([before,after]);
 assert.equal(before.calibrationObservations!.scaleMarks,undefined);
 assert.equal(after.calibrationObservations!.scaleMarks!.length,1);
 assert.equal(samePdfGeometryForPrecisionRefresh(before,after),true);
 assert.equal(JSON.stringify([before,after]),snapshots);
 const movedLabel=structuredClone(after);movedLabel.calibrationObservations!.scaleMarks![0].bounds=[700,50,780,62];
 assert.equal(samePdfGeometryForPrecisionRefresh(before,parse(movedLabel)),true);
 const withoutMarks=structuredClone(after);withoutMarks.calibrationObservations!.scaleMarks=[];
 assert.equal(samePdfGeometryForPrecisionRefresh(before,parse(withoutMarks)),true);
});

test('optional scale location compatibility preserves exact source, page, geometry and calibration evidence checks',()=>{
 const {before,after}=upgrade();
 const changes:[string,(p:PdfPaths)=>void][]=[
  ['source hash',p=>{p.sourceHash='b'.repeat(64);}],
  ['page identity',p=>{p.page+=1;}],
  ['page dimensions',p=>{p.width+=1;}],
  ['coordinate frame',p=>{Object.assign(p.coordinateFrame!,{userUnit:2});}],
  ['path boundary',p=>{p.paths[0].ring[0][0]+=.01;}],
  ['source line',p=>{p.topology!.lines[0].a[0]+=.01;}],
  ['roof face',p=>{p.roofProposal!.faces[0][0][0]+=.01;}],
  ['printed scale inventory',p=>{p.calibrationObservations!.scales=[200];}],
  ['not-to-scale flag',p=>{p.calibrationObservations!.notToScale=true;}],
  ['incomplete evidence flag',p=>{p.calibrationObservations!.incomplete=true;}],
  ['dimension value',p=>{p.calibrationObservations!.dimensions[0].metres+=.01;}],
  ['dimension endpoints',p=>{p.calibrationObservations!.dimensions[0].a[0]+=.01;}],
  ['dimension reference',p=>{p.calibrationObservations!.dimensions[0].ref='21:0:0';}],
  ['dimension marker references',p=>{p.calibrationObservations!.dimensions[0].tickRefs=['21:0:0','22:0:0'];}],
  ['calibration proposal denominator',p=>{p.calibrationProposal!.denominator=200;}],
  ['calibration proposal dimensions',p=>{p.calibrationProposal!.dimensions[0].metres+=.01;}],
 ];
 for(const [name,change] of changes){const changed=structuredClone(after);change(changed);assert.equal(samePdfGeometryForPrecisionRefresh(before,changed),false,name);}
 const missing=structuredClone(after);delete missing.calibrationObservations;
 assert.equal(samePdfGeometryForPrecisionRefresh(before,missing),false,'Do not discard all calibration observations for compatibility.');
});

test('new visual scale metadata remains source-bounded and validated before a worker refresh comparison',()=>{
 const {after}=upgrade();
 for(const change of [
  (p:PdfPaths)=>{p.calibrationObservations!.scaleMarks![0].denominator=200;},
  (p:PdfPaths)=>{p.calibrationObservations!.scaleMarks![0].bounds[2]=p.width+1;},
  (p:PdfPaths)=>{p.calibrationObservations!.scaleMarks![0].text='Scale 1:200';},
  (p:PdfPaths)=>{p.calibrationObservations!.scaleMarks!.push({...p.calibrationObservations!.scaleMarks![0]});},
 ]){const changed=structuredClone(after);change(changed);assert.throws(()=>parse(changed));}
});

const oldFixture=process.env.QC_REAL_ROOF_PATHS,currentFixture=process.env.QC_R70_ROOF_PATHS,dossierFixture=process.env.QC_REAL_ROOF_DOSSIER;
function legacyHeld():PdfEvidence{
 const {before:document}=upgrade(),request={sourceHash:document.sourceHash,page:document.page,algorithm:'native-source-continuity-v1' as const};
 return {document,precisionRefresh:{...request,status:'geometry-changed'},precisionRecovery:{version:1,...request,inputFingerprint:'a'.repeat(64),status:'held',code:'missing-source-precision',reason:'Original stroke-width evidence is missing.',beforeGapCount:1,afterGapCount:1,maxMovementPoints:0,maxMovementMetres:0,maxBoundFraction:0,movements:[],commercialAuthorized:false}};
}

test('a legacy geometry-changed receipt receives one versioned comparison; persisted attempts and every outcome never repeat',()=>{
 const e=legacyHeld(),request=nativePrecisionRefreshRequest(e,e.document.sourceHash)!;assert.ok(request);
 const attempted=recordNativePrecisionRefresh(e,request,'attempted');
 assert.equal(attempted.precisionRefresh!.comparisonVersion,2);assert.equal(e.precisionRefresh!.comparisonVersion,undefined);
 assert.equal(nativePrecisionRefreshRequest(JSON.parse(JSON.stringify(attempted)),e.document.sourceHash),null);
 for(const status of ['refreshed','unavailable','geometry-changed'] as const){
  const finished=recordNativePrecisionRefresh(attempted,request,status);
  assert.equal(finished.precisionRefresh!.comparisonVersion,2);
  assert.equal(nativePrecisionRefreshRequest(JSON.parse(JSON.stringify(finished)),e.document.sourceHash),null);
  assert.throws(()=>recordNativePrecisionRefresh(finished,request,'attempted'),/already completed/);
 }
 for(const status of ['attempted','unavailable','refreshed'] as const){
  assert.equal(nativePrecisionRefreshRequest({...e,precisionRefresh:{...e.precisionRefresh!,status}},e.document.sourceHash),null,`Legacy ${status} must not trigger a new worker call.`);
 }
 assert.equal(nativePrecisionRefreshRequest(e,'b'.repeat(64)),null);
 assert.equal(nativePrecisionRefreshRequest({...e,precisionRecovery:{...e.precisionRecovery!,page:e.document.page+1}},e.document.sourceHash),null);
 assert.equal(nativePrecisionRefreshRequest({...e,proposalCorrection:{} as PdfEvidence['proposalCorrection']},e.document.sourceHash),null);
});

test('persisted comparison receipt parsing preserves legacy records and accepts only the supported version and bound shape',()=>{
 const e=legacyHeld(),old=e.precisionRefresh!;
 assert.deepEqual(parseNativePrecisionRefresh(JSON.parse(JSON.stringify(old))),old);
 const current={...old,comparisonVersion:2 as const};assert.deepEqual(parseNativePrecisionRefresh(JSON.parse(JSON.stringify(current))),current);
 assert.equal(parseNativePrecisionRefresh(undefined),undefined);
 const malformed=[{...old,comparisonVersion:1},{...old,comparisonVersion:3},{...old,comparisonVersion:'2'},{...old,comparisonVersion:null},{...old,sourceHash:'other'},{...old,page:1.5},{...old,page:0},{...old,algorithm:'changed'},{...old,status:'retry'},{...old,workerEngine:'x'.repeat(161)},{...old,unknown:true}];
 for(const raw of malformed){
  assert.throws(()=>parseNativePrecisionRefresh(raw),/Invalid native precision/);
  const invalid={...e,precisionRefresh:raw} as PdfEvidence;
  assert.equal(nativePrecisionRefreshRequest(invalid,e.document.sourceHash),null);
  assert.throws(()=>recordNativePrecisionRefresh(invalid,{sourceHash:e.document.sourceHash,page:e.document.page,algorithm:'native-source-continuity-v1'},'attempted'),/Invalid native precision/);
 }
});

test('actual legacy saved roof upgrades to the current worker metadata, recovers all planes and resumes without repeating extraction',{skip:!oldFixture||!currentFixture||!dossierFixture},async()=>{
 const read=(path:string)=>JSON.parse(readFileSync(path,'utf8'));
 const rawBefore=read(oldFixture!),rawAfter=read(currentFixture!);
 const before=parsePdfPaths(rawBefore,rawBefore.sourceHash,rawBefore.page),after=parsePdfPaths(rawAfter,before.sourceHash,before.page);
 assert.equal(before.calibrationObservations?.scaleMarks,undefined,'Use the actual old saved fixture, not a current document with precision removed.');
 assert.ok(after.calibrationObservations!.scaleMarks!.length);
 assert.equal(before.topology!.lines.filter(line=>line.precision).length,0);
 assert.ok(after.topology!.lines.some(line=>line.precision));
 const dossier=parseDossier(read(dossierFixture!),before.sourceHash),calibration=autoCalibration(before,dossier)!;
 assert.ok(calibration);assert.deepEqual(autoCalibration(after,dossier),calibration);
 const held=await preparePdfPrecision({document:before,agentCalibration:calibration},dossier);
 assert.equal(held.precisionRecovery!.status,'held');assert.equal(held.precisionRecovery!.code,'missing-source-precision');
 const rejected:PdfEvidence={...held,precisionRefresh:{sourceHash:before.sourceHash,page:before.page,algorithm:'native-source-continuity-v1',status:'geometry-changed'}};
 const request=nativePrecisionRefreshRequest(rejected,before.sourceHash)!;assert.ok(request);
 const attempted=recordNativePrecisionRefresh(rejected,request,'attempted');assert.equal(attempted.precisionRefresh!.comparisonVersion,2);
 assert.equal(samePdfGeometryForPrecisionRefresh(before,after),true);
 const recovered=await preparePdfPrecision({...attempted,document:after},dossier);
 const completed=recordNativePrecisionRefresh(recovered,request,'refreshed',after.engine);
 assert.equal(completed.precisionRecovery!.status,'applied',completed.precisionRecovery!.reason);
 assert.equal(completed.precisionRecovery!.afterGapCount,0);
 const original=roofProposalReview(before,dossier,undefined,calibration)!,current=roofProposalReview(after,dossier,completed.proposalCorrection,calibration)!;
 assert.ok(Math.abs(current.projected!-original.projected!)<1e-8);
 assert.deepEqual(current.edges.map(edge=>[edge.kind,edge.faces]),original.edges.map(edge=>[edge.kind,edge.faces]));
 assert.deepEqual(current.fall,original.fall);assert.equal(current.placement!.maxGap,0);
 const reopened=JSON.parse(JSON.stringify(completed)) as PdfEvidence;
 assert.equal(nativePrecisionRefreshRequest(reopened,before.sourceHash),null);
 assert.deepEqual(await preparePdfPrecision(reopened,dossier),completed);
 assert.equal(completed.precisionRecovery!.commercialAuthorized,false);
});
