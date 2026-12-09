/** Production retained native draft panel and its shared command adapter.
 * Uses an explicit in-memory transport and router, no hosted account. */
const assert=require('node:assert/strict'),path=require('node:path');
const root=path.resolve(__dirname,'../..'),deps=process.env.QC_UI_TEST_DEPS;
const dependency=name=>require(deps?path.join(deps,name):require.resolve(name,{paths:[root]}));
const {JSDOM,VirtualConsole}=dependency('jsdom'),{within,fireEvent,waitFor}=dependency('@testing-library/dom');
const esbuild=require(require.resolve('esbuild',{paths:[root]}));
const entry=String.raw`import React from 'react';
import {createRoot} from 'react-dom/client';
import {AgentNativeDraft} from './app/components/intelligence/AgentNativeDraft';
import {nativeDraftCommand} from './app/lib/intelligence/owner-pilot/native-draft-command';
const mode=new URLSearchParams(location.search).get('mode')!,source=mode.endsWith('model')?'model':'pdf',saved=mode.startsWith('saved'),held=mode.startsWith('held');
const jobId='60000000-0000-4000-8000-000000000001',quoteId='50000000-0000-4000-8000-000000000001',revision=saved?2:1;
const calls:any[]=[];(window as any).__calls=calls;(window as any).__navigation=[];(window as any).__errors=[];
const preview:any={jobId,jobRevision:1,source,fingerprint:'f'.repeat(64),lines:[{requirement:'covering',name:'Synthetic native covering',nativeQuantity:100,quantityUnit:'m2',currency:'NZD',materialCost:1200,labourCost:800}],unresolved:[],quotePreference:null};
const transport=async(payload:Record<string,unknown>)=>{
 calls.push(payload);
 const keys=Object.keys(payload).sort().join(',');
 const expected=payload.action==='roof-cost-complete'?'action,approved,fingerprint,id,revision,source':payload.action==='roof-cost-read-reviewed'?'action,id,revision,source':'action,id,revision';
 if(keys!==expected)throw Error('Strict server command fields rejected');
 if(payload.action==='roof-cost-agent-preview'||payload.action==='roof-cost-read-reviewed'){
  if(held)throw Error('Source measurement still needs information.');
  return payload.action==='roof-cost-read-reviewed'?{preview}:{agentReviewPreview:preview};
 }
 return {nativeWorkspace:{quoteId,href:'/fixture/quotes/'+quoteId+(payload.action==='roof-cost-complete'?'/customer-edit':''),completion:payload.action==='roof-cost-complete'?'draft-ready':'editable-workspace'}};
};
const command=(action:any,fields:any={})=>transport(nativeDraftCommand({id:jobId,revision,source},action,fields));
const run=(_label:string,work:()=>Promise<void>)=>{void work().catch(error=>(window as any).__errors.push(error.message));};
createRoot(document.getElementById('app')!).render(<AgentNativeDraft workspaceSlug="fixture" busy={false} reviewed={saved} command={command} run={run}/>);`;
(async()=>{
 const built=await esbuild.build({stdin:{contents:entry,resolveDir:root,loader:'tsx'},bundle:true,write:false,format:'iife',platform:'browser',jsx:'automatic',loader:{'.css':'empty'},tsconfig:path.join(root,'tsconfig.json'),logLevel:'silent',plugins:[{name:'explicit-test-router',setup(build){build.onResolve({filter:/^next\/navigation$/},()=>({path:'router',namespace:'native-draft-test'}));build.onLoad({filter:/.*/,namespace:'native-draft-test'},()=>({contents:'export function useRouter(){return {push(href){window.__navigation.push(href)}}}',loader:'js'}));}}]});
 const bundle=built.outputFiles[0].text,checks=[];
 for(const mode of ['saved-pdf','saved-model','fresh-model','held-pdf']){
  const errors=[],vc=new VirtualConsole();vc.on('jsdomError',error=>errors.push(String(error)));
  const dom=new JSDOM('<!doctype html><div id="app"></div>',{url:'https://local.test/?mode='+mode,runScripts:'dangerously',pretendToBeVisual:true,virtualConsole:vc});
  try{
   dom.window.eval(bundle);const ui=within(dom.window.document.body);
   await waitFor(()=>assert.equal(dom.window.__calls.length,1),{container:dom.window.document.body});
   const initial=JSON.parse(JSON.stringify(dom.window.__calls[0]));
   assert.equal(initial.action,mode.startsWith('saved')?'roof-cost-read-reviewed':'roof-cost-agent-preview');
   assert.equal('source' in initial,mode.startsWith('saved'));
   if(mode.startsWith('held')){
    await waitFor(()=>assert.ok(ui.getByRole('status').textContent.includes('needs information')),{container:dom.window.document.body});
    assert.equal(ui.getByRole('button',{name:'Confirm and create quotation'}).disabled,true);
   }else{
    await waitFor(()=>assert.equal(ui.getByRole('button',{name:'Confirm and create quotation'}).disabled,false),{container:dom.window.document.body});
    fireEvent.click(ui.getByRole('button',{name:'Confirm and create quotation'}));
    await waitFor(()=>assert.equal(dom.window.__navigation.length,1),{container:dom.window.document.body});
    assert.equal(dom.window.__calls.at(-1).fingerprint,'f'.repeat(64));
    assert.equal(dom.window.__calls.at(-1).source,mode.endsWith('model')?'model':'pdf');
    assert.equal(dom.window.__calls.at(-1).approved,true);
    assert.match(dom.window.__navigation.at(-1),/\/customer-edit$/);
   }
   fireEvent.click(ui.getByRole('button',{name:'Continue in editable workspace'}));
   await waitFor(()=>assert.equal(dom.window.__calls.at(-1).action,'native-workspace-open'),{container:dom.window.document.body});
   assert.equal('source' in dom.window.__calls.at(-1),false);
   await waitFor(()=>assert.equal(dom.window.__navigation.at(-1),'/fixture/quotes/50000000-0000-4000-8000-000000000001'),{container:dom.window.document.body});
   assert.deepEqual(JSON.parse(JSON.stringify(dom.window.__errors)),[]);assert.deepEqual(errors,[]);
   checks.push(mode+': exact preview/read-review payload, explicit current completion where eligible, and source-free manual workspace navigation');
  }finally{dom.window.close();}
 }
 process.stdout.write(JSON.stringify({passed:checks.length,checks,qualification:'Actual AgentNativeDraft React component and shared production command adapter. Explicit mocked transport/router; actual native cost parser/replay is covered by r72-native-draft-command.test.ts. No hosted requests or account writes.'},null,2)+'\n');
})().catch(error=>{console.error(error);process.exitCode=1;});
