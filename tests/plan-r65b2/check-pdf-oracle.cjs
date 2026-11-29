// Actual TypeScript candidate compiled by runner, actual PDFs parsed independently.
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const root=process.argv[2],data=JSON.parse(fs.readFileSync(process.argv[3],'utf8'));
const {extractPlanReferences}=require(path.join(root,'planEvidence.js'));
const {assessCalibrationRecovery}=require(path.join(root,'calibrationRecovery.js'));
const {encodeCalibrationMetadata}=require(path.join(root,'calibrationCodec.js'));
const {measureCurrentGeometry}=require(path.join(root,'headlessMeasurement.js'));
const start=performance.now();let valid=0,held=0;
for(const f of data){
 const e=extractPlanReferences(f.evidence,f.evidence);assert.equal(e.state,'candidate');
 const result=assessCalibrationRecovery(e,{maxLinearErrorPct:2,maxAreaErrorPct:4,endpointErrorPx:0.5,distanceErrorPct:0.1,workingUnit:'meters'});
 if(f.kind!=='valid'){assert.equal(result.state,'held',JSON.stringify(f));held++;continue;}
 assert.equal(result.state,'candidate',JSON.stringify({f,result,e}));assert.ok(Math.abs(result.scale-f.expectedScale)<1e-10);valid++;
 // Fixture simulates explicit review; production proposals cannot approve themselves.
 const accepted=e.references.filter(r=>result.referenceIds.includes(r.id)).map(r=>({...r,source:'manual',candidateId:null,referenceId:null,candidateRevision:null,originalLabelText:r.label,valueCorrected:false}));
 const m=measureCurrentGeometry({imageRevision:e.identity.imageRevision,calibrationMetadata:encodeCalibrationMetadata({accepted,workingUnit:'meters',imageRevision:e.identity.imageRevision}),type:'area',points:f.points,scene:{width:e.scene.sceneWidth,height:e.scene.sceneHeight}});
 assert.equal(m.state,'candidate');assert.ok(Math.abs(m.value-50)<1e-8);
}
console.log(`Independent PDF oracle: ${valid} valid scale + 50m2 cases, ${held} adversarial holds, ${data.length} generated actual PDF pages; candidate evaluation ${(performance.now()-start).toFixed(1)} ms (PDF construction/parsing excluded).`);
