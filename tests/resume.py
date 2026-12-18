"""Simulate the native bridge on Linux and restart the real Rust server."""
import os, subprocess, tempfile
from pathlib import Path
from playwright.sync_api import sync_playwright
with tempfile.TemporaryDirectory() as tmp, sync_playwright() as pw:
    path=Path(tmp)/"Box.scad"
    path.write_text("width=20; // [1:1:100]\ncube([width,20,20]);")
    b=pw.chromium.launch(executable_path=os.getenv("CHROMIUM"),args=["--enable-unsafe-swiftshader","--use-gl=angle","--use-angle=swiftshader"])
    def launch(*args):
        p=subprocess.Popen(["target/debug/cadaver",*args],stdout=subprocess.PIPE,text=True)
        page=b.new_page()
        page.add_init_script("""window.chrome=window.chrome||{};
        window.chrome.webview={addEventListener:(type,cb)=>window.callback=cb,
        postMessage:msg=>window.sent=msg};""")
        page.goto(p.stdout.readline().strip())
        page.wait_for_function("project && !busy")
        return p,page
    proc,t=launch(path)
    t.fill("#param-width","42")
    t.press("#param-width","Tab")
    t.wait_for_function("!busy")
    t.evaluate("""()=>{yaw=1.2;zoom=2;draw();callback({data:{version:"v1.0.1",prefs:{automatic:true},tag:"v1.0.2",notes:"Notes",running:false}})}""")
    t.click("#updates")
    t.click("#install")
    t.wait_for_function("window.sent==='install'")
    ticket=t.evaluate("window.cadaverCheckpoint")
    t.close()
    assert proc.wait(timeout=6)==0
    proc,t=launch("--resume",ticket)
    assert t.evaluate("params.width===42 && yaw===1.2 && zoom===2")
    assert t.inner_text("#dims").startswith("42 ×")
    t.close()
    assert proc.wait(timeout=6)==0
    print("Session restoration passed")
