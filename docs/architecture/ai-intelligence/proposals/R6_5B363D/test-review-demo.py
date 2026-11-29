from pathlib import Path
import sys
from playwright.sync_api import sync_playwright
p=Path(sys.argv[1]).resolve()
with sync_playwright() as w:
 b=w.chromium.launch(executable_path='/usr/bin/chromium',args=['--no-sandbox'])
 for width,height in [(1280,900),(390,844)]:
  page=b.new_page(viewport={'width':width,'height':height}); errors=[];page.on('pageerror',lambda e:errors.append(str(e)))
  page.set_content(p.read_text());assert page.locator('#metrics').inner_text().find('186.04')>=0
  assert page.locator('#geometry polygon').count()>=10
  page.get_by_role('button',name='2 Library setup').click();assert 'Conditional gap' in page.locator('#typical').inner_text()
  page.get_by_role('button',name='3 Matching').click();assert 'attribute:profile' in page.locator('#matches-list').inner_text();assert 'Suggested draft' in page.locator('#matches-list').inner_text()
  page.get_by_role('button',name='4 Material methods').click();page.get_by_label('cover material method').select_option('bank-first');assert '203.59' in page.locator('#summary').inner_text();page.get_by_label('cover material method').select_option('allowance');assert '204.64' in page.locator('#summary').inner_text();page.get_by_label('fit material method').select_option('direct');assert '2 of 5' in page.locator('#summary').inner_text()
  assert page.evaluate('document.documentElement.scrollWidth <= innerWidth');assert not errors,errors
  print(f'{width}×{height}: offline tabs, candidate conflict, missing draft, material switch, no overflow passed');page.close()
 b.close()
