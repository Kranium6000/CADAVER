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
    let file;
    await p.route("http://127.0.0.1/**",route=>{
      const r=route.request(), key=new URL(r.url()).pathname.slice(1);
      if(["","app.js","three.js"].includes(key)) return route.fulfill({path:"ui/"+(key==="three.js"?"three.min.js":key||"index.html")});
      if(key==="portrait.png") return route.fulfill({contentType:"image/png",body:ico.subarray(ico.readUInt32LE(18),ico.readUInt32LE(18)+ico.readUInt32LE(14))});
      if(key==="init") return route.fulfill({json:{name:file.split("/").pop().split(".")[0],code:fs.readFileSync(file,"utf8"),variants:{},resume:{code:fs.readFileSync(file,"utf8"),parts:["Tray"]}}});
      if(key==="render") {
        const {params}=r.postDataJSON();
        const args=Object.entries(params).flatMap(([k,v])=>["-D",k+"="+JSON.stringify(v)]);
        execFileSync("OpenSCAD-2026.12.14-x86-64/openscad.com",["--backend","Manifold","--export-format","binstl","-o","demo.stl",...args,file],{stdio:"pipe"});
        return route.fulfill({body:fs.readFileSync("demo.stl")});
      }
      return route.fulfill({status:204});
    });
    let n=0;
    async function snap(repeat=1){
      const jpg=await p.screenshot({type:"jpeg",quality:95});
      while(repeat--) fs.writeFileSync("frames/"+String(n++).padStart(4,"0")+".jpg",jpg);
    }
    for(const [model,index,goal,z,steps] of [
      ["Tray.scad",2,64,28,12],
      ["demo/Sleeve.scad",0,52,20,12],
      ["demo/Vent.scad",0,10,6,8]
    ]){
      file=model;
      await p.goto("http://127.0.0.1/?model="+index+goal);
      await p.waitForFunction("!!previousFull && !busy");
      const from=await p.evaluate(([index,z])=>{
        const raf=window.requestAnimationFrame.bind(window);
        window.requestAnimationFrame=f=>f.name==="step"?(window.tick=f,-1):raf(f);
        window.slider=document.querySelectorAll("#params input[type=range]")[index];
        document.getElementById("source").hidden=true;
        if(index===0 && z===20) document.getElementById("color").value="#8fb5ca";
        style();
        pitch=.55; yaw=.53; zoom=.95; target.z=z; draw();
        window.startGeometry=mesh.geometry;
        return +window.slider.value;
      },[index,z]);
      const repeats=2;
      await p.waitForTimeout(900);
      if(index===2){
        await p.evaluate(()=>{document.getElementById("tools").hidden=false;document.getElementById("fxPanel").open=true;});
        await p.waitForTimeout(150);
        await snap(55);
        await p.evaluate(()=>{document.getElementById("tools").hidden=true;});
      }
      await snap(17);
      await p.evaluate(()=>{
        window.timedEvent=(name,at)=>{
          const e=new Event(name);
          Object.defineProperty(e,"timeStamp",{value:at});
          window.slider.dispatchEvent(e);
        };
        window.timedEvent("pointerdown",0);
      });
      for(let j=1;j<=steps;j++){
        await p.evaluate(([h,ms])=>{window.slider.value=h;window.timedEvent("input",ms);},[Math.round(from+(goal-from)*j/steps),j*repeats*1000/30]);
        await p.waitForFunction("!!dragGhost && !busy");
        await p.waitForTimeout(90);
        await snap(repeats);
      }
      if (!await p.evaluate(()=>mesh.geometry===window.startGeometry &&
         dragGhost.geometry!==mesh.geometry && mesh.visible && !!inkTimer))
        throw Error("No solid reference or change overlay for "+model);
      await snap(11);

      await p.evaluate(ms=>{window.tick=null;window.timedEvent("change",ms);},steps*repeats*1000/30+5);
      await p.waitForFunction("!!window.tick && !busy");
      for(let j=0;j<=(z===6?12:117);j++){
        await p.evaluate(t=>{if(stopMotion) window.tick(t)},1000+j*1000/30);
        if(j===15 && z!==6 && !await p.evaluate(()=>scene.children.some(o=>o.isPoints) && !renderer.getContext().getError())) throw Error("Missing dust or WebGL error");
        await snap();
      }
      if(!await p.evaluate(()=>!stopMotion && !dragGhost && mesh.visible &&
        mesh.geometry===previousFull && previousFull!==window.startGeometry))
        throw Error("Unfinished release "+model);
      console.log("Passed",model);
      await snap(11);
      if(index===2){
        for(let i=1;i<=26;i++){
          await p.evaluate(i=>{
            const u=minJerk(i/26);
            zoom=.95+u*1.95;
            target.set(14*u,-34*u,28+30*u);
            draw();
          },i);
          await snap();
        }
        await snap(32);
      }
    }
  } finally {await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
