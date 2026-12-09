import {test} from 'node:test';
import assert from 'node:assert/strict';
import type {SupabaseClient} from '@supabase/supabase-js';
import {parseMemory,type MemoryRecord} from '../../app/lib/intelligence/contracts/memory';
import {readVisibleBusinessRules,readCurrentBusinessRules,prepareBusinessMemory,decisionBusinessMemory,makeBusinessPreference,parseBusinessPreference,preferredComponent,businessPreferenceSlot,type ComponentPreference} from '../../app/lib/intelligence/owner-pilot/business-memory';
import {readDbSettingsPacket} from '../../app/lib/intelligence/pilot/db-publication';
import type {RuleRow} from '../../app/lib/intelligence/owner-pilot/company-defaults';

const company='11111111-1111-1111-1111-111111111111',user='22222222-2222-2222-2222-222222222222',other='33333333-3333-3333-3333-333333333333',quote='44444444-4444-4444-4444-444444444444';
const context={companyId:company,userId:user,quoteId:quote,nowMs:10000};
const uid=(n:number)=>`00000000-0000-4000-a000-${String(n).padStart(12,'0')}`;
function rule(n:number,subject=`rule ${n}`,content=`business instruction ${n}`,scope:MemoryRecord['scope']={kind:'company',companyId:company}):MemoryRecord{return parseMemory({id:uid(n),scope,kind:'rule',subject,content,sourceIds:[uid(n)],version:1,state:'active',approval:{actorId:user,version:1,atMs:100}});}
const row=(m:MemoryRecord,revokedAt:string|null=null):RuleRow=>({record:m,revokedAt});
type DbRow=Record<string,unknown>;
function dbMock(rows:DbRow[],ignoreFilters=false){
 const returned:DbRow[][]=[];const queries:{key:string;value:unknown;op:string}[][]=[];
 const value=(row:DbRow,key:string)=>key.split(/->>?/).reduce<unknown>((v,k)=>v!==null&&typeof v==='object'?(v as DbRow)[k]:undefined,row);
 const client={from(_table:string){
  const filters:{key:string;value:unknown;op:string}[]=[];queries.push(filters);let cap=1000;
  const q:any={select(){return q},eq(key:string,v:unknown){filters.push({key,value:v,op:'eq'});return q},is(key:string,v:unknown){filters.push({key,value:v,op:'eq'});return q},gt(key:string,v:unknown){filters.push({key,value:v,op:'gt'});return q},order(){return q},limit(n:number){cap=n;return q},then(resolve:(v:unknown)=>unknown,reject:(v:unknown)=>unknown){const data=rows.filter(r=>ignoreFilters||filters.every(f=>f.op==='gt'?String(value(r,f.key))>String(f.value):value(r,f.key)===f.value)).sort((a,b)=>String(a.id??'').localeCompare(String(b.id??''))).slice(0,cap);returned.push(data);return Promise.resolve({data,error:null}).then(resolve,reject)}};return q;
 }};return {client:client as unknown as SupabaseClient,queries,returned};
}
const dbRule=(m:MemoryRecord,revoked_at:string|null=null)=>({id:m.id,company_id:m.scope.companyId,user_id:m.scope.kind==='user'?m.scope.userId:user,record:m,revoked_at});

test('current memory query excludes revoked history and other accounts before paging; no 300-row ceiling',async()=>{
 const current=Array.from({length:427},(_,i)=>dbRule(rule(i+1)));
 const revoked=Array.from({length:600},(_,i)=>dbRule(rule(i+1000),'2026-01-01'));
 const privateOther=dbRule(rule(3000,'private-other','Never returned',{kind:'user',companyId:company,userId:other}));
 const foreign=dbRule(rule(3001,'foreign','Never returned',{kind:'company',companyId:other}));
 const malformed={id:uid(4000),company_id:other,user_id:other,record:{garbage:true},revoked_at:null};
 const db=dbMock([...current,...revoked,privateOther,foreign,malformed]);
 const result=await readCurrentBusinessRules(db.client,context);
 assert.equal(result.length,427);assert.equal(new Set(result.map(x=>x.record.id)).size,427);
 assert(db.queries.every(q=>q.some(f=>f.key==='company_id'&&f.value===company)));
 assert(db.returned.flat().every(r=>r.revoked_at===null&&r.company_id===company));
 assert(db.queries.some(q=>q.some(f=>f.op==='gt')));
});

test('visible history preserves revoked records for native revision fingerprints without retrieving other users',async()=>{
 const companyRule=dbRule(rule(1),'revoked');
 const personal=dbRule(rule(2,'personal','keep',{kind:'user',companyId:company,userId:user}));
 const otherUser=dbRule(rule(3,'private','exclude',{kind:'user',companyId:company,userId:other}));
 const db=dbMock([companyRule,personal,otherUser]);const result=await readVisibleBusinessRules(db.client,context);
 assert.equal(result.length,2);assert.equal(result[0].revokedAt,'revoked');
});

test('query responses cannot smuggle a foreign record or wrong row identity through service-role retrieval',async()=>{
 await assert.rejects(()=>readCurrentBusinessRules(dbMock([dbRule(rule(1,'foreign','foreign',{kind:'company',companyId:other}))],true).client,context),/scope/);
 await assert.rejects(()=>readCurrentBusinessRules(dbMock([{...dbRule(rule(2)),id:uid(3)}],true).client,context),/scope/);
});

test('job > personal > company defaults, same-scope conflicts remain explicit, revoked and expired ignored',()=>{
 const c=rule(1,'quote wording','company'),u=rule(2,'QUOTE WORDING','personal',{kind:'user',companyId:company,userId:user}),j=rule(3,'quote wording','this job',{kind:'job',companyId:company,quoteId:quote});
 const conflictA=rule(4,'roof supplier','Supplier A'),conflictB=rule(5,'roof supplier','Supplier B');
 const expired={...rule(6,'expired','expired'),expiresAtMs:1000};
 const view=prepareBusinessMemory([row(c),row(u),row(j),row(conflictA),row(conflictB),row(expired),row(rule(7),'revoked')],context);
 assert.deepEqual(view.records.map(r=>r.content),['this job']);assert.equal(view.conflicts.length,1);assert.equal(view.conflicts[0].subject,'roof supplier');
 assert.equal(prepareBusinessMemory([row(c),row(u),row(j)],{...context,quoteId:other}).records[0].content,'personal');
 assert.equal(prepareBusinessMemory([row(c),row(u),row(j)],{...context,userId:other,quoteId:other}).records[0].content,'company');
});

const component:ComponentPreference={kind:'component',requirement:'covering',libraryId:uid(90),libraryRevision:'a'.repeat(64),collectionId:uid(91),collectionRevision:'b'.repeat(64),currency:'NZD',profileFamily:'corrugated'};
test('concurrent company approvals share a native primary-key slot; replacement history and personal actor change the slot',()=>{
 const first=businessPreferenceSlot([],company,user,component,'company');
 assert.equal(businessPreferenceSlot([],company,other,{...component,libraryId:uid(92)},'company'),first);
 const previous=makeBusinessPreference(company,user,first,component,'company',100);
 assert.notEqual(businessPreferenceSlot([row(previous,'revoked')],company,user,component,'company'),first);
 assert.notEqual(businessPreferenceSlot([],company,user,component,'user'),businessPreferenceSlot([],company,other,component,'user'));
});
test('typed product preference uses exact current native references and relevant profile, never stale fallback',()=>{
 const p=makeBusinessPreference(company,user,uid(1),component,'company',100);const view=prepareBusinessMemory([row(p)],context);
 const lib={collectionId:component.collectionId,collectionRevision:component.collectionRevision,currency:component.currency,items:[{id:component.libraryId,revision:component.libraryRevision}]};
 assert.equal(preferredComponent(view,'covering','corrugated',lib).preference?.libraryId,component.libraryId);
 assert.match(preferredComponent(view,'covering','trapezoidal',lib).reason!,/matching/);
 assert.match(preferredComponent(view,'covering','corrugated',{...lib,items:[{id:component.libraryId,revision:'c'.repeat(64)}]}).reason!,/changed/);
 assert.equal(decisionBusinessMemory(view).records.length,0);assert.deepEqual(view.preferences.components,[component]);
 assert.throws(()=>parseBusinessPreference({...component,materialRate:5}));
});

test('quote preference references native template and ordered existing requirement identities',()=>{
 const p=makeBusinessPreference(company,user,uid(1),{kind:'quote',templateId:uid(99),sectionOrder:['covering','underlay','ridge']},'user',100);
 const view=prepareBusinessMemory([row(p)],context);assert.deepEqual(view.preferences.quote,{kind:'quote',templateId:uid(99),sectionOrder:['covering','underlay','ridge']});
 assert(p.sourceIds.includes(uid(99)));assert.throws(()=>parseBusinessPreference({kind:'quote',templateId:null,sectionOrder:['covering','covering']}));
 assert.throws(()=>parseBusinessPreference({kind:'quote',templateId:null,sectionOrder:['invented']}));
});

test('large current memory is paged with explicit coverage; more than 30 rules does not reject the job',()=>{
 const view=prepareBusinessMemory(Array.from({length:80},(_,i)=>row(rule(i+1,`rule ${String(i).padStart(3,'0')}`,'x'.repeat(350)))),context);
 const first=decisionBusinessMemory(view,4000);assert.equal(first.complete,false);assert.equal(first.coverage.total,80);assert(first.coverage.nextOffset!>0);
 const seen=new Set(first.records.map(r=>r.id));let offset=first.coverage.nextOffset;
 while(offset!==null){const p=decisionBusinessMemory(view,4000,offset);for(const r of p.records)seen.add(r.id);offset=p.coverage.nextOffset;}
 assert.equal(seen.size,80);assert.equal(decisionBusinessMemory(view,100000).complete,true);
});

test('a rule larger than the requested context cannot create a non-advancing pagination loop or claim complete coverage',()=>{
 const view=prepareBusinessMemory([row(rule(1,'large rule','x'.repeat(7000))),row(rule(2,'small rule','small'))],context);
 const first=decisionBusinessMemory(view,1000);assert.equal(first.complete,false);assert.deepEqual(first.coverage.oversized,[`${uid(1)}:1`]);assert.equal(first.coverage.nextOffset,1);
 assert.equal(decisionBusinessMemory(view,24000).complete,true);
});

test('scoped settings ignore other actors and jobs while rejecting forged scope and duplicate applicable layers',async()=>{
 const binding={workspaceSlug:'pilot',companyId:company,userId:user,quoteId:quote,fileSha256:'a'.repeat(64)};
 const scope={kind:'quote' as const,companyId:company,quoteId:quote};
 const companyRow={id:uid(1),company_id:company,layer:'company',revision:1,rescan_policy:{limitPercent:1},user_id:null,quote_id:null};
 const own={id:uid(2),company_id:company,layer:'project',revision:3,rescan_policy:{limitPercent:0},user_id:user,quote_id:quote};
 const otherActor={id:uid(3),company_id:company,layer:'user',revision:4,rescan_policy:{limitPercent:2},user_id:other,quote_id:null};
 const otherJob={id:uid(4),company_id:company,layer:'project',revision:5,rescan_policy:{limitPercent:2},user_id:user,quote_id:other};
 const packet=await readDbSettingsPacket(dbMock([companyRow,own,otherActor,otherJob]).client,binding,scope);
 assert.equal(packet?.company?.revision,1);assert.equal(packet?.project?.revision,3);assert.equal(packet?.user,undefined);
 await assert.rejects(()=>readDbSettingsPacket(dbMock([]).client,binding,{...scope,companyId:other}),/scope/);
 await assert.rejects(()=>readDbSettingsPacket(dbMock([companyRow,{...companyRow,id:uid(8)}]).client,binding,scope),/duplicate/);
 await assert.rejects(()=>readDbSettingsPacket(dbMock([{...companyRow,company_id:other}],true).client,binding,scope),/company/);
});
