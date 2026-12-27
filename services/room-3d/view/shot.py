import sys,base64,time
from playwright.sync_api import sync_playwright
f,w,h,pre,*ms=sys.argv[1:]
with sync_playwright() as p:
    b=p.chromium.launch(args=['--use-angle=swiftshader','--enable-unsafe-swiftshader','--ignore-gpu-blocklist'])
    g=b.new_page(viewport={'width':int(w),'height':int(h)});g.on('console',lambda m:print('LOG',m.type,m.text[:300]));g.on('pageerror',lambda e:print('ERR',str(e)[:400]))
    g.goto('file://'+f);g.wait_for_selector('body.ready',timeout=150000);print('hint:',g.inner_text('#hint'))
    for m in ms:open(f'{pre}_{m}.jpg','wb').write(base64.b64decode(g.evaluate(f'SHOT("{m}")').split(',')[1]))
    g.screenshot(path=f'{pre}_page.png');b.close()
