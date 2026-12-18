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
