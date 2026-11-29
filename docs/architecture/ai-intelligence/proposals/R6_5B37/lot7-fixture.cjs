// Private original geometry supplied externally. All library/rule records are illustrative.
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
module.exports=function buildLot7(dir,fixture){const root=path.resolve(dir);
const load=p=>require(path.join(root,'app/lib',p+'.js'));
const {startPhysicalLedger:start}=load('intelligence/quantities/physical-ledger');
const {runUnifiedReview}=load('intelligence/quantities/unified-review');
const {digest}=load('intelligence/policy/approval');
const {DEFAULT_PROFILE,DEFAULT_SETTINGS}=load('takeoff/offcuts/core/types');
const f=JSON.parse(fs.readFileSync(fixture,'utf8')),scope={companyId:'research-only',kind:'intake',intakeId:'lot7'};
const ledger=start(scope,f.roof_conditional.binding,f.roof_conditional.input),before=JSON.stringify(ledger),rows=[],metadata=[],requirements=[],details=[],rules=[];
const profile={...DEFAULT_PROFILE,id:'illustrative-750-cover',coverMm:750,allowEndForEnd:true,rulesConfirmed:false};
const scenario=(id,stockMode)=>({id,geometryBasis:'conditional-gross-no-openings',profile,settings:{...DEFAULT_SETTINGS,stockMode,maxTrials:8,maxMilliseconds:3000,globalBankSearch:false,provisionalReuse:false},assumptions:'750 mm inferred cover; default cut rules, not confirmed product.'});
function item(lib,id,kind,concept,quantityId,name,attributes,methods){const q=ledger.revisions[0].rows.find(x=>x.id===quantityId);const rule={version:'v1',methods,note:'Hypothetical rules; not customer settings.'};const row={id,collectionId:lib,collectionName:lib+' NZ Trade Library',collectionCallName:null,name,callName:null,role:null,conceptKey:concept,isDefault:false,measurementType:q.unit==='m2'?'area':'linear',takeoffSlot:null,unit:q.unit,active:true};rows.push(row);metadata.push({nativeHash:digest(row),trade:'Roofing',aliases:[],item:{libraryId:lib,libraryRevision:'v1',itemId:id,itemRevision:'v1',active:true,kind,concept,system:'longrun',basis:q.basis,unit:q.unit,ruleHash:digest(rule)},attributes,inclusions:[]});rules.push({libraryId:lib,libraryRevision:'v1',itemId:id,itemRevision:'v1',rule});}
function req(id,kind,concept,quantityId,description,attributes){requirements.push({id,kind,concept,system:'longrun',quantityId,sourceEvidence:[f.roof_conditional.input.scope.cite]});details.push({requirementId:id,description,attributes});}
const roofMethods=[{id:'allowance',kind:'area-allowance',wastePercent:10,packCapacity:null},...['per-lane','bank-first'].map(id=>({id,kind:'native-offcuts',scenario:scenario(id,id)}))];
item('metal-roofing','trap','product','cover','roof:gross','Trapezoidal longrun 0.40 mm BMT',{profile:'trapezoidal',specification:'0.40 mm BMT'},roofMethods);
item('alternative-roofing','corr','product','cover','roof:gross','Corrugated longrun 0.40 mm BMT',{profile:'corrugated',specification:'0.40 mm BMT'},roofMethods);
item('flashings','ridge','product','ridge','edges:ridge:physical','Ridge flashing 0.55 mm BMT',{specification:'0.55 mm BMT'},[{id:'stock',kind:'length-allowance',wastePercent:10,packCapacity:3}]);
item('labour','fit','labour','install','roof:gross','Longrun installation labour',{serviceScope:'installation'},[{id:'direct',kind:'physical-direct'}]);
item('services','access','service','access','roof:gross','Example access service',{serviceScope:'access'},[{id:'direct',kind:'physical-direct'}]);
req('cover','product','cover','roof:gross','Trapezoidal longrun 0.40 mm BMT',{profile:'trapezoidal',specification:'0.40 mm BMT'});
req('ridge','product','ridge','edges:ridge:physical','Ridge flashing 0.55 mm BMT',{specification:'0.55 mm BMT'});
req('fit','labour','install','roof:gross','Longrun installation labour',{serviceScope:'installation'});
req('access','service','access','roof:gross','Example access service',{serviceScope:'access'});
req('valley','product','valley','edges:valley:physical','Valley flashing 0.55 mm BMT',{specification:'0.55 mm BMT'});
const items=metadata.map((m,i)=>({name:{libraryId:m.item.libraryId,itemId:m.item.itemId,libraryName:rows[i].collectionName,itemName:rows[i].name,aliases:[],trade:'Roofing',system:m.item.system,concept:m.item.concept,profile:m.attributes.profile??null,specification:m.attributes.specification??null,unit:m.item.unit,kind:m.item.kind},mappingReviewed:true,ruleReviewed:true}));
items.push({...items[0],name:{...items[0].name,itemId:'unmapped',itemName:'Standard',concept:'unknown'},mappingReviewed:false,ruleReviewed:false});
const typical={id:'residential',name:'Residential longrun roofs',trade:'Roofing',requirements:[{id:'roof',concept:'cover',system:'longrun',kind:'product',unit:'m2',description:'Roof covering',applicability:'usual',profile:'trapezoidal',specification:'0.40 mm BMT'},{id:'valley',concept:'valley',system:'longrun',kind:'product',unit:'m',description:'Valley flashing',applicability:'conditional',profile:null,specification:'0.55 mm BMT'}]};
const inputs={scope,ledger,head:ledger.head,packet:{scope,epoch:'fixture',complete:true,rows},metadata,details,requirements,approved:[],setup:{companyId:scope.companyId,complete:true,items,jobs:[typical]},rules};
const host={assertAuthorized:async s=>assert.deepEqual(s,scope),readStamp:async()=>digest('isolated-private-fixture-v1'),readInputs:async()=>inputs};
return {scope,inputs,host};
};
