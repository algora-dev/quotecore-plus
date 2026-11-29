// Private prior manually registered Lot7 geometry. Hypothetical native catalogue
// rows and manually specified job requirements; not a live catalogue read.
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const [dir,fixture,out]=process.argv.slice(2),root=path.resolve(dir);
const {startPhysicalLedger:start}=require(path.join(root,'app/lib/intelligence/quantities/physical-ledger.js'));
const {projectNativeCatalog,rankLibraryMatches,reviewRankedChoices}=require(path.join(root,'app/lib/intelligence/quantities/library-matching.js'));
const {reviewLibraryReadiness}=require(path.join(root,'app/lib/intelligence/quantities/library-readiness.js'));
const {digest}=require(path.join(root,'app/lib/intelligence/policy/approval.js'));
const f=JSON.parse(fs.readFileSync(fixture,'utf8')),scope={companyId:'research-only',kind:'intake',intakeId:'lot7'};
const ledger=start(scope,f.roof_conditional.binding,f.roof_conditional.input),before=JSON.stringify(ledger),rows=[],metadata=[],requirements=[],details=[];
function addItem(lib,id,kind,concept,quantityId,name,attributes){const q=ledger.revisions[0].rows.find(x=>x.id===quantityId);const row={id,collectionId:lib,collectionName:lib+' NZ Trade Library',collectionCallName:null,name,callName:null,role:null,conceptKey:concept,isDefault:false,measurementType:q.unit==='m2'?'area':q.unit==='m'?'linear':'count',takeoffSlot:null,unit:q.unit,active:true};rows.push(row);metadata.push({nativeHash:digest(row),trade:'Roofing',aliases:[],item:{libraryId:lib,libraryRevision:'v1',itemId:id,itemRevision:'v1',active:true,kind,concept,system:'longrun',basis:q.basis,unit:q.unit,ruleHash:digest({fixtureOnly:true,id})},attributes,inclusions:[]});}
function req(id,kind,concept,quantityId,description,attributes){requirements.push({id,kind,concept,system:'longrun',quantityId,sourceEvidence:[f.roof_conditional.input.scope.cite]});details.push({requirementId:id,description,attributes});}
addItem('metal-roofing','trap','product','cover','roof:gross','Trapezoidal longrun 0.40 mm BMT',{profile:'trapezoidal',specification:'0.40 mm BMT'});
addItem('alternative-roofing','corr','product','cover','roof:gross','Corrugated longrun 0.40 mm BMT',{profile:'corrugated',specification:'0.40 mm BMT'});
addItem('flashings','ridge','product','ridge','edges:ridge:physical','Colorsteel ridge flashing 0.55 mm BMT',{specification:'0.55 mm BMT'});
addItem('labour','fit','labour','install','roof:gross','Longrun installation labour',{serviceScope:'installation'});
addItem('services','access','service','access','roof:gross','Example access service',{serviceScope:'access'});
req('cover','product','cover','roof:gross','Trapezoidal longrun 0.40 mm BMT',{profile:'trapezoidal',specification:'0.40 mm BMT'});
req('ridge','product','ridge','edges:ridge:physical','Ridge flashing 0.55 mm BMT',{specification:'0.55 mm BMT'});
req('fit','labour','install','roof:gross','Longrun installation labour',{serviceScope:'installation'});
req('access','service','access','roof:gross','Example access service',{serviceScope:'access'});
req('valley','product','valley','edges:valley:physical','Valley flashing 0.55 mm BMT',{specification:'0.55 mm BMT'});
const projection=projectNativeCatalog(scope,{scope,epoch:'fixture',complete:true,rows},metadata),match=rankLibraryMatches(scope,ledger,ledger.head,projection,details,requirements);
assert.deepEqual(match.rows.map(x=>x.state),['unique-compatible','unique-compatible','unique-compatible','unique-compatible','no-verified-match']);
assert.equal(match.rows[0].recommended.itemId,'trap');assert.equal(match.rows[0].candidates.find(x=>x.item.itemId==='corr').eligible,false);assert.equal(match.rows[4].newItemDraft.createAuthorized,false);
const choices=match.rows.flatMap(x=>x.recommended?[{requirementId:x.requirement.id,libraryId:x.recommended.libraryId,libraryRevision:x.recommended.libraryRevision,itemId:x.recommended.itemId,itemRevision:x.recommended.itemRevision}]:[]);
const binding=reviewRankedChoices(scope,ledger,ledger.head,projection,details,requirements,match.fingerprint,choices);assert.equal(binding.selectedLibraryIds.length,4);assert.equal(binding.allRequirementsSelected,false);assert.equal(JSON.stringify(ledger),before);
const typical={id:'residential',name:'Residential longrun roofs',trade:'Roofing',requirements:[{id:'roof',concept:'cover',system:'longrun',kind:'product',unit:'m2',description:'Roof covering',applicability:'usual',profile:'trapezoidal',specification:'0.40 mm BMT'},{id:'valley',concept:'valley',system:'longrun',kind:'product',unit:'m',description:'Valley flashing',applicability:'conditional',profile:null,specification:'0.55 mm BMT'}]};
const readiness=reviewLibraryReadiness(scope.companyId,projection.entries.map(x=>({name:x.name,ruleReviewed:true,mappingReviewed:true})),[typical]);assert.deepEqual(readiness.jobTypes[0].requirements.map(x=>x.state),['covered','conditional-gap']);
const summary={fixture:'Lot7 prior manually associated geometry; illustrative native rows, manually transcribed requirements and hypothetical rules; access scope illustrative only',physicalArea:ledger.revisions[0].geometry.totals.grossM2,net:ledger.revisions[0].geometry.totals.netM2,requirements:match.rows.map(x=>({id:x.requirement.id,quantity:x.physical.value,unit:x.physical.unit,state:x.state,recommended:x.recommended?.itemId??null,candidates:x.candidates.map(c=>({id:c.item.itemId,eligible:c.eligible,issues:c.issues})),draft:x.newItemDraft?.name??null})),selectedLibraries:binding.selectedLibraryIds,allSelected:binding.allRequirementsSelected,readiness:readiness.jobTypes[0].requirements.map(x=>({id:x.requirement.id,state:x.state,suggestion:x.suggestion?.name??null})),measurementUnchanged:true,pricingAuthorized:false};fs.writeFileSync(out,JSON.stringify(summary,null,2)+'\n');console.log(JSON.stringify(summary,null,2));
