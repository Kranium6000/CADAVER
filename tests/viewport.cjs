// Exercise the shipped UI with two real OpenSCAD meshes in headless Edge.
const {chromium} = require("playwright-core");
const fs = require("node:fs");
const assert = require("node:assert/strict");
(async()=>{
  const browser = await chromium.launch({channel:"msedge",args:["--enable-unsafe-swiftshader","--use-angle=swiftshader"]});
  try {
    const page = await browser.newPage({reducedMotion:"no-preference"});
    const errors = [];
    let renders=0, settings;
    page.on("pageerror", e=>{ errors.push(e); console.error(e); });
    await page.route("http://127.0.0.1/**", route=>{
      const r=route.request(), key=new URL(r.url()).pathname.slice(1);
      if(["","app.js","three.js"].includes(key)) return route.fulfill({path:"ui/"+(key==="three.js"?"three.min.js":key||"index.html")});
      if(key==="effects"){settings=r.postDataJSON();return route.fulfill({json:{}});}
      if(key==="render") renders++;
      if(key==="init") return route.fulfill({json:{name:"Tray",effects:settings,code:fs.readFileSync("Tray.scad","utf8"),variants:{}}});
      if(key==="render") return route.fulfill({path:r.postDataJSON().params.height===50?"raised.stl":"smoke.stl"});
      return route.fulfill({status:204});
    });
    await page.goto("http://127.0.0.1/");
    await page.waitForFunction("!!previousFull && !busy");
    await page.evaluate(()=>{
      const slider=document.querySelectorAll("#params input[type=range]")[2];
      slider.value=50;
      slider.dispatchEvent(new Event("input"));
    });
    await page.waitForFunction("!!dragGhost && !busy");
    assert.ok(await page.evaluate("mesh.geometry===previousFull && dragGhost.geometry!==mesh.geometry && mesh.visible"));
    await page.evaluate(()=>{
      window.seenMotion=false;
      const check=()=>{ if(stopMotion) window.seenMotion=true; else requestAnimationFrame(check) };
      check();
      document.querySelectorAll("#params input[type=range]")[2].dispatchEvent(new Event("change"));
    });
    await page.waitForFunction("window.seenMotion && !stopMotion && !dragGhost && !busy");
    assert.equal(await page.evaluate("params.height"),50);
    assert.ok(await page.evaluate(()=>{
      zoom=3; draw();
      const f=fibres;
      if(!f?.visible || !f.geometry.attributes.position.count) return false;
      zoom=1; draw();
      if(f.visible) return false;
      zoom=2.4; draw();
      return f===fibres && f.visible && !renderer.getContext().getError();
    }));
    const before=renders;
    await page.click("#tool");
    await page.click("#fxPanel summary");
    await page.evaluate(()=>{
      const field=document.getElementById("fx-grains");
      field.value=500;
      field.dispatchEvent(new Event("input",{bubbles:true}));
    });
    await page.click("#fxLoop");
    await page.waitForFunction("testing && scene.children.some(o=>o.isPoints && o.geometry.attributes.position.count===612)");
    await page.waitForTimeout(300);
    await page.click("#fxLoop");
    assert.equal(renders,before);
    assert.equal(settings.grains,500);
    await page.reload();
    await page.waitForFunction("!!previousFull && !busy");
    assert.equal(await page.inputValue("#fx-grains"),"500");
    assert.deepEqual(errors,[]);
  } finally {await browser.close();}
})().catch(e=>{console.error(e); process.exitCode=1;});
