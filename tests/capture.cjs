module.exports=async(browser,buffer)=>{
 const assert=require("node:assert/strict"),p=await browser.newPage({viewport:{width:390,height:844}}),sent=[];
 await p.route("http://127.0.0.1/**",r=>{
  if(r.request().method()==="GET")return r.fulfill({path:"ui/capture.html"});
  assert.equal(r.request().headers()["x-capture"],"test");
  sent.push(JSON.parse(r.request().postData()));return r.fulfill({status:201});
 });
 await p.goto("http://127.0.0.1/#test");
 await p.setInputFiles("#files",[1,2].map(n=>({name:n+".png",mimeType:"image/png",buffer})));
 await p.waitForSelector("#photo");await p.fill("#mm","15,63");
 const b=await p.locator("#photo").boundingBox();
 await p.mouse.move(b.x+102,b.y+177);await p.mouse.down();await p.mouse.move(b.x+240,b.y+177);await p.mouse.up();
 await p.fill("#note","Increase clearance along this edge.");
 await p.screenshot({path:"Capture.png"});await p.click("#send");
 await p.waitForSelector("#work",{state:"hidden",timeout:6000});
 assert.equal(sent.length,2);assert.equal(sent[0].marks[0].label,"15.63 mm");
 assert.equal(sent[1].marks.length,0);assert.equal(sent[1].note,"");
 assert.match(sent[0].clean,/^data:image\/jpeg;base64,/);
 const clip=await p.evaluate(async()=>{
   const canvas=document.createElement("canvas");canvas.width=320;canvas.height=240;
   const ctx=canvas.getContext("2d"),stream=canvas.captureStream(12);
   const sound=new AudioContext(),osc=sound.createOscillator(),dest=sound.createMediaStreamDestination();
   osc.connect(dest);osc.start();stream.addTrack(dest.stream.getAudioTracks()[0]);
   const rec=new MediaRecorder(stream,{mimeType:"video/webm;codecs=vp8,opus"});
   const parts=[];rec.ondataavailable=e=>parts.push(e.data);
   const end=new Promise(resolve=>rec.onstop=resolve);rec.start();
   for(let i=0;i<16;i++){ctx.fillStyle=i%2?"red":"white";ctx.fillRect(0,0,320,240);await new Promise(r=>setTimeout(r,100))}
   rec.stop();await end;await sound.close();
   const bytes=new Uint8Array(await new Blob(parts).arrayBuffer());
   return Array.from(bytes);
 });
 let packet;
 await p.route("http://127.0.0.1/clip",r=>{packet=r.request().postDataBuffer();return r.fulfill({status:201})});
 await p.setInputFiles("#movie",{name:"test.webm",mimeType:"video/webm",buffer:Buffer.from(clip)});
 await p.click("#uploadClip");
 await p.waitForFunction(()=>document.querySelector("#status").textContent.includes("Open the video")||document.querySelector("#status").textContent.includes("failed"),null,{timeout:20000});
 if(!packet)throw Error(await p.innerText("#status"));
 const end=packet.readUInt32LE()+4;
 assert.ok(JSON.parse(packet.subarray(4,end).toString()).length>=1);
 assert.ok(packet.length-end>16000);
};
