# Optional browser regression: python3 test/ui.browser.py
# Requires Python Playwright and Chromium. Uses only a local fake Drive; no real account.
import json, threading, subprocess, os, time
from pathlib import Path
from http.server import ThreadingHTTPServer, SimpleHTTPRequestHandler
from playwright.sync_api import sync_playwright, expect
ROOT=Path(__file__).resolve().parents[1]; os.chdir(ROOT)
(ROOT/'.tools').mkdir(exist_ok=True)
CSP=json.loads(Path('vercel.json').read_text())['headers'][0]['headers'][0]['value']
class Handler(SimpleHTTPRequestHandler):
 def __init__(self,*a,**kw): super().__init__(*a,directory=str(ROOT/'public'),**kw)
 def end_headers(self): self.send_header('Content-Security-Policy',CSP); super().end_headers()
 def log_message(self,*a): pass
server=ThreadingHTTPServer(('127.0.0.1',8797),Handler); threading.Thread(target=server.serve_forever,daemon=True).start()
fixture=subprocess.Popen(['node','test/ui-fixture.mjs'],stdout=subprocess.PIPE,text=True)
assert fixture.stdout.readline().strip()=='ready'
errors=[]
def craft_check(page, label):
 assert page.evaluate('document.documentElement.scrollWidth<=innerWidth'),label+' horizontal overflow'
 small=page.locator('button:visible, a.pill:visible, a.go:visible, input:not([type=checkbox]):visible, select:visible, summary:visible').evaluate_all("es=>es.filter(e=>!e.disabled).map(e=>({name:e.id||e.textContent, w:e.getBoundingClientRect().width,h:e.getBoundingClientRect().height})).filter(e=>e.w<43.9||e.h<43.9)")
 assert not small,(label,small)

try:
 with sync_playwright() as p:
  browser=p.chromium.launch(executable_path='/usr/bin/chromium',args=['--no-sandbox'])
  context=browser.new_context(viewport={'width':1440,'height':1000},reduced_motion='reduce')
  context.route('https://accounts.google.com/**',lambda r:r.fulfill(status=200,body=''))
  def proxy(route):
   response=route.fetch(url=route.request.url.replace('https://www.googleapis.com','http://127.0.0.1:8796'))
   route.fulfill(response=response)
  context.route('https://www.googleapis.com/**',proxy)
  page=context.new_page(); page.on('pageerror',lambda e:errors.append(str(e)))
  page.add_init_script("document.addEventListener('securitypolicyviolation',e=>console.error('CSP VIOLATION '+e.violatedDirective));")
  page.on('console',lambda m:errors.append(m.text) if 'CSP VIOLATION' in m.text else None)
  page.goto('http://127.0.0.1:8797'); page.locator('#login').wait_for(state='visible'); page.screenshot(path='.tools/welcome-desktop.png',full_page=True)
  assert page.locator('#demo img').evaluate('(e)=>e.complete && e.naturalWidth>0')
  page.locator('#login .getapp').click(); assert page.locator('#pair').evaluate('(e)=>e.open'); assert page.locator('#qr').evaluate('(e)=>e.width>200'); page.keyboard.press('Escape'); page.wait_for_timeout(150)
  for width in [320,375,768]:
   page.set_viewport_size({'width':width,'height':900}); assert page.evaluate('document.documentElement.scrollWidth<=innerWidth'),f'welcome overflow {width}'
  for scale in [1,1.5]:
   page.evaluate('(s)=>document.documentElement.style.fontSize=(s*100)+"%"',scale)
   for width in [320,375,768]:
    page.set_viewport_size({'width':width,'height':900}); craft_check(page,f'welcome {width} scale {scale}')
  page.evaluate('document.documentElement.style.fontSize="100%"')
  page.set_viewport_size({'width':375,'height':900}); page.screenshot(path='.tools/welcome-mobile.png',full_page=True)
  page.set_viewport_size({'width':1440,'height':1000})
  page.evaluate("sessionStorage.setItem('pass',JSON.stringify({token:'good',until:Date.now()+3600000}))")
  page.reload(); page.locator('.card').first.wait_for(); page.wait_for_timeout(400)
  expect(page.locator('.card')).to_have_count(4)
  assert '연결됨' in page.locator('#sync-text').inner_text()
  page.screenshot(path='.tools/archive-desktop.png',full_page=True)
  page.locator('#q').fill('카페'); expect(page.locator('.card')).to_have_count(1)
  page.locator('#q').fill('없는기억'); assert page.locator('.empty-state').is_visible()
  page.locator('#q').fill(''); page.locator('#qmood button').first.click(); expect(page.locator('.card')).to_have_count(2)
  page.locator('#qmood button').first.click(); page.locator('#todo').click(); expect(page.locator('.card')).to_have_count(1); page.locator('#todo').click()
  text=page.locator('.card textarea').first; text.fill('브라우저에서 남긴 오늘의 마음'); page.locator('#q').focus(); page.wait_for_timeout(1700); assert '저장' in page.locator('#sync-text').inner_text()
  page.locator('.pic').first.click(); page.locator('#play').wait_for(state='visible'); page.keyboard.press('ArrowRight'); page.keyboard.press('ArrowLeft'); page.screenshot(path='.tools/lightbox.png'); page.keyboard.press('Escape'); page.wait_for_timeout(150)
  page.locator('#calopen').click(); assert page.locator('#caldays button').count()>0; page.locator('#caldays button').first.click(); assert page.locator('#alldays').is_visible(); page.locator('#alldays').click(); page.wait_for_timeout(200)
  page.locator('#backopen').click(); page.locator('#backmedia').uncheck()
  with page.expect_download() as dl: page.locator('#backgo').click()
  assert dl.value.suggested_filename.endswith('.zip'); assert '받았어요' in page.locator('#backmsg').inner_text(); page.locator('#backclose').click(); page.wait_for_timeout(150)
  page.locator('#meopen').click(); assert '@' in page.locator('#who').inner_text(); page.locator('#meclose').click(); page.wait_for_timeout(150)
  page.locator('.del').first.click(); assert page.locator('#ask').evaluate('(e)=>e.open'); page.locator('#no').click(); page.wait_for_timeout(150); expect(page.locator('.card')).to_have_count(4)
  for width in [320,375,390,768,1024,1440]:
   page.set_viewport_size({'width':width,'height':900}); page.wait_for_timeout(100)
   assert page.evaluate('document.documentElement.scrollWidth<=innerWidth'),f'archive overflow {width}'
   if width==390: page.screenshot(path='.tools/archive-mobile.png',full_page=True)
  for scheme in ['light','dark']:
   page.emulate_media(color_scheme=scheme)
   for scale in [1,1.5]:
    page.evaluate('(s)=>document.documentElement.style.fontSize=(s*100)+"%"',scale)
    for width in [320,375,390,768,1024,1440]:
     page.set_viewport_size({'width':width,'height':900}); craft_check(page,f'archive {width} {scheme} scale {scale}')
    page.set_viewport_size({'width':320,'height':900})
    for opener,dialog,closer in [('#calopen','cal','calclose'),('#backopen','back','backclose'),('#meopen','me','meclose'),('.capture-button','pair','pairclose'),('.del','ask','no'),('.pic','play','close')]:
     page.locator(opener).first.click(); page.wait_for_timeout(150)
     craft_check(page,f'{dialog} {scheme} scale {scale}')
     assert page.locator('#'+dialog).evaluate('(e)=>e.scrollWidth<=e.clientWidth'),f'{dialog} internal overflow'
     page.locator('#'+closer).click(); page.wait_for_timeout(150)
  page.evaluate('document.documentElement.style.fontSize="100%"')
  page.set_viewport_size({'width':390,'height':900})
  page.emulate_media(color_scheme='dark'); assert page.locator('.pic').first.is_visible(); page.screenshot(path='.tools/archive-dark.png',full_page=True)
  for name in ['privacy','terms']:
   page.goto('http://127.0.0.1:8797/'+name+'.html')
   page.evaluate('document.documentElement.style.fontSize="150%"')
   for width in [320,375,768,1440]:
    page.set_viewport_size({'width':width,'height':900}); craft_check(page,name+str(width))
  # Fifty isolated persona contexts against the synthetic Drive fixture.
  # Each context varies viewport, theme and motion preference and verifies
  # archive rendering, search and a safe no-result state without real accounts.
  for i in range(1,51):
   width=[320,375,390,768,1024,1440][(i-1)%6]
   persona_context=browser.new_context(viewport={'width':width,'height':900},
       color_scheme='dark' if i%2 else 'light',
       reduced_motion='reduce' if i%3==0 else 'no-preference')
   persona_context.route('https://accounts.google.com/**',lambda r:r.fulfill(status=200,body=''))
   persona_context.route('https://www.googleapis.com/**',proxy)
   persona_page=persona_context.new_page()
   persona_errors=[]
   persona_page.on('pageerror',lambda e:persona_errors.append(str(e)))
   persona_page.add_init_script("sessionStorage.setItem('pass',JSON.stringify({token:'good',until:Date.now()+3600000}))")
   persona_page.goto('http://127.0.0.1:8797')
   persona_page.locator('.card').first.wait_for()
   expect(persona_page.locator('.card')).to_have_count(4)
   persona_page.locator('#q').fill('카페')
   expect(persona_page.locator('.card')).to_have_count(1)
   persona_page.locator('#q').fill('없는기억')
   assert persona_page.locator('.empty-state').is_visible()
   persona_page.locator('#q').fill('')
   # Different personas exercise different real archive behaviors.
   if i % 4 == 0:
    mood=persona_page.locator('#qmood button').first
    mood.click()
    expect(persona_page.locator('.card')).to_have_count(2)
    mood.click()
    expect(persona_page.locator('.card')).to_have_count(4)
   elif i % 4 == 1:
    todo=persona_page.locator('#todo')
    todo.click()
    expect(persona_page.locator('.card')).to_have_count(1)
    todo.click()
    expect(persona_page.locator('.card')).to_have_count(4)
   elif i % 4 == 2:
    text=persona_page.locator('.card textarea').first
    text.fill(f'P{i:02d} 합성 기록 수정')
    persona_page.locator('#q').focus()
    persona_page.wait_for_timeout(1700)
    assert '저장' in persona_page.locator('#sync-text').inner_text()
   else:
    persona_page.locator('.pic').first.click()
    persona_page.locator('#play').wait_for(state='visible')
    persona_page.keyboard.press('Escape')
    persona_page.wait_for_timeout(150)
   assert persona_page.evaluate('document.documentElement.scrollWidth<=innerWidth'),f'P{i:02d} overflow {width}'
   assert not persona_errors,(i,persona_errors)
   persona_context.close()
   if i%10==0: print(f'PASS persona sessions {i}',flush=True)
  assert not errors,errors
  browser.close()
 print('PASS: CSP, local image, Google Drive fixture, 6 responsive widths, 1.5x font scale, 44px touch targets, light/dark dialogs, legal pages, search, moods, todo, save, lightbox keyboard, calendar, history, ZIP download, account, cancel delete; no page errors.')
finally:
 fixture.terminate(); fixture.wait(); server.shutdown()
