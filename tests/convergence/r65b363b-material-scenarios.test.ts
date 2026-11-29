import {test} from 'node:test';
import assert from 'node:assert/strict';
import {type ReconstructionInput,type Binding,type GridPoint,type Dimension,type Citation} from '../../app/lib/takeoff/dimensionGeometry';
import {prepareDimensionMaterialScenario as prep,reviewDimensionMaterials as run,type MaterialScenario} from '../../app/lib/takeoff/dimensionMaterialReview';
import {DEFAULT_PROFILE,DEFAULT_SETTINGS} from '../../app/lib/takeoff/offcuts/core/types';
const sha='a'.repeat(64),b='b'.repeat(64),c='c'.repeat(64);
const p=(x:string,y:string):GridPoint=>({x,y});
const cite=(sourceId:string,raw:string):Citation=>({sourceId,locator:'fixture:'+raw,raw});
const plan=(raw:string)=>cite('plan',raw),section=(raw:string)=>cite('section',raw);
function fixture(){
 const sources:Binding['sources']=[{id:'plan',documentHash:sha,revision:'r1',pageIndex:0,viewId:'roof',kind:'plan'},{id:'section',documentHash:b,revision:'r1',pageIndex:1,viewId:'section-A',kind:'section'},{id:'spec',documentHash:c,revision:'r1',pageIndex:0,viewId:'spec',kind:'specification'}];
 const binding:Binding={revision:'r1',sources,planId:'plan',rasterSha256:c,sourceWidth:1000,sourceHeight:1000};
 const d=(id:string,axis:'x'|'y',from:string,to:string,text:string,source='plan'):Dimension=>({id,axis,from,to,text,cite:cite(source,text)});
 const input:ReconstructionInput={...structuredClone(binding),scaleSpreadLimitPct:2,stations:{x:[{id:'a',pixel:10},{id:'b',pixel:160},{id:'c',pixel:300},{id:'d',pixel:900}],y:[{id:'a',pixel:10},{id:'b',pixel:180},{id:'c',pixel:270},{id:'d',pixel:400},{id:'e',pixel:800}]},dimensions:[d('x01','x','a','b','2 m'),d('x03','x','a','d','10 m'),d('x23','x','c','d','7 m'),d('y01','y','a','b','2 m'),d('y12','y','b','c','1 m'),d('y03','y','a','d','4 m'),d('y34','y','d','e','4 m'),d('overall','y','a','e','8000 mm','section')],footprints:[{id:'roof',points:[p('a','a'),p('d','a'),p('d','e'),p('a','e')],cite:plan('roof outline')}],faces:[{id:'north',points:[p('a','a'),p('d','a'),p('d','d'),p('a','d')],cite:plan('north roof'),pitchDeg:Math.atan(.5)*180/Math.PI,pitchEvidence:section('rise 2 / run 4'),directionEvidence:plan('fall north'),downhill:{from:p('a','d'),to:p('a','a')}},{id:'south',points:[p('a','d'),p('d','d'),p('d','e'),p('a','e')],cite:plan('south roof'),pitchDeg:Math.atan(.5)*180/Math.PI,pitchEvidence:section('rise 2 / run 4'),directionEvidence:plan('fall south'),downhill:{from:p('a','d'),to:p('a','e')}}],heights:[{id:'eave',faceId:'north',at:p('a','a'),metres:3,cite:section('eave RL 3 m')}],openings:[{id:'skylight',faceId:'north',points:[p('b','b'),p('c','b'),p('c','c'),p('b','c')],cite:plan('skylight opening')}],scope:{facesComplete:true,openingsComplete:true,cite:plan('complete independent fixture scope')}};
 return {binding,input,d};
}
const scenario=():MaterialScenario=>({id:'test',geometryBasis:'conditional-gross-no-openings',profile:{...DEFAULT_PROFILE,id:'hypothesis',coverMm:750,rulesConfirmed:false},settings:{...DEFAULT_SETTINGS,stockMode:'per-lane',maxTrials:4,maxMilliseconds:1000,globalBankSearch:false,provisionalReuse:false},assumptions:'Test-only product assumptions'});
function noOpening(){const f=fixture();f.input.openings=[];f.input.scope.openingsComplete=false;return f;}
const close=(a:number,b:number)=>assert.ok(Math.abs(a-b)<1e-6,`${a} != ${b}`);

import {startPhysicalLedger,revisePhysicalLedger} from '../../app/lib/intelligence/quantities/physical-ledger';
import {reviewLibraryBindings,type CatalogSnapshot,type Requirement,type ReviewSelection} from '../../app/lib/intelligence/quantities/multi-library-review';
import {reviewMaterialScenarios as review,selectMaterialMethods as select,type Method,type RuleSnapshot} from '../../app/lib/intelligence/quantities/material-scenarios';
import {auditLibraryNames,type NameRecord} from '../../app/lib/intelligence/quantities/library-naming';
import {digest} from '../../app/lib/intelligence/policy/approval';
const scope={companyId:'a',kind:'quote',quoteId:'job'} as const;
function setup(methods:Method[],quantityId='roof:gross',system='longrun',kind:'product'|'labour'|'service'='product',f=noOpening()){
 const l=startPhysicalLedger(scope,f.binding,f.input);const physical=l.revisions[0].rows.find(x=>x.id===quantityId)!;
 const rule:RuleSnapshot={version:'v1',methods,note:'hypothetical rules'};
 const q:Requirement={id:'cover',kind,concept:'cover',system,quantityId,sourceEvidence:[plan('fixture')]};
 const catalog:CatalogSnapshot={scope,epoch:'e1',items:[{libraryId:'lib',libraryRevision:'v1',itemId:'cover',itemRevision:'v1',active:true,kind,concept:'cover',system,basis:physical.basis,unit:physical.unit,ruleHash:digest(rule)}]};
 const p=reviewLibraryBindings(scope,l,l.head,catalog,[q]);const selection:ReviewSelection={measurementHead:l.head,catalogHash:p.catalogHash,requirementsHash:p.requirementsHash,choices:p.rows[0].physical.state==='candidate'?[{requirementId:q.id,libraryId:'lib',libraryRevision:'v1',itemId:'cover',itemRevision:'v1'}]:[]};
 return {l,catalog,q,selection,rules:[{requirementId:q.id,rule}],run:()=>review(scope,l,l.head,catalog,[q],selection,[{requirementId:q.id,rule}])};
}
const area=(wastePercent=5,packCapacity:number|null=null):Method=>({id:'area',kind:'area-allowance',wastePercent,packCapacity});
const offcut=():Method=>({id:'test',kind:'native-offcuts',scenario:scenario()});
const first=(s:ReturnType<typeof setup>)=>s.run().rows[0].alternatives[0];
test('gross area and waste independent, ledger unchanged',()=>{const s=setup([area()]);const before=JSON.stringify(s.l);const r=first(s);close(r.physicalValue!,80*Math.sqrt(1.25));close(r.purchase!,80*Math.sqrt(1.25)*1.05);assert.equal(JSON.stringify(s.l),before);});
test('net with known opening and pack rounding',()=>{const s=setup([area(10,3)],'roof:net','shingles','product',fixture());const r=first(s);close(r.required!,79*Math.sqrt(1.25)*1.1);assert.equal(r.packCount,Math.ceil(r.required!/3));assert.equal(r.purchase,r.packCount!*3);});
test('unknown net never selected',()=>{const s=setup([area()],'roof:net');assert.equal(s.run().rows[0].state,'held');});
test('native offcuts and allowance are separate alternatives',()=>{const s=setup([area(),offcut()]);const r=s.run();const [a,b]=r.rows[0].alternatives;assert.equal(b.state,'conditional',b.reason??'');close(a.physicalValue!,b.physicalValue!);close(b.purchase!,b.native!.purchasedLinealM*.75);assert.equal(b.packCount,null);const p=select(r,r.fingerprint,[{requirementId:'cover',methodId:'test'}]);assert.equal(p.selected.length,1);assert.equal(p.quantityApproved,false);assert.equal(p.selected[0].method.purchase,b.purchase);});
test('native offcuts cannot accept known hole, wrong family, or face scope',()=>{for(const s of [setup([offcut()],'roof:gross','longrun','product',fixture()),setup([offcut()],'roof:gross','shingles'),setup([offcut()],'face:north:gross')])assert.equal(first(s).state,'held');});
test('no extra waste field allowed on offcuts',()=>{const m={...offcut(),wastePercent:10} as Method;assert.throws(()=>setup([m]).run());});
test('no pitch reapplication or projected basis allowance',()=>{assert.equal(first(setup([area()],'roof:projection')).state,'held');assert.throws(()=>setup([{...area(),pitch:25} as unknown as Method]).run());});
test('physical length allowance uses true length',()=>{const r=first(setup([{id:'flashing',kind:'length-allowance',wastePercent:10,packCapacity:3}],'edges:ridge:physical'));close(r.physicalValue!,10);close(r.required!,11);assert.equal(r.purchase,12);});
test('spacing aggregate held; physical edge uses native strict-next',()=>{const m:Method={id:'fix',kind:'edge-spacing',spacingM:2,allowancePercent:0,roundUp:1};assert.equal(first(setup([m],'edges:ridge:physical')).state,'held');const a=setup([area()]);const e=a.l.revisions[0].geometry.edges.find(e=>e.kind==='ridge')!;const r=first(setup([m],'edge:'+e.id+':physical'));assert.equal(r.purchase,6);assert.equal(r.purchaseUnit,'each');});
test('area density and pack quantities distinct from area',()=>{const r=first(setup([{id:'screws',kind:'area-density',unitsPerM2:7.5,wastePercent:10,packCapacity:100}]));close(r.required!,80*Math.sqrt(1.25)*7.5*1.1);assert.equal(r.purchaseUnit,'each');assert.equal(r.purchase,800);});
test('labour stays physical and does not receive material waste',()=>{const s=setup([{id:'install',kind:'physical-direct'},area()],'roof:gross','longrun','labour');const [a,b]=s.run().rows[0].alternatives;close(a.purchase!,a.physicalValue!);assert.equal(b.state,'held');});
test('stale measurement, rules and tampered scenario rejected',()=>{const s=setup([area()]),r=s.run();const f=noOpening(),l=revisePhysicalLedger(s.l,scope,s.l.head,f.binding,f.input,'correction');assert.throws(()=>review(scope,l,l.head,s.catalog,[s.q],s.selection,s.rules));assert.throws(()=>review(scope,s.l,s.l.head,s.catalog,[s.q],s.selection,[{...s.rules[0],rule:{...s.rules[0].rule,note:'changed'}}]));assert.throws(()=>select({...r,rows:[]},r.fingerprint,[]));assert.throws(()=>select(r,'a'.repeat(64),[]));});
test('duplicate or missing alternative choice cannot be approved',()=>{const r=setup([area(),offcut()]).run();assert.throws(()=>select(r,r.fingerprint,[{requirementId:'cover',methodId:'area'},{requirementId:'cover',methodId:'test'}]));assert.throws(()=>select(r,r.fingerprint,[{requirementId:'cover',methodId:'absent'}]));assert.equal(select(r,r.fingerprint,[]).allSelected,false);});
test('invalid allowances, zero pack and fractional item packs rejected',()=>{for(const m of [area(-1),area(10,0),{id:'a',kind:'area-density',unitsPerM2:1,wastePercent:0,packCapacity:1.5} as Method])assert.throws(()=>setup([m]).run());});
const name:NameRecord={libraryId:'roofing',itemId:'one',libraryName:'Metal Roofing – Longrun NZ',itemName:'Trapezoidal 0.40 mm BMT',aliases:['longrun trapezoidal'],trade:'Roofing',system:'longrun',concept:'cover',profile:'Trapezoidal',specification:'0.40 mm BMT',unit:'m2',kind:'product'};
test('descriptive name audit only, no match authority',()=>{const r=auditLibraryNames([name])[0];assert.deepEqual(r.issues,[]);assert.equal(r.automaticMatchAuthorized,false);});
test('generic and missing metadata reported',()=>{const r=auditLibraryNames([{...name,libraryName:'Roofing',itemName:'Standard',profile:null,specification:null}])[0];assert.equal(r.issues.length,4);});
test('normalized alias collision across libraries surfaced',()=>{const r=auditLibraryNames([name,{...name,libraryId:'other',itemName:'Different brand',aliases:['LONGRUN-TRAPEZOIDAL']}]);assert.ok(r.every(x=>x.issues.includes('shared-name-or-alias')));});
test('invalid blank labels and duplicate ids rejected',()=>{assert.throws(()=>auditLibraryNames([name,name]));assert.throws(()=>auditLibraryNames([{...name,aliases:['!!!']}]));});
