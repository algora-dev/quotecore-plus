import {test} from 'node:test';
import assert from 'node:assert/strict';
import {applicableBusinessChecklist,businessPreferenceSlot,decisionBusinessMemory,makeBusinessPreference,parseBusinessPreference,prepareBusinessMemory,type ChecklistPreference} from '../../app/lib/intelligence/owner-pilot/business-memory';
import type {RuleRow} from '../../app/lib/intelligence/owner-pilot/company-defaults';

const company='11111111-1111-4111-8111-111111111111',user='22222222-2222-4222-8222-222222222222',other='33333333-3333-4333-8333-333333333333';
const uid=(n:number)=>`44444444-4444-4444-8444-${String(n).padStart(12,'0')}`;
const context={companyId:company,userId:user,nowMs:1000};
const check:ChecklistPreference={kind:'checklist',key:'lifting-access',category:'usual-item',title:'Check lifting access',guidance:'Inspect access and sheet lengths. Price the current lifting service if this job needs it.',requirement:'lifting',profileFamily:null};
const remembered=(n:number,p:ChecklistPreference=check,scope:'company'|'user'='company',actor=user):RuleRow=>({record:makeBusinessPreference(company,actor,uid(n),p,scope,100),revokedAt:null});
const checks=(rows:RuleRow[],profileFamily:Parameters<typeof applicableBusinessChecklist>[1]['profileFamily']=null,requirements:string[]=[])=>(applicableBusinessChecklist(prepareBusinessMemory(rows,context),{profileFamily,requestedRequirements:new Set(requirements)}));

test('approved practical knowledge is typed, versioned and retained in bounded reasoning memory',()=>{
 const row=remembered(1),view=prepareBusinessMemory([row],context),current=checks([row]);
 assert.deepEqual(view.preferences.checklist,[check]);assert.equal(view.records[0].kind,'preference');assert.deepEqual(row.record.sourceIds,[row.record.id]);
 assert.equal(current[0].ruleVersion,1);assert.equal(current[0].instructionAuthority,false);assert.equal(current[0].ruleRevision.length,64);
 assert.equal(decisionBusinessMemory(view).records[0].id,row.record.id);assert.equal(decisionBusinessMemory(view).complete,true);
 assert.equal('quantity' in current[0],false);assert.equal('rate' in current[0],false);
});

test('check keys derive from normalized names and concurrent company saves share one approval slot',()=>{
 const {key:_,...raw}=check;
 const a=parseBusinessPreference(raw),b=parseBusinessPreference({...raw,title:'  CHECK LIFTING ACCESS  '});
 assert(a.kind==='checklist'&&b.kind==='checklist');assert.equal(a.key,b.key);
 assert.equal(businessPreferenceSlot([],company,user,a,'company'),businessPreferenceSlot([],company,other,b,'company'));
 assert.throws(()=>parseBusinessPreference({...raw,key:'../foreign'}),/key/);
 assert.throws(()=>parseBusinessPreference({...raw,quantity:100}));assert.throws(()=>parseBusinessPreference({...raw,approved:true}));
 assert.throws(()=>parseBusinessPreference({...raw,requirement:'invented'}));assert.throws(()=>parseBusinessPreference({...raw,guidance:' '}));
});

test('usual and commonly missed items require native identities but never silently become requested scope',()=>{
 assert.throws(()=>parseBusinessPreference({...check,requirement:null}),/requires/);
 assert.throws(()=>parseBusinessPreference({...check,category:'missed-scope',requirement:null}),/requires/);
 const requested=new Set<string>(['covering']),view=prepareBusinessMemory([remembered(1)],context);
 const found=applicableBusinessChecklist(view,{profileFamily:null,requestedRequirements:requested});
 assert.equal(found.length,1);assert.equal(found[0].preference.requirement,'lifting');assert.deepEqual([...requested],['covering']);
 assert.equal('selections' in found[0],false);
});

test('work methods and watch-outs are relevant to native scope and keep an unknown profile conditional',()=>{
 const method={...check,category:'work-method' as const,requirement:'covering' as const,profileFamily:'corrugated' as const};
 assert.equal(checks([remembered(1,method)],null,[]).length,0);
 assert.equal(checks([remembered(1,method)],'tile',['covering']).length,0);
 assert.equal(checks([remembered(1,method)],'corrugated',['covering'])[0].applicability,'matches');
 assert.equal(checks([remembered(1,method)],null,['covering'])[0].applicability,'check-profile');
 assert.equal(checks([remembered(1,method)],'ambiguous',['covering'])[0].applicability,'check-profile');
 const observed=applicableBusinessChecklist(prepareBusinessMemory([remembered(1,method)],context),{profileFamily:'corrugated',requestedRequirements:new Set(),observedRequirements:new Set(['covering'])});
 assert.equal(observed.length,1);
});

test('personal guidance overrides the matching company slot; other actors, revoked records and conflicts do not leak',()=>{
 const personal={...check,guidance:'Use the personal access checklist.'};
 const a=remembered(1),b=remembered(2,personal,'user'),foreign=remembered(3,{...check,guidance:'Other account secret'},'user',other);
 assert.equal(checks([a,b,foreign])[0].preference.guidance,personal.guidance);
 assert.equal(checks([a,{...b,revokedAt:'2026-12-04'},foreign])[0].preference.guidance,check.guidance);
 const same=remembered(4,{...check,guidance:'Conflicting company instruction.'});
 const view=prepareBusinessMemory([a,same],context);assert.equal(view.conflicts.length,1);assert.equal(view.preferences.checklist.length,0);
 assert.equal(applicableBusinessChecklist(view,{profileFamily:null,requestedRequirements:new Set()}).length,0);
 assert.equal(decisionBusinessMemory(view).conflicts.length,1);
});

test('hundreds of irrelevant revoked checks cannot crowd out the one current native check',()=>{
 const history=Array.from({length:350},(_,i)=>({...remembered(i+2,{...check,key:`old-${i}`,title:`Old check ${i}`}),revokedAt:'2026-12-01'}));
 const view=prepareBusinessMemory([...history,remembered(1)],context);
 assert.deepEqual(view.preferences.checklist,[check]);assert.equal(decisionBusinessMemory(view).coverage.total,1);
});
