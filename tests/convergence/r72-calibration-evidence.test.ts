import {test} from 'node:test';
import assert from 'node:assert/strict';
import {buildCalibrationEvidence,calibrationSvgPoint,calibrationProofBounds,calibrationMarkBounds} from '../../app/lib/intelligence/structured-geometry/calibration-evidence';
import {parsePdfPaths,type PdfPaths} from '../../app/lib/intelligence/structured-geometry/pdf-evidence';
import {ownerCalibration,provisionalCalibration} from '../../app/lib/intelligence/owner-pilot/agent-calibration';
import {roofMeasurementLabel,layoutRoofLabels} from '../../app/lib/intelligence/structured-geometry/roof-review-display';
import {calibrationFixture} from './r72-calibration-fixture';
const near=(a:number,b:number)=>assert.ok(Math.abs(a-b)<1e-8,`${a} != ${b}`);

test('proof uses exactly the accepted native endpoints and recalculates residuals without changing geometry',()=>{
 const {p,state}=calibrationFixture(),before=JSON.stringify(state),proof=buildCalibrationEvidence(p,state);
 assert.equal(proof.status,'verified');assert.equal(proof.denominator,100);assert.equal(proof.spans.length,2);assert.equal(proof.scaleMarks[0].used,true);
 for(const span of proof.spans){assert.equal(span.used,true);assert.equal(span.agrees,true);near(span.measuredMetres!,span.printedMetres);near(span.differenceMm!,0);assert.deepEqual(span.a,p.calibrationObservations!.dimensions.find(d=>d.ref===span.ref)!.a);}
 assert.equal(JSON.stringify(state),before);
});

test('another observation is not labelled as accepted calibration evidence',()=>{
 const {p,state}=calibrationFixture(),d={ref:'30:0:0',label:'1000',metres:1,a:[850,650] as [number,number],b:[850+1/(100*.0254/72),650] as [number,number],tickRefs:['31:0:0','32:0:0']};
 p.calibrationObservations!.dimensions.push(d);p.topology!.lines.push({ref:d.ref,a:d.a,b:d.b,style:'solid'},...([d.a,d.b]).map((v,i)=>({ref:d.tickRefs[i],a:[v[0]-1,v[1]-1] as [number,number],b:[v[0]+1,v[1]+1] as [number,number],style:'solid' as const})));
 const proof=buildCalibrationEvidence(p,state);assert.equal(proof.status,'verified');assert.equal(proof.spans.filter(s=>s.used).length,2);assert.equal(proof.spans.find(s=>s.ref===d.ref)!.used,false);assert.equal(proof.spans.find(s=>s.ref===d.ref)!.agrees,true);
});

test('owner override compares native observations at the applied scale without claiming automatic proof',()=>{
 const {p,state}=calibrationFixture(),before=JSON.stringify(p);state.pdfEvidence!.agentCalibration=ownerCalibration(p,{sourceHash:p.sourceHash,page:p.page,method:'owner-scale',denominator:200,confirmed:true});
 const proof=buildCalibrationEvidence(p,state);assert.equal(proof.status,'owner-confirmed');assert.ok(proof.spans.every(s=>!s.used&&!s.agrees));near(proof.spans[0].measuredMetres!,1.2);near(proof.spans[0].differenceMm!,600);near(proof.spans[0].differencePercent!,100);assert.equal(proof.scaleMarks[0].used,false);assert.equal(JSON.stringify(p),before);
});

test('owner-points has its own source-bound proof, while malformed recorded points are held honestly',()=>{
 const {p,state}=calibrationFixture();state.pdfEvidence!.agentCalibration=ownerCalibration(p,{sourceHash:p.sourceHash,page:p.page,method:'owner-points',points:[[100,100],[200,100]],metres:3,confirmed:true});
 let proof=buildCalibrationEvidence(p,state);assert.equal(proof.status,'owner-confirmed');assert.equal(proof.spans[0].source,'owner');assert.equal(proof.spans[0].used,true);near(proof.spans[0].measuredMetres!,3);assert.ok(proof.spans.slice(1).every(s=>!s.used));
 state.pdfEvidence!.agentCalibration!.metres=4;proof=buildCalibrationEvidence(p,state);assert.equal(proof.status,'invalid');assert.ok(proof.spans.every(s=>!s.used));
});

test('provisional and absent scale do not turn observed spans or printed labels into verified proof',()=>{
 const {p,state}=calibrationFixture();state.pdfEvidence!.agentCalibration=provisionalCalibration(p,'Known dimension needed');let proof=buildCalibrationEvidence(p,state);assert.equal(proof.status,'provisional');assert.equal(proof.denominator,100);assert.ok(proof.spans.every(s=>!s.used));assert.ok(proof.scaleMarks.every(s=>!s.used));
 delete state.pdfEvidence!.agentCalibration;proof=buildCalibrationEvidence(p,state);assert.equal(proof.status,'unconfirmed');assert.equal(proof.denominator,null);assert.equal(proof.candidateDenominator,100);assert.ok(proof.spans.every(s=>s.measuredMetres===null&&s.agrees===null&&!s.used));
});

test('file, selected page and frame mismatches never overlay old proof on the current drawing',()=>{
 for(const mutate of [({state}:ReturnType<typeof calibrationFixture>)=>{state.source!.hash='b'.repeat(64);},({state}:ReturnType<typeof calibrationFixture>)=>{state.pdfNativePage=2;},({p,state}:ReturnType<typeof calibrationFixture>)=>{state.pdfEvidence!.document={...p,width:p.width+1};}]){
  const f=calibrationFixture();mutate(f);const proof=buildCalibrationEvidence(f.p,f.state);assert.equal(proof.validSource,false);assert.equal(proof.spans.length,0);assert.equal(proof.scaleMarks.length,0);
 }
 const f=calibrationFixture();f.state.pdfEvidence!.agentCalibration!.viewId='another-region';const proof=buildCalibrationEvidence(f.p,f.state);assert.equal(proof.status,'invalid');assert.equal(proof.denominator,null);assert.ok(proof.spans.every(s=>!s.used));
});

test('non-normalized rotation, crop and unit frames are rejected by display transforms',()=>{
 for(const patch of [{rotation:90},{origin:'top-left'},{userUnit:2},{crop:'crop-box'}]){
  const {p,state}=calibrationFixture();p.coordinateFrame={...p.coordinateFrame,...patch} as PdfPaths['coordinateFrame'];assert.throws(()=>calibrationSvgPoint(p,[200,200]));assert.equal(buildCalibrationEvidence(p,state).validSource,false);
 }
});

test('multiple printed scales, not-to-scale text and missing dossier do not reassert old automatic proof',()=>{
 for(const mutate of [({p}:ReturnType<typeof calibrationFixture>)=>{p.calibrationObservations!.scales.push(50);},({p}:ReturnType<typeof calibrationFixture>)=>{p.calibrationObservations!.notToScale=true;},({state}:ReturnType<typeof calibrationFixture>)=>{delete state.dossier;}]){
  const f=calibrationFixture();mutate(f);const proof=buildCalibrationEvidence(f.p,f.state);assert.notEqual(proof.status,'verified');assert.ok(proof.spans.every(s=>!s.used));assert.ok(proof.scaleMarks.every(s=>!s.used));
 }
});

test('source-to-SVG inversion and zoom boxes retain exact points and source text location',()=>{
 const {p,state}=calibrationFixture(),proof=buildCalibrationEvidence(p,state),span=proof.spans[0],mark=proof.scaleMarks[0];
 assert.deepEqual(calibrationSvgPoint(p,[200,217]),[200,583]);assert.throws(()=>calibrationSvgPoint(p,[-1,0]));assert.throws(()=>calibrationSvgPoint(p,[0,Number.NaN]));
 const box=calibrationProofBounds(p,span);for(const v of [span.a,span.b]){const [x,y]=calibrationSvgPoint(p,v);assert.ok(x>=box.x&&x<=box.x+box.width&&y>=box.y&&y<=box.y+box.height);}
 const text=calibrationMarkBounds(p,mark);assert.ok(text.x<=780&&text.x+text.width>=850&&text.y<=748&&text.y+text.height>=760);
});

test('scale-text metadata is bounded, optional and never changes accepted calibration',()=>{
 const {p,state}=calibrationFixture(),parsed=parsePdfPaths(p,p.sourceHash,p.page),before=buildCalibrationEvidence(p,state);assert.deepEqual(parsed.calibrationObservations!.scaleMarks,p.calibrationObservations!.scaleMarks);
 const old=structuredClone(p);delete old.calibrationObservations!.scaleMarks;assert.doesNotThrow(()=>parsePdfPaths(old,old.sourceHash,old.page));state.pdfEvidence!.document=old;const after=buildCalibrationEvidence(old,state);assert.equal(after.status,before.status);assert.deepEqual(after.spans,before.spans);assert.equal(after.scaleMarks.length,0);assert.ok(after.warnings.some(s=>s.includes('No location has been guessed')));
 const mutations=[(m:any)=>m.bounds=[-1,0,10,20],(m:any)=>m.bounds=[10,0,9,20],(m:any)=>m.bounds=[1,0,10,Number.POSITIVE_INFINITY],(m:any)=>m.text='Scale 1:50',(m:any)=>m.denominator=50,(m:any)=>m.basis='guessed',(m:any)=>m.id='unbound-id'];
 for(const mutate of mutations){const bad=structuredClone(p);mutate(bad.calibrationObservations!.scaleMarks![0]);assert.throws(()=>parsePdfPaths(bad,bad.sourceHash,bad.page));}
 const duplicate=structuredClone(p);duplicate.calibrationObservations!.scaleMarks!.push(duplicate.calibrationObservations!.scaleMarks![0]);assert.throws(()=>parsePdfPaths(duplicate,duplicate.sourceHash,duplicate.page));
});

test('measurement stamps use at most two decimals, suppress zeros and preserve original source values',()=>{
 const values=[4.2,3.759,2.902,4.25,4.3,0],before=[...values];assert.deepEqual(values.map(v=>roofMeasurementLabel(v,v)),['4.2 m','3.76 m','2.9 m','4.25 m','4.3 m','0 m']);assert.deepEqual(values,before);assert.equal(roofMeasurementLabel(null,3.759),'3.76 m plan');
 const labels=layoutRoofLabels([{id:'e1',text:roofMeasurementLabel(3.759,3),anchor:{x:100,y:100}}],300,200).placed;assert.ok(labels[0].height<=19);assert.ok(labels[0].width<55);
});
