"""Optional standalone Chromium review checks; not Next.js application integration."""
import argparse,pathlib
from playwright.sync_api import sync_playwright
ap=argparse.ArgumentParser();ap.add_argument('html');ap.add_argument('--chromium',default='/usr/bin/chromium');args=ap.parse_args()
with sync_playwright() as p:
    b=p.chromium.launch(executable_path=args.chromium,headless=True,args=['--no-sandbox'])
    for w,h in [(1200,850),(390,844)]:
        page=b.new_page(viewport={'width':w,'height':h});errors=[];page.on('pageerror',lambda e:errors.append(str(e)))
        # Inline HTML due to environment policy blocking file:// navigation. Same artifact bytes.
        page.set_content(pathlib.Path(args.html).read_text());page.locator('#source').select_option('1');assert 'OCR' in page.locator('#status').inner_text();assert page.locator('#drawing rect').count()==2
        page.locator('.word').first.click();assert page.locator('#drawing rect').count()==1;page.locator('#overlay').uncheck();assert page.locator('#drawing rect').count()==0;page.locator('#fit').click();page.locator('#overlay').check();assert page.locator('#drawing rect').count()==2
        assert page.evaluate('document.documentElement.scrollWidth<=window.innerWidth');assert not errors,errors;print(f'Offline source review {w}x{h}: PASS');page.close()
    b.close()
