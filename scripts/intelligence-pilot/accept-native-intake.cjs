/** Operator smoke test, not a full job qualification. Requires actual isolated app,
 * existing empty draft, authenticated storage state and privately supplied PDF. */
const {chromium}=require('@playwright/test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
(async()=>{
 assert.equal(process.env.QC_PILOT_ISOLATED_CONFIRM,'isolated-test-job');
 const origin=new URL(process.env.QC_PILOT_ORIGIN);assert(['localhost','127.0.0.1','[::1]'].includes(origin.hostname));assert(['http:','https:'].includes(origin.protocol));assert.equal(origin.pathname,'/');assert(!origin.username&&!origin.password&&!origin.search&&!origin.hash);
 const {QC_PILOT_WORKSPACE:workspace,QC_PILOT_QUOTE:quote,QC_PILOT_STORAGE_STATE:storageState,QC_PILOT_PDF:pdf}=process.env;
 assert(/^[\w-]+$/.test(workspace||'')&&/^[\w-]+$/.test(quote||''));assert(storageState&&pdf&&fs.statSync(pdf).isFile());
 const n=Number(process.env.QC_PILOT_PAGE||1);assert(Number.isSafeInteger(n)&&n>0);
 const browser=await chromium.launch();try{
 const context=await browser.newContext({storageState});const page=await context.newPage();const errors=[];page.on('pageerror',()=>errors.push('page error'));
 const timeout=120000;await page.goto(`${origin.origin}/${workspace}/quotes/${quote}/summary`);await page.getByRole('link',{name:'Open Intelligence'}).click({timeout});
 const intake=page.getByRole('region',{name:'Intelligence test job setup'});await intake.waitFor({timeout});assert.equal(await intake.getByRole('combobox',{name:'Original document'}).count(),0,'requires empty test job');
 await intake.locator('input[type=file]').setInputFiles(pdf);await intake.getByRole('combobox',{name:'Original document'}).waitFor({timeout});
 await intake.getByRole('button',{name:'Choose roof plan page'}).click({timeout});await page.getByRole('button',{name:'Cancel',exact:true}).click({timeout});await intake.getByText('Page selection cancelled.',{exact:false}).waitFor({timeout});
 await intake.getByRole('button',{name:'Choose roof plan page'}).click({timeout});await page.getByRole('button',{name:`Page ${n}`,exact:true}).click({timeout});await page.getByRole('button',{name:'Use this page'}).click({timeout});
 await intake.getByText('Plan attached — measurements not confirmed').waitFor({timeout});await page.reload();await intake.getByRole('combobox',{name:'Original document'}).waitFor({timeout});await intake.getByText('Plan attached — measurements not confirmed').waitFor({timeout});assert.equal(await intake.getByRole('link',{name:'Open Digital Takeoff'}).count(),0);assert.equal(errors.length,0);
 console.log('Native intake smoke passed: entry, original upload, cancel/retry, plan selection and reload. Not scan, RLS, pricing or full-job qualification.');
 }finally{await browser.close();}
})().catch(()=>{console.error('Native intake smoke failed; inspect the isolated application locally. No credentials or source contents logged.');process.exitCode=1;});
