const T=require("../ui/three.min.js"),V=T.Vector3, assert=require("node:assert/strict");
const src=require("fs").readFileSync("ui/app.js","utf8");
const fx={hair:50};
const make=new Function("T","V","fx",src.slice(src.indexOf("const rimCache"),src.indexOf("function detailLayer"))+";return makeFibres")(T,V,fx);
const box=new T.BoxGeometry(100,80,40).toNonIndexed();
box.computeBoundingBox();
const first=make(box).geometry, pos=first.attributes.position;
assert.ok(pos.count>0);
assert.deepEqual(pos.array,make(box).geometry.attributes.position.array);
for(let i=0;i<pos.count;i++){
 assert.ok(pos.getZ(i)>19.9 && pos.getZ(i)<20.65);
 assert.ok(Math.abs(Math.abs(pos.getX(i))-50)<.6 || Math.abs(Math.abs(pos.getY(i))-40)<.6);
}
fx.hair=0;
assert.equal(make(box).geometry.attributes.position.count,0);
