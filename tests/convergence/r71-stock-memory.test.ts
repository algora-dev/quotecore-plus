import {test} from 'node:test';
import assert from 'node:assert/strict';
import {makeBusinessPreference,parseBusinessPreference,prepareBusinessMemory,preferredStockProfile,decisionBusinessMemory,businessPreferenceSlot,type StockPreference} from '../../app/lib/intelligence/owner-pilot/business-memory';
import {parseAgentMaterialSettings} from '../../app/lib/intelligence/roofing/agent-material-settings';
import {initialState} from '../../app/lib/intelligence/owner-pilot/core';
import {ensureJobSources,sourceWorkspace,clearSourceWorkspace} from '../../app/lib/intelligence/owner-pilot/job-sources';
import type {RuleRow} from '../../app/lib/intelligence/owner-pilot/company-defaults';
const company='11111111-1111-4111-8111-111111111111',user='22222222-2222-4222-8222-222222222222',other='33333333-3333-4333-8333-333333333333',product='55555555-5555-4555-8555-555555555555';
const context={companyId:company,userId:user,nowMs:1000},revision='d'.repeat(64),sourceHash='e'.repeat(64);
const preference:StockPreference={kind:'stock',libraryId:product,libraryRevision:revision,profile:{id:'Approved synthetic 750 mm profile',coverMm:750,leftLapMm:0,rightLapMm:0,cutGapMm:5,endAllowanceMm:0,maxLengthMm:18000,lengthIncrementMm:10,allowEndForEnd:true,rulesConfirmed:true},stockMode:'bank-first',straightRuns:{version:1,maxSpreadMm:50}};
const uid=(n:number)=>`44444444-4444-4444-8444-${String(n).padStart(12,'0')}`;
const row=(n:number,p=preference,scope:'company'|'user'='company',actor=user):RuleRow=>({record:makeBusinessPreference(company,actor,uid(n),p,scope,100),revokedAt:null});
const current={componentId:product,componentRevision:revision,sheetProfile:{coverMm:750}};

test('approved stock profile uses existing memory and current native settings without putting stock arithmetic in a model prompt',()=>{
 const saved=row(1),view=prepareBusinessMemory([saved],context),match=preferredStockProfile(view,current);
 assert.deepEqual(match.preference,preference);assert.equal(match.origin?.ruleId,saved.record.id);assert.equal(match.origin?.ruleRevision.length,64);assert.equal(match.reason,null);
 assert.deepEqual(saved.record.sourceIds,[product]);assert.equal(decisionBusinessMemory(view).records.length,0);
 const settings=parseAgentMaterialSettings({version:1,sourceHash,componentId:product,componentRevision:revision,profile:match.preference!.profile,stockMode:match.preference!.stockMode,straightRuns:match.preference!.straightRuns,confirmed:true});
 assert.equal(settings.profile.lengthIncrementMm,10);assert.equal(settings.straightRuns?.maxSpreadMm,50);assert.equal('quantity' in match.preference!,false);assert.equal('rate' in match.preference!,false);
});
test('stock rules require exact product revision and compatible current cover; no nearest profile fallback',()=>{
 const view=prepareBusinessMemory([row(1)],context);
 for(const changed of [{...current,componentRevision:'f'.repeat(64)},{...current,sheetProfile:{coverMm:760}}]){const result=preferredStockProfile(view,changed);assert.equal(result.preference,null);assert.ok(result.reason);}
 assert.equal(preferredStockProfile(view,{...current,componentId:other}).preference,null);
 assert.equal(preferredStockProfile(prepareBusinessMemory([{...row(1),revokedAt:'2026-12-05'}],context),current).preference,null);
});
test('tenant, personal precedence and conflicts use the same existing preference rules',()=>{
 const personal={...preference,profile:{...preference.profile,lengthIncrementMm:25}},foreign=row(3,{...preference,profile:{...preference.profile,coverMm:900}},'user',other);
 assert.equal(preferredStockProfile(prepareBusinessMemory([row(1),row(2,personal,'user'),foreign],context),current).preference?.profile.lengthIncrementMm,25);
 const conflict=prepareBusinessMemory([row(1),row(2,personal)],context);assert.equal(preferredStockProfile(conflict,current).preference,null);assert.match(preferredStockProfile(conflict,current).reason!,/disagree/);
 assert.equal(prepareBusinessMemory([row(1)],{...context,companyId:other}).records.length,0);assert.equal(businessPreferenceSlot([],company,user,preference,'company'),businessPreferenceSlot([],company,other,preference,'company'));
});
test('unconfirmed, malformed or quantity-bearing profile memory is rejected at the shared contract',()=>{
 for(const bad of [{...preference,profile:{...preference.profile,rulesConfirmed:false}},{...preference,profile:{...preference.profile,lengthIncrementMm:0}},{...preference,straightRuns:{version:1,maxSpreadMm:101}},{...preference,straightRuns:{version:2,maxSpreadMm:50}},{...preference,quantity:10},{...preference,sourceHash},{...preference,libraryRevision:'old'}])assert.throws(()=>parseBusinessPreference(bad));
 const {straightRuns:_,...legacy}=preference;assert.equal('straightRuns' in parseBusinessPreference(legacy),false);
});
test('stock choice origin and explicit dismissal follow their source workspace through switching and legacy splitting',()=>{
 const settings=parseAgentMaterialSettings({version:1,sourceHash,componentId:product,componentRevision:revision,profile:preference.profile,stockMode:preference.stockMode,confirmed:true}),origin=preferredStockProfile(prepareBusinessMemory([row(1)],context),current).origin!;
 const s={...initialState('Stock workspace','Roof covering'),source:{name:'source.pdf',hash:sourceHash,bytes:1},agentMaterialSettings:settings,agentMaterialPreferenceOrigin:origin,agentMaterialPreferenceDismissal:{sourceHash,componentId:product}};
 assert.deepEqual(sourceWorkspace(s).agentMaterialPreferenceOrigin,origin);assert.equal(clearSourceWorkspace(s).agentMaterialPreferenceOrigin,undefined);assert.equal(clearSourceWorkspace(s).agentMaterialPreferenceDismissal,undefined);
 const both=ensureJobSources({...s,structured:{source:{name:'model.dxf',hash:'f'.repeat(64),bytes:1,format:'dxf' as const}}}),pdf=both.jobSources!.files.find(f=>f.hash===sourceHash)!,cad=both.jobSources!.files.find(f=>f.kind==='dxf')!;
 assert.deepEqual(pdf.workspace.agentMaterialPreferenceOrigin,origin);assert.equal(cad.workspace.agentMaterialPreferenceOrigin,undefined);assert.equal(cad.workspace.agentMaterialPreferenceDismissal,undefined);
});
