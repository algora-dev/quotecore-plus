// Isolated empty dedicated account only. Synthetic public PDF, no AI or commercial writes.
import {chromium} from '@playwright/test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
const {QC_PILOT_URL:base,QC_PILOT_WORKSPACE:slug,QC_PILOT_AUTH_STATE:auth,QC_PILOT_BIP_PUBLIC_PDF:pdf}=process.env;
if(!base||!slug||!auth||!pdf||process.env.QC_PILOT_SMOKE_CONFIRM!=='isolated'||process.env.QC_PILOT_BIP_TEST_ACCOUNT!=='empty-dedicated-account')throw Error('Use isolated HTTPS host, empty dedicated account, authenticated storage state and public synthetic PDF.');
const origin=new URL(base);if(origin.protocol!=='https:'||['app.quote-core.com','quote-core.com','www.quote-core.com'].includes(origin.hostname))throw Error('Dedicated isolated host required');
const bytes=readFileSync(pdf),hash=createHash('sha256').update(bytes).digest('hex');assert.equal(bytes.subarray(0,5).toString(),'%PDF-');
const browser=await chromium.launch();try{const context=await browser.newContext({storageState:auth}),page=await context.newPage();page.setDefaultTimeout(60000);let scans=0;
 await page.route('**/api/intelligence-owner',async route=>{if(route.request().method()==='POST'&&['scan','bip-analyse'].includes(route.request().postDataJSON()?.action)){scans++;await route.abort();}else await route.continue();});
 const call=body=>page.evaluate(async body=>{const r=await fetch('/api/intelligence-owner',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)});return {status:r.status,data:await r.json()};},body);
 const response=action=>page.waitForResponse(r=>r.url().endsWith('/api/intelligence-owner')&&r.request().method()==='POST'&&r.request().postDataJSON()?.action===action&&r.ok());
 await page.goto(`${origin.origin}/${slug}/quotes/new`);await page.getByRole('link',{name:'Start with Intelligence'}).click();await page.getByRole('heading',{name:'Intelligence',exact:true}).waitFor();
 const initial=await call({action:'bip-get'});assert.equal(initial.status,200);assert.equal(initial.data.bip,null,'Never overwrite an existing profile');const before=(await call({action:'rules'})).data.rules;
 await page.getByRole('button',{name:'Teach Intelligence',exact:true}).click();const panel=page.getByRole('region',{name:'Complete your BIP'});await panel.getByRole('button',{name:'Review or resume BIP'}).click();await panel.getByRole('button',{name:'Start optional BIP'}).click();await panel.getByRole('heading',{name:'Choose your setup depth'}).waitFor();
 let p=response('bip-change');await panel.getByRole('button',{name:'Recommended',exact:true}).click();let row=(await(await p).json()).bip;assert.equal(row.state.depth,'recommended');
 p=response('bip-change');await panel.getByRole('button',{name:'Skip previous jobs for now'}).click();row=(await(await p).json()).bip;assert.deepEqual(row.state.skipped,['history']);
 p=response('bip-change');await panel.getByRole('button',{name:/1\. Previous jobs/}).click();row=(await(await p).json()).bip;assert.equal(row.state.stage,'history');assert.equal(row.state.jobs.length,0);
 await panel.getByLabel('Historical job label').fill('Public synthetic BIP job');p=response('bip-change');await panel.getByRole('button',{name:'Add historical job'}).click();row=(await(await p).json()).bip;await panel.getByRole('heading',{name:'Public synthetic BIP job'}).waitFor();
 await panel.getByLabel(/Original PDF/).setInputFiles(pdf);await panel.getByLabel(/I authorize private storage/).check();p=response('bip-register');await panel.getByRole('button',{name:/Save historical (PDF|original)/}).click();row=(await(await p).json()).bip;assert.equal(row.state.jobs[0].documents[0].hash,hash);assert.equal(row.state.jobs[0].documents[0].status,'registered');
 const stale=await call({action:'bip-change',revision:row.revision-1,change:{operation:'depth',depth:'quick'}});assert.equal(stale.status,400);assert.equal((await call({action:'get',id:row.id})).status,400);assert.ok(!(await call({action:'list'})).data.jobs.some(j=>j.id===row.id));assert.deepEqual((await call({action:'rules'})).data.rules,before);
 await page.reload();await page.getByRole('button',{name:'Teach Intelligence',exact:true}).click();await panel.getByRole('button',{name:'Review or resume BIP'}).click();await panel.getByLabel('Choose historical job').selectOption(row.state.jobs[0].id);await panel.getByRole('button',{name:'Open original PDF'}).waitFor();assert.equal(scans,0);console.log('B392b optional onboarding, skip/resume, actual private PDF upload/register, reload, stale denial, job/rule isolation passed. Native worker deliberately not invoked.');
}finally{await browser.close();}
