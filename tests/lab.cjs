const {chromium}=require("playwright-core");
const fs=require("fs"), assert=require("node:assert/strict");
(async()=>{
  const browser=await chromium.launch({channel:"msedge",args:["--enable-unsafe-swiftshader","--use-angle=swiftshader"]});
  try {
    const p=await browser.newPage({viewport:{width:1500,height:920}});
    const ico=fs.readFileSync("CADAVER.ico");
    const code=fs.readFileSync("Tray.scad","utf8");
    const rows=[];
    p.on("pageerror",console.error);
    await p.route("http://127.0.0.1/**",route=>{
      const r=route.request(), key=new URL(r.url()).pathname.slice(1);
      if(["","app.js","three.js","qr.js","capture.html"].includes(key)) return route.fulfill({path:"ui/"+(key==="three.js"?"three.min.js":key||"index.html")});
      if(key==="portrait.png") return route.fulfill({contentType:"image/png",body:ico.subarray(ico.readUInt32LE(18),ico.readUInt32LE(18)+ico.readUInt32LE(14))});
      if(key==="init") return route.fulfill({json:{name:"Tray",code,variants:{}}});
      if(key==="lab-photos") return route.fulfill({json:[]});
      if(key==="lab-history") return route.fulfill({json:rows});
      if(key==="lab-demo") {
        rows.push({index:1,request:r.postDataJSON(),note:"Offline demo · Raised the tray from 30 to 50 mm. The lid is unchanged.",code:code.replace("height = 30;","height = 50;")});
        return route.fulfill({json:rows[0]});
      }
      if(key==="render") return route.fulfill({path:r.postDataJSON().params.height===50?"raised.stl":"smoke.stl"});
      return route.fulfill({status:204});
    });
    await p.goto("http://127.0.0.1/");
    await p.waitForFunction("!!previousFull && !busy");
    await p.evaluate(async()=>{
      const next=await api("render",{params:{height:50}});
      const old=mesh.geometry;
      sliderGesture=true;
      params.height=50;
      display(next,false);
      const plan=motionPlan(old,mesh.geometry,.6);
      if(plan.length!==1||plan[0].delta.z<=0)throw Error("Expected only tray to grow: "+plan.length);
      const positions=mesh.geometry.attributes.position.array.slice();
      await new Promise(resolve=>setTimeout(resolve,950));
      stopMotion?.();
      if(!mesh.visible||positions.some((v,i)=>mesh.geometry.attributes.position.array[i]!==v))throw Error("Motion did not restore STL");
    });
    await p.reload();
    await p.waitForFunction("!!previousFull && !busy");
    await p.click("#demoRun");
    await p.waitForTimeout(600); console.log(await p.evaluate(()=>[document.getElementById("connection").textContent,params.height,labRows.length]));
    await p.waitForFunction("!busy && params.height===50");
    await p.evaluate(()=>{
      pitch=.84; yaw=.45; zoom=1.1; draw();
      const p=mesh.geometry.attributes.position;
      for(let i=0;i<p.count;i++){
        const point=new V().fromBufferAttribute(p,i);
        if(point.z>46 && point.y<0 && point.x>0){
          anchor=point.toArray().map(x=>+x.toFixed(2));
          break;
        }
      }
      if(!anchor) throw Error("No point");
      $("pickPoint").textContent="① "+anchor.join(" / ")+" mm  ×";
      updateMark();
      $("promptText").value="Round this corner a little more. Keep the lid flush.";
    });
    await p.waitForTimeout(1100);
    await p.screenshot({path:"Compact.png"});
    await p.click("#layout");
    await p.waitForTimeout(400);
    await p.screenshot({path:"Split.png"});
    await p.click("#revisions button:first-child");
    await p.waitForFunction("!busy && params.height===30");
    await p.reload();
    await p.waitForFunction("!busy && labRows.length===1");
    assert.equal(await p.locator("#revisions button").count(),2);
  await require("./capture.cjs")(browser,await p.locator("#view").screenshot());
    await p.evaluate(()=>{
      zoom=18;yaw=.32;pitch=.47;draw();
      const p=fibres.geometry.attributes.position;
      let best=Infinity;
      for(let i=0;i<p.count;i+=66){
        const point=new V().fromBufferAttribute(p,i);
        const score=point.distanceTo(new V(15,-39,30));
        if(score<best){best=score;target.copy(point);}
      }
      draw();
      if(!Number.isFinite(best))throw Error("Missing frizz");
    });
    await p.locator("#view").screenshot({path:"Frizz.png"});
    await p.evaluate(()=>{
      $("color").value="#8fbccc";$("finish").selectedIndex=2;style();
      if(!fibres.material.color.equals(mesh.material.color)||fibres.material.metalness!==mesh.material.metalness||fibres.material.roughness!==mesh.material.roughness)throw Error("Frizz material mismatch");
    });
  } finally {await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
