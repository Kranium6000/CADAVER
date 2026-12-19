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
};
