"""Linux browser test with a real OpenSCAD render and held slider."""
from playwright.sync_api import sync_playwright
import subprocess,os
with sync_playwright() as pw:
    b=pw.chromium.launch(executable_path=os.getenv("CHROMIUM"),args=['--enable-unsafe-swiftshader','--use-gl=angle','--use-angle=swiftshader'])
    p=subprocess.Popen(['target/debug/cadaver'],stdout=subprocess.PIPE,text=True)
    t=b.new_page(viewport={'width':1100,'height':700})
    t.route('**/app.js',lambda r:r.fulfill(path='ui/app.js'))
    t.route('**/127.0.0.1:*/',lambda r:r.fulfill(path='ui/index.html'))
    t.on('pageerror',lambda e:print(e))
    t.set_default_timeout(10000)
    t.goto(p.stdout.readline().strip())
    t.wait_for_function('project && !busy')
    slider=t.locator('#params input[type=range]').nth(2).bounding_box()
    x=slider['x']+8+(slider['width']-16)*18/98
    y=slider['y']+slider['height']/2
    t.mouse.move(x,y)
    t.mouse.down()
    t.mouse.move(x+50,y,steps=4)
    t.wait_for_function('!busy && !!inkTimer')
    assert t.evaluate("dragGhost.geometry !== previousFull && mesh.geometry === previousFull")
    t.evaluate("window.originalGhost=dragGhost")
    print(t.inner_text('#dims'))
    a=t.evaluate('ink.toDataURL()')
    t.wait_for_timeout(300)
    assert a!=t.evaluate('ink.toDataURL()')
    if os.getenv('SHOT'): t.screenshot(path=os.environ['SHOT'])
    t.mouse.move(x+65,y)
    t.wait_for_function('!busy && !!inkTimer')
    assert t.evaluate("dragGhost !== window.originalGhost && mesh.geometry === previousFull")
    t.mouse.move(x,y)
    for _ in range(4):
        value=t.evaluate("params.height")
        if value==30: break
        x+=1 if value<30 else -1
        t.mouse.move(x,y)
    t.wait_for_function('!busy && !inkTimer && params.height===30')
    t.mouse.move(x+35,y)
    t.wait_for_function('!busy && !!inkTimer')
    t.mouse.up()
    t.wait_for_function('!busy && !inkTimer && document.querySelector("#msg").textContent.includes("Ready")')
    assert t.evaluate("!dragGhost && !scene.children.includes(window.originalGhost)")
    print(t.inner_text('#msg'))
    t.close()
    assert p.wait(timeout=6)==0
    print('PASS')
