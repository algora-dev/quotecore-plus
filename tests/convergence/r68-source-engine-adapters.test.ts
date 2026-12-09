import test from 'node:test';
import assert from 'node:assert/strict';
import {cadAssessment} from '../../app/lib/intelligence/owner-pilot/source-engine-adapters';
import {cadCandidateRoof,currentImageCandidate,imageCandidateRoof} from '../../app/lib/intelligence/owner-pilot/source-candidate-roof';
import {analyse,type GeometryDocument,type StructuredState} from '../../app/lib/intelligence/structured-geometry/core';
import {parseReconstruction} from '../../app/lib/intelligence/structured-geometry/reconstruct';
import {parseRescanPolicy} from '../../app/lib/intelligence/quantities/rescan-math';
import type {Geometry,Plan,Scan,Source} from '../../app/lib/intelligence/owner-pilot/core';

const hash='a'.repeat(64),imageHash='b'.repeat(64),policy=parseRescanPolicy(),scope='Roof covering and underlay';
const native:GeometryDocument={schemaVersion:1,format:'dxf',basis:'planar-linework',sourceHash:hash,engine:'Native fixture',units:'INSUNITS=6; metres per unit 1',origin:[0,0,0],inventory:{LINE:7},layers:{ROOF:7,DETAIL:2},issues:[],faces:[
 {id:'a',sourceRefs:['DXF:1:ROOF'],outer:[[0,0,0],[10,0,0],[10,4,0],[0,4,0]],holes:[]},
 {id:'b',sourceRefs:['DXF:2:ROOF'],outer:[[0,4,0],[10,4,0],[10,8,0],[0,8,0]],holes:[]}
]};
const model=():StructuredState=>({source:{name:'roof.dxf',format:'dxf',hash,bytes:100},document:structuredClone(native),selectedLayer:'ROOF'});
const planes=[{id:'a',pitch:Math.atan(.5)*180/Math.PI,downhill:270,anchorVertex:0,height:0,reference:'Retained section A'},{id:'b',pitch:Math.atan(.5)*180/Math.PI,downhill:90,anchorVertex:2,height:0,reference:'Retained section A'}];
const near=(a:number,b:number)=>assert.ok(Math.abs(a-b)<1e-7,`${a} != ${b}`);

test('CAD inventory can route a single likely layer without claiming that names establish roof scope',()=>{
 const m=model();m.selectedLayer='';m.document!.faces=[];
 const r=cadAssessment(m);assert.equal(r.next,'extract');assert.equal(r.preferredLayer,'ROOF');assert.equal(r.selectionBasis,'layer-name-hint');assert.equal(r.document!.faces.length,0);assert.equal(r.availableQuantities[0].value,null);assert.ok(r.issues.some(v=>v.includes('does not confirm')));
 const ambiguous=cadAssessment({...m,document:{...m.document!,layers:{'ROOF EAST':7,'ROOF WEST':8}}});assert.equal(ambiguous.preferredLayer,null);assert.equal(ambiguous.next,'choose-layer');
});

test('native CAD projected cells remain useful when pitch is unknown, without physical lengths or surface pricing',()=>{
 const m=model(),before=JSON.stringify(m),r=cadAssessment(m),roof=cadCandidateRoof(m,scope,policy)!;
 assert.equal(r.next,'review');assert.equal(r.availableQuantities.find(q=>q.basis==='projected-area')!.value,80);assert.equal(r.availableQuantities.find(q=>q.basis==='gross-surface')!.value,null);
 assert.equal(roof.source,'model');assert.equal(roof.sourceHash,hash);assert.equal(roof.quantities.find(q=>q.basis==='projected-area')!.value,80);assert.ok(roof.edges.every(e=>e.physical===null));assert.equal(roof.quantityApproved,false);assert.equal(JSON.stringify(m),before);
});

test('existing native reconstruction supplies conditional CAD surface without replacing original geometry',()=>{
 const m=model();m.reconstruction=parseReconstruction(m.document!,'ROOF',planes);const before=JSON.stringify(m);
 const r=cadAssessment(m),roof=cadCandidateRoof(m,scope,policy)!;
 near(r.availableQuantities.find(q=>q.basis==='gross-surface')!.value!,80*Math.sqrt(1.25));near(roof.quantities.find(q=>q.basis==='gross-surface')!.value!,80*Math.sqrt(1.25));
 assert.equal(r.reconstruction!.gaps.length,0);assert.equal(JSON.stringify(m),before);assert.equal(roof.commercialAuthorized,false);
 const inconsistent={...m,reconstruction:{...m.reconstruction!,planes:[planes[0],{...planes[1],height:.2}]}};assert.equal(cadAssessment(inconsistent).availableQuantities.find(q=>q.basis==='gross-surface')!.value,null);
});

test('acquired CAD 3D surfaces use native analysis, while mismatched source/layer binding is rejected',()=>{
 const m=model();m.document={...native,basis:undefined,faces:native.faces.map((f,i)=>({...f,outer:f.outer.map(([x,y])=>[x,y,i===0?y/2:(8-y)/2])}))};
 const r=cadAssessment(m),roof=cadCandidateRoof(m,scope,policy)!;near(r.availableQuantities[1].value!,analyse(m.document).totals!.grossSurface);near(roof.quantities[1].value!,80*Math.sqrt(1.25));
 assert.throws(()=>cadAssessment({...m,source:{...m.source,hash:'c'.repeat(64)}}),/source/);
 assert.throws(()=>cadAssessment({...m,selectedLayer:'DETAIL'}),/another layer/);
 assert.throws(()=>cadAssessment({...m,selectedLayer:''}),/exact source layer/);
});

test('IFC remains attached but does not bypass its existing qualification boundary',()=>{
 const m:StructuredState={source:{name:'roof.ifc',bytes:100,hash,format:'ifc'},document:{...native,format:'ifc',basis:undefined,faces:native.faces.map(f=>({...f,sourceRefs:['IFC:roof']}))}};
 assert.equal(cadAssessment(m).next,'unavailable');assert.equal(cadCandidateRoof(m,scope,policy),null);assert.equal(m.document!.faces.length,2);
 const admitted=cadAssessment(m,{ifcQualified:true});assert.equal(admitted.format,'ifc');assert.equal(admitted.next,'review');assert.equal(cadCandidateRoof(m,scope,policy,{ifcQualified:true})!.source,'model');
});

const source:Source={name:'retained.pdf',hash,bytes:100};
const plan:Plan={page:3,hash:imageHash,bytes:100,width:1000,height:800};
const geometry:Geometry={faces:[{name:'A',points:[{x:100,y:100},{x:200,y:100},{x:200,y:140},{x:100,y:140}],pitch:Math.atan(.5)*180/Math.PI},{name:'B',points:[{x:100,y:140},{x:200,y:140},{x:200,y:180},{x:100,y:180}],pitch:Math.atan(.5)*180/Math.PI}],edges:[{kind:'ridge',points:[{x:100,y:140},{x:200,y:140}]}],notes:['Openings are not established.'],dimension:{points:[{x:100,y:100},{x:200,y:100}],metres:10,label:'10 m'}};
const scan:Scan={requestId:'resp_image',model:'gpt-6.2-sol',at:'2026-12-04T12:00:00.000Z',sourceHash:hash,imageHash,ruleVersions:[],geometry,usage:{input:100,output:100}};
const calibration={points:[{x:100,y:100},{x:200,y:100}],metres:10};

test('an unscaled image keeps validated pixels and dimension suggestions without inventing metres',()=>{
 const before=JSON.stringify(scan),retained=currentImageCandidate(source,plan,scan);assert.equal(retained.geometry.faces.length,2);
 assert.equal(imageCandidateRoof({source,plan,scan,calibration:null,calibrationStatus:'missing',scope,policy}),null);assert.equal(JSON.stringify(scan),before);
});

test('calibrated image uses native area math; projected image edges never become physical pricing quantities',()=>{
 const input={source,plan,scan,calibration,calibrationStatus:'owner-confirmed' as const,scope,policy};
 const roof=imageCandidateRoof(input)!;assert.equal(roof.source,'scan');assert.equal(roof.quantities[0].value,80);near(roof.quantities[1].value!,80*Math.sqrt(1.25));assert.equal(roof.edges[0].projected,10);assert.equal(roof.edges[0].physical,null);
 const scaled=imageCandidateRoof({...input,calibration:{...calibration,metres:20}})!;near(scaled.quantities[1].value!,roof.quantities[1].value!*4);assert.equal(scaled.edges[0].projected,20);assert.notEqual(scaled.inputFingerprint,roof.inputFingerprint);assert.equal(scaled.commercialAuthorized,false);
 const provisional=imageCandidateRoof({...input,calibrationStatus:'provisional'})!;assert.notEqual(provisional.inputFingerprint,roof.inputFingerprint);assert.ok(provisional.findings.some(v=>v.includes('Provisional')));
});

test('unknown pitch and stale image/source/frame bindings retain their quantity-specific holds',()=>{
 const missing={...scan,geometry:{...geometry,faces:[{...geometry.faces[0],pitch:null},geometry.faces[1]]}};
 const roof=imageCandidateRoof({source,plan,scan:missing,calibration,calibrationStatus:'owner-confirmed',scope,policy})!;assert.equal(roof.quantities[0].value,80);assert.equal(roof.quantities[1].value,null);
 assert.throws(()=>currentImageCandidate(source,{...plan,hash:'c'.repeat(64)},scan),/current retained/);
 const bound={...scan,sourcePage:plan.page,imageWidth:plan.width,imageHeight:plan.height};
 assert.throws(()=>currentImageCandidate(source,{...plan,page:4},bound),/another rendered/);
 assert.throws(()=>currentImageCandidate({...source,kind:'image'},plan,scan),/current retained/);
});
