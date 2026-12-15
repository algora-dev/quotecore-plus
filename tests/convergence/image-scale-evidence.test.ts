import assert from 'node:assert/strict';
import {test} from 'node:test';
import {initialState,measure,type Scan,type State} from '../../app/lib/intelligence/owner-pilot/core';
import {
 bindImageScaleObservations,buildImageScaleEvidence,imageRoofCoverageIssue,imageScaleEvidenceForState,
 imageScaleObservationSchema,validateImageScaleGraphics,type ImageScaleObservations,
} from '../../app/lib/intelligence/owner-pilot/image-scale-evidence';

function sheet(){
 const source={name:'Synthetic.pdf',bytes:1500,hash:'a'.repeat(64)};
 const frame={sourceHash:source.hash,page:3,width:720,height:576,rotation:0};
 const plan={page:3,width:1000,height:800,bytes:3000,hash:'b'.repeat(64),renderFrame:frame};
 const scan:Scan&{sourcePage:number;imageWidth:number;imageHeight:number}={
  sourceHash:source.hash,imageHash:plan.hash,requestId:'scan-one',at:'2026-12-01T00:00:00Z',
  model:'test',ruleVersions:[],usage:null,sourcePage:3,imageWidth:1000,imageHeight:800,
  geometry:{
   faces:[{name:'Roof',pitch:20,points:[{x:650,y:90},{x:850,y:90},{x:850,y:270},{x:650,y:270}]}],
   edges:[{kind:'ridge',points:[{x:675,y:180},{x:825,y:180}]}],
   dimension:{points:[{x:50,y:300},{x:247,y:300}],metres:5,label:'5 m'},notes:[],
  }
 };
 const views:ImageScaleObservations['views']=[
  {id:'roof',kind:'roof',label:'Roof plan',bounds:{x:20,y:20,width:900,height:320},denominator:100,notToScale:false,
   spans:[{kind:'scale-bar',label:'5 m',metres:5,a:{x:50,y:300},b:{x:247,y:300}}]},
  {id:'floor',kind:'floor',label:'Floor plan',bounds:{x:20,y:390,width:900,height:390},denominator:50,notToScale:false,
   spans:[{kind:'scale-bar',label:'5 m',metres:5,a:{x:454,y:710},b:{x:60,y:710}},
    {kind:'dimension',label:'4000 mm',metres:4,a:{x:210,y:430},b:{x:525,y:430}}]},
 ];
 const pixels=new Uint8Array(plan.width*plan.height).fill(255);
 function checker(x0:number,x1:number,y:number){
  for(let x=x0;x<=x1;x++){
   const dir=Math.floor(5*(x-x0)/(x1-x0+1))%2?1:-1;
   for(let dy=1;dy<=3;dy++)pixels[(y+dy*dir)*plan.width+x]=0;
  }
  for(const x of [x0,x1])for(let dy=7;dy<=13;dy++)pixels[(y-dy)*plan.width+x]=0;
 }
 checker(50,247,300);checker(60,454,710);
 const read=()=>bindImageScaleObservations(source,plan,{views});
 const check=(obs=read())=>validateImageScaleGraphics(source,plan,obs,pixels,frame);
 const result=(obs=read())=>buildImageScaleEvidence(source,plan,scan,obs,check(obs));
 return {source,plan,frame,scan,views,pixels,read,check,result};
}

test('a fresh trace limited to the new cross-gable cannot pass as the whole proposed roof',()=>{
 const {source,plan,scan}=sheet();
 const frame={...plan,page:3,width:3000,height:2120,renderFrame:{sourceHash:source.hash,page:3,width:2384,height:1684,rotation:270}};
 const saved:Scan={...scan,geometry:{...scan.geometry,dimension:null,edges:[],faces:[
  {name:'New left face',pitch:39,points:[{x:1637,y:1156},{x:1872,y:1042},{x:1872,y:1426},{x:1637,y:1426}]},
  {name:'New right face',pitch:39,points:[{x:1872,y:1042},{x:2106,y:1156},{x:2106,y:1426},{x:1872,y:1426}]},
 ],notes:[]}};
 const current:Scan={...saved,sourcePage:3,imageWidth:3000,imageHeight:2120} as Scan;
 const observations=bindImageScaleObservations(source,frame,{views:[
  {id:'proposed',kind:'roof',label:'Proposed roof',bounds:{x:1528,y:506,width:580,height:1007},denominator:50,notToScale:false,
   spans:[{kind:'scale-bar',label:'5 m',metres:5,denominator:50,a:{x:2317,y:2082},b:{x:2673,y:2082}}]},
 ]});
 current.scaleEvidence=buildImageScaleEvidence(source,frame,current,observations)!;
 const state:State={...initialState('Roof test','Roof covering'),source,plan:frame,attempts:[{id:'attempt',started:current.at,state:'completed',scan:current}]};
 assert.equal(current.scaleEvidence.status,'provisional');
 assert.equal(current.scaleEvidence.calibration?.metres,5);
 assert.match(imageRoofCoverageIssue(state)??'',/uncovered/);
 current.geometry.notes=['Traced only the two faces annotated as new pitched roof.'];
 assert.match(imageRoofCoverageIssue(state)??'',/only part/);
});

test('mixed ratios are checked independently against graphic pixels and the original PDF frame',()=>{
 const {scan,result}=sheet(),before=JSON.stringify(scan);
 const proof=result()!;
 assert.equal(proof.status,'verified');assert.equal(proof.selectedViewId,'roof');
 assert.deepEqual(proof.calibration,{points:[{x:50,y:300},{x:247,y:300}],metres:5});
 assert.equal(proof.views[0].metresPerPixel,5/197);
 assert.equal(proof.views[1].metresPerPixel,5/394);
 assert.equal(proof.views[1].status,'verified');
 assert.ok(proof.views[1].spans.every(s=>s.agrees));
 assert.equal(proof.views[1].spans[1].graphicMatched,false);
 assert.ok(Math.abs(proof.views[0].spans[0].observedDenominator!-100)<.1);
 assert.ok(Math.abs(proof.views[1].spans[0].expectedPixels!-5*1000/(.254*50))<1e-8);
 assert.match(proof.reason,/1:100/);
 assert.equal(measure(scan.geometry,proof.calibration!).scale,5/197);
 assert.equal(JSON.stringify(scan),before);
});

test('a floor bar cannot be assigned to the roof by proximity, label or an overlapping view',()=>{
 const f=sheet();
 f.views[0].spans=[];
 assert.equal(f.result()?.status,'unconfirmed');assert.equal(f.result()?.calibration,null);
 f.views.shift();assert.equal(f.result()?.selectedViewId,null);assert.equal(f.result()?.calibration,null);
 const g=sheet();
 g.views[0].kind='floor';assert.equal(g.result()?.calibration,null);
 g.views[0].kind='roof';g.views[1].bounds={x:20,y:280,width:900,height:500};
 assert.equal(g.result()?.status,'conflict');assert.equal(g.result()?.calibration,null);
 g.views[1].bounds={x:20,y:20,width:900,height:760};
 assert.equal(g.result()?.status,'conflict');assert.equal(g.result()?.selectedViewId,null);
 const h=sheet();
 h.scan.geometry.edges[0].points[0].y=450;
 assert.equal(h.result()?.calibration,null);
});

test('contradictory in-view spans, a changed denominator, a scan conflict and NTS block calibration',()=>{
 const f=sheet();
 f.views[1].spans[1].metres=5;
 assert.equal(f.result()?.views[1].status,'conflict');
 assert.equal(f.result()?.status,'verified');
 f.views[0].denominator=50;
 assert.equal(f.result()?.status,'conflict');assert.equal(f.result()?.calibration,null);
 f.views[0].denominator=null;
 f.views[0].spans.push({kind:'dimension',label:'10 m',metres:10,a:{x:50,y:290},b:{x:247,y:290}});
 assert.equal(f.result()?.status,'conflict');assert.equal(f.result()?.calibration,null);
 f.views[0].spans.pop();f.scan.geometry.dimension!.metres=10;
 assert.equal(f.result()?.status,'conflict');assert.equal(f.result()?.calibration,null);
 f.scan.geometry.dimension!.metres=5;f.views[0].notToScale=true;
 assert.equal(f.result()?.status,'conflict');assert.equal(f.result()?.calibration,null);
});

test('a model reading alone, plain ruler, missing labels or a mismatched render cannot verify',()=>{
 const f=sheet(),{source,plan,frame,scan,pixels,read}=f;
 assert.equal(buildImageScaleEvidence(source,plan,scan,read())?.status,'provisional');
 assert.equal(validateImageScaleGraphics(source,plan,read(),pixels,{...frame,page:1}),null);
 assert.equal(validateImageScaleGraphics(source,plan,read(),pixels,{...frame,width:719}),null);
 assert.equal(validateImageScaleGraphics(source,plan,read(),pixels,{...frame,rotation:90}),null);
 const rotated={...plan,renderFrame:{...frame,rotation:270}};
 const observations=bindImageScaleObservations(source,rotated,{views:f.views})!;
 const rotatedValidation=validateImageScaleGraphics(source,rotated,observations,pixels,rotated.renderFrame);
 assert.ok(rotatedValidation);
 assert.equal(buildImageScaleEvidence(source,rotated,scan,observations,rotatedValidation)?.status,'verified');
 assert.equal(validateImageScaleGraphics(source,rotated,observations,pixels,frame),null);
 assert.equal(validateImageScaleGraphics(source,plan,read(),pixels.subarray(1),frame),null);
 const validation=f.check();
 assert.equal(buildImageScaleEvidence(source,plan,scan,read(),JSON.parse(JSON.stringify(validation)))?.status,'provisional');
 f.views[0].label='Altered view';
 assert.equal(buildImageScaleEvidence(source,plan,scan,read(),validation)?.status,'provisional');
 pixels.fill(255,280000,296000);
 assert.equal(f.result()?.status,'provisional');
 pixels.fill(255);pixels.fill(0,300050,300248);
 assert.equal(f.result()?.status,'provisional');assert.equal(f.result()?.views[0].spans[0].graphicMatched,false);
 const g=sheet();
 g.plan.renderFrame={...g.frame,rotation:90};
 assert.equal(g.result()?.status,'provisional');assert.ok(g.result()?.views[0].spans[0].expectedPixels);
 g.plan.renderFrame={...g.frame,height:560};
 assert.equal(g.result()?.status,'provisional');assert.equal(g.result()?.views[0].spans[0].observedDenominator,null);
});

test('an image with no trusted physical frame uses a labelled local distance only',()=>{
 const {source,plan,scan}=sheet();
 assert.equal(buildImageScaleEvidence(source,plan,scan)?.calibration,null);
 scan.geometry.dimension={label:'5 m',points:[{x:650,y:90},{x:850,y:90}],metres:5};
 const image={...source,hash:plan.hash,kind:'image' as const};
 const proof=buildImageScaleEvidence(image,plan,{...scan,sourceHash:plan.hash})!;
 assert.equal(proof.origin,'scan-dimension');assert.equal(proof.status,'provisional');
 assert.equal(proof.calibration?.metres,5);assert.equal(proof.views[0].spans[0].observedDenominator,null);
 scan.geometry.dimension=null;
 assert.equal(buildImageScaleEvidence(source,plan,scan),null);
});

test('a separate scale key needs its own matching ratio and cannot cross a neighbouring view',()=>{
 const f=sheet(),roof=f.views[0],bar=roof.spans[0];
 roof.bounds={x:610,y:50,width:300,height:260};
 assert.equal(f.result()?.status,'unconfirmed');assert.equal(f.result()?.calibration,null);
 bar.denominator=50;
 assert.equal(f.result()?.status,'conflict');assert.equal(f.result()?.calibration,null);
 bar.denominator=100;
 assert.equal(f.result()?.status,'verified');
 f.scan.geometry.dimension!.metres=10;
 assert.equal(f.result()?.status,'conflict');
 f.scan.geometry.dimension!.metres=5;
 const floor=f.views[1];
 floor.spans.push({...bar,metres:2.5,denominator:50});
 assert.equal(f.result()?.status,'conflict');
 floor.spans.pop();
 f.views.push({id:'other',kind:'other',label:'Section',bounds:{x:100,y:275,width:120,height:40},notToScale:false,denominator:100,spans:[]});
 assert.equal(f.result()?.status,'conflict');assert.equal(f.result()?.calibration,null);
 f.views.pop();bar.kind='dimension';
 assert.equal(f.result()?.status,'unconfirmed');assert.equal(f.result()?.calibration,null);
});

test('strict schema and parser reject oversized, non-finite, out-of-page and duplicate observations',()=>{
 const {source,plan,views}=sheet(),view=views[0],span=view.spans[0];
 const bind=(views:unknown)=>bindImageScaleObservations(source,plan,{views});
 const schema=imageScaleObservationSchema.properties.views.items;
 assert.deepEqual(Object.keys(schema.properties).sort(),[...schema.required].sort());
 assert.deepEqual(Object.keys(schema.properties.spans.items.properties).sort(),[...schema.properties.spans.items.required].sort());
 assert.throws(()=>bindImageScaleObservations(source,plan,{sourceHash:source.hash,views}));
 for(const invalid of [
  [view,view],Array.from({length:9},(_,i)=>({...view,id:'v'+i})),[{...view,spans:Array(9).fill(span)}],
  [{...view,notToScale:'false'}],[{...view,bounds:{...view.bounds,x:-1}}],[{...view,bounds:{...view.bounds,y:700}}],
  [{...view,id:'bad id'}],[{...view,label:'x'.repeat(121)}],[{...view,denominator:Number.NaN}],
  [{...view,additional:true}],[{...view,kind:'unsupported'}],
 ])assert.throws(()=>bind(invalid));
 for(const invalid of [
  {metres:0},{metres:Infinity},{a:{x:0,y:810}},{b:{x:1001,y:1}},{b:{x:58,y:300}},
  {denominator:0},{graphicMatched:true},{label:''},{kind:'page-number'},
 ])assert.throws(()=>bind([{...view,spans:[{...span,...invalid}]}]));
});

test('stale scan tags, old page bindings and modified graphics cannot support a different source or view',()=>{
 const {source,plan,scan,read,check}=sheet(),observations=read(),validation=check(observations);
 for(const change of [{sourceHash:'c'.repeat(64)},{imageHash:'d'.repeat(64)},{page:2},{width:1100},{height:790}]){
  assert.equal(buildImageScaleEvidence(source,plan,scan,{...observations,...change},validation),null);
 }
 for(const change of [{sourceHash:'e'.repeat(64)},{imageHash:'f'.repeat(64)},{sourcePage:4},{imageWidth:900},{imageHeight:825}]){
  assert.equal(buildImageScaleEvidence(source,plan,{...scan,...change},observations,validation),null);
 }
 observations.views[0].spans[0].a.y=299;
 assert.equal(buildImageScaleEvidence(source,plan,scan,observations,validation)?.status,'provisional');
});

test('saved proof rechecks the bound scan, current geometry, render frame and numeric evidence',()=>{
 const f=sheet(),proof=f.result()!;
 const state:State={...initialState('Synthetic','Roof'),source:f.source,plan:f.plan,attempts:[
  {id:'attempt',state:'completed',started:f.scan.at,sourcePage:f.plan.page,scan:{...f.scan,scaleEvidence:structuredClone(proof)}}
 ]};
 assert.deepEqual(imageScaleEvidenceForState(JSON.parse(JSON.stringify(state))),proof);
 const scan=state.attempts[0].scan!;
 scan.scaleEvidence!.calibration!.metres=900;
 assert.equal(imageScaleEvidenceForState(state)?.calibration?.metres,5);
 const moved=scan.scaleEvidence!.views[0].spans[0];
 moved.a.y-=10;moved.b.y-=10;
 assert.equal(imageScaleEvidenceForState(state)?.status,'provisional');
 assert.equal(imageScaleEvidenceForState(state)?.views[0].spans[0].graphicMatched,false);
 scan.scaleEvidence!.views[0].spans[0].metres=8;
 assert.equal(imageScaleEvidenceForState(state)?.status,'conflict');
 assert.equal(imageScaleEvidenceForState(state)?.calibration,null);
 scan.scaleEvidence=proof;scan.requestId='new-scan';
 assert.equal(imageScaleEvidenceForState(state),null);
 scan.requestId=f.scan.requestId;
 assert.equal(imageScaleEvidenceForState({...state,plan:{...f.plan,page:4}}),null);
 assert.equal(imageScaleEvidenceForState({...state,plan:{...f.plan,renderFrame:{...f.frame,width:700}}}),null);
 scan.geometry.faces[0].points[0].y=500;
 assert.equal(imageScaleEvidenceForState(state)?.calibration,null);
});
