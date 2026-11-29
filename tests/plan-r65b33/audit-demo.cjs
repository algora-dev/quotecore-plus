/** Existing public raster/recorded scan audit, not automated raster extraction
 * or survey ground truth. Vertical endpoints are independently visually read
 * to nearest pixels from the printed dimension. Units follow captured 9.15 m.
 * The drawing is schematic; never use its printed area as field truth. */
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto');
const root=process.argv[2],out=process.argv[3];
const {assessCalibrationRecovery,referenceInterval}=require(path.join(root,'calibrationRecovery.js'));
const {encodeCalibrationMetadata}=require(path.join(root,'calibrationCodec.js'));
const {measureCurrentGeometry}=require(path.join(root,'headlessMeasurement.js'));
const {buildMeasurementReview,conditionalCoverageArea}=require(path.join(root,'measurementReview.js'));
const {renderMeasurementReviewOverlay}=require(path.join(root,'measurementReviewDisplay.js'));
const image=fs.readFileSync('public/takeoff-demo/roofplan-baseline.png'),hash=crypto.createHash('sha256').update(image).digest('hex');
assert.equal(hash,'65ccb613256776882d49278d17e5063ffb99cec7d16d10d8147b104a6247099c');
assert.equal(image.readUInt32BE(16),998);assert.equal(image.readUInt32BE(20),786);
const scan=JSON.parse(fs.readFileSync('app/(marketing)/takeoff-demo/demo-data/scan.json','utf8'));
const baseline=fs.readFileSync('app/lib/demo/seed-plan.ts','utf8');
const match=baseline.match(/point1: \{ x: ([\d.]+), y: ([\d.]+) \},\s*point2: \{ x: ([\d.]+), y: ([\d.]+) \},\s*pixelDistance: ([\d.]+),\s*actualDistance: ([\d.]+)/);assert.ok(match);
const [x1,y1,x2,y2,,actual]=match.slice(1).map(Number);assert.equal(actual,9.15);
const saved={id:'saved-horizontal',sceneP1:{x:x1,y:y1},sceneP2:{x:x2,y:y2},confirmedDistance:actual,confirmedUnit:'m',source:'manual',candidateId:null,referenceId:null,candidateRevision:null,originalLabelText:'9.15',valueCorrected:false};
// Manual independent transcription from the right-hand 6.1 dimension ticks.
const vertical={id:'audit-vertical',sceneP1:{x:877,y:58},sceneP2:{x:877,y:511},confirmedDistance:6.1,confirmedUnit:'m',label:'6.1',labelId:'audit-text',segmentId:'audit-span'};
const policy={maxLinearErrorPct:2,maxAreaErrorPct:4,endpointErrorPx:2,distanceErrorPct:0.1,workingUnit:'meters'};
const scene={pageId:'public-demo',imageRevision:hash,frameKey:'public-demo-audit',sourceWidth:998,sourceHeight:786,sceneWidth:998,sceneHeight:786,sourceToScene:[1,0,0,1,0,0],coordinateFrame:'takeoff-scene-v1',geometryVersion:1};
const frame={quoteId:'public-demo',viewId:'roof',rasterSha256:hash,calibrationRevision:'captured',scanRevision:'captured',scene};
const metadata=encodeCalibrationMetadata({accepted:[saved],workingUnit:'meters',imageRevision:hash});
const review=buildMeasurementReview(frame,{calibration:{frame,kind:'saved',metadata,policy},scan:{frame,stage:'scan_classified',coordinateSpace:'native_scene',data:scan}});
assert.equal(review.state,'review');assert.equal(review.calibration.reason,'independent_direction_not_established');assert.equal(conditionalCoverageArea(review,100),null);
const result=assessCalibrationRecovery({state:'candidate',identity:{documentHash:hash,pageIndex:0,pageId:'public-demo',imageRevision:hash,viewId:'roof'},scene,references:[{...saved,label:'9.15',labelId:'saved-text',segmentId:'saved-span'},vertical],diagnostics:[],writeAuthorized:false},policy);
assert.equal(result.state,'held');assert.equal(result.reason,'inconsistent_scale_intervals');
const horizontal=referenceInterval(saved,policy),v=referenceInterval(vertical,policy);assert.ok(horizontal.lo>v.hi);
const m=measureCurrentGeometry({imageRevision:hash,calibrationMetadata:metadata,type:'area',points:scan.roof_areas[0].points,scene:{width:998,height:786}});assert.equal(m.state,'candidate');
const writtenGross=9.15*6.1+3.05*1.5,delta=m.value-writtenGross;
const stats={savedScale:horizontal.scale,independentVerticalScale:v.scale,verticalScaleDifferencePct:(1-v.scale/horizontal.scale)*100,savedInterval:[horizontal.lo,horizontal.hi],verticalInterval:[v.lo,v.hi],savedReview:review.calibration.reason,independentAssessment:result.reason,recordedScanProjectedAreaM2:m.value,writtenRectangularGrossM2:writtenGross,differenceM2:delta,differencePct:delta/writtenGross*100};console.log(JSON.stringify(stats,null,2));
if(out){
 // The independent audit reference is displayed as unresolved, never accepted.
 const visual={...review,calibration:{...review.calibration,referenceRows:[...review.calibration.referenceRows,{id:vertical.id,number:2,role:'unresolved',origin:'manual_audit',label:'6.1',distance:6.1,unit:'m',sceneSpan:453,scale:v.scale,sourceP1:vertical.sceneP1,sourceP2:vertical.sceneP2}]}};
 const src=`data:image/png;base64,${image.toString('base64')}`;
 fs.writeFileSync(out,`<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>QuoteCore+ public plan calibration audit</title><style>body{font:16px system-ui;color:#202938;background:#f5f6f8;max-width:1350px;margin:auto;padding:24px}h1{font-size:25px}h2{font-size:17px}.notice{background:white;border-left:4px solid #b45309;padding:14px}.grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:18px}.pane{background:white;padding:12px;border:1px solid #d9dde4;border-radius:8px}.drawing{position:relative}.drawing img,.drawing svg{width:100%;height:auto;display:block}.drawing svg{position:absolute;inset:0}.legend{font-size:14px}.metrics{display:flex;flex-wrap:wrap;gap:18px}strong{color:#8a4700}button{padding:9px 14px} @media(max-width:720px){.grid{grid-template-columns:1fr}}</style><h1>QuoteCore+ — original plan calibration audit</h1><p class="notice"><strong>Needs investigation:</strong> the existing saved horizontal calibration and independently inspected vertical reference disagree. This is a public demonstration drawing, not a surveyed building or automatic raster extraction result.</p><div class="metrics"><p>Saved horizontal<br><b>${horizontal.scale.toFixed(6)} m/px</b></p><p>Independent vertical<br><b>${v.scale.toFixed(6)} m/px</b></p><p>Vertical scale lower by<br><b>${stats.verticalScaleDifferencePct.toFixed(2)}%</b></p><p>Captured scan projected area<br><b>${m.value.toFixed(2)} m²</b></p><p>Written gross rectangle estimate<br><b>${writtenGross.toFixed(2)} m²</b></p></div><div class="grid"><section class="pane"><h2>Original drawing</h2><div class="drawing"><img alt="Original public roof plan" src="${src}"></div></section><section class="pane"><h2>Saved calibration and independent reference</h2><div class="drawing"><img alt="Original public roof plan" src="${src}">${renderMeasurementReviewOverlay(visual,'calibration')}</div><p class="legend">1 teal: actual saved horizontal reference. 2 amber: manually inspected vertical reference, not accepted.</p></section><section class="pane"><h2>Original drawing</h2><div class="drawing"><img alt="Original public roof plan" src="${src}"></div></section><section class="pane"><h2>Recorded Scan Assist geometry</h2><div class="drawing"><img alt="Original public roof plan" src="${src}">${renderMeasurementReviewOverlay(review,'geometry')}</div></section></div><p>Written gross area assumes the printed 9.15 × 6.1 main rectangle and 3.05 × 1.5 extension, before openings and pitch. Neither quantity is approved. The source is schematic and the vertical endpoints were manually transcribed to approximate pixel precision. No canonical data changed.</p></html>`);
}
