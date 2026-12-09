import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';
// Execute the actual small server-action bodies with scoped database ports;
// this tests mutation ordering and WHERE bindings, not a copied implementation.
const source=readFileSync('app/(auth)/[workspaceSlug]/quotes/actions.ts','utf8');
const ast=ts.createSourceFile('actions.ts',source,ts.ScriptTarget.Latest,true,ts.ScriptKind.TS);
const names=new Set(['removeRoofAreaEntry','removeComponentEntry','assertScalarEntryEditing']);
const bodies=ast.statements.filter(n=>ts.isFunctionDeclaration(n)&&n.name&&names.has(n.name.text)).map(n=>n.getText(ast)).join('\n');
assert.equal(bodies.includes('removeRoofAreaEntry'),true);
const compiled=ts.transpileModule(bodies,{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;
function harness(sourceComponent=false){
 const deletes:Array<{table:string;where:Array<[string,string]>}>=[],ownership:Array<[string,string,string]>=[],recalculated:string[]=[];
 const db={from(table:string){let active:{table:string;where:Array<[string,string]>}|null=null;const query:any={error:null,select(){return query;},eq(k:string,v:string){if(active)active.where.push([k,v]);return query;},single:async()=>({data:{calc_audit:sourceComponent?{sourceMeasurementVersion:1}:null},error:null}),delete(){active={table,where:[]};deletes.push(active);return query;}};return query;}};
 const exports:Record<string,any>={};
 const context=vm.createContext({exports,requireCompanyContext:async()=>({company_id:'company'}),createSupabaseServerClient:async()=>db,verifyRoofAreaOwnership:async(_db:unknown,id:string,company:string)=>ownership.push(['area',id,company]),verifyComponentOwnership:async(_db:unknown,id:string,company:string)=>ownership.push(['component',id,company]),recalcAreaFromEntries:async(id:string)=>recalculated.push(id),recalcComponentFromEntries:async(id:string)=>recalculated.push(id)});
 vm.runInContext(compiled,context);return {exports,deletes,ownership,recalculated};
}
test('native roof area deletion binds the verified roof area rather than a component identifier',async()=>{const h=harness();await h.exports.removeRoofAreaEntry('entry','roof-area');assert.deepEqual(h.ownership,[['area','roof-area','company']]);assert.deepEqual(h.deletes,[{table:'quote_roof_area_entries',where:[['id','entry'],['quote_roof_area_id','roof-area']]}]);assert.deepEqual(h.recalculated,['roof-area']);});
test('ordinary component deletion remains editable and binds the verified component',async()=>{const h=harness();await h.exports.removeComponentEntry('entry','component');assert.deepEqual(h.ownership,[['component','component','company']]);assert.deepEqual(h.deletes,[{table:'quote_component_entries',where:[['id','entry'],['quote_component_id','component']]}]);assert.deepEqual(h.recalculated,['component']);});
test('reviewed source component scalar deletion stops before any destructive mutation',async()=>{const h=harness(true);await assert.rejects(()=>h.exports.removeComponentEntry('entry','component'),/Edit these source measurements.*Intelligence/);assert.equal(h.deletes.length,0);assert.equal(h.recalculated.length,0);});
