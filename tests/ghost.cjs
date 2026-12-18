const assert = require("node:assert/strict");
const T = require("../ui/three.min.js");
const source = require("node:fs").readFileSync("ui/app.js", "utf8");
const scene = new T.Scene();
const previousFull = new T.BoxGeometry(120, 78, 30);
let disposed = false;
previousFull.addEventListener("dispose", () => disposed = true);
eval(source.slice(source.indexOf("let dragGhost;"), source.indexOf("function display(")) + `
showBaseline();
const initial = dragGhost;
assert.equal(initial.geometry, previousFull);
assert.equal(initial.children[0].geometry.attributes.position.count, 24);
assert.equal(initial.material.depthWrite, false);
showBaseline();
assert.equal(dragGhost, initial);
clearBaseline();
assert.equal(scene.children.length, 0);
assert.equal(disposed, false);
`);
const V = T.Vector3, still = { matches:false }, measuring = false;
let next;
const requestAnimationFrame = fn => {next=fn; return 1};
const cancelAnimationFrame = () => {next=null};
const draw = () => {};
const $ = id => ({selectedIndex:0,checked:id!=="over",addEventListener(){}});
const g = new T.BoxGeometry(120,78,50).translate(0,0,25);
g.computeBoundingBox();
const old = g.boundingBox.clone();
old.max.z=30;
const exact = g.attributes.position.array.slice();
eval(source.slice(source.indexOf("function minJerk("),source.indexOf("// Keep the full-detail")) + `
assert.equal(minJerk(.5),.5);
for(const interrupt of [true,false]){
  settle(old,g.boundingBox,g);
  next(0);
  next(95);
  assert.notDeepEqual(g.attributes.position.array,exact);
  next(140);
  assert.equal(scene.children.length,1);
  if(interrupt) stopMotion();
  else {
    for(let i=160;i<=900 && next;i+=16) next(i);
  }
  assert.equal(scene.children.length,0);
  assert.deepEqual(g.attributes.position.array,exact);
  assert.equal(stopMotion,null);
}
still.matches=true;
settle(old,g.boundingBox,g);
assert.equal(next,null);
`);
