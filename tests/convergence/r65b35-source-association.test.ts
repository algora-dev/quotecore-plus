import {test} from 'node:test';
import assert from 'node:assert/strict';
import {associatePhysicalDimensions,type AssociationBinding,type AssociationInput,type SourceRegistration} from '../../app/lib/takeoff/dimensionSourceAssociation';
import type {PlanLabel,PlanSegment} from '../../app/lib/takeoff/planEvidence';
import type {PdfCapture} from '../../app/lib/takeoff/pdfPlanVectors';
import type {Binding,GridPoint} from '../../app/lib/takeoff/dimensionGeometry';
const sha=(c:string)=>c.repeat(64), p=(x:string,y:string):GridPoint=>({x,y});
function fixture(){
 const geometry:Binding={revision:'job-r1',sources:[{id:'plan',documentHash:sha('a'),pageIndex:0,viewId:'roof',revision:'r1',kind:'plan'},{id:'section',documentHash:sha('b'),pageIndex:0,viewId:'section',revision:'r2',kind:'section'}],planId:'plan',rasterSha256:sha('c'),sourceWidth:1000,sourceHeight:800};
 const stations={x:[{id:'a',pixel:100},{id:'b',pixel:300},{id:'c',pixel:700}],y:[{id:'a',pixel:200},{id:'b',pixel:600}]};
 const cite={sourceId:'plan',locator:'reviewed-outline',raw:'Reviewed footprint'};
 const topology:AssociationBinding['topology']={...structuredClone(geometry),stations,footprints:[{id:'roof',points:[p('a','a'),p('c','a'),p('c','b'),p('a','b')],cite}],faces:[],heights:[],openings:[],scope:{facesComplete:false,openingsComplete:false,cite},scaleSpreadLimitPct:2};
 const viewport={width:1000,height:800,transform:[1,0,0,-1,0,800]};
 const make=(sourceId:string,rasterSha256:string):{reg:SourceRegistration;capture:PdfCapture;labels:PlanLabel[];segments:PlanSegment[]}=>{
  const s=geometry.sources.find(s=>s.id===sourceId)!;const labels:PlanLabel[]=[],segments:PlanSegment[]=[];
  return {reg:{sourceId,sourceRevision:s.revision,source:{identity:{documentHash:s.documentHash,pageIndex:s.pageIndex,pageId:sourceId,imageRevision:'raster-v1',viewId:s.viewId},sourceWidth:1000,sourceHeight:800,view:{x:0,y:0,width:1000,height:800}},rasterSha256,viewport,zones:[]},capture:{documentHash:s.documentHash,pageIndex:s.pageIndex,rasterSha256,viewport:structuredClone(viewport),vectors:{state:'extracted',labels,segments,closedStrokes:[],writeAuthorized:false}},labels,segments};
 };
 const plan=make('plan',sha('c')),section=make('section',sha('d'));
 function dim(s:ReturnType<typeof make>,id:string,raw:string,a:[number,number],b:[number,number]){
  const [x,y]=a,[u,v]=b,h=y===v;const push=(id:string,x:number,y:number,u:number,v:number)=>s.segments.push({id,p1:{x,y},p2:{x:u,y:v}});
  push(id+'-span',x,y,u,v);for(const [i,[xx,yy]] of [a,b].entries())push(id+'-mark'+i,xx-(h?0:5),yy-(h?5:0),xx+(h?0:5),yy+(h?5:0));
  s.labels.push({id,text:raw,center:{x:(x+u)/2-(h?0:4),y:(y+v)/2-(h?4:0)},direction:h?{x:1,y:0}:{x:0,y:1}});
 }
 dim(plan,'left','3000',[100,100],[300,100]);dim(plan,'right','3000',[300,140],[700,140]);dim(plan,'height','5 m',[800,200],[800,600]);
 plan.labels.push({id:'units',text:'All dimensions in mm',center:{x:400,y:750},direction:{x:1,y:0}});plan.reg.unitNoteLabelId='units';
 plan.reg.zones=[{id:'width',box:{x:80,y:80,width:640,height:80},registration:[{localAxis:'x',physicalAxis:'x',stations:stations.x}],labels:[{id:'left',raw:'3000'},{id:'right',raw:'3000'}]},{id:'height',box:{x:780,y:180,width:40,height:440},registration:[{localAxis:'y',physicalAxis:'y',stations:stations.y}],labels:[{id:'height',raw:'5 m'}]}];
 dim(section,'overall','6 m',[120,100],[880,100]);section.reg.zones=[{id:'width',box:{x:100,y:70,width:800,height:60},registration:[{localAxis:'x',physicalAxis:'x',stations:[{id:'c',pixel:120},{id:'a',pixel:880}]}],labels:[{id:'overall',raw:'6 m'}]}];
 const expected:AssociationBinding={geometry,topology,registrations:[plan.reg,section.reg]},input:AssociationInput={captures:[{sourceId:'plan',capture:plan.capture},{sourceId:'section',capture:section.capture}]};
 return {expected,input,plan,section,dim};
}
const run=(f=fixture())=>associatePhysicalDimensions(f.expected,f.input);
const held=(f:ReturnType<typeof fixture>,reason:string)=>{const r=run(f);assert.equal(r.state,'held');assert.ok(r.findings.some(x=>x.code===reason),JSON.stringify(r));assert.equal(r.geometry?.totals??null,null);};
test('nonuniform plan chain and reversed independent section reconstruct 30m² with original unit note and evidence',()=>{const r=run();assert.equal(r.state,'reconstructed',JSON.stringify(r));assert.equal(r.geometry?.state,'plan_candidate');assert.equal(r.geometry?.totals?.planM2,30);assert.equal(r.geometry?.scaleStatus,'inconsistent_proportions');assert.equal(r.geometry?.totals?.grossM2,null);assert.equal(r.rows[0].raw,'3000');assert.equal(r.rows[0].dimension?.unitEvidence?.raw,'All dimensions in mm');assert.deepEqual(r.rows[0].witnessIds,['left-mark0','left-mark1']);assert.equal(r.rows[3].dimension?.from,'c');assert.equal(r.writeAuthorized,false);assert.equal(r.quantityApproved,false);});
test('cross-view contradictory dimensions retained and held',()=>{const f=fixture();f.section.labels[0].text='6.1 m';f.section.reg.zones[0].labels[0].raw='6.1 m';held(f,'physical_constraint_conflict_or_incomplete');assert.ok(run(f).geometry?.findings.some(x=>x.code==='dimension_x_conflict'));});
test('wrong original PDF hash',()=>{const f=fixture();f.section.capture.documentHash=sha('e');held(f,'pdf_capture_binding_mismatch');});
test('wrong raster hash',()=>{const f=fixture();f.section.capture.rasterSha256=sha('e');held(f,'pdf_capture_binding_mismatch');});
test('same dimensions but changed viewport transform',()=>{const f=fixture();f.section.capture.viewport={...f.section.capture.viewport,transform:[1,0,0,-1,1,800]};held(f,'source_registration_mismatch');});
test('stale registered source revision',()=>{const f=fixture();f.section.reg.sourceRevision='r0';held(f,'source_registration_mismatch');});
test('no missing registered source',()=>{const f=fixture();f.input.captures.pop();held(f,'invalid_association_scope');});
test('no silent omission of redundant label',()=>{const f=fixture();f.plan.labels.splice(0,1);held(f,'dimension_label_inventory_mismatch');});
test('unexpected extra label in reviewed zone is held',()=>{const f=fixture();f.plan.labels.push({...f.plan.labels[0],id:'extra'});held(f,'dimension_label_inventory_mismatch');});
test('edited raw text not in reviewed inventory is held',()=>{const f=fixture();f.plan.labels[0].text='4000';held(f,'dimension_label_inventory_mismatch');});
test('bare dimension without selected unit note is held',()=>{const f=fixture();delete f.plan.reg.unitNoteLabelId;held(f,'unreadable_or_missing_dimension');});
test('conflicting unit notes hold',()=>{const f=fixture();f.plan.labels.push({...f.plan.labels.at(-1)!,id:'other-unit',text:'All dimensions in cm'});held(f,'unit_note_conflict_or_missing');});
test('missing witness holds',()=>{const f=fixture();f.plan.segments.splice(1,1);held(f,'missing_endpoint_marks');});
test('ambiguous witness holds instead of selecting arbitrary mark',()=>{const f=fixture();f.plan.segments.push({...f.plan.segments[1],id:'duplicate-mark'});held(f,'ambiguous_endpoint_marks');});
test('ambiguous parallel span holds',()=>{const f=fixture();f.plan.segments.push({id:'extra-span',p1:{x:100,y:102},p2:{x:300,y:102}});held(f,'ambiguous_span');});
test('station not registered at dimension endpoint holds',()=>{const f=fixture();f.section.reg.zones[0].registration[0].stations[0].pixel=150;held(f,'ambiguous_or_unregistered_station');});
test('ambiguous local stations hold even with valid canonical station IDs',()=>{const f=fixture();f.section.reg.zones[0].registration[0].stations.push({id:'b',pixel:121});held(f,'ambiguous_or_unregistered_station');});
test('nonmonotonic cross-view registration holds',()=>{const f=fixture();f.section.reg.zones[0].registration[0].stations.push({id:'b',pixel:900});held(f,'invalid_station_registration');});
test('plan station registration must match original reviewed station',()=>{const f=fixture();f.plan.reg.zones[0].registration[0].stations=structuredClone(f.plan.reg.zones[0].registration[0].stations);f.plan.reg.zones[0].registration[0].stations[0].pixel=101;held(f,'invalid_station_registration');});
test('overlapping zones cannot duplicate labels',()=>{const f=fixture();f.plan.reg.zones.push({...f.plan.reg.zones[0],id:'duplicate-zone'});held(f,'overlapping_label_zones');});
test('unsupported parser evidence holds',()=>{const f=fixture();f.section.capture.vectors={state:'held',reason:'unsupported_curved_or_unknown_path',writeAuthorized:false};held(f,'unsupported_curved_or_unknown_path');});
test('unresolved split label cannot be silently discarded',()=>{const f=fixture();f.plan.labels[0].text='3';f.plan.reg.zones[0].labels[0].raw='3';f.plan.labels.push({id:'fragment',text:'000',center:{x:204,y:96},direction:{x:1,y:0}});f.plan.reg.zones[0].labels.push({id:'fragment',raw:'000'});const r=run(f);assert.equal(r.state,'held');assert.equal(r.geometry,null);});
test('cannot insert dimensions into trusted topology template',()=>{const f=fixture();Object.assign(f.expected.topology,{dimensions:[]});held(f,'invalid_association_scope');});
test('conflicting chain flags all affected physical-axis rows rather than blaming one dimension',()=>{const f=fixture();f.section.labels[0].text='6.1 m';f.section.reg.zones[0].labels[0].raw='6.1 m';const r=run(f);assert.equal(r.state,'held');assert.equal(r.rows.filter(x=>x.status==='conflicting').length,3);assert.ok(r.rows.filter(x=>x.dimension?.axis==='y').every(x=>x.status==='associated'));assert.equal(r.geometry?.totals,null);});

// Hardening regression tests: expected results for the review prototype.
function probe(name:string,f:ReturnType<typeof fixture>,expectedState:"held"|"reconstructed",reason?:string){const r=run(f);assert.equal(r.state,expectedState);if(reason)assert.ok(r.findings.some(x=>x.code===reason));if(expectedState==="held")assert.equal(r.geometry?.totals??null,null);console.log('AUDIT '+JSON.stringify({name,state:r.state,geometry:r.geometry?.state,plan:r.geometry?.totals?.planM2,findings:r.findings.map(x=>x.code),geometryFindings:r.geometry?.findings.map(x=>x.code)}));}
test('audit omit section in registry and captures but not geometry source list',()=>{const f=fixture();f.expected.registrations.pop();f.input.captures.pop();probe('omitted known section',f,'held','missing_registered_drawing_review');});
test('audit omit width zone with contrary label',()=>{const f=fixture();f.dim(f.plan,'other','7 m',[100,350],[700,350]);probe('unreviewed contrary dimension',f,'held','unreviewed_numeric_label');});
test('audit unrecognized conflicting note',()=>{const f=fixture();f.plan.labels.push({id:'units2',text:'DIMENSIONS IN CM',center:{x:400,y:700},direction:{x:1,y:0}});probe('alternative conflicting unit note',f,'held','unit_note_conflict_or_missing');});
test('audit conflicting registration across zones in same view',()=>{const f=fixture();f.dim(f.section,'other','3 m',[220,300],[480,300]);f.section.reg.zones.push({id:'second',box:{x:200,y:280,width:300,height:40},registration:[{localAxis:'x',physicalAxis:'x',stations:[{id:'c',pixel:220},{id:'b',pixel:480}]}],labels:[{id:'other',raw:'3 m'}]});probe('same station c at 120 and 220',f,'held','inconsistent_view_station_registration');});
test('audit common long extension marks',()=>{const f=fixture();const s=f.plan.segments[1];f.plan.segments[1]={...s,p2:{...s.p2,y:s.p2.y+35}};probe('long extension line',f,'reconstructed');});
test('audit two strokes on a witness (arrowhead)',()=>{const f=fixture();f.plan.segments.push({id:'arrow-leg',p1:{x:100,y:100},p2:{x:110,y:106}});probe('arrowhead two legs',f,'held','ambiguous_endpoint_marks');});
test('audit redundant unrelated annotation outside reviewed zone',()=>{const f=fixture();f.plan.labels.push({id:'room',text:'Kitchen',center:{x:400,y:500},direction:{x:1,y:0}});probe('ordinary annotation outside zone',f,'reconstructed');});
test('audit ordinary annotation inside zone',()=>{const f=fixture();f.plan.labels.push({id:'note',text:'ROOF',center:{x:400,y:150},direction:{x:1,y:0}});probe('ordinary annotation inside zone',f,'held','dimension_label_inventory_mismatch');});

test('audit bare numeric sheet reference is conservatively held pending classification',()=>{const f=fixture();f.plan.labels.push({id:'sheet-number',text:'12',center:{x:400,y:500},direction:{x:1,y:0}});probe('sheet number false hold',f,'held','unreviewed_numeric_label');});
test('audit ordinary alternative wording of applicable note is recognized',()=>{const f=fixture();f.plan.labels.at(-1)!.text='Dimensions are in mm unless otherwise noted.';probe('alternative valid unit note',f,'reconstructed');});
test('audit compatible repeated station mapping across different zones is allowed',()=>{const f=fixture();f.dim(f.section,'other','3 m',[120,300],[480,300]);f.section.reg.zones.push({id:'second',box:{x:100,y:280,width:400,height:40},registration:[{localAxis:'x',physicalAxis:'x',stations:[{id:'c',pixel:120},{id:'b',pixel:480}]}],labels:[{id:'other',raw:'3 m'}]});probe('compatible same-view registration',f,'reconstructed');});

import {investigateMeasurement} from '../../app/lib/takeoff/measurementInvestigation';
function sheet(f=fixture()){f.plan.labels.push({id:'sheet-number',text:'12',center:{x:400,y:500},direction:{x:1,y:0}});f.plan.reg.nonDimensionLabels=[{id:'sheet-number',raw:'12',reason:'Verified title block sheet number',reviewRef:'review-1'}];return f;}
test('explicit reviewed sheet number disposition releases false hold and remains visible',()=>{const f=sheet(),r=investigateMeasurement(f.expected,f.input);assert.equal(r.result.state,'reconstructed');assert.equal(r.dispositions[0].raw,'12');assert.equal(r.quantities[0].value,30);assert.equal(r.quantities[1].state,'unestablished');assert.equal(r.quantityApproved,false);});
test('stale reviewed non-dimension text holds',()=>{const f=sheet();f.plan.labels.at(-1)!.text='13';held(f,'invalid_non_dimension_disposition');});
test('cannot disposition an explicit measurement as non-dimension',()=>{const f=fixture();f.dim(f.plan,'other','7 m',[100,350],[700,350]);f.plan.reg.nonDimensionLabels=[{id:'other',raw:'7 m',reason:'not relevant',reviewRef:'review-1'}];held(f,'invalid_non_dimension_disposition');});
test('cannot disposition a registered dimension',()=>{const f=fixture();f.plan.reg.nonDimensionLabels=[{id:'left',raw:'3000',reason:'not relevant',reviewRef:'review-1'}];held(f,'invalid_non_dimension_disposition');});
test('explicitly reviewed ordinary annotation inside zone does not block dimensions',()=>{const f=fixture();f.plan.labels.push({id:'note',text:'ROOF',center:{x:400,y:150},direction:{x:1,y:0}});f.plan.reg.nonDimensionLabels=[{id:'note',raw:'ROOF',reason:'Reviewed roof annotation',reviewRef:'review-1'}];assert.equal(run(f).state,'reconstructed');});
test('conflict gives investigation task and no quantities',()=>{const f=fixture();f.section.labels[0].text='6.1 m';f.section.reg.zones[0].labels[0].raw='6.1 m';const r=investigateMeasurement(f.expected,f.input);assert.ok(r.quantities.every(q=>q.state==='held'&&q.value===null));assert.ok(r.actions.some(a=>a.task==='investigate'));});
test('bounded long extension crossing endpoint is recovered with original segment identity',()=>{const f=fixture();const s=f.plan.segments[1];f.plan.segments[1]={...s,p2:{x:100,y:150}};const r=run(f);assert.equal(r.state,'reconstructed',JSON.stringify(r));assert.ok(r.rows[0].assemblyWitnessIds?.includes(s.id));});
test('two symmetric arrow legs with common tip are retained as one witness assembly',()=>{const f=fixture();f.plan.segments.splice(1,1,{id:'arrow-a',p1:{x:100,y:100},p2:{x:110,y:106}},{id:'arrow-b',p1:{x:100,y:100},p2:{x:110,y:94}});const r=run(f);assert.equal(r.state,'reconstructed',JSON.stringify(r));assert.ok(r.rows[0].assemblyWitnessIds?.includes('arrow-a'));assert.ok(r.rows[0].assemblyWitnessIds?.includes('arrow-b'));});
test('reviewed bare number with actual dimension assembly cannot be dismissed',()=>{const f=fixture();f.dim(f.plan,'other','7000',[100,350],[700,350]);f.plan.reg.nonDimensionLabels=[{id:'other',raw:'7000',reason:'misclassified',reviewRef:'review-1'}];held(f,'non_dimension_disposition_requires_investigation');});
