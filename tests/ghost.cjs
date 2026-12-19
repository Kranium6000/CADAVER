const assert = require("node:assert/strict");
const T = require("../ui/three.min.js");
const source = require("node:fs").readFileSync("ui/app.js", "utf8");
const scene = new T.Scene();
const previousFull = new T.BoxGeometry(120, 78, 30);
const goal = new T.BoxGeometry(120,78,50);
let disposed = false;
previousFull.addEventListener("dispose", () => disposed = true);
eval(source.slice(source.indexOf("let dragGhost;"), source.indexOf("function display(")) + `
showBaseline(goal);
const initial = dragGhost;
assert.equal(initial.geometry, goal);
assert.equal(initial.children[0].geometry.attributes.position.count, 24);
assert.equal(initial.material.depthWrite, false);
assert.equal(initial.children[1].material.depthFunc,T.GreaterDepth);
assert.equal(initial.children[0].geometry,initial.children[1].geometry);
showBaseline(goal);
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
const slider={min:0,max:100,value:10};
sampleStroke(slider,0,true);
slider.value=40;
sampleStroke(slider,100);
latchStroke(102);
assert.equal(releaseSpeed,1);
sampleStroke(slider,200,true);
slider.value=45;
sampleStroke(slider,300);
latchStroke(900);
assert.ok(releaseSpeed < .01);
for(const speed of [0,1]){
  const run=impact(speed);
  const vals=[.033,.067,.1,.133,.167,.2,.3,.4,.58].map(t=>run(t));
  console.log(speed,vals.map(pair=>pair.map(n=>n.toFixed(2))));
  assert.ok(vals[0][0]>0 && vals[2][0]<0);
  assert.ok(vals.at(-1).every(v=>Math.abs(v)<.012));
}
for(const interrupt of [true,false]){
  settle(old,g.boundingBox,g);
  next(0);
  next(95);
  assert.notDeepEqual(g.attributes.position.array,exact);
  next(140);
  assert.equal(scene.children.length,2);
  assert.ok(scene.children.some(c=>c.isPoints));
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
