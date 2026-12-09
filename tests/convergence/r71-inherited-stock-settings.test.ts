import {test} from 'node:test';
import assert from 'node:assert/strict';
import {makeBusinessPreference,prepareBusinessMemory,preferredStockProfile,inheritedStockSettingsIssue,stockPreferenceDismissed,dismissJobStockSettings,dropDismissedInheritedStock,type StockPreference} from '../../app/lib/intelligence/owner-pilot/business-memory';
import {initialState,type State} from '../../app/lib/intelligence/owner-pilot/core';
import type {RuleRow} from '../../app/lib/intelligence/owner-pilot/company-defaults';
import type {GeometryDocument,Vec} from '../../app/lib/intelligence/structured-geometry/core';
import {scopeText} from '../../app/lib/intelligence/roofing/intake-scope';
import {prepareAgentMaterialPlan,type AgentMaterialSettings} from '../../app/lib/intelligence/roofing/agent-material-plan';
import {prepareProposalCosts,type CostLibrary,type CostJob} from '../../app/lib/intelligence/roofing/native-cost-review';
import {digest} from '../../app/lib/intelligence/policy/approval';

const company='11111111-1111-4111-8111-111111111111',user='22222222-2222-4222-8222-222222222222',collection='33333333-3333-4333-8333-333333333333';
const covering='44444444-4444-4444-8444-444444444444',hip='55555555-5555-4555-8555-555555555555',jobId='66666666-6666-4666-8666-666666666666';
const ruleId='77777777-7777-4777-8777-777777777777',other='88888888-8888-4888-8888-888888888888',hash='f'.repeat(64);
const context={companyId:company,userId:user,nowMs:1000};
function fixture(){
 const corners:Vec[]=[[0,0,0],[4,0,0],[4,4,0],[0,4,0]],peak:Vec=[2,2,1];
 const document:GeometryDocument={schemaVersion:1,format:'dxf',sourceHash:hash,engine:'Synthetic memory qualification hip',units:'m',origin:[0,0,0],faces:corners.map((a,i)=>({id:`f${i+1}`,outer:[a,corners[(i+1)%4],peak],holes:[],sourceRefs:[`DXF:source-${i+1}:Roof`]})),inventory:{},layers:{Roof:4},issues:[]};
 const state:State={...initialState('Synthetic inherited material rules',scopeText(['covering','flashings'],'')),structured:{source:{name:'synthetic.dxf',bytes:1,hash,format:'dxf'},document,selectedLayer:'Roof'},estimatingAgent:{version:1,sourceHash:hash,mode:'native',extraction:'cad',stage:'cost',page:null,tried:[],group:null,receipts:[],message:'Synthetic',revision:1}};
 const common={company_id:company,collection_id:collection,component_type:'main',is_active:true,is_system:false,pricing_setup_practice:false,default_material_rate:12,default_labour_rate:8,default_waste_percent:0,default_waste_fixed:0,pricing_strategy:'per_unit',default_pitch_type:'rafter'};
 const lib:CostLibrary={currency:'NZD',collection:{id:collection,company_id:company,name:'Default',is_bootstrap:true,currency:'NZD'},rows:[{...common,id:covering,name:'Roof covering',measurement_type:'area',sold_by:'lineal',cover_width_mm:750,default_waste_type:'percent',default_waste_percent:10},{...common,id:hip,name:'Hip flashing',measurement_type:'lineal',default_waste_type:'fixed',default_waste_fixed:.5}]};
 const settings:AgentMaterialSettings={version:1,sourceHash:hash,componentId:covering,componentRevision:digest(lib.rows[0]),confirmed:true,stockMode:'bank-first',straightRuns:{version:1,maxSpreadMm:50},profile:{id:'Approved synthetic 750 profile',coverMm:750,leftLapMm:0,rightLapMm:0,cutGapMm:0,endAllowanceMm:0,maxLengthMm:18000,lengthIncrementMm:1,allowEndForEnd:true,rulesConfirmed:true}};
 const preference:StockPreference={kind:'stock',libraryId:covering,libraryRevision:settings.componentRevision,profile:settings.profile,stockMode:settings.stockMode,straightRuns:settings.straightRuns};
 const row:RuleRow={record:makeBusinessPreference(company,user,ruleId,preference,'company',100),revokedAt:null};
 const memory=prepareBusinessMemory([row],context),component={componentId:covering,componentRevision:settings.componentRevision,sheetProfile:{coverMm:750}},origin=preferredStockProfile(memory,component).origin!;
 return {job:{id:jobId,revision:1,state} as CostJob,lib:{...lib,businessMemory:memory},settings,preference,row,memory,component,origin};
}
function withStock(f:ReturnType<typeof fixture>):CostJob{
 const plan=prepareAgentMaterialPlan(f.job.state,f.settings);assert.equal(plan.status,'prepared',plan.reason);
 return {...f.job,state:{...f.job.state,agentMaterialSettings:f.settings,agentMaterialPreferenceOrigin:f.origin,agentMaterialPlan:plan}};
}

test('current inherited settings are read-only and survive JSON reopen with the exact approved product and rule',()=>{
 const f=fixture(),snapshot=JSON.stringify(f);
 assert.equal(inheritedStockSettingsIssue(f.settings,f.origin,f.memory,f.component),null);
 const reopened=JSON.parse(JSON.stringify(f));assert.equal(inheritedStockSettingsIssue(reopened.settings,reopened.origin,reopened.memory,reopened.component),null);
 assert.equal(JSON.stringify(f),snapshot);
});

test('removed, revoked, conflicting, replaced and personal-overridden stock rules cannot authorize old inherited quantities',()=>{
 const f=fixture(),replacement={...f.preference,profile:{...f.preference.profile,lengthIncrementMm:25}};
 const newRow:RuleRow={record:makeBusinessPreference(company,user,other,replacement,'company',200),revokedAt:null};
 const personal:RuleRow={record:makeBusinessPreference(company,user,other,replacement,'user',200),revokedAt:null};
 const cases=[prepareBusinessMemory([],context),prepareBusinessMemory([{...f.row,revokedAt:'2026-12-05'}],context),
  prepareBusinessMemory([newRow],context),prepareBusinessMemory([f.row,newRow],context),prepareBusinessMemory([f.row,personal],context),
  prepareBusinessMemory([f.row],{...context,companyId:other})];
 for(const memory of cases)assert.ok(inheritedStockSettingsIssue(f.settings,f.origin,memory,f.component));
 assert.ok(inheritedStockSettingsIssue(f.settings,f.origin,undefined,f.component));
 // Even an unchanged payload in a newly approved record requires the new rule binding.
 const recreated=prepareBusinessMemory([{record:makeBusinessPreference(company,user,other,f.preference,'company',200),revokedAt:null}],context);
 assert.match(inheritedStockSettingsIssue(f.settings,f.origin,recreated,f.component)!,/changed/);
});

test('inherited origin, full stock profile and current product revision are independently bound',()=>{
 const f=fixture();
 for(const settings of [{...f.settings,stockMode:'per-lane' as const},
  {...f.settings,profile:{...f.settings.profile,lengthIncrementMm:25}},
  {...f.settings,straightRuns:undefined}, {...f.settings,straightRuns:{version:1 as const,maxSpreadMm:10}}])
  assert.match(inheritedStockSettingsIssue(settings,f.origin,f.memory,f.component)!,/differs/);
 for(const origin of [{...f.origin,ruleId:other},{...f.origin,ruleRevision:'0'.repeat(64)},{...f.origin,scope:'user' as const}])
  assert.match(inheritedStockSettingsIssue(f.settings,origin,f.memory,f.component)!,/changed/);
 for(const component of [{...f.component,componentId:other},{...f.component,componentRevision:'0'.repeat(64)}])
  assert.match(inheritedStockSettingsIssue(f.settings,f.origin,f.memory,component)!,/different product/);
 assert.ok(inheritedStockSettingsIssue(undefined,f.origin,f.memory,f.component));
 assert.ok(inheritedStockSettingsIssue({...f.settings,confirmed:false} as unknown as AgentMaterialSettings,f.origin,f.memory,f.component));
 assert.match(inheritedStockSettingsIssue(f.settings,f.origin,f.memory,{...f.component,sheetProfile:{coverMm:760}})!,/cover differs/);
});

test('explicit job stock choices retain precedence over removed or different saved preferences',()=>{
 const f=fixture();
 assert.equal(inheritedStockSettingsIssue(f.settings,undefined,undefined,f.component),null);
 assert.equal(inheritedStockSettingsIssue(f.settings,undefined,prepareBusinessMemory([],context),f.component),null);
 const changed=prepareBusinessMemory([{record:makeBusinessPreference(company,user,other,{...f.preference,profile:{...f.preference.profile,lengthIncrementMm:25}},'company',200),revokedAt:null}],context);
 assert.equal(inheritedStockSettingsIssue(f.settings,undefined,changed,f.component),null);
});

test('native proposal costs use current inherited stock and hold revoked stock without blocking unrelated measured work',()=>{
 const f=fixture(),job=withStock(f),saved=JSON.stringify({job,lib:f.lib});
 const before=prepareProposalCosts(company,user,job,f.lib);
 assert.ok(before.estimate?.lines.some(l=>l.requirement==='covering'&&l.materialPurchase),JSON.stringify(before.held));
 const revokedLib={...f.lib,businessMemory:prepareBusinessMemory([{...f.row,revokedAt:'2026-12-05'}],context)},after=prepareProposalCosts(company,user,job,revokedLib);
 assert.equal(after.estimate?.lines.some(l=>l.requirement==='covering')??false,false);
 assert.ok(after.estimate?.lines.some(l=>l.requirement==='hip'));
 assert.ok(after.held.some(h=>h.requirement==='covering'&&/removed or revoked/.test(h.reason)));
 assert.equal(after.sheetComponent?.componentId,covering,'Current product remains available so orchestration can refresh its approved settings.');
 assert.equal(JSON.stringify({job,lib:f.lib}),saved,'Preparation cannot write settings, memory or amounts back into the job.');
 const explicit={...job,state:{...job.state,agentMaterialPreferenceOrigin:undefined}};
 assert.ok(prepareProposalCosts(company,user,explicit,revokedLib).estimate?.lines.some(l=>l.requirement==='covering'&&l.materialPurchase));
});

test('native proposal costing rejects changed inherited profile and product until a current plan replaces it',()=>{
 const f=fixture(),job=withStock(f);
 const replacement:RuleRow={record:makeBusinessPreference(company,user,other,{...f.preference,profile:{...f.preference.profile,lengthIncrementMm:25}},'company',200),revokedAt:null};
 const changed=prepareProposalCosts(company,user,job,{...f.lib,businessMemory:prepareBusinessMemory([replacement],context)});
 assert.equal(changed.estimate?.lines.some(l=>l.requirement==='covering')??false,false);assert.ok(changed.held.some(h=>/Saved stock rules changed/.test(h.reason)));
 const tampered={...job,state:{...job.state,agentMaterialSettings:{...f.settings,straightRuns:undefined}}};
 assert.ok(prepareProposalCosts(company,user,tampered,f.lib).held.some(h=>/profile differs/.test(h.reason)));
 const product={...f.lib.rows[0],id:other,name:'Roof covering B',cover_width_mm:760},nextLib={...f.lib,rows:[...f.lib.rows,product]};
 const selected={...job,state:{...job.state,estimatingAgent:{...job.state.estimatingAgent!,componentSelections:[{requirement:'covering',libraryId:other,libraryRevision:digest(product),reason:'Owner selected the current replacement product',origin:'owner' as const}]}}};
 const switched=prepareProposalCosts(company,user,selected,nextLib);
 assert.equal(switched.estimate?.lines.some(l=>l.requirement==='covering')??false,false);assert.ok(switched.held.some(h=>/different product/.test(h.reason)));
 assert.equal(switched.sheetComponent?.componentId,other);
});

test('clear A, inherit B, return to A preserves measured quantities and removes stale inherited stock once',()=>{
 const f=fixture(),jobA=withStock(f),clearedA=dismissJobStockSettings(jobA.state,hash);
 assert.deepEqual(clearedA.agentMaterialPreferenceDismissal,{sourceHash:hash,componentId:covering});
 assert.equal(stockPreferenceDismissed(clearedA,hash,other),false);
 const productB={...f.lib.rows[0],id:other,name:'Roof covering B'},settingsB={...f.settings,componentId:other,componentRevision:digest(productB)};
 const ruleB:RuleRow={record:makeBusinessPreference(company,user,'99999999-9999-4999-8999-999999999999',{...f.preference,libraryId:other,libraryRevision:settingsB.componentRevision},'company',200),revokedAt:null};
 const memory=prepareBusinessMemory([f.row,ruleB],context),originB=preferredStockProfile(memory,{componentId:other,componentRevision:settingsB.componentRevision,sheetProfile:{coverMm:750}}).origin!;
 const selectedB={...clearedA,estimatingAgent:{...clearedA.estimatingAgent!,componentSelections:[{requirement:'covering' as const,libraryId:other,libraryRevision:settingsB.componentRevision,reason:'Current B choice',origin:'owner' as const}]}};
 const inheritedB={...selectedB,agentMaterialSettings:settingsB,agentMaterialPreferenceOrigin:originB,agentMaterialPlan:prepareAgentMaterialPlan(selectedB,settingsB)};
 const lib={...f.lib,rows:[...f.lib.rows,productB],businessMemory:memory};
 assert.ok(prepareProposalCosts(company,user,{...f.job,state:inheritedB},lib).estimate?.lines.some(l=>l.requirement==='covering'&&l.componentId===other&&l.materialPurchase));
 const returnedA={...inheritedB,estimatingAgent:{...inheritedB.estimatingAgent,componentSelections:[{requirement:'covering' as const,libraryId:covering,libraryRevision:f.settings.componentRevision,reason:'Returned to A',origin:'owner' as const}]}};
 const before=JSON.stringify(returnedA),held=prepareProposalCosts(company,user,{...f.job,state:returnedA},lib);
 assert.equal(held.sheetComponent?.componentId,covering);assert.ok(held.held.some(h=>h.requirement==='covering'&&/different product/.test(h.reason)));
 const next=dropDismissedInheritedStock(returnedA,hash,held.sheetComponent!.componentId)!;
 assert.ok(next);assert.equal(next.agentMaterialSettings,undefined);assert.equal(next.agentMaterialPlan,undefined);assert.equal(next.agentMaterialPreferenceOrigin,undefined);
 assert.deepEqual(next.agentMaterialPreferenceDismissal,clearedA.agentMaterialPreferenceDismissal);
 assert.equal(stockPreferenceDismissed(next,hash,covering),true,'The next cost pass cannot auto-inherit the dismissed A preference.');
 assert.equal(dropDismissedInheritedStock(next,hash,covering),null,'The state transition happens once, not on every cost pass.');
 const priced=prepareProposalCosts(company,user,{...f.job,state:next},lib),cover=priced.estimate?.lines.find(l=>l.requirement==='covering');
 assert.ok(cover);assert.equal(cover.componentId,covering);assert.equal(cover.materialPurchase,undefined);
 assert.equal(JSON.stringify(returnedA),before,'Preparation and cleanup cannot mutate the retained prior state.');
});

test('explicit clear records the current prepared or selected product rather than an older retained sheet plan',()=>{
 const f=fixture(),job=withStock(f),prepared=prepareProposalCosts(company,user,job,f.lib);
 const stale={...job.state,agentMaterialSettings:{...f.settings,componentId:other},estimatingAgent:{...job.state.estimatingAgent!,prepared}};
 assert.equal(dismissJobStockSettings(stale,hash).agentMaterialPreferenceDismissal?.componentId,covering);
 const selected={...stale,estimatingAgent:{...stale.estimatingAgent,prepared:undefined,componentSelections:[{requirement:'covering' as const,libraryId:covering,libraryRevision:f.settings.componentRevision,reason:'Current selection',origin:'owner' as const}]}};
 assert.equal(dismissJobStockSettings(selected,hash).agentMaterialPreferenceDismissal?.componentId,covering);
 assert.equal(dismissJobStockSettings({...stale,estimatingAgent:undefined},hash).agentMaterialPreferenceDismissal?.componentId,other,'Legacy jobs retain their existing product fallback.');
 const empty=dismissJobStockSettings(initialState('No sheet product','Roof covering'),hash);
 assert.deepEqual(empty.agentMaterialPreferenceDismissal,{sourceHash:hash,componentId:null});
});

test('inherited dismissal cleanup is source-bound and never removes explicit current-job settings',()=>{
 const f=fixture(),job=withStock(f),dismissed={...job.state,agentMaterialPreferenceDismissal:{sourceHash:hash,componentId:covering}};
 assert.equal(dropDismissedInheritedStock(dismissed,'e'.repeat(64),covering),null);
 assert.equal(dropDismissedInheritedStock(dismissed,hash,other),null);
 assert.equal(dropDismissedInheritedStock({...dismissed,agentMaterialPreferenceOrigin:undefined},hash,covering),null);
 const sourceWide={...dismissed,agentMaterialPreferenceDismissal:{sourceHash:hash,componentId:null}};
 assert.ok(dropDismissedInheritedStock(sourceWide,hash,other));
});
