/** Run after npm ci with node --conditions=react-server. Real Zod/native host, no stubs. */
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),ts=require('typescript'),Module=require('node:module');
const root=path.resolve(__dirname,'../..'),saved=Module._extensions['.ts'],resolve=Module._resolveFilename;
Module._extensions['.ts']=(m,f)=>{const r=ts.transpileModule(fs.readFileSync(f,'utf8'),{fileName:f,compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022},reportDiagnostics:true});assert.equal(r.diagnostics.filter(x=>x.category===ts.DiagnosticCategory.Error).length,0,f);m._compile(r.outputText,f);};
// Resolve the actual Next.js bundled react-server marker, not a test substitute.
Module._resolveFilename=function(request,...args){return resolve.call(this,request==='server-only'?'next/dist/compiled/server-only/empty.js':request.startsWith('@/')?path.join(root,request.slice(2)):request,...args);};
let snapshot,parse,calculate,schema,confirmation;try{
 ({nativeSupplierDraftSnapshot:snapshot}=require('../../app/lib/pricing-setup/bip-native-preview.ts'));
 ({parseNativeReviewInput:parse}=require('../../app/lib/intelligence/owner-pilot/bip-native-review.ts'));
 ({calculateBipNativeReview:calculate}=require('../../app/lib/pricing-setup/bip-native-review.server.ts'));
 ({pricingDraftSchema:schema,validateForConfirmation:confirmation}=require('../../app/lib/pricing-setup/domain.ts'));
}finally{Module._resolveFilename=resolve;if(saved)Module._extensions['.ts']=saved;else delete Module._extensions['.ts'];}
const c={location:'CSV record 2',sku:'SYN1',product:'Metal roof sheet',unit:'ft²',rate:'3.0000',currency:'USD',tax:'exclusive',validFrom:'2000-01-01',validUntil:'2099-12-31'};
const d=schema.parse(snapshot(c).draft),o={libraries:[{id:'00000000-0000-4000-8000-000000000040',name:'Private'}],capacity:{used:0,limit:15}};
const i=parse({destinationId:o.libraries[0].id,labourRate:'6.25',wasteKind:'percent',wastePercent:'10',sampleQuantity:'10',basis:'surface',pitch:'0',reason:'Synthetic cost review',basisConfirmed:true},d,o);
test('real schema host applies native confirmation checks and returns exact configured draft',()=>{const out=calculate(d,i);assert.deepEqual(confirmation(out.draft),[]);assert.equal(out.draft.materialRate,32.2917);assert.equal(out.draft.labourRate,6.25);assert.equal(out.draft.wasteValue,10);assert.equal(out.test.measured,10);assert.equal(out.test.required,11);assert.equal(out.test.labourCost,68.75);assert.ok(Math.abs(out.test.materialCost-355.2087)<1e-8);assert.equal(d.labourRate,null);assert.equal(d.wasteKind,'unknown');});
test('actual schema host rejects invalid source draft and impossible native configuration',()=>{assert.throws(()=>calculate({...d,name:''},i));assert.throws(()=>calculate({...d,materialRate:null},i));assert.throws(()=>calculate({...d,priceBasis:'selling'},i));assert.throws(()=>calculate(d,{...i,wastePercent:'101'}));});
