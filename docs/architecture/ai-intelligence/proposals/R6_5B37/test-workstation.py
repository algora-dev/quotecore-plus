import sys, subprocess, json, urllib.request, urllib.error, re
from pathlib import Path
from playwright.sync_api import sync_playwright
root=Path(__file__).resolve().parent
cmd=['node',str(root/'workstation.cjs'),sys.argv[1],*sys.argv[2:]]
p=subprocess.Popen(cmd,stdout=subprocess.PIPE,stderr=subprocess.PIPE,text=True)
try:
 line=p.stdout.readline().strip();assert line.startswith('WORKSTATION '),line
 url=line.split()[1];html=urllib.request.urlopen(url).read().decode();token=re.search(r'name="review-token" content="([a-f0-9]+)"',html)[1]
 def post(data, status, origin=url, auth=token, ctype='application/json'):
  body=data if isinstance(data,bytes) else json.dumps(data).encode()
  req=urllib.request.Request(url+'/review',data=body,headers={'Origin':origin,'X-Review-Token':auth,'Content-Type':ctype})
  try:r=urllib.request.urlopen(req);actual=r.status;value=json.load(r)
  except urllib.error.HTTPError as e:actual=e.code;value=json.load(e)
  assert actual==status,(actual,status,value);return value
 post({},403,origin='https://example.invalid');post({},403,auth='bad');post({},415,ctype='text/plain');post(b'{',400);post({'scope':{}},409);post({'library':{'context':'a'*64,'choices':[]}},409);post({'method':{'scenarioFingerprint':'a'*64,'choices':[]}},409)
 a=post({},200)['result']; assert not a['pricingAuthorized'] and a['scenarios'] is None
 print('HTTP: 7 negative cases held; authorized initial response passed')
 with sync_playwright() as pw:
  browser=pw.chromium.launch(executable_path='/usr/bin/chromium',headless=True,args=['--no-sandbox'])
  for w,h in [(1280,900),(390,844)]:
   page=browser.new_page(viewport={'width':w,'height':h});errors=[];page.on('pageerror',lambda e:errors.append(str(e)))
   # Browser navigation is blocked by sandbox policy. Mount local test DOM;
   # an explicitly injected test transport calls the real loopback server via Python.
   def bridge(payload):
    req=urllib.request.Request(url+'/review',data=payload.encode(),headers={'Origin':url,'X-Review-Token':token,'Content-Type':'application/json'})
    try:
     with urllib.request.urlopen(req) as response:return {'status':response.status,'data':json.load(response)}
    except urllib.error.HTTPError as e:return {'status':e.code,'data':json.load(e)}
   page.expose_function('testReviewTransport',bridge)
   markup=html.replace('<link rel="stylesheet" href="/ui.css">','<style>'+ (root/'ui.css').read_text()+'</style>').replace('<script src="/ui.js" defer></script>','')
   page.set_content(markup)
   page.evaluate("()=>{window.fetch=async (url,options)=>{if(url!=='/review')throw Error('test transport only');const r=await window.testReviewTransport(options.body);return {ok:r.status===200,json:async()=>r.data};};}")
   page.add_script_tag(content=(root/'ui.js').read_text())
   page.wait_for_selector('#matching select');area=page.locator('#quantities').inner_text();assert 'Not established' in area if len(sys.argv)>2 else 'gross' in area
   count=0
   for s in page.locator('#matching select').all():
    opts=s.locator('option:not([disabled])').all();
    if len(opts)>1:s.select_option(value=opts[1].get_attribute('value'));count+=1
   assert count==(4 if len(sys.argv)>2 else 3)
   page.locator('#library').click()
   page.wait_for_selector('#methods input[type=radio]')
   methods=[]
   for f in page.locator('#methods fieldset').all():
    opts=f.locator('input[data-held=no]').all()
    if opts:
     target=next((x for x in opts if x.get_attribute('value')=='bank-first'),opts[0]);target.check();methods.append(target.get_attribute('value'))
   page.locator('#calculate').click()
   page.wait_for_selector('#selected strong');final=page.evaluate('current');assert len(final['selected']['selected'])==count;assert not any(final[k] for k in ('pricingAuthorized','writeAuthorized','quantityApproved','orderReady'));assert final['allSuppliedRequirementsSelected']==(len(sys.argv)==2)
   page.wait_for_selector('#selected strong');assert page.locator('#quantities').inner_text()==area;assert page.evaluate('document.documentElement.scrollWidth <= innerWidth');assert not errors,errors
   if len(sys.argv)>2:
    assert abs(final['view']['measurement']['geometry']['totals']['grossM2']-186.03966821393047)<1e-6
    roof=next(x for x in final['selected']['selected'] if x['requirementId']=='cover');assert abs(roof['method']['purchase']-203.5905)<1e-6
   print(f'{w}x{h} (injected test transport): {count} explicit library selections; {len(methods)} native methods; physical ledger unchanged; no authority; no horizontal overflow')
   if w==1280 and len(sys.argv)>2 and __import__('os').environ.get('QC_WORKSTATION_SCREENSHOT'):page.screenshot(path=__import__('os').environ['QC_WORKSTATION_SCREENSHOT'],full_page=True)
   page.close()
  browser.close()
finally:
 p.terminate();p.wait(timeout=10)
 print(p.stderr.read())
