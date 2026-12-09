import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {join} from 'node:path';
import {initialState,type State} from '../../app/lib/intelligence/owner-pilot/core';
import {parsePdfPaths,type PdfPaths} from '../../app/lib/intelligence/structured-geometry/pdf-evidence';
import {parseDossier} from '../../app/lib/intelligence/structured-geometry/roof-recognition';
import {analyse,type GeometryDocument,type Vec} from '../../app/lib/intelligence/structured-geometry/core';
import {buildRoofReview} from '../../app/lib/intelligence/structured-geometry/roof-review-view';
import {reconstructFromFallEvidence} from '../../app/lib/intelligence/structured-geometry/roof-proposal-planes';
import {roofProposalReview} from '../../app/lib/intelligence/structured-geometry/roof-proposal-review';
import {imageScanReview} from '../../app/lib/intelligence/structured-geometry/image-scan-review';
import {ownerCalibration,provisionalCalibration} from '../../app/lib/intelligence/owner-pilot/agent-calibration';
import {candidateGroups} from '../../app/lib/intelligence/owner-pilot/estimating-agent';
const near=(a:number,b:number)=>assert.ok(Math.abs(a-b)<Math.max(1e-9,Math.abs(b)*1e-9),`${a} != ${b}`);
const hash='a'.repeat(64);
const rectangle=(x:number,y:number,w:number,h:number):[number,number][]=>[[x,y],[x+w,y],[x+w,y+h],[x,y+h]];
function source():PdfPaths{
 return {schemaVersion:1,sourceHash:hash,page:1,width:500,height:300,paths:[],candidateCount:0,omitted:{},engine:'Synthetic source graph',truncated:false,roofProposal:{reviewRequired:true,outline:rectangle(0,0,100,100),outlineRefs:['outline-a','outline-b'],lines:[{a:[50,0],b:[50,100],refs:['synthetic-ridge'],connected:true,preferred:true}],faces:[rectangle(0,0,50,100),rectangle(50,0,50,100)],fallEvidence:[{face:0,pitch:25,downhill:180,shaftRef:'left-shaft',headRef:'left-head',labelPoint:[25,50]},{face:1,pitch:25,downhill:0,shaftRef:'right-shaft',headRef:'right-head',labelPoint:[75,50]}]}};
}
function stateFor(p:PdfPaths,denominator=100):State{return {...initialState('Synthetic roof review','Roof covering'),source:{name:'synthetic.pdf',hash:p.sourceHash,bytes:1},pdfNativePage:p.page,pdfEvidence:{document:p,agentCalibration:ownerCalibration(p,{sourceHash:p.sourceHash,page:p.page,method:'owner-scale',denominator,confirmed:true})}};}
function nativeGroups():GeometryDocument{return {schemaVersion:1,format:'pdf',basis:'planar-linework',sourceHash:hash,units:'m',engine:'Synthetic native planes',origin:[0,0,0],faces:[rectangle(0,0,5,10),rectangle(5,0,5,10),rectangle(20,0,5,10),rectangle(25,0,5,10),rectangle(0,20,5,5)].map((f,i)=>({id:`f${i+1}`,sourceRefs:[`synthetic-${i+1}`],outer:f.map(([x,y]):Vec=>[x,y,0]),holes:[]})),inventory:{},layers:{},issues:[]};}
test('native fall reconstruction preserves every supported connected group without merging datums',()=>{
 const doc=nativeGroups(),before=JSON.stringify(doc),fall=[{face:0,pitch:25,downhill:180},{face:1,pitch:25,downhill:0},{face:2,pitch:25,downhill:180},{face:3,pitch:25,downhill:0}];
 const r=reconstructFromFallEvidence(doc,'synthetic',fall)!;
 assert.equal(r.groups,2);assert.equal(r.groupResults.length,2);assert.equal(r.groupResults.reduce((n,g)=>n+g.result.selected,0),4);assert.deepEqual(r.missingFaceIds,['f5']);assert.equal(r.complete,false);assert.equal(r.result,r.groupResults[0].result);
 for(const g of r.groupResults){assert.equal(g.datum,'relative');assert.equal(g.result.gaps.length,0);assert.equal(g.result.selected,2);assert.ok(g.result.document.faces.every(f=>g.faceIds.includes(f.id)));}
 assert.equal(JSON.stringify(doc),before);assert.equal(r.commercialAuthorized,false);
});
test('unified review uses native face metrics and one source edge identity in both views',()=>{
 const p=source(),state=stateFor(p),before=JSON.stringify(state),v=buildRoofReview(state)!;
 assert.equal(v.faces.length,2);assert.equal(v.groups.length,1);assert.equal(v.groups[0].document!.faces.length,2);assert.equal(v.groups[0].datum,'relative');assert.equal(v.faces[0].label,'F1');assert.equal(v.commercialAuthorized,false);
 const metrics=analyse(v.groups[0].document!),ridge=v.edges.find(e=>e.faces.length===2)!;assert.ok(ridge.physical!>0);assert.equal(ridge.kind,'ridge');assert.equal(Object.values(v.groups[0].meshEdges).filter(id=>id===ridge.id).length,1);
 v.faces.forEach(f=>near(f.gross!,metrics.faces.find(x=>x.id===f.id)!.grossSurface));assert.equal(JSON.stringify(state),before);
});
test('shared-elevation mismatch stays held and both model sides select the same original edge',()=>{
 const p=source();p.roofProposal!.fallEvidence![1].downhill=.1;const s=stateFor(p),v=buildRoofReview(s)!,ridge=v.edges.find(e=>e.faces.length===2)!;
 assert.equal(ridge.physical,null);assert.ok(ridge.projected!>0);assert.ok(ridge.observedPhysical!>0);assert.ok(ridge.issues.some(i=>i.includes('Shared elevation mismatch')));assert.ok(v.faces.every(f=>f.gross!>0));assert.ok(v.issues.some(i=>i.includes('physical quantities remain held')));
 const keys=Object.entries(v.groups[0].meshEdges).filter(([,id])=>id===ridge.id);assert.equal(keys.length,2,'The two unreconciled model edge sides retain one source identity');
});
test('review scale changes preserve source faces and joins, scale lengths linearly and areas quadratically',()=>{
 const p=source(),a=buildRoofReview(stateFor(p,100))!,b=buildRoofReview(stateFor(p,200))!,c=buildRoofReview(stateFor(p,100))!;
 assert.deepEqual(a.faces.map(f=>[f.id,f.ring]),b.faces.map(f=>[f.id,f.ring]));assert.deepEqual(a.edges.map(e=>[e.id,e.a,e.b]),b.edges.map(e=>[e.id,e.a,e.b]));
 a.faces.forEach((f,i)=>{near(b.faces[i].projected!,f.projected!*4);near(b.faces[i].gross!,f.gross!*4);near(c.faces[i].gross!,f.gross!);});
 a.edges.forEach((e,i)=>{near(b.edges[i].projected!,e.projected!*2);if(e.physical!==null)near(b.edges[i].physical!,e.physical*2);});
 const provisional=stateFor(p);provisional.pdfEvidence!.agentCalibration=provisionalCalibration(p,'Synthetic missing dimension');const pv=buildRoofReview(provisional)!;assert.equal(pv.provisional,true);assert.match(pv.scaleStatus,/Provisional working scale 1:100/);assert.ok(pv.issues.some(x=>x.includes('before final estimate approval')));
});
test('unplaced faces and all disconnected supported planes remain visible, never stacked at an invented datum',()=>{
 const p=source(),q=p.roofProposal!;q.outline=rectangle(0,0,300,180);q.faces.push(rectangle(200,0,50,100),rectangle(250,0,50,100),rectangle(20,130,40,30));q.lines.push({a:[250,0],b:[250,100],refs:['second-ridge'],connected:true,preferred:true});q.fallEvidence!.push({face:2,pitch:25,downhill:180,shaftRef:'a',headRef:'b',labelPoint:[220,50]},{face:3,pitch:25,downhill:0,shaftRef:'c',headRef:'d',labelPoint:[270,50]});
 const v=buildRoofReview(stateFor(p))!;assert.equal(v.faces.length,5);assert.equal(v.groups.filter(g=>g.document).length,2);assert.equal(v.groups.flatMap(g=>g.document?.faces??[]).length,4);assert.ok(v.groups.some(g=>g.faceIds.includes('proposal-5')&&g.document===null));assert.ok(v.groups.filter(g=>g.document).every(g=>g.datum==='relative'&&g.reason.includes('height relative')));assert.ok(v.issues.some(i=>i.includes('no established common height')));
});
test('additional exact PDF groups retain unmeasured source regions without inheriting a selected view scale',{skip:!process.env.QC_PLAN_REVIEW_FIXTURES},()=>{
 const directory=process.env.QC_PLAN_REVIEW_FIXTURES!,raw=JSON.parse(readFileSync(join(directory,'overhang-paths.json'),'utf8')),p=parsePdfPaths(raw,raw.sourceHash,raw.page),d=parseDossier(JSON.parse(readFileSync(join(directory,'overhang-dossier.json'),'utf8')),raw.sourceHash),groups=candidateGroups(p),s=stateFor(p);
 s.dossier=d;s.estimatingAgent={version:1,sourceHash:p.sourceHash,mode:'native',stage:'review',page:p.page,tried:[p.page],group:0,receipts:[],message:'test',revision:1};s.pdfEvidence!.agentCalibration=ownerCalibration(p,{sourceHash:p.sourceHash,page:p.page,method:'owner-scale',denominator:100,confirmed:true},undefined,groups[0].ids);
 const v=buildRoofReview(s)!;assert.ok(v.faces.some(f=>!groups[0].ids.includes(f.id)));assert.ok(v.faces.filter(f=>!groups[0].ids.includes(f.id)).every(f=>f.projected===null&&f.gross===null));assert.ok(v.groups.some(g=>g.id.startsWith('candidate-')&&!g.document));
});
function imageState():State{
 const s=initialState('Synthetic retained image','Roof covering');s.source={name:'roof.png',kind:'image',hash,bytes:1};s.plan={page:1,hash,bytes:1,width:400,height:300};s.attempts=[{id:'scan',started:'2026-12-04T00:00:00Z',state:'completed',scan:{requestId:'scan',sourceHash:hash,imageHash:hash,model:'test',at:'2026-12-04T00:00:00Z',ruleVersions:[],usage:null,geometry:{faces:[{name:'Main roof',points:rectangle(20,20,100,100).map(([x,y])=>({x,y})),pitch:25},{name:'Additional roof',points:rectangle(220,20,100,100).map(([x,y])=>({x,y})),pitch:25}],edges:[{kind:'gutter',points:[{x:20,y:20},{x:120,y:20}]}],notes:['Two separate visible roof regions; relative heights not supplied'],dimension:null}}}];return s;
}
test('uncalibrated image retains pixel geometry and disconnected image roofs remain unplaced',()=>{
 const s=imageState(),a=buildRoofReview(s)!;assert.equal(a.faces.length,2);assert.ok(a.faces.every(f=>f.projected===null&&f.gross===null));assert.equal(a.groups[0].document,null);assert.equal(a.original.kind,'image');assert.match(a.scaleStatus,/scale required/);
 s.calibration={points:[{x:20,y:20},{x:120,y:20}],metres:10};const b=buildRoofReview(s)!;assert.ok(b.faces.every(f=>f.projected!>0));assert.equal(b.groups[0].document,null);assert.ok(b.issues.some(i=>i.includes('relative height')));assert.ok(b.edges.every(e=>e.physical===null));
});
test('separate fully supported image roof groups use independent native scenes, preserving unknown relative levels',{skip:!process.env.QC_PLAN_REVIEW_FIXTURES},()=>{
 const raw=JSON.parse(readFileSync(join(process.env.QC_PLAN_REVIEW_FIXTURES!,'hip-paths.json'),'utf8')),p=parsePdfPaths(raw,raw.sourceHash,raw.page),s=imageState();
 s.plan={...s.plan!,width:p.width*2+100,height:p.height};s.calibration={points:[{x:100,y:100},{x:1100,y:100}],metres:10};
 s.attempts[0].scan!.geometry={faces:[0,1].flatMap(group=>p.topology!.cells.map((f,i)=>({name:`Roof group ${group+1}, face ${i+1}`,pitch:30,points:f.ring.map(([x,y])=>({x:x+group*(p.width+100),y:p.height-y}))}))),edges:[],notes:[],dimension:null};
 const original=JSON.stringify(s),r=imageScanReview(s)!,v=buildRoofReview(s)!;
 assert.equal(r.document,null,'No invented common datum for the combined roof');assert.equal(r.groupResults.length,2);assert.ok(r.groupResults.every(g=>g.document?.faces.length===4));assert.equal(v.faces.length,8);assert.equal(v.groups.filter(g=>g.document).length,2);assert.ok(v.groups.every(g=>g.datum==='unconfirmed'));
 const resized={...s,calibration:{...s.calibration,metres:20}},scaled=imageScanReview(resized)!;near(scaled.projected,r.projected*4);r.groupResults.forEach((g,i)=>{const before=analyse(g.document!),after=analyse(scaled.groupResults[i].document!);near(after.faces.reduce((n,f)=>n+f.grossSurface,0),before.faces.reduce((n,f)=>n+f.grossSurface,0)*4);});assert.equal(JSON.stringify(s),original);
});
test('image extraction branch stays on retained scan and stale/provisional calibration cannot appear confirmed',()=>{
 const s=imageState(),p=source();s.source={name:'scan-source.pdf',hash,bytes:1};s.pdfNativePage=1;s.pdfEvidence={document:p};s.calibration={points:[{x:20,y:20},{x:120,y:20}],metres:10};s.estimatingAgent={version:1,sourceHash:hash,mode:'agent',stage:'review',page:1,tried:[1],group:null,receipts:[],message:'test',revision:1,extraction:'image'} as State['estimatingAgent'];s.scanCalibration={sourceHash:hash,imageHash:hash,page:1,status:'provisional',version:1,reason:'Conditional test scale'};
 const v=buildRoofReview(s)!;assert.equal(v.method,'image-scan');assert.equal(v.provisional,true);assert.match(v.scaleStatus,/Provisional image/);s.scanCalibration.imageHash='b'.repeat(64);const held=buildRoofReview(s)!;assert.ok(held.faces.every(f=>f.projected===null));assert.ok(held.issues.some(i=>i.includes('different image or page')));
});
test('bound scan page and pixel frame are checked by the shared native source adapter',()=>{
 const s=imageState();s.calibration={points:[{x:20,y:20},{x:120,y:20}],metres:10};Object.assign(s.attempts[0].scan!,{sourcePage:2,imageWidth:s.plan!.width,imageHeight:s.plan!.height});
 assert.equal(buildRoofReview(s),null);assert.equal(imageScanReview(s),null);
 Object.assign(s.attempts[0].scan!,{sourcePage:1,imageWidth:s.plan!.width+1});assert.throws(()=>buildRoofReview(s),/another rendered source frame/);
});
test('identical page image hashes retain distinct source-page interpretations in plan and native 3D review',()=>{
 const s=imageState();s.source={...s.source!,name:'two-identical-pages.pdf',kind:undefined};s.plan={...s.plan!,page:14};s.calibration={points:[{x:20,y:20},{x:120,y:20}],metres:10};
 s.attempts[0]={...s.attempts[0],sourceHash:hash,imageHash:hash,sourcePage:4};Object.assign(s.attempts[0].scan!,{sourcePage:4,imageWidth:s.plan.width,imageHeight:s.plan.height,requestId:'page-four'});
 assert.equal(buildRoofReview(s),null,'Page four cannot supply a preview for page fourteen despite identical PNG bytes');assert.equal(imageScanReview(s),null);
 const latest=structuredClone(s.attempts[0]);latest.id='scan-fourteen';latest.sourcePage=14;Object.assign(latest.scan!,{sourcePage:14,requestId:'page-fourteen'});latest.scan!.geometry.faces[0].name='Roof on page fourteen';s.attempts.push(latest);
 const view=buildRoofReview(s)!;assert.equal(view.page,14);assert.ok(view.faces[0].sourceRefs[0].includes('page-fourteen'));assert.equal(imageScanReview(s)!.scanId,'page-fourteen');
 s.plan={...s.plan,page:4};assert.ok(buildRoofReview(s)!.faces[0].sourceRefs[0].includes('page-four'));assert.equal(imageScanReview(s)!.scanId,'page-four');assert.equal(s.attempts.length,2);
});
test('native CAD surfaces retain actual elevations and source measurements',()=>{
 const s=initialState('Synthetic CAD','Roof covering'),doc:GeometryDocument={...nativeGroups(),format:'dxf',basis:undefined,faces:nativeGroups().faces.slice(0,2).map((f,i)=>({...f,id:`cad-${i+1}`,outer:f.outer.map(([x,y]):Vec=>[x,y,2+x*.1])}))};s.structured={source:{name:'roof.dxf',format:'dxf',hash,bytes:1},document:doc};const v=buildRoofReview(s)!;assert.equal(v.method,'native-model');assert.equal(v.groups[0].datum,'source');assert.deepEqual(v.groups[0].document,doc);assert.ok(v.faces.every(f=>f.gross!>f.projected!));assert.equal(v.original.kind,'none');
});
test('private owner roof review exposes every source face and preserves strict physical-edge holds',{skip:!process.env.QC_REAL_ROOF_PATHS||!process.env.QC_REAL_ROOF_DOSSIER},()=>{
 const raw=JSON.parse(readFileSync(process.env.QC_REAL_ROOF_PATHS!,'utf8')),p=parsePdfPaths(raw,raw.sourceHash,raw.page),s=stateFor(p);s.dossier=parseDossier(JSON.parse(readFileSync(process.env.QC_REAL_ROOF_DOSSIER!,'utf8')),raw.sourceHash);const v=buildRoofReview(s)!,r=roofProposalReview(p,s.dossier,undefined,s.pdfEvidence!.agentCalibration)!;
 assert.equal(v.faces.length,10);assert.equal(v.groups.flatMap(g=>g.document?.faces??[]).length,10);assert.equal(v.edges.length,31);assert.equal(v.edges.filter(e=>e.issues.some(i=>i.startsWith('Shared elevation mismatch'))).length,17);near(v.faces.reduce((n,f)=>n+f.gross!,0),185.59464993145912);
 r.consistency.edges.forEach((e,i)=>{if(e.gap>1e-6){assert.equal(v.edges[i].physical,null);assert.ok(v.edges[i].projected!>0);assert.ok(Object.values(v.groups[0].meshEdges).includes(e.id));}});
});
