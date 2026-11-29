// Synthetic fixture adapted from B363D unified-review tests. No private data.
import assert from 'node:assert/strict';
import {type ReconstructionInput,type Binding,type GridPoint,type Dimension,type Citation} from '../../app/lib/takeoff/dimensionGeometry';
import {startPhysicalLedger as start, revisePhysicalLedger as revise, currentPhysicalRevision as current, verifyPhysicalLedger as verify, type RawReading} from '../../app/lib/intelligence/quantities/physical-ledger';
import {reviewLibraryBindings as review,type CatalogSnapshot,type CatalogItem,type Requirement,type ReviewSelection} from '../../app/lib/intelligence/quantities/multi-library-review';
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

const scope={companyId:'company-a',kind:'quote',quoteId:'job-a'} as const;
const reading:RawReading={id:'scan1',sourceId:'plan',locator:'polygon edge 1',method:'digital-scan',original:'890 px',value:890,unit:'px',basis:'image',calibrationRef:'cal-1'};
const ledger=()=>{const f=fixture();return start(scope,f.binding,f.input,[reading]);};
const close=(a:number|null,b:number)=>assert.ok(a!==null&&Math.abs(a-b)<1e-7,`${a} != ${b}`);
const row=(l:ReturnType<typeof ledger>,id:string)=>current(l,scope,l.head).rows.find(r=>r.id===id)!;
function catalog():CatalogSnapshot {
 const base={libraryRevision:'v1',itemRevision:'v1',active:true,system:'longrun',basis:'gross-surface',unit:'m2',ruleHash:sha} as const;
 return {scope,epoch:'e1',items:[{...base,libraryId:'roofing',itemId:'roof',kind:'product',concept:'cover'},{...base,libraryId:'labour',itemId:'fit',kind:'labour',concept:'install'},{...base,libraryId:'services',itemId:'scaffold',kind:'service',concept:'access'}]};
}
const requirements=():Requirement[]=>[{id:'cover',kind:'product',concept:'cover',system:'longrun',quantityId:'roof:gross',sourceEvidence:[plan('roof')]},{id:'fit',kind:'labour',concept:'install',system:'longrun',quantityId:'roof:gross',sourceEvidence:[plan('roof')]},{id:'access',kind:'service',concept:'access',system:'longrun',quantityId:'roof:gross',sourceEvidence:[plan('roof')]}];
import {digest} from '../../app/lib/intelligence/policy/approval';
import {runUnifiedReview,type ReviewInputs,type ReviewHost,type ReviewRequest} from '../../app/lib/intelligence/quantities/unified-review';
import type {RuleSnapshot} from '../../app/lib/intelligence/quantities/material-scenarios';
import type {LibraryCatalogItem} from '../../app/lib/smart-assistant/library-workflow/contracts';
export function setup(){
 const l=ledger(),q=requirements(),items=catalog().items;
 const rules=items.map((i,n)=>({libraryId:i.libraryId,itemId:i.itemId,libraryRevision:i.libraryRevision,itemRevision:i.itemRevision,rule:{version:'v1',note:'fixture rules only',methods:n===0?[{id:'waste',kind:'area-allowance',wastePercent:10,packCapacity:null},{id:'pack',kind:'area-allowance',wastePercent:5,packCapacity:3}]:[{id:'direct',kind:'physical-direct'}]} as RuleSnapshot}));
 items.forEach((i,n)=>i.ruleHash=digest(rules[n].rule));
 const rows:LibraryCatalogItem[]=items.map(i=>({id:i.itemId,collectionId:i.libraryId,collectionName:i.libraryId+' NZ Trade Library',collectionCallName:null,name:i.concept==='cover'?'Trapezoidal 0.40 mm BMT':i.concept==='install'?'Longrun roof installation':'Roof access service',callName:null,role:null,conceptKey:i.concept,isDefault:false,measurementType:'area',takeoffSlot:null,unit:i.unit,active:true}));
 const metadata=items.map((item,n)=>({item,nativeHash:digest(rows[n]),trade:'Roofing',aliases:[],attributes:n===0?{profile:'trapezoidal',specification:'0.40 mm BMT'}:{serviceScope:n===1?'installation':'access'},inclusions:[]}));
 const details=q.map((r,n)=>({requirementId:r.id,description:rows[n].name,attributes:metadata[n].attributes}));
 const setupItems=items.map((i,n)=>({name:{libraryId:i.libraryId,itemId:i.itemId,libraryName:rows[n].collectionName,itemName:rows[n].name,aliases:[],trade:'Roofing',system:i.system,concept:i.concept,profile:n===0?'trapezoidal':null,specification:n===0?'0.40 mm BMT':null,unit:i.unit,kind:i.kind},ruleReviewed:true,mappingReviewed:true}));
 setupItems.push({...setupItems[0],name:{...setupItems[0].name,itemId:'unmapped',itemName:'Standard',concept:'unknown'},ruleReviewed:false,mappingReviewed:false});
 const inputs:ReviewInputs={scope,ledger:l,head:l.head,packet:{scope,epoch:'e1',complete:true,rows},metadata,details,requirements:q,approved:[],setup:{companyId:scope.companyId,complete:true,items:setupItems,jobs:[{id:'roofing',name:'Residential longrun',trade:'Roofing',requirements:[{id:'cover',concept:'cover',system:'longrun',kind:'product',unit:'m2',description:'Roof covering',applicability:'usual',profile:'trapezoidal',specification:'0.40 mm BMT'},{id:'valley',concept:'valley',system:'longrun',kind:'product',unit:'m',description:'Valley flashing',applicability:'conditional',profile:null,specification:null}]}]},rules};
 const state={stamp:digest('rev1'),allowed:true,checks:0,afterRead:()=>{}};
 const host:ReviewHost={assertAuthorized:async s=>{assert.deepEqual(s,scope);state.checks++;if(!state.allowed)throw Error('denied');},readStamp:async()=>state.stamp,readInputs:async()=>{state.afterRead();return inputs;}};
 const run=(request?:ReviewRequest)=>runUnifiedReview(scope,host,request);
 return {inputs,state,host,run};
}
