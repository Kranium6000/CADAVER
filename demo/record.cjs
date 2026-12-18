// Fixed-time capture for reproducible playback even under software WebGL.
const {chromium}=require("playwright-core"), fs=require("fs");
const {execFileSync}=require("node:child_process");
(async()=>{
  fs.mkdirSync("frames",{recursive:true});
  const ico=fs.readFileSync("CADAVER.ico");
  const browser=await chromium.launch({channel:"msedge",args:["--enable-unsafe-swiftshader","--use-angle=swiftshader"]});
  try {
    const p=await browser.newPage({viewport:{width:1440,height:900},reducedMotion:"no-preference"});
    p.on("pageerror",console.error);
    await p.route("http://127.0.0.1/**",route=>{
      const r=route.request(), key=new URL(r.url()).pathname.slice(1);
      if(["","app.js","three.js"].includes(key)) return route.fulfill({path:"ui/"+(key==="three.js"?"three.min.js":key||"index.html")});
      if(key==="portrait.png") return route.fulfill({contentType:"image/png",body:ico.subarray(ico.readUInt32LE(18),ico.readUInt32LE(18)+ico.readUInt32LE(14))});
      if(key==="init") return route.fulfill({json:{name:"Tray",code:fs.readFileSync("Tray.scad","utf8"),variants:{},resume:{code:fs.readFileSync("Tray.scad","utf8"),parts:["Tray"]}}});
      if(key==="render") {
        const {params}=r.postDataJSON();
        const args=Object.entries(params).flatMap(([k,v])=>["-D",k+"="+JSON.stringify(v)]);
        execFileSync("OpenSCAD-2026.12.14-x86-64/openscad.com",["--backend","Manifold","--export-format","binstl","-o","demo.stl",...args,"Tray.scad"],{stdio:"pipe"});
        return route.fulfill({body:fs.readFileSync("demo.stl")});
      }
      return route.fulfill({status:204});
    });
    await p.goto("http://127.0.0.1/");
    await p.waitForFunction("!!previousFull && !busy");
    await p.evaluate(()=>{
      const raf=window.requestAnimationFrame.bind(window);
      window.requestAnimationFrame=f=>f.name==="step"?(window.tick=f,-1):raf(f);
      window.slider=document.querySelectorAll("#params input[type=range]")[2];
      document.getElementById("source").hidden=true; pitch=.47; yaw=.53; zoom=.94; target.z=29; draw();
    });
    let n=0;
    async function snap(repeat=1){
      const jpg=await p.screenshot({type:"jpeg",quality:95});
      while(repeat--) fs.writeFileSync("frames/"+String(n++).padStart(4,"0")+".jpg",jpg);
    }
    await p.waitForTimeout(1000);
    await snap(22);
    for(const repeats of [3,1]){
      const goal=60;
      if(repeats===1){
        await p.evaluate(()=>{window.slider.value=30;window.slider.dispatchEvent(new Event("change"));});
        await p.waitForFunction("!busy");
        await snap(19);
      }
      await p.evaluate(()=>{
        window.timedEvent=(name,at)=>{
          const e=new Event(name);
          Object.defineProperty(e,"timeStamp",{value:at});
          window.slider.dispatchEvent(e);
        };
        window.timedEvent("pointerdown",0);
      });
      const from=await p.evaluate(()=>params.height);
      const steps=repeats===3?18:6;
      for(let j=1;j<=steps;j++){
        await p.evaluate(([h,ms])=>{window.slider.value=h;window.timedEvent("input",ms);},[Math.round(from+(goal-from)*j/steps),j*repeats*1000/30]);
        await p.waitForFunction("!!dragGhost && !busy");
        await p.waitForTimeout(90);
        await snap(repeats);
      }
      console.log("Held",goal,await p.evaluate(()=>!!inkTimer));

      await p.evaluate(ms=>{window.tick=null;window.timedEvent("change",ms);},steps*repeats*1000/30+5);
      await p.waitForFunction("!!window.tick && !busy");
      for(let j=0;j<=26;j++){
        await p.evaluate(t=>window.tick(t),1000+j*1000/30);
        await snap();
      }
      await snap(23);
    }
  } finally {await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
