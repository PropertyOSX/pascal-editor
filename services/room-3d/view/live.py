from playwright.sync_api import sync_playwright
import hashlib,time
with sync_playwright() as p:
    b=p.chromium.launch(args=['--use-angle=swiftshader','--enable-unsafe-swiftshader','--ignore-gpu-blocklist'])
    g=b.new_page(viewport={'width':390,'height':700});g.on('console',lambda m:None if 'GPU stall' in m.text else print('LOG',m.type,m.text[:250]));g.on('pageerror',lambda e:print('ERR',str(e)[:300]))
    g.goto('file:///home/claude/bake/view/csp.html');g.wait_for_selector('body.ready',timeout=150000);g.wait_for_timeout(1500);g.screenshot(path='l0.png')
    g.mouse.move(200,300);g.mouse.down();g.mouse.move(90,310,steps=4);g.mouse.up();g.wait_for_timeout(1500);g.screenshot(path='l1.png')
    g.click('text=Step inside');g.wait_for_timeout(4000);g.screenshot(path='l2.png')
    g.mouse.click(120,560);g.wait_for_timeout(3500);g.mouse.move(100,300);g.mouse.down();g.mouse.move(330,300,steps=5);g.mouse.up();g.wait_for_timeout(1200);g.screenshot(path='l3.png')
    print(g.evaluate('document.documentElement.scrollWidth'));b.close()
