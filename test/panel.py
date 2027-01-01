from playwright.sync_api import sync_playwright
from pathlib import Path
import sys
with sync_playwright() as pw:
 b=pw.chromium.launch(channel='msedge',headless=True)
 p=b.new_page(viewport={'width':1200,'height':850})
 p.set_default_timeout(3500)
 errors=[]
 p.on("pageerror",lambda e:errors.append(str(e)))
 p.add_init_script("if(top===window) addEventListener('message',e=>{if(window.dropReply)e.stopImmediatePropagation()})")
 p.goto(Path(sys.argv[1]).resolve().as_uri())
 f=p.frame_locator('iframe')
 def click(el):f.locator(el).click()
 def on(el):return f.locator(el).get_attribute("aria-pressed")=="true"
 a='#vote button:last-child'
 c='article:first-child button:first-child'
 d='article:last-child button:last-child'
 click(a);click(c);click(d)
 assert on(a) and on(c) and on(d)
 if len(sys.argv)>2:p.screenshot(path=sys.argv[2])
 click(d);assert on(a) and on(c) and not on(d)
 p.get_by_text('反馈 · 02').click()
 assert not on(a) and not on(c)
 p.get_by_text('反馈 · 01').click()
 assert on(a) and on(c)
 p.locator('#toggle').click()
 assert not p.locator('iframe').is_visible()
 p.locator('#toggle').click()
 click('#draft')
 box=p.locator('main textarea')
 p.wait_for_function("document.querySelector('main textarea').value.includes('整条回答')")
 assert '不认可' in box.input_value() and '理解「' in box.input_value() and '不理解' not in box.input_value()
 click(c);click(a)
 assert not f.locator('#draft').is_visible()
 box.fill('')
 click('[data-command^=进入]')
 p.wait_for_function("document.querySelector('main textarea').value==='进入求索模式，'")
 for w in [260,320,400]:
  p.set_viewport_size({'width':w,'height':760})
  p.evaluate("document.querySelector('iframe').hidden=false")
  assert f.locator('body').evaluate('(b)=>b.scrollWidth<=innerWidth'),w
 p.set_viewport_size({'width':1200,'height':850})
 f.locator('#entry summary').click()
 f.locator('#quote').fill('<b>样例</b>')
 f.locator('#parts').fill("一行解释")
 click('#add')
 assert f.locator('#excerpt').inner_text()=='<b>样例</b>'
 assert not on(a) and not on(c)
 f.locator('#answers').select_option('0')
 assert not on(a)
 p.emulate_media(color_scheme="dark")
 click(c)
 assert on(c)
 # Drop all host replies to simulate unsupported handoff.
 p.evaluate("window.dropReply=true")
 click('#draft')
 f.locator('#copy').wait_for(state='visible',timeout=7000)
 assert '理解「' in f.locator('#copy').input_value() and on(c)
 assert not errors,errors
 print('PASS independent votes, toggle, switch, collapse, draft, entry, widths')
 b.close()
